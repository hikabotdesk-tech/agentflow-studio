# AgentFlow Studio

[![CI](https://github.com/hikabotdesk-tech/agentflow-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/hikabotdesk-tech/agentflow-studio/actions/workflows/ci.yml)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Live Demo](https://img.shields.io/badge/demo-GitHub%20Pages-38bdf8)](https://hikabotdesk-tech.github.io/agentflow-studio/)

**Design multi-agent AI workflows visually, stress-test rate-limit fallbacks in real time, and compile ready-to-use `CLAUDE.md` / `GEMINI.md` / `AGENTS.md` — 100% in your browser.**

### ▶ Live Demo: https://hikabotdesk-tech.github.io/agentflow-studio/

![AgentFlow Studio — Visual Multi-Agent Workflow Designer & Rules Compiler](og-image.png)

- **Visual Node Studio** — drag agents freely, connect `delegate` / `parallel` / `review` / `fallback` wires, auto-layout DAGs, undo/redo, zoom & fit
- **Live Execution & 429 Rate-Limit Simulator** — watch parallel token packets race across agents, flip **Claude 429 / Gemini 429 / OpenAI 429** chaos switches, and see work automatically reroute down dashed fallback wires
- **6-Format Rules Compiler** — live-compiles your graph into copy-pasteable **`CLAUDE.md`**, **`GEMINI.md`**, **`AGENTS.md` (OpenAI Codex)**, **`ChatGPT` (Projects / Custom Instructions)**, **`Mermaid`**, and round-trippable **`workflow.json`** (JA / EN output)
- **Architecture Linter & Cost/Speedup Estimator** — detects execution cycles, missing no-redelegation guards, single-provider lock-in, missing cross-vendor blind reviews, and computes parallel speedup & per-run cost
- **Share Kit** — one-click **1600×900 X Share Card PNG**, **6-second Demo Video (MP4 / WebM)**, and URL-hash link sharing (`#wf=...`)
- **Private & Zero-Dependency** — pure ES modules + HTML5 Canvas, zero `npm install`, zero build step, zero server uploads, strict CSP
- **Bilingual UI** — 日本語 / English, auto-detected, one-tap switch

---

## How it works

```
Visual Agent Graph ──► DAG Topology & Cycle Check ──► Architecture Linter (Score S–D)
                   ├──► Discrete-Event Simulator (Parallel + 429 Fallback)
                   └──► Rules Compiler ──► CLAUDE.md / GEMINI.md / AGENTS.md / Mermaid / workflow.json
```

### Architecture Linter Rules

| Check | What it catches | Why it matters |
|---|---|---|
| `NO_CYCLE` | Cycles across execution edges (`delegate` / `parallel` / `review`) | Prevents infinite agent delegation loops (dashed `fallback` edges are excluded cleanly) |
| `LEAF_NO_REDELEGATE` | Child agents missing a no-redelegation guard | Stops subagents from spawning recursive subagents and burning quota |
| `CROSS_VENDOR_REVIEW` | Final reviewer sharing the same provider as the primary coder | Using a second vendor (e.g., Gemini + Claude or Claude + OpenAI) catches blind spots |
| `BLIND_REVIEW_PROMPT` | Reviewer nodes without blind-review instruction | Prevents author assumptions from biasing the final review |
| `RATE_LIMIT_RESILIENCE` | Missing cross-provider `fallback` wire | Ensures a 429 quota hit reroutes automatically instead of stalling |
| `PROVIDER_CONCENTRATION` | 100% of nodes on one provider | Spreads quota across subscriptions and reduces single-vendor outage risk |
| `SINGLE_ENTRY` / `ORPHAN_NODES` | Missing entry orchestrator or disconnected agents | Keeps handoff ownership unambiguous |

---

## 日本語ガイド

**複数のAIエージェント（Gemini・Claude・OpenAI・ローカルAIなど）の役割分担・並列実行・別社クロスレビューを画面上で図として組み立て、`CLAUDE.md` / `GEMINI.md` / `AGENTS.md` を即座に生成できるブラウザ完結ツールです。**

### 使い方

1. **テンプレートを選ぶ** — 「クロスベンダー開発チーム」「並列PR監査」「個人開発シップ」「リサーチ＆ファクトチェック」の4種を内蔵。開いた瞬間からすぐ触れます。
2. **ノードを繋いで編集する** — ドラッグで移動、右端の丸（●）から別ノードへドラッグして配線。線をダブルクリックすると種類（委任・並列・レビュー・上限時フォールバック）を切り替えられます。カスタムモデルIDの自由入力と自動保存にも対応。
3. **実行シミュレーターで動きを見る** — `▶ 実行シミュレート` を押すと、並列処理で光粒子が走る様子を確認できます。**`⚡ Claude 429`** などをONにすると、使用量上限に当たった瞬間に破線のフォールバック経路へ自動回避する動きを再現します。
4. **診断スコアを確認する** — 循環ループ・再委任ガード漏れ・単一AI依存・別社レビュー漏れを自動検出し、S〜Dランクと並列化による短縮倍率を表示します。
5. **設定ファイルや画像を書き出す** — 右パネルの `CLAUDE.md` / `GEMINI.md` / `AGENTS.md (Codex)` / `ChatGPT`（プロジェクト・カスタム指示用）/ `Mermaid` / `JSON` をワンクリックでコピー・保存。X投稿用の **1600×900 構成カードPNG** と **6秒デモ動画** も作れます。

すべての処理はブラウザ内で完結し、入力データや設計図は一切サーバーへ送信しません。

---

## Run locally / ローカル実行

No install and no build step — serve with any static HTTP server (ES modules require `http://`, not `file://`):

```bash
git clone https://github.com/hikabotdesk-tech/agentflow-studio.git
cd agentflow-studio
python -m http.server 8000        # or: npx serve .
# open http://localhost:8000/
```

### Tests

```bash
node --test tests/*.test.mjs      # Node 22+ (CI runs Node 22 and 24)
```

- `tests/core.test.mjs` — model catalog, workflow normalization & size caps, URL hash / JSON round-trips, cycle detection, topological auto-layout, architecture linter rules, discrete-event parallel + 429 fallback simulator, 5-format compiler (JA & EN)
- `tests/ui.test.mjs` — i18n JA↔EN key parity, HTML ↔ JS element wiring, strict CSP, OGP tags, zero-CDN / zero-`innerHTML` / zero-network security policy, repo files

---

## Project structure

```
agentflow-studio/
├── index.html              # single page, OGP / Twitter card, strict CSP
├── favicon.svg
├── og-image.png            # 1600×900 share card (rendered by the app)
├── src/
│   ├── core/               # pure, DOM-free engine (runs in Node and browsers)
│   │   ├── models.js       # provider, role, edge-kind & model cost/latency catalog
│   │   ├── graph.js        # schema normalization, JSON/hash codec, cycle check, auto-layout
│   │   ├── analyzer.js     # architecture linter (8 checks, score/grade, speedup, cost)
│   │   ├── simulator.js    # discrete-event parallel & 429 rate-limit fallback simulator
│   │   ├── compiler.js     # CLAUDE.md, GEMINI.md, AGENTS.md, Mermaid, workflow.json compiler
│   │   ├── templates.js    # 4 battle-tested multi-agent workflow templates
│   │   └── index.js
│   └── ui/
│       ├── app.js          # studio state, undo/redo, inspector, simulator & compiler UI
│       ├── canvas.js       # high-DPI interactive HTML5 Canvas node/wire/packet renderer
│       ├── export_card.js  # 1600×900 X Share Card PNG + 6-second WebM demo recorder
│       ├── i18n.js         # ja / en dictionary
│       └── style.css       # dark developer studio theme
├── tests/
│   ├── core.test.mjs
│   └── ui.test.mjs
└── .github/workflows/ci.yml
```

## Privacy & security

- All processing is local: no `fetch`, no uploads, no third-party scripts, fonts, or CDNs (enforced by automated tests).
- Strict Content-Security-Policy (`script-src 'self'`), zero `innerHTML` usage (dynamic DOM built via `createElement` and `textContent` only).
- Imported JSON files and URL hashes are strictly size-capped and schema-validated before loading.

## License

[MIT](LICENSE) © 2026 hikabotdesk-tech
