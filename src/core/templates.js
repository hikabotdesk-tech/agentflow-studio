// AgentFlow Studio — four ready-made, pre-laid-out workflow templates.
// Every template is a normalised workflow (see normalizeWorkflow) whose
// `meta.id` equals the template id. Use getTemplateById() to get a safe copy.

import { autoLayout, cloneWorkflow, normalizeWorkflow } from "./graph.js";

const node = (id, label, role, model, extra = {}) => ({ id, label, role, model, ...extra });
const edge = (id, from, to, kind, label = "") => ({ id, from, to, kind, label });

const RAW = [
  // ---------------------------------------------------------------------------
  {
    meta: {
      id: "cross-vendor-dev",
      name: "Cross-Vendor Dev Team",
      description:
        "Gemini orchestrates, Claude implements in an isolated worktree while Flash researches, GPT-5 blind-reviews the diff, and a release guard decides. Claude rate limits fail over to Gemini.",
      goal: "Ship a feature with an independent cross-vendor review and automatic 429 failover.",
      defaultLanguage: "ja",
    },
    nodes: [
      node("orchestrator", "Orchestrator", "orchestrator", "gemini-2.5-pro", {
        avgLatencySec: 4.5,
        instructions:
          "Split the request into an implementation task and a research task. Launch both in parallel, integrate their results, and hand only the diff to the blind reviewer.",
      }),
      node("implementer", "Implementer", "coder", "claude-sonnet-4-5", {
        route: "delegate_task",
        isolation: "worktree",
        avgLatencySec: 12.0,
        instructions: "Implement the assigned scope in your own worktree, run the tests, and return summary / changed files / open questions.",
      }),
      node("researcher", "Researcher", "researcher", "gemini-2.5-flash", {
        route: "subagent",
        isolation: "readonly",
        avgLatencySec: 9.5,
        instructions: "Read the codebase and docs read-only. Return the relevant APIs, constraints and prior art with file references.",
      }),
      node("reviewer", "Blind Reviewer", "reviewer", "gpt-5", {
        blindReview: true,
        avgLatencySec: 7.5,
        instructions: "Review the diff against the spec only. You get no author notes. Report blocker/major/minor/nit findings and a verdict.",
      }),
      node("release-guard", "Release Guard", "guard", "gemini-2.5-pro", {
        avgLatencySec: 3.0,
        instructions: "Check acceptance criteria, test results and the reviewer verdict, then decide go / no-go.",
      }),
      node("fallback-coder", "Fallback Coder", "fallback", "gemini-2.5-pro", {
        avgLatencySec: 11.0,
        instructions: "Takes over the implementer's exact request when Claude returns 429.",
      }),
    ],
    edges: [
      edge("e1", "orchestrator", "implementer", "parallel", "implement"),
      edge("e2", "orchestrator", "researcher", "parallel", "investigate"),
      edge("e3", "implementer", "reviewer", "review", "diff only"),
      edge("e4", "researcher", "reviewer", "delegate", "facts"),
      edge("e5", "reviewer", "release-guard", "delegate", "verdict"),
      edge("e6", "implementer", "fallback-coder", "fallback", "429"),
    ],
  },
  // ---------------------------------------------------------------------------
  {
    meta: {
      id: "pr-security-audit",
      name: "Parallel PR Audit Squad",
      description:
        "Three auditors from two vendors inspect a pull request in parallel — security, performance and tests — and GPT-5 synthesises a blind final verdict. Opus rate limits fail over to GPT-5.",
      goal: "Audit a pull request for security, performance and test gaps in parallel and produce one trustworthy verdict.",
      defaultLanguage: "ja",
    },
    nodes: [
      node("coordinator", "Coordinator", "orchestrator", "gemini-2.5-pro", {
        instructions: "Fan the PR out to the three auditors at once. Give each only the diff and its own checklist.",
      }),
      node("test-verifier", "Test Verifier", "coder", "claude-sonnet-4-5", {
        route: "delegate_task",
        isolation: "worktree",
        instructions: "Check out the PR in your own worktree, run the test suite and report failing or missing tests.",
      }),
      node("security-auditor", "Security Auditor", "researcher", "claude-opus-4-5", {
        route: "delegate_task",
        instructions: "Audit the diff for injection, authz, secrets and dependency risks. Cite file and line for every finding.",
      }),
      node("perf-profiler", "Perf Profiler", "researcher", "gemini-2.5-flash", {
        route: "subagent",
        instructions: "Find hot paths, N+1 patterns and accidental O(n²) in the diff. Suggest measurable fixes.",
      }),
      node("synthesizer", "Final Synthesizer", "reviewer", "gpt-5", {
        blindReview: true,
        instructions: "Merge the three reports into one deduplicated, severity-ranked verdict. Challenge claims that lack evidence.",
      }),
      node("fallback-auditor", "Fallback Auditor", "fallback", "gpt-5", {
        isolation: "readonly",
        instructions: "Takes over the security audit when Claude Opus returns 429.",
      }),
    ],
    edges: [
      edge("e1", "coordinator", "test-verifier", "parallel", "tests"),
      edge("e2", "coordinator", "security-auditor", "parallel", "security"),
      edge("e3", "coordinator", "perf-profiler", "parallel", "perf"),
      edge("e4", "test-verifier", "synthesizer", "review", "results"),
      edge("e5", "security-auditor", "synthesizer", "review", "findings"),
      edge("e6", "perf-profiler", "synthesizer", "review", "findings"),
      edge("e7", "security-auditor", "fallback-auditor", "fallback", "429"),
    ],
  },
  // ---------------------------------------------------------------------------
  {
    meta: {
      id: "solo-maker-ship",
      name: "Solo Maker Ship Pipeline",
      description:
        "A one-person product pipeline: plan, lock the spec, build core logic and UI/docs in parallel on different vendors, then a blind QA gate. Sonnet rate limits fail over to Gemini.",
      goal: "Take an idea from plan to a QA-checked, shippable change as a solo maker.",
      defaultLanguage: "ja",
    },
    nodes: [
      node("planner", "Planner", "orchestrator", "gemini-2.5-pro", {
        instructions: "Turn the idea into a scoped plan with acceptance criteria. Keep the scope small enough to ship today.",
      }),
      node("spec-guard", "Spec Guard", "guard", "gemini-2.5-flash", {
        route: "subagent",
        isolation: "readonly",
        instructions: "Reject vague or contradictory specs. Output a frozen spec the builders must not reinterpret.",
      }),
      node("core-coder", "Core Coder", "coder", "claude-sonnet-4-5", {
        route: "delegate_task",
        isolation: "worktree",
        instructions: "Implement the core logic and its tests exactly per the frozen spec.",
      }),
      node("ui-docs", "UI & Docs", "coder", "gpt-5", {
        route: "delegate_task",
        isolation: "worktree",
        instructions: "Build the UI and write the README / usage docs. Touch no core logic files.",
      }),
      node("blind-qa", "Blind QA", "reviewer", "gemini-2.5-pro", {
        blindReview: true,
        instructions: "Test the shipped behaviour against the spec only. Report blockers before polish.",
      }),
      node("fallback-coder", "Fallback Coder", "fallback", "gemini-2.5-pro", {
        instructions: "Takes over the core coding task when Claude Sonnet returns 429.",
      }),
    ],
    edges: [
      edge("e1", "planner", "spec-guard", "delegate", "draft spec"),
      edge("e2", "spec-guard", "core-coder", "parallel", "frozen spec"),
      edge("e3", "spec-guard", "ui-docs", "parallel", "frozen spec"),
      edge("e4", "core-coder", "blind-qa", "review", "build"),
      edge("e5", "ui-docs", "blind-qa", "review", "build"),
      edge("e6", "core-coder", "fallback-coder", "fallback", "429"),
    ],
  },
  // ---------------------------------------------------------------------------
  {
    meta: {
      id: "deep-research-brief",
      name: "Multi-Agent Research & Fact-Check",
      description:
        "A router fans a question out to a fast web scout and a deep analyst, GPT-5 fact-checks the claims blind, and Opus writes the executive brief. Sonnet rate limits fail over to o4-mini.",
      goal: "Produce a fact-checked executive brief on a research question.",
      defaultLanguage: "ja",
    },
    nodes: [
      node("query-router", "Query Router", "orchestrator", "gemini-2.5-pro", {
        instructions: "Split the question into a breadth task (sources) and a depth task (analysis). Launch both in parallel.",
      }),
      node("web-scout", "Web Scout", "researcher", "gemini-2.5-flash", {
        route: "subagent",
        instructions: "Collect primary sources fast. Return URL, date and a one-line claim for each.",
      }),
      node("deep-analyst", "Deep Analyst", "researcher", "claude-sonnet-4-5", {
        route: "delegate_task",
        instructions: "Analyse the sources in depth: compare, quantify, and flag uncertainty. Do not browse further.",
      }),
      node("fact-checker", "Blind Fact-Checker", "reviewer", "gpt-5", {
        blindReview: true,
        instructions: "Verify each claim against its cited source only. You get no analyst commentary. Mark claims as verified / disputed / unsupported.",
      }),
      node("exec-writer", "Executive Writer", "coder", "claude-opus-4-5", {
        route: "delegate_task",
        isolation: "worktree",
        instructions: "Write a one-page executive brief using only verified claims. State remaining uncertainty explicitly.",
      }),
      node("fallback-analyst", "Fallback Analyst", "fallback", "o4-mini", {
        isolation: "readonly",
        instructions: "Takes over the deep analysis when Claude Sonnet returns 429.",
      }),
    ],
    edges: [
      edge("e1", "query-router", "web-scout", "parallel", "breadth"),
      edge("e2", "query-router", "deep-analyst", "parallel", "depth"),
      edge("e3", "web-scout", "fact-checker", "review", "sources"),
      edge("e4", "deep-analyst", "fact-checker", "review", "claims"),
      edge("e5", "fact-checker", "exec-writer", "delegate", "verified"),
      edge("e6", "deep-analyst", "fallback-analyst", "fallback", "429"),
    ],
  },
];

/** Gallery metadata (localised titles/blurbs) for UIs. Same order as TEMPLATES. */
export const TEMPLATE_INFO = Object.freeze([
  {
    id: "cross-vendor-dev",
    icon: "🧑‍💻",
    title: { ja: "クロスベンダー開発チーム", en: "Cross-Vendor Dev Team" },
    description: {
      ja: "Gemini が指揮、Claude が worktree で実装、GPT-5 がブラインドレビュー。429 時は Gemini に自動切替。",
      en: "Gemini orchestrates, Claude implements in a worktree, GPT-5 blind-reviews. 429 fails over to Gemini.",
    },
  },
  {
    id: "pr-security-audit",
    icon: "🛡️",
    title: { ja: "並列PR監査スクワッド", en: "Parallel PR Audit Squad" },
    description: {
      ja: "セキュリティ・性能・テストを3人で並列監査し、GPT-5 が最終判定。Opus が落ちたら GPT-5 が代行。",
      en: "Security, performance and tests audited in parallel; GPT-5 gives the final verdict. GPT-5 backs up Opus.",
    },
  },
  {
    id: "solo-maker-ship",
    icon: "🚀",
    title: { ja: "ひとりメーカー出荷パイプライン", en: "Solo Maker Ship Pipeline" },
    description: {
      ja: "計画→仕様固定→コアとUI/文書を並列実装→ブラインドQA。Sonnet が落ちたら Gemini が代行。",
      en: "Plan, freeze spec, build core and UI/docs in parallel, then blind QA. Gemini backs up Sonnet.",
    },
  },
  {
    id: "deep-research-brief",
    icon: "🔬",
    title: { ja: "マルチエージェント調査＆ファクトチェック", en: "Multi-Agent Research & Fact-Check" },
    description: {
      ja: "広く集める Scout と深く分析する Analyst を並列、GPT-5 が事実確認、Opus が要約。Sonnet は o4-mini が代行。",
      en: "A scout and an analyst run in parallel, GPT-5 fact-checks, Opus writes the brief. o4-mini backs up Sonnet.",
    },
  },
]);

/** Ready-made workflows (normalised, auto-laid-out). Treat as read-only. */
export const TEMPLATES = Object.freeze(RAW.map((raw) => Object.freeze(autoLayout(normalizeWorkflow(raw)))));

/** A fresh deep copy of a template; unknown ids fall back to the first template. */
export function getTemplateById(id) {
  const found = TEMPLATES.find((t) => t.meta.id === id) || TEMPLATES[0];
  return normalizeWorkflow(cloneWorkflow(found));
}
