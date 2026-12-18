// AgentFlow Studio — compile a workflow into CLAUDE.md / GEMINI.md / AGENTS.md,
// a Mermaid diagram and canonical JSON. Pure string generation, deterministic
// (no timestamps) so output can be diffed and committed.

import { analyzeWorkflow } from "./analyzer.js";
import {
  SCHEMA_VERSION,
  getFallbackEdges,
  getStandbyNodeIds,
  normalizeWorkflow,
  serializeWorkflowJson,
  topologicalSort,
} from "./graph.js";
import { EDGE_KINDS, PROVIDERS, ROLES } from "./models.js";

// ---------------------------------------------------------------------------
// Localised strings
// ---------------------------------------------------------------------------

const JA = {
  goal: "目的と概要",
  noGoal: "（目的は未設定です。オーケストレーターはユーザーの依頼から目的を確定してください。）",
  roster: "役割とモデルの割り当て",
  cols: ["役割", "モデル", "プロバイダ", "ルート", "分離", "責務"],
  routeLegend: "ルートの意味",
  routes: {
    parent: "`parent` — 親エージェントの文脈内でそのまま実行する",
    delegate_task: "`delegate_task` — 独立した別エージェントとして起動する（例: Claude Code の `Agent` ツール、別スレッド／別CLI、他社モデル呼び出し）",
    subagent: "`subagent` — 同じプロバイダ内のサブエージェントとして起動する",
    swarm: "`swarm` — 同種タスクを複数エージェントへ並列に分散する",
  },
  isolations: {
    shared: "`shared` — 親と作業ツリーを共有",
    worktree: "`worktree` — 専用の git worktree / ブランチで作業し、親が統合する",
    readonly: "`readonly` — 読み取り専用。ファイルを一切変更しない",
  },
  flow: "実行フローと並列ルール",
  step: (n) => `ステップ ${n}`,
  parallelTag: (k) => `並列 ×${k}`,
  soloTag: "単独",
  handoffs: "受け渡し",
  parallelRules: [
    "同一ステップのノードは互いに依存しない。**同時に起動**し、逐次化しない。",
    "書き込みを行うノードは `worktree` で分離し、複数ノードが同じファイルを編集しない。`readonly` ノードはファイルを変更しない。",
    "次のステップは、前ステップの全ノードが完了（またはフォールバックで代替完了）してから開始する（join バリア）。",
    "成果の統合・競合解決・最終判断はオーケストレーター（親）だけが行う。",
  ],
  identify: (entry) =>
    `**自分の役割の判定**: 起動プロンプトにノードID（例: \`NODE: ${entry}\`）が含まれる場合は、そのノードの行だけを実行する。含まれない場合は、エントリノード \`${entry}\` として全体を指揮する。`,
  guard: "子エージェントの再委譲禁止ガード",
  guardIntro: "次のノードは **リーフ・ワーカー** です。委譲を受けて動くときは以下を厳守してください。",
  guardRules: [
    "新たなエージェントを**起動しない**（`Agent` / サブエージェント / 委譲ツール / swarm / 他社モデルCLIの呼び出しをすべて含む）。",
    "追加の支援が必要だと判断したら、不足している内容を結果に明記して**親へ返す**。自分で人を増やさない。",
    "割り当てられたスコープ外のファイル・設定・シークレットに触れない。",
    "結果は「要約 / 変更ファイル / 未解決事項」の3点で簡潔に返す。",
  ],
  guardedNodes: "ガード対象ノード",
  noGuarded: "（ガード対象ノードはありません）",
  unguardedWarn: (list) => `⚠️ 再委譲ガードが未設定の子ノード: ${list}。再委譲による無限の枝分かれ・コスト暴走のリスクがあります。`,
  review: "クロスベンダー・ブラインドレビュー",
  noReviewer: "レビュアーが定義されていません。マージ前に、著者とは別ベンダーのモデルによる独立レビューを追加してください。",
  reviewerNodes: "レビュアー・ノード",
  reviewerLine: (label, model, provider, blind, cross) =>
    `**${label}** — ${model}（${provider}）／ブラインド: ${blind ? "はい" : "いいえ ⚠️"} ／ 著者と別ベンダー: ${cross === null ? "判定不能" : cross ? "はい" : "いいえ ⚠️"}`,
  reviewProtocol: [
    "レビュアーに渡すのは **仕様・受け入れ条件・成果物（diff／ファイル）だけ**。",
    "著者の推論過程、実装意図、「ここは大丈夫なはず」といった自己評価や前提を**注入しない**。",
    "レビュアーは著者とは**別ベンダーのモデル**で実行する（同系統の盲点の相関を避ける）。",
    "出力は重大度付き（`blocker` / `major` / `minor` / `nit`）の指摘リストと、最終判定 `APPROVE` / `REQUEST_CHANGES`。",
    "`blocker` または `major` が残る間はマージ・リリースしない。修正後は同じ手順で再レビューする。",
  ],
  fallback: "レート制限（429）時の自動フォールバック",
  fallbackIntro:
    "プライマリが `HTTP 429` / `RESOURCE_EXHAUSTED` / `rate_limit_error` / `overloaded`（529）/ クォータ超過を返したら、次の対応表に従って切り替えます。",
  fbCols: ["プライマリ", "プロバイダ", "→ フォールバック", "プロバイダ", "ベンダー切替"],
  fbSteps: [
    "同じ依頼文・同じ入力を、変更せずにフォールバック先へ渡す。",
    "待機リトライは最大1回まで。それでも失敗したら即フォールバック。",
    "フォールバックの結果を元ノードの出力として下流へ渡す（下流ノードは通常どおり実行）。",
    "最終報告に「どのノードが 429 で、どのノードが代替したか」を1行で残す。",
  ],
  noFallback: "フォールバックは定義されていません。429 が出た場合は、作業を中断してユーザーに状況を報告してください。",
  yes: "あり",
  no: "なし ⚠️",
  metrics: "アーキテクチャ指標",
  metricRows: {
    score: "設計スコア",
    speedup: "推定並列スピードアップ",
    time: "推定所要時間（逐次 → 並列）",
    cost: "推定コスト／1回",
    providers: "利用プロバイダ数",
    size: "ノード／エッジ数",
  },
  issues: "未解決の指摘",
  noIssues: "指摘はありません。",
  briefs: "ノード別ブリーフ",
  findings: {
    NO_CYCLE: "実行グラフに循環があります。",
    SINGLE_ENTRY: "エントリ（入力のないノード）は 1〜2 個にしてください。",
    ORPHAN_NODES: "どのノードとも接続されていないノードがあります。",
    LEAF_NO_REDELEGATE: "子ノードに再委譲禁止ガードが未設定です。",
    CROSS_VENDOR_REVIEW: "著者と別ベンダーのレビュアーがいません。",
    BLIND_REVIEW_PROMPT: "ブラインドレビューが有効でないレビュアーがいます。",
    RATE_LIMIT_RESILIENCE: "別プロバイダへのフォールバックがありません。",
    PROVIDER_CONCENTRATION: "プロバイダが1社に集中しています。",
  },
  roleText: {
    orchestrator: "目的を分解して各エージェントへ委譲し、結果を統合して最終判断する。",
    coder: "割り当てられたスコープを実装し、テストして結果を親へ返す。再委譲しない。",
    researcher: "読み取り専用で調査し、根拠付きの要約を返す。ファイルは変更しない。",
    reviewer: "著者の前提を知らない状態で成果物を独立レビューし、重大度付きで指摘する。",
    guard: "リリース前の最終ゲート。受け入れ条件・差分・テスト結果を確認して可否を判定する。",
    fallback: "プライマリが 429 で失敗したときだけ起動する待機ノード。同じ依頼を引き継ぐ。",
  },
  footer: `AgentFlow Studio が生成（スキーマ ${SCHEMA_VERSION}）。ワークフローJSONを編集して再生成してください。`,
  intro: {
    claude:
      "このファイルは **Claude Code** がプロジェクトメモリとして読み込みます。オーケストレーターとして起動した場合は、下記のフローに従ってタスクを分解・委譲してください。子として起動された場合は、自分の役割の行だけを実行します。委譲は各ノードの「ルート」に従い、Claude Code の `Agent` ツールや別ワークツリー／別モデルCLIの起動で行います。",
    gemini:
      "このファイルは **Gemini CLI** がコンテキストとして読み込みます（`GEMINI.md`）。オーケストレーターとして起動した場合は、下記のフローに従ってタスクを分解・委譲してください。子として起動された場合は、自分の役割の行だけを実行します。",
    agents:
      "このファイルは **OpenAI Codex** が公式に読み込む指示書（`AGENTS.md`）であり、Cursor / GitHub Copilot / OpenCode などの共通ルールとしてもそのまま使えます。オーケストレーターは下記のフローで委譲し、子は自分の役割の行だけを実行します。",
    chatgpt:
      "このテキストは **ChatGPT の「プロジェクト」指示欄・カスタム指示（Custom Instructions）・Custom GPTs** にそのまま貼り付けて使うための運用プロンプトです（OpenAI Codex のリポジトリ用は `AGENTS.md` タブを使ってください）。",
  },
};

const EN = {
  goal: "Goal & overview",
  noGoal: "(No goal set. The orchestrator must pin the goal down from the user's request.)",
  roster: "Roles & model assignment",
  cols: ["Role", "Model", "Provider", "Route", "Isolation", "Responsibility"],
  routeLegend: "Route legend",
  routes: {
    parent: "`parent` — run inline in the parent agent's context",
    delegate_task: "`delegate_task` — launch an independent agent in its own thread/process (e.g., Claude Code `Agent` tool, separate CLI/worktree, or cross-vendor model)",
    subagent: "`subagent` — launch a same-provider sub-agent",
    swarm: "`swarm` — fan identical work out to several agents in parallel",
  },
  isolations: {
    shared: "`shared` — shares the parent's working tree",
    worktree: "`worktree` — works in its own git worktree/branch; the parent integrates",
    readonly: "`readonly` — read-only, never modifies files",
  },
  flow: "Execution flow & parallelism rules",
  step: (n) => `Step ${n}`,
  parallelTag: (k) => `parallel ×${k}`,
  soloTag: "solo",
  handoffs: "Handoffs",
  parallelRules: [
    "Nodes in the same step are independent: **launch them concurrently**, never serialise them.",
    "Writers run in a `worktree`; no two nodes edit the same file. `readonly` nodes never modify files.",
    "A step starts only after every node of the previous step has finished (or been replaced by its fallback) — a join barrier.",
    "Only the orchestrator (parent) integrates results, resolves conflicts and makes the final call.",
  ],
  identify: (entry) =>
    `**Which node am I?** If the launch prompt names a node id (e.g. \`NODE: ${entry}\`), execute only that node's row. If it does not, you are the entry node \`${entry}\` and you run the whole flow.`,
  guard: "No-redelegation guard for child agents",
  guardIntro: "The nodes below are **leaf workers**. When you run as one of them, obey the following strictly.",
  guardRules: [
    "**Never spawn** another agent (this covers `Agent`, sub-agents, delegation tools, swarms, and calling another vendor's CLI).",
    "If you need more help, state exactly what is missing in your result and **return to the parent** — do not grow the tree yourself.",
    "Do not touch files, settings or secrets outside your assigned scope.",
    "Return results as three short parts: summary / changed files / open questions.",
  ],
  guardedNodes: "Guarded nodes",
  noGuarded: "(no guarded nodes)",
  unguardedWarn: (list) => `⚠️ Child nodes without the no-redelegation guard: ${list}. Risk of runaway fan-out and cost.`,
  review: "Cross-vendor blind review protocol",
  noReviewer: "No reviewer is defined. Add an independent review by a different vendor's model before anything is merged.",
  reviewerNodes: "Reviewer nodes",
  reviewerLine: (label, model, provider, blind, cross) =>
    `**${label}** — ${model} (${provider}) / blind: ${blind ? "yes" : "no ⚠️"} / different vendor than author: ${cross === null ? "n/a" : cross ? "yes" : "no ⚠️"}`,
  reviewProtocol: [
    "Give the reviewer **only the spec, the acceptance criteria and the artifact (diff/files)**.",
    "**Do not inject** the author's reasoning, intent, self-assessment or assumptions (\"this part should be fine\").",
    "Run the reviewer on a **different vendor's model** than the author to avoid correlated blind spots.",
    "Output a severity-ranked findings list (`blocker` / `major` / `minor` / `nit`) and a final verdict `APPROVE` / `REQUEST_CHANGES`.",
    "Do not merge or release while any `blocker` or `major` remains. After fixes, re-review with the same protocol.",
  ],
  fallback: "Automatic fallback on rate limits (429)",
  fallbackIntro:
    "When a primary returns `HTTP 429`, `RESOURCE_EXHAUSTED`, `rate_limit_error`, `overloaded` (529) or a quota error, switch according to this table.",
  fbCols: ["Primary", "Provider", "→ Fallback", "Provider", "Vendor switch"],
  fbSteps: [
    "Hand the fallback the same request and input, unchanged.",
    "Retry-after-wait at most once; if it still fails, fall back immediately.",
    "Pass the fallback's result downstream as the original node's output (downstream nodes run as usual).",
    "Leave a one-line note in the final report: which node hit 429 and which node replaced it.",
  ],
  noFallback: "No fallback is defined. If a 429 occurs, stop and report the situation to the user.",
  yes: "yes",
  no: "no ⚠️",
  metrics: "Architecture metrics",
  metricRows: {
    score: "Design score",
    speedup: "Estimated parallel speed-up",
    time: "Estimated time (sequential → parallel)",
    cost: "Estimated cost per run",
    providers: "Providers used",
    size: "Nodes / edges",
  },
  issues: "Open findings",
  noIssues: "No open findings.",
  briefs: "Per-node briefs",
  findings: {
    NO_CYCLE: "The execution graph contains a cycle.",
    SINGLE_ENTRY: "Keep one or two entry nodes (nodes without inputs).",
    ORPHAN_NODES: "Some nodes are not connected to anything.",
    LEAF_NO_REDELEGATE: "Child nodes are missing the no-redelegation guard.",
    CROSS_VENDOR_REVIEW: "No reviewer runs on a different vendor than the author.",
    BLIND_REVIEW_PROMPT: "Some reviewers do not use blind review.",
    RATE_LIMIT_RESILIENCE: "No cross-provider fallback is configured.",
    PROVIDER_CONCENTRATION: "Everything runs on a single provider.",
  },
  roleText: {
    orchestrator: "Decompose the goal, delegate to agents, integrate results and make the final call.",
    coder: "Implement and test the assigned scope, then report back to the parent. Never re-delegate.",
    researcher: "Investigate read-only and return an evidence-backed summary. Never modify files.",
    reviewer: "Independently review the artifact without the author's assumptions; report severity-ranked findings.",
    guard: "Final pre-release gate: check acceptance criteria, diff and test results, then decide go/no-go.",
    fallback: "Standby node that only starts when its primary fails with a 429; takes over the same request.",
  },
  footer: `Generated by AgentFlow Studio (schema ${SCHEMA_VERSION}). Edit the workflow JSON and regenerate.`,
  intro: {
    claude:
      "**Claude Code** loads this file as project memory. If you were launched as the orchestrator, decompose and delegate by the flow below. If you were launched as a child, run only your own row. Follow each node's Route using Claude Code's `Agent` tool, isolated git worktrees, or external model CLIs.",
    gemini:
      "**Gemini CLI** loads this file as context (`GEMINI.md`). If you were launched as the orchestrator, decompose and delegate by the flow below. If you were launched as a child, run only your own row.",
    agents:
      "This file is the official instructions file read by **OpenAI Codex** (`AGENTS.md`), and also works across AGENTS.md-aware tools (Cursor, GitHub Copilot, OpenCode, Jules). The orchestrator delegates by the flow below; children run only their own row.",
    chatgpt:
      "Paste this prompt directly into **ChatGPT Projects (Instructions)**, **Custom Instructions**, or a **Custom GPT**. (For OpenAI Codex repositories, use the `AGENTS.md` tab instead.)",
  },
};

const pickLang = (lang) => (lang === "en" ? EN : JA);

// ---------------------------------------------------------------------------
// Markdown helpers
// ---------------------------------------------------------------------------

const cell = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ").trim();
const code = (s) => `\`${String(s).replace(/`/g, "'")}\``;
const providerName = (id) => (PROVIDERS[id] ? PROVIDERS[id].shortName : String(id));
const money = (n) => `$${n.toFixed(4)}`;
const secs = (n) => `${n.toFixed(1)}s`;

function table(headers, rows) {
  const head = `| ${headers.map(cell).join(" | ")} |`;
  const sep = `| ${headers.map(() => "---").join(" | ")} |`;
  return [head, sep, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");
}

function firstSentence(text, max = 140) {
  const line = String(text || "").split(/\n/)[0].trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function quoteBlock(text) {
  return String(text)
    .split("\n")
    .map((l) => `> ${l}`.trimEnd())
    .join("\n");
}

// ---------------------------------------------------------------------------
// Shared document model
// ---------------------------------------------------------------------------

function buildContext(wfIn) {
  const wf = normalizeWorkflow(wfIn);
  const standby = getStandbyNodeIds(wf);
  const byId = new Map(wf.nodes.map((n) => [n.id, n]));
  const analysis = analyzeWorkflow(wf);
  const { levels } = topologicalSort(wf);
  const active = wf.nodes.filter((n) => !standby.has(n.id));
  const steps = [];
  for (const n of active) {
    const lv = levels.get(n.id) ?? 0;
    (steps[lv] ||= []).push(n);
  }
  const compactSteps = steps.filter(Boolean);
  const entry = (compactSteps[0] && compactSteps[0][0]) || wf.nodes[0] || null;
  const reviewTargets = new Set(wf.edges.filter((e) => e.kind === "review").map((e) => e.to));
  const reviewers = active.filter((n) => n.role === "reviewer" || reviewTargets.has(n.id));
  return { wf, byId, analysis, steps: compactSteps, entry, reviewers, standby };
}

function buildDoc(wfIn, lang, flavor) {
  const L = pickLang(lang);
  const ctx = buildContext(wfIn);
  const { wf, byId, analysis, steps, entry, reviewers } = ctx;
  const m = analysis.metrics;
  const fileName = { claude: "CLAUDE.md", gemini: "GEMINI.md", agents: "AGENTS.md" }[flavor];
  const out = [];

  out.push(`# ${fileName} — ${wf.meta.name}`, "", quoteBlock(L.intro[flavor]), "");

  // 1. Goal -----------------------------------------------------------------
  out.push(`## 1. ${L.goal}`, "");
  out.push(wf.meta.goal ? quoteBlock(wf.meta.goal) : L.noGoal, "");
  if (wf.meta.description) out.push(quoteBlock(wf.meta.description), "");

  // 2. Roster ---------------------------------------------------------------
  out.push(`## 2. ${L.roster}`, "");
  out.push(
    table(
      L.cols,
      wf.nodes.map((n) => [
        `${ROLES[n.role].icon} **${n.label}** (${code(n.id)} / ${n.role})`,
        code(n.model),
        providerName(n.provider),
        code(n.route),
        code(n.isolation),
        firstSentence(n.instructions) || L.roleText[n.role],
      ]),
    ),
    "",
  );
  const usedRoutes = [...new Set(wf.nodes.map((n) => n.route))];
  const usedIso = [...new Set(wf.nodes.map((n) => n.isolation))];
  out.push(`**${L.routeLegend}**`, "");
  for (const r of usedRoutes) out.push(`- ${L.routes[r]}`);
  for (const i of usedIso) out.push(`- ${L.isolations[i]}`);
  out.push("");

  // 3. Flow -----------------------------------------------------------------
  out.push(`## 3. ${L.flow}`, "");
  if (entry) out.push(L.identify(entry.id), "");
  steps.forEach((nodes, i) => {
    const tag = nodes.length > 1 ? L.parallelTag(nodes.length) : L.soloTag;
    out.push(`${i + 1}. **${L.step(i + 1)}** (${tag}) — ${nodes.map((n) => `${ROLES[n.role].icon} ${n.label} [${code(n.model)}]`).join(" ‖ ")}`);
  });
  out.push("");
  const handoffs = wf.edges.filter((e) => e.kind !== "fallback");
  if (handoffs.length > 0) {
    out.push(`**${L.handoffs}**`, "");
    for (const e of handoffs) {
      const lbl = e.label ? ` — ${e.label}` : "";
      out.push(`- ${byId.get(e.from).label} → ${byId.get(e.to).label} (${e.kind}${lbl})`);
    }
    out.push("");
  }
  for (const rule of L.parallelRules) out.push(`- ${rule}`);
  out.push("");

  // 4. No-redelegation guard ------------------------------------------------
  out.push(`## 4. ${L.guard}`, "");
  out.push(L.guardIntro, "");
  for (const rule of L.guardRules) out.push(`- ${rule}`);
  out.push("");
  const guarded = wf.nodes.filter((n) => n.noRedelegationGuard);
  out.push(`**${L.guardedNodes}**`, "");
  if (guarded.length === 0) out.push(L.noGuarded);
  else for (const n of guarded) out.push(`- ${ROLES[n.role].icon} **${n.label}** (${code(n.id)}, ${code(n.model)})`);
  out.push("");
  const unguarded = wf.nodes.filter((n) => n.route !== "parent" && n.role !== "orchestrator" && !n.noRedelegationGuard);
  if (unguarded.length > 0) out.push(L.unguardedWarn(unguarded.map((n) => n.label).join(", ")), "");

  // 5. Blind review ---------------------------------------------------------
  out.push(`## 5. ${L.review}`, "");
  if (reviewers.length === 0) {
    out.push(L.noReviewer, "");
  } else {
    const authorProvider = (analysis.findings.find((f) => f.id === "CROSS_VENDOR_REVIEW") || { params: {} }).params.authorProvider;
    out.push(`**${L.reviewerNodes}**`, "");
    for (const r of reviewers) {
      const cross = authorProvider ? r.provider !== authorProvider : null;
      out.push(`- ${L.reviewerLine(r.label, r.model, providerName(r.provider), r.blindReview, cross)}`);
    }
    out.push("");
  }
  L.reviewProtocol.forEach((step, i) => out.push(`${i + 1}. ${step}`));
  out.push("");

  // 6. Fallback ---------------------------------------------------------------
  out.push(`## 6. ${L.fallback}`, "");
  const fbEdges = getFallbackEdges(wf);
  if (fbEdges.length === 0) {
    out.push(L.noFallback, "");
  } else {
    out.push(L.fallbackIntro, "");
    out.push(
      table(
        L.fbCols,
        fbEdges.map((e) => {
          const a = byId.get(e.from);
          const b = byId.get(e.to);
          return [
            `${a.label} (${a.model})`,
            providerName(a.provider),
            `${b.label} (${b.model})`,
            providerName(b.provider),
            a.provider !== b.provider ? L.yes : L.no,
          ];
        }),
      ),
      "",
    );
    L.fbSteps.forEach((step, i) => out.push(`${i + 1}. ${step}`));
    out.push("");
  }

  // 7. Metrics ----------------------------------------------------------------
  out.push(`## 7. ${L.metrics}`, "");
  out.push(
    table(
      [lang === "en" ? "Metric" : "指標", lang === "en" ? "Value" : "値"],
      [
        [L.metricRows.score, `${analysis.score}/100 (${analysis.grade})`],
        [L.metricRows.speedup, `×${m.speedup.toFixed(2)}`],
        [L.metricRows.time, `${secs(m.sequentialSec)} → ${secs(m.parallelSec)}`],
        [L.metricRows.cost, money(m.estimatedCostUsd)],
        [L.metricRows.providers, `${m.providerCount} (${m.providersUsed.map(providerName).join(", ")})`],
        [L.metricRows.size, `${m.nodeCount} / ${m.edgeCount}`],
      ],
    ),
    "",
  );
  const open = analysis.findings.filter((f) => f.severity !== "pass");
  out.push(`**${L.issues}**`, "");
  if (open.length === 0) out.push(`- ${L.noIssues}`);
  else for (const f of open) out.push(`- ${f.severity === "error" ? "❌" : "⚠️"} ${code(f.id)} — ${L.findings[f.id]}`);
  out.push("");

  // 8. Briefs -----------------------------------------------------------------
  const briefed = wf.nodes.filter((n) => n.instructions);
  if (briefed.length > 0) {
    out.push(`## 8. ${L.briefs}`, "");
    for (const n of briefed) out.push(`### ${ROLES[n.role].icon} ${n.label} (${code(n.id)})`, "", quoteBlock(n.instructions), "");
  }

  out.push("---", "", `_${L.footer}_`, "");
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function compileClaudeMd(wf, lang = "ja") {
  return buildDoc(wf, lang, "claude");
}

export function compileGeminiMd(wf, lang = "ja") {
  return buildDoc(wf, lang, "gemini");
}

export function compileAgentsMd(wf, lang = "ja") {
  return buildDoc(wf, lang, "agents");
}

/** Paste-ready prompt for ChatGPT Projects / Custom Instructions / Custom GPTs. */
export function compileChatGptPrompt(wfIn, lang = "ja") {
  const L = pickLang(lang);
  const isEn = lang === "en";
  const ctx = buildContext(wfIn);
  const { wf, byId, steps, reviewers } = ctx;
  const out = [];

  const title = isEn ? `ChatGPT Project Instructions — ${wf.meta.name}` : `ChatGPT プロジェクト指示 — ${wf.meta.name}`;
  out.push(`# ${title}`, "", quoteBlock(L.intro.chatgpt), "");

  out.push(`## 1. ${L.goal}`, "");
  out.push(wf.meta.goal ? quoteBlock(wf.meta.goal) : L.noGoal, "");
  if (wf.meta.description) out.push(quoteBlock(wf.meta.description), "");

  out.push(`## 2. ${isEn ? "Multi-role operating steps" : "ステップ別の役割と進め方"}`, "");
  out.push(
    isEn
      ? "Follow these stages in order. Clearly label each stage header in your response and do not skip the final review gate."
      : "回答時は下のステップを順番に進め、各ステップの見出しを明示してください。最後のレビュー工程は省略しないでください。",
    "",
  );
  steps.forEach((nodes, i) => {
    const tag = nodes.length > 1 ? L.parallelTag(nodes.length) : L.soloTag;
    out.push(`### ${L.step(i + 1)} (${tag})`, "");
    for (const n of nodes) {
      const roleNote = firstSentence(n.instructions) || L.roleText[n.role];
      out.push(`- ${ROLES[n.role].icon} **${n.label}** (${code(n.model)} / ${providerName(n.provider)}): ${roleNote}`);
    }
    out.push("");
  });

  out.push(`## 3. ${L.review}`, "");
  if (reviewers.length === 0) {
    out.push(L.noReviewer, "");
  } else {
    out.push(
      isEn
        ? "Before giving the final answer, switch to a strict **blind reviewer** persona (or ask the user to paste the draft into a second vendor model) and check the output strictly against the spec:"
        : "最終回答を出す前に、作成者の思い込みを排した **独立レビュー役** に切り替えて（または別社AIへ出力だけを渡す案内を添えて）、次を厳しく点検してください：",
      "",
    );
    for (const r of reviewers) {
      out.push(`- **${r.label}** (${code(r.model)} / ${providerName(r.provider)})`);
    }
    out.push("");
    for (const rule of L.reviewProtocol) out.push(`- ${rule}`);
    out.push("");
  }

  const fbs = getFallbackEdges(wf);
  if (fbs.length > 0) {
    out.push(`## 4. ${L.fallback}`, "");
    for (const e of fbs) {
      const a = byId.get(e.from);
      const b = byId.get(e.to);
      out.push(
        isEn
          ? `- If **${a.label}** (${code(a.model)}) hits a usage limit (429), switch to **${b.label}** (${code(b.model)} / ${providerName(b.provider)}) with the exact same request.`
          : `- **${a.label}**（${code(a.model)}）が利用上限（429）に達したら、同じ依頼文のまま **${b.label}**（${code(b.model)} / ${providerName(b.provider)}）へ切り替える。`,
      );
    }
    out.push("");
  }

  const briefed = wf.nodes.filter((n) => n.instructions);
  if (briefed.length > 0) {
    out.push(`## ${fbs.length > 0 ? "5" : "4"}. ${L.briefs}`, "");
    for (const n of briefed) out.push(`### ${ROLES[n.role].icon} ${n.label}`, "", quoteBlock(n.instructions), "");
  }

  out.push("---", "", `_${L.footer}_`, "");
  return out.join("\n");
}

const mermaidText = (s) => String(s).replace(/"/g, "#quot;").replace(/[\r\n]+/g, " ").replace(/[<>]/g, "");

/** Valid Mermaid `flowchart LR` source. */
export function compileMermaid(wfIn) {
  const wf = normalizeWorkflow(wfIn);
  const ids = new Map(wf.nodes.map((n, i) => [n.id, `n${i + 1}`]));
  const lines = ["flowchart LR"];
  for (const n of wf.nodes) {
    const label = `${ROLES[n.role].icon} ${mermaidText(n.label)}<br/>${mermaidText(n.model)}`;
    lines.push(`  ${ids.get(n.id)}["${label}"]`);
  }
  wf.edges.forEach((e) => {
    const arrow = e.kind === "fallback" ? "-.->" : "-->";
    const label = e.label ? `|"${mermaidText(e.label)}"|` : "";
    lines.push(`  ${ids.get(e.from)} ${arrow}${label} ${ids.get(e.to)}`);
  });
  for (const role of Object.keys(ROLES)) {
    const color = ROLES[role].color;
    lines.push(`  classDef ${role} fill:#0f172a,stroke:${color},stroke-width:2px,color:#e2e8f0`);
  }
  for (const n of wf.nodes) lines.push(`  class ${ids.get(n.id)} ${n.role}`);
  wf.edges.forEach((e, i) => {
    const kind = EDGE_KINDS[e.kind];
    lines.push(`  linkStyle ${i} stroke:${kind.color},stroke-width:2px${kind.dashed ? ",stroke-dasharray:5 4" : ""}`);
  });
  return `${lines.join("\n")}\n`;
}

export function compileWorkflowJson(wf) {
  return serializeWorkflowJson(wf);
}

export function compileAll(wf, lang = "ja") {
  return {
    claudeMd: compileClaudeMd(wf, lang),
    geminiMd: compileGeminiMd(wf, lang),
    agentsMd: compileAgentsMd(wf, lang),
    chatgptMd: compileChatGptPrompt(wf, lang),
    mermaid: compileMermaid(wf),
    json: compileWorkflowJson(wf),
  };
}
