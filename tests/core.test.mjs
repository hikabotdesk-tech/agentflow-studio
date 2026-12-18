import { test, describe } from "node:test";
import assert from "node:assert/strict";

import * as core from "../src/core/index.js";
import {
  EDGE_KINDS, ISOLATIONS, MODELS, PROVIDERS, ROLES, ROUTES, getModelById, getProviderById,
  MAX_EDGES, MAX_HASH_BYTES, MAX_IMPORT_BYTES, MAX_NODES, SCHEMA_VERSION,
  autoLayout, cloneWorkflow, createEdge, createNode, decodeWorkflowHash, encodeWorkflowHash,
  findCycles, normalizeWorkflow, parseWorkflowJson, serializeWorkflowJson, topologicalSort,
  analyzeWorkflow, gradeForScore,
  simulateWorkflow, getSimulationFrame,
  compileAll, compileAgentsMd, compileClaudeMd, compileGeminiMd, compileMermaid, compileWorkflowJson,
  TEMPLATES, getTemplateById,
} from "../src/core/index.js";

// ---- helpers ---------------------------------------------------------------
const n = (id, role, model, extra = {}) => ({ id, label: id, role, model, ...extra });
const e = (id, from, to, kind = "delegate") => ({ id, from, to, kind, label: "" });
const wf = (nodes, edges = []) => normalizeWorkflow({ meta: { name: "T" }, nodes, edges });
const finding = (a, id) => a.findings.find((f) => f.id === id);
const W = 210;
const H = 92;
function overlaps(nodes) {
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const a = nodes[i];
      const b = nodes[j];
      if (Math.abs(a.x - b.x) < W && Math.abs(a.y - b.y) < H) return [a.id, b.id];
    }
  }
  return null;
}
const ALL_IDS = ["cross-vendor-dev", "pr-security-audit", "solo-maker-ship", "deep-research-brief"];
const JP = /[぀-ヿ一-鿿]/;

// ---------------------------------------------------------------------------
describe("models", () => {
  test("providers, roles, edge kinds, routes, isolations match the contract", () => {
    assert.deepEqual(Object.keys(PROVIDERS), ["google", "anthropic", "openai", "local"]);
    assert.equal(PROVIDERS.anthropic.shortName, "Claude");
    assert.equal(PROVIDERS.google.badgeBg, "rgba(56,189,248,0.16)");
    assert.deepEqual(Object.keys(ROLES), ["orchestrator", "coder", "researcher", "reviewer", "guard", "fallback"]);
    assert.equal(ROLES.reviewer.defaultBlindReview, true);
    assert.equal(ROLES.orchestrator.defaultNoRedelegationGuard, false);
    assert.equal(ROLES.coder.defaultIsolation, "worktree");
    assert.equal(EDGE_KINDS.fallback.dashed, true);
    assert.equal(EDGE_KINDS.delegate.dashed, false);
    assert.deepEqual([...ROUTES], ["parent", "delegate_task", "subagent", "swarm"]);
    assert.deepEqual([...ISOLATIONS], ["shared", "worktree", "readonly"]);
  });

  test("getModelById / getProviderById", () => {
    assert.equal(MODELS.length, 8);
    assert.equal(getModelById("claude-opus-4-5").provider, "anthropic");
    assert.equal(getModelById("o4-mini").costPer1kUsd, 0.002);
    assert.equal(getModelById("nope"), null);
    assert.equal(getModelById(42), null);
    assert.equal(getProviderById("openai").name, "OpenAI");
    assert.equal(getProviderById("constructor"), null);
    assert.equal(getProviderById(undefined), null);
  });

  test("every model references a known provider", () => {
    for (const m of MODELS) assert.ok(getProviderById(m.provider), m.id);
  });
});

// ---------------------------------------------------------------------------
describe("normalizeWorkflow", () => {
  test("rejects non-objects, missing nodes and exceeded caps", () => {
    for (const bad of [null, undefined, 5, "x", [], true]) assert.throws(() => normalizeWorkflow(bad), /object/i);
    assert.throws(() => normalizeWorkflow({}), /nodes/);
    assert.throws(() => normalizeWorkflow({ nodes: "x" }), /nodes/);
    assert.throws(() => normalizeWorkflow({ nodes: [], edges: "x" }), /edges/);
    const tooMany = Array.from({ length: MAX_NODES + 1 }, (_, i) => n(`n${i}`, "coder", "gpt-5"));
    assert.throws(() => normalizeWorkflow({ nodes: tooMany }), new RegExp(String(MAX_NODES)));
    const manyEdges = Array.from({ length: MAX_EDGES + 1 }, (_, i) => e(`e${i}`, "a", "b"));
    assert.throws(() => normalizeWorkflow({ nodes: [], edges: manyEdges }), new RegExp(String(MAX_EDGES)));
  });

  test("fills defaults and does not alias or mutate the input", () => {
    const raw = { nodes: [{ id: "a", role: "reviewer", model: "gpt-5" }] };
    const frozen = JSON.stringify(raw);
    const out = normalizeWorkflow(raw);
    assert.equal(JSON.stringify(raw), frozen);
    assert.equal(out.schemaVersion, SCHEMA_VERSION);
    assert.equal(out.meta.name, "Untitled Workflow");
    assert.equal(out.meta.defaultLanguage, "ja");
    const a = out.nodes[0];
    assert.equal(a.provider, "openai");
    assert.equal(a.blindReview, true);
    assert.equal(a.route, "delegate_task");
    assert.equal(a.isolation, "readonly");
    assert.equal(a.avgLatencySec, 8);
    assert.equal(a.estTokensK, 18);
    assert.deepEqual(out.edges, []);
  });

  test("sanitises invalid fields and syncs provider from the model", () => {
    const out = normalizeWorkflow({
      meta: { name: "x".repeat(500), defaultLanguage: "fr", id: "!!" },
      nodes: [
        { id: "a b", role: "wizard", provider: "mars", model: "claude-haiku-4-5", route: "teleport", isolation: "??",
          x: "12.4", y: 1e12, avgLatencySec: -5, estTokensK: "abc", label: "Bad\u0000\nLabel", noRedelegationGuard: "yes" },
      ],
    });
    const a = out.nodes[0];
    assert.equal(out.meta.name.length, 80);
    assert.equal(out.meta.defaultLanguage, "ja");
    assert.equal(a.id, "a-b");
    assert.equal(a.role, "coder");
    assert.equal(a.provider, "anthropic");
    assert.equal(a.route, "delegate_task");
    assert.equal(a.isolation, "worktree");
    assert.equal(a.x, 12);
    assert.equal(a.y, 100000);
    assert.equal(a.avgLatencySec, 0.1);
    assert.equal(a.estTokensK, 10);
    assert.equal(a.label, "Bad Label");
    assert.equal(a.noRedelegationGuard, true); // role default, string ignored
  });

  test("an explicit valid provider is kept; unknown model falls back to local", () => {
    const out = normalizeWorkflow({ nodes: [{ id: "a", model: "my-model", provider: "openai" }, { id: "b", model: "my-model" }] });
    assert.equal(out.nodes[0].provider, "openai");
    assert.equal(out.nodes[1].provider, "local");
  });

  test("dedupes node ids, drops self-loops, dangling and duplicate edges", () => {
    const out = normalizeWorkflow({
      nodes: [n("a", "orchestrator", "gpt-5"), n("a", "coder", "gpt-5"), n("b", "coder", "gpt-5")],
      edges: [
        e("e1", "a", "b"), e("e1", "a", "b", "parallel"), e("x", "a", "a"), e("y", "a", "zzz"),
        e("z", "a", "b"), "garbage", null, e("w", "b", "a", "bogus"),
      ],
    });
    assert.equal(out.nodes.length, 2);
    assert.equal(out.edges.length, 3);
    assert.equal(new Set(out.edges.map((x) => x.id)).size, 3);
    assert.equal(out.edges.find((x) => x.from === "b").kind, "delegate");
  });

  test("never turns __proto__ into a node id", () => {
    const out = normalizeWorkflow({ nodes: [{ id: "__proto__" }] });
    assert.notEqual(out.nodes[0].id, "__proto__");
    assert.match(out.nodes[0].id, /^[A-Za-z0-9]/);
  });

  test("all templates normalise to themselves (idempotent)", () => {
    for (const t of TEMPLATES) assert.deepEqual(normalizeWorkflow(t), JSON.parse(JSON.stringify(t)));
  });
});

// ---------------------------------------------------------------------------
describe("serialisation", () => {
  test("JSON round-trip", () => {
    for (const t of TEMPLATES) {
      const text = serializeWorkflowJson(t);
      assert.deepEqual(parseWorkflowJson(text), normalizeWorkflow(t));
    }
  });

  test("parseWorkflowJson rejects non-strings, bad JSON and oversize payloads (bytes, not chars)", () => {
    assert.throws(() => parseWorkflowJson(123), /string/);
    assert.throws(() => parseWorkflowJson("{nope"), /Invalid JSON/);
    assert.throws(() => parseWorkflowJson("[]"), /object/);
    const big = JSON.stringify({ nodes: [], pad: "x".repeat(MAX_IMPORT_BYTES) });
    assert.throws(() => parseWorkflowJson(big), /larger/);
    const wide = JSON.stringify({ nodes: [], pad: "日".repeat(200000) }); // 200k chars but ~600k bytes
    assert.ok(wide.length < MAX_IMPORT_BYTES);
    assert.throws(() => parseWorkflowJson(wide), /larger/);
  });

  test("hash round-trip incl. Japanese unicode, url-safe alphabet", () => {
    const t = getTemplateById("cross-vendor-dev");
    t.meta.name = "日本語ワークフロー 🚀 Ünïcode";
    t.meta.goal = "「ブラインドレビュー」を通す。";
    t.nodes[0].label = "指揮者 🧭";
    const hash = encodeWorkflowHash(t);
    assert.match(hash, /^[A-Za-z0-9_-]+$/);
    assert.ok(hash.length < MAX_HASH_BYTES);
    const back = decodeWorkflowHash(hash);
    assert.deepEqual(back, normalizeWorkflow(t));
    assert.equal(back.meta.name, "日本語ワークフロー 🚀 Ünïcode");
    assert.deepEqual(decodeWorkflowHash(`#${hash}`), back);
  });

  test("decodeWorkflowHash returns null for invalid input", () => {
    const valid = encodeWorkflowHash(TEMPLATES[0]);
    for (const bad of [undefined, null, 5, "", "#", "***", "a b", "!!!!", valid.slice(0, 40), "A".repeat(MAX_HASH_BYTES + 1)]) {
      assert.equal(decodeWorkflowHash(bad), null, String(bad).slice(0, 20));
    }
    // valid base64url of non-JSON
    assert.equal(decodeWorkflowHash(btoa("hello world").replace(/=+$/, "")), null);
    // invalid UTF-8 must not be silently accepted
    assert.equal(decodeWorkflowHash(btoa(String.fromCharCode(0xff, 0xfe, 0xfd)).replace(/=+$/, "")), null);
  });

  test("cloneWorkflow is deep", () => {
    const a = TEMPLATES[0];
    const b = cloneWorkflow(a);
    assert.deepEqual(a, b);
    b.nodes[0].label = "changed";
    assert.notEqual(a.nodes[0].label, "changed");
  });
});

// ---------------------------------------------------------------------------
describe("cycles, topological order, layout", () => {
  const cyc = wf([n("a", "orchestrator", "gpt-5"), n("b", "coder", "gpt-5"), n("c", "coder", "gpt-5")],
    [e("1", "a", "b"), e("2", "b", "c"), e("3", "c", "b")]);

  test("findCycles catches an execution cycle", () => {
    const r = findCycles(cyc);
    assert.equal(r.hasCycle, true);
    assert.equal(r.cycles.length, 1);
    assert.deepEqual([...r.cycles[0]].sort(), ["b", "c"]);
  });

  test("a fallback edge pointing back is NOT a cycle", () => {
    const g = wf([n("a", "orchestrator", "gpt-5"), n("b", "coder", "gpt-5")], [e("1", "a", "b"), e("2", "b", "a", "fallback")]);
    assert.deepEqual(findCycles(g), { hasCycle: false, cycles: [] });
    for (const t of TEMPLATES) assert.equal(findCycles(t).hasCycle, false);
  });

  test("topologicalSort: levels, order, fallback node shares its source level", () => {
    const t = getTemplateById("cross-vendor-dev");
    const r = topologicalSort(t);
    assert.equal(r.hasCycle, false);
    assert.equal(r.order.length, t.nodes.length);
    assert.equal(r.levels.size, t.nodes.length);
    assert.equal(r.levels.get("orchestrator"), 0);
    assert.equal(r.levels.get("implementer"), 1);
    assert.equal(r.levels.get("researcher"), 1);
    assert.equal(r.levels.get("reviewer"), 2);
    assert.equal(r.levels.get("release-guard"), 3);
    assert.equal(r.levels.get("fallback-coder"), r.levels.get("implementer"));
    assert.ok(r.order.indexOf("orchestrator") < r.order.indexOf("reviewer"));
  });

  test("topologicalSort still assigns every node a level on cyclic graphs", () => {
    const r = topologicalSort(cyc);
    assert.equal(r.hasCycle, true);
    assert.equal(r.levels.size, 3);
    assert.equal(r.order.length, 3);
    for (const v of r.levels.values()) assert.ok(Number.isFinite(v));
  });

  test("a fallback edge that closes a loop does not break layering", () => {
    const g = wf([n("a", "orchestrator", "gpt-5"), n("b", "coder", "gpt-5"), n("c", "fallback", "gemini-2.5-pro")],
      [e("1", "a", "b"), e("2", "b", "c", "fallback"), e("3", "c", "a", "fallback")]);
    const r = topologicalSort(g);
    assert.equal(r.levels.size, 3);
    assert.equal(r.hasCycle, false);
    assert.equal(overlaps(autoLayout(g).nodes), null);
  });

  test("autoLayout: finite, non-overlapping, left→right, input untouched", () => {
    for (const t of [...TEMPLATES, cyc]) {
      const before = JSON.stringify(t);
      const out = autoLayout(t);
      assert.equal(JSON.stringify(t), before);
      assert.notEqual(out, t);
      for (const nd of out.nodes) assert.ok(Number.isFinite(nd.x) && Number.isFinite(nd.y));
      assert.equal(overlaps(out.nodes), null);
    }
    const out = autoLayout(getTemplateById("deep-research-brief"));
    const x = (id) => out.nodes.find((q) => q.id === id).x;
    assert.ok(x("query-router") < x("web-scout"));
    assert.ok(x("web-scout") < x("fact-checker"));
    assert.ok(x("fact-checker") < x("exec-writer"));
  });

  test("autoLayout places a fallback node directly below the node it backs up", () => {
    for (const t of TEMPLATES) {
      const out = autoLayout(t);
      for (const ed of out.edges.filter((q) => q.kind === "fallback")) {
        const src = out.nodes.find((q) => q.id === ed.from);
        const dst = out.nodes.find((q) => q.id === ed.to);
        assert.equal(dst.x, src.x);
        assert.equal(dst.y, src.y + 92 + 46);
      }
    }
  });

  test("autoLayout handles empty, disconnected and 50-node graphs", () => {
    assert.deepEqual(autoLayout(wf([])).nodes, []);
    const lone = autoLayout(wf([n("a", "coder", "gpt-5"), n("b", "coder", "gpt-5"), n("c", "coder", "gpt-5")]));
    assert.equal(overlaps(lone.nodes), null);
    const nodes = [];
    const edges = [];
    for (let i = 0; i < MAX_NODES; i += 1) {
      nodes.push(createNode(i === 0 ? "orchestrator" : "coder", nodes));
      if (i > 0) edges.push(e(`e${i}`, nodes[Math.floor((i - 1) / 2)].id, nodes[i].id, "parallel"));
    }
    const big = autoLayout(wf(nodes, edges));
    assert.equal(big.nodes.length, MAX_NODES);
    assert.equal(overlaps(big.nodes), null);
  });

  test("autoLayout honours custom spacing options", () => {
    const out = autoLayout(getTemplateById("solo-maker-ship"), { nodeWidth: 300, colGap: 100, originX: 0, originY: 0 });
    const xs = [...new Set(out.nodes.map((q) => q.x))].sort((a, b) => a - b);
    assert.equal(xs[0], 0);
    assert.equal(xs[1], 400);
  });

  test("createNode / createEdge", () => {
    const first = createNode("coder", []);
    const second = createNode("coder", [first]);
    assert.notEqual(first.id, second.id);
    assert.equal(first.role, "coder");
    assert.equal(first.isolation, "worktree");
    assert.equal(first.noRedelegationGuard, true);
    assert.equal(createNode("reviewer", []).blindReview, true);
    assert.equal(createNode("orchestrator", []).route, "parent");
    assert.equal(createNode("coder", [], { x: 5.4, y: 7 }).x, 5);
    assert.equal(createNode("bogus", []).role, "coder");
    assert.equal(normalizeWorkflow({ nodes: [first, second] }).nodes.length, 2);

    const e1 = createEdge("a", "b", "delegate", []);
    assert.equal(e1.kind, "delegate");
    assert.equal(createEdge("a", "a", "delegate", []), null);
    assert.equal(createEdge("a", "b", "delegate", [e1]), null);
    const e2 = createEdge("a", "b", "fallback", [e1], "429");
    assert.ok(e2 && e2.id !== e1.id && e2.label === "429");
  });
});

// ---------------------------------------------------------------------------
describe("analyzer", () => {
  test("every template: no errors, S/A grade, speedup >= 1", () => {
    for (const t of TEMPLATES) {
      const a = analyzeWorkflow(t);
      assert.equal(a.findings.length, 8);
      assert.equal(a.findings.filter((f) => f.severity === "error").length, 0, t.meta.id);
      assert.ok(["S", "A"].includes(a.grade), `${t.meta.id} ${a.grade}`);
      assert.ok(a.metrics.speedup >= 1);
      assert.ok(a.metrics.parallelSec <= a.metrics.sequentialSec);
      assert.equal(a.metrics.hasCrossVendorReview, true);
      assert.equal(a.metrics.fallbackCount, 1);
    }
  });

  test("template 1 scores >= 95 (grade S)", () => {
    const a = analyzeWorkflow(getTemplateById("cross-vendor-dev"));
    assert.ok(a.score >= 95, String(a.score));
    assert.equal(a.grade, "S");
    assert.ok(a.metrics.speedup > 1);
    assert.deepEqual([...a.metrics.providersUsed].sort(), ["anthropic", "google", "openai"]);
  });

  test("grade thresholds", () => {
    assert.deepEqual([100, 92, 91, 80, 79, 65, 64, 50, 49, 0].map(gradeForScore), ["S", "S", "A", "A", "B", "B", "C", "C", "D", "D"]);
  });

  test("NO_CYCLE → error, big deduction, graceful metrics", () => {
    const g = wf([n("a", "orchestrator", "gemini-2.5-pro"), n("b", "coder", "claude-sonnet-4-5"), n("c", "coder", "gpt-5")],
      [e("1", "a", "b"), e("2", "b", "c"), e("3", "c", "b")]);
    const a = analyzeWorkflow(g);
    assert.equal(finding(a, "NO_CYCLE").severity, "error");
    assert.deepEqual([...finding(a, "NO_CYCLE").nodeIds].sort(), ["b", "c"]);
    assert.ok(a.score <= 65);
    assert.equal(a.metrics.parallelSec, a.metrics.sequentialSec);
    assert.equal(a.metrics.speedup, 1);
  });

  test("LEAF_NO_REDELEGATE warns for unguarded children only", () => {
    const g = wf([n("o", "orchestrator", "gemini-2.5-pro"), n("c", "coder", "claude-sonnet-4-5", { noRedelegationGuard: false }),
      n("r", "researcher", "gemini-2.5-flash")], [e("1", "o", "c"), e("2", "o", "r")]);
    const f = finding(analyzeWorkflow(g), "LEAF_NO_REDELEGATE");
    assert.equal(f.severity, "warn");
    assert.deepEqual(f.nodeIds, ["c"]);
    // parent-route children and orchestrators are exempt
    const ok = wf([n("o", "orchestrator", "gpt-5"), n("g", "guard", "gemini-2.5-pro", { route: "parent", noRedelegationGuard: false })], [e("1", "o", "g")]);
    assert.equal(finding(analyzeWorkflow(ok), "LEAF_NO_REDELEGATE").severity, "pass");
  });

  test("CROSS_VENDOR_REVIEW: same provider and missing reviewer both warn; different provider passes", () => {
    const base = [n("o", "orchestrator", "gemini-2.5-pro"), n("c", "coder", "claude-sonnet-4-5")];
    const same = analyzeWorkflow(wf([...base, n("r", "reviewer", "claude-opus-4-5")], [e("1", "o", "c"), e("2", "c", "r", "review")]));
    assert.equal(finding(same, "CROSS_VENDOR_REVIEW").severity, "warn");
    assert.equal(same.metrics.hasCrossVendorReview, false);
    const none = analyzeWorkflow(wf(base, [e("1", "o", "c")]));
    assert.equal(finding(none, "CROSS_VENDOR_REVIEW").severity, "warn");
    assert.equal(finding(none, "CROSS_VENDOR_REVIEW").params.reason, "NO_REVIEWER");
    const cross = analyzeWorkflow(wf([...base, n("r", "reviewer", "gpt-5")], [e("1", "o", "c"), e("2", "c", "r", "review")]));
    assert.equal(finding(cross, "CROSS_VENDOR_REVIEW").severity, "pass");
    assert.equal(cross.metrics.hasCrossVendorReview, true);
  });

  test("a review-edge target counts as a reviewer even with a non-reviewer role", () => {
    const g = wf([n("o", "orchestrator", "gemini-2.5-pro"), n("c", "coder", "claude-sonnet-4-5"), n("x", "guard", "gpt-5", { blindReview: false })],
      [e("1", "o", "c"), e("2", "c", "x", "review")]);
    const a = analyzeWorkflow(g);
    assert.equal(finding(a, "CROSS_VENDOR_REVIEW").severity, "pass");
    assert.equal(finding(a, "BLIND_REVIEW_PROMPT").severity, "warn");
    assert.deepEqual(finding(a, "BLIND_REVIEW_PROMPT").nodeIds, ["x"]);
  });

  test("BLIND_REVIEW_PROMPT warns when a reviewer is not blind", () => {
    const g = wf([n("o", "orchestrator", "gemini-2.5-pro"), n("c", "coder", "claude-sonnet-4-5"), n("r", "reviewer", "gpt-5", { blindReview: false })],
      [e("1", "o", "c"), e("2", "c", "r", "review")]);
    assert.equal(finding(analyzeWorkflow(g), "BLIND_REVIEW_PROMPT").severity, "warn");
  });

  test("RATE_LIMIT_RESILIENCE: none and same-provider warn, cross-provider passes", () => {
    const nodes = [n("o", "orchestrator", "gemini-2.5-pro"), n("c", "coder", "claude-sonnet-4-5"), n("f", "fallback", "claude-haiku-4-5"), n("g", "fallback", "gpt-5")];
    const none = analyzeWorkflow(wf(nodes.slice(0, 2), [e("1", "o", "c")]));
    assert.equal(finding(none, "RATE_LIMIT_RESILIENCE").severity, "warn");
    assert.equal(finding(none, "RATE_LIMIT_RESILIENCE").params.reason, "NO_FALLBACK");
    const same = analyzeWorkflow(wf(nodes.slice(0, 3), [e("1", "o", "c"), e("2", "c", "f", "fallback")]));
    assert.equal(finding(same, "RATE_LIMIT_RESILIENCE").severity, "warn");
    assert.equal(finding(same, "RATE_LIMIT_RESILIENCE").params.reason, "SAME_PROVIDER");
    const cross = analyzeWorkflow(wf([nodes[0], nodes[1], nodes[3]], [e("1", "o", "c"), e("2", "c", "g", "fallback")]));
    assert.equal(finding(cross, "RATE_LIMIT_RESILIENCE").severity, "pass");
  });

  test("PROVIDER_CONCENTRATION warns for a single provider (and not for one node)", () => {
    const g = wf([n("o", "orchestrator", "gpt-5"), n("c", "coder", "o4-mini")], [e("1", "o", "c")]);
    assert.equal(finding(analyzeWorkflow(g), "PROVIDER_CONCENTRATION").severity, "warn");
    assert.equal(finding(analyzeWorkflow(wf([n("o", "orchestrator", "gpt-5")])), "PROVIDER_CONCENTRATION").severity, "pass");
  });

  test("ORPHAN_NODES and SINGLE_ENTRY", () => {
    const g = wf([n("o", "orchestrator", "gemini-2.5-pro"), n("c", "coder", "claude-sonnet-4-5"), n("lonely", "researcher", "gpt-5")], [e("1", "o", "c")]);
    const a = analyzeWorkflow(g);
    assert.equal(finding(a, "ORPHAN_NODES").severity, "warn");
    assert.deepEqual(finding(a, "ORPHAN_NODES").nodeIds, ["lonely"]);
    const three = wf([n("a", "orchestrator", "gpt-5"), n("b", "orchestrator", "gpt-5"), n("c", "orchestrator", "gpt-5"), n("d", "coder", "gpt-5")],
      [e("1", "a", "d"), e("2", "b", "d"), e("3", "c", "d")]);
    assert.equal(finding(analyzeWorkflow(three), "SINGLE_ENTRY").severity, "warn");
    assert.equal(finding(analyzeWorkflow(three), "SINGLE_ENTRY").params.rootCount, 3);
    assert.equal(finding(analyzeWorkflow(TEMPLATES[0]), "SINGLE_ENTRY").severity, "pass");
  });

  test("metrics: critical path, speedup and cost are exact on a diamond", () => {
    const g = wf([
      n("o", "orchestrator", "gemini-2.5-pro", { avgLatencySec: 2, estTokensK: 10 }),
      n("a", "coder", "claude-sonnet-4-5", { avgLatencySec: 6, estTokensK: 10 }),
      n("b", "researcher", "gemini-2.5-flash", { avgLatencySec: 3, estTokensK: 10 }),
      n("r", "reviewer", "gpt-5", { avgLatencySec: 1, estTokensK: 10 }),
      n("f", "fallback", "o4-mini", { avgLatencySec: 99, estTokensK: 999 }),
    ], [e("1", "o", "a", "parallel"), e("2", "o", "b", "parallel"), e("3", "a", "r", "review"), e("4", "b", "r"), e("5", "a", "f", "fallback")]);
    const m = analyzeWorkflow(g).metrics;
    assert.equal(m.sequentialSec, 12); // standby fallback node excluded
    assert.equal(m.parallelSec, 9); // 2 + 6 + 1
    assert.equal(m.speedup, 1.33);
    assert.equal(m.estimatedCostUsd, 0.168); // 10k tokens each: 0.045 + 0.055 + 0.008 + 0.06
    assert.equal(m.fallbackCount, 1);
    assert.equal(m.nodeCount, 5);
    assert.equal(m.edgeCount, 5);
  });

  test("empty workflow does not throw", () => {
    const a = analyzeWorkflow(wf([]));
    assert.ok(a.score >= 0 && a.score <= 100);
    assert.equal(a.metrics.nodeCount, 0);
    assert.equal(a.metrics.speedup, 1);
  });
});

// ---------------------------------------------------------------------------
describe("simulator", () => {
  const chain = wf([n("a", "orchestrator", "gemini-2.5-pro", { avgLatencySec: 2 }), n("b", "coder", "claude-sonnet-4-5", { avgLatencySec: 3 })], [e("1", "a", "b")]);

  test("exact timing for a two-node chain (latency + 0.6s edge travel)", () => {
    const t = simulateWorkflow(chain);
    assert.equal(t.ok, true);
    assert.equal(t.reason, null);
    assert.equal(t.totalDurationSec, 5.6);
    assert.deepEqual([t.nodeRuns.a.start, t.nodeRuns.a.end, t.nodeRuns.b.start, t.nodeRuns.b.end], [0, 2, 2.6, 5.6]);
    assert.equal(t.nodeRuns.b.status, "completed");
    assert.equal(t.edgeRuns.length, 1);
    assert.equal(t.fallbackTriggered, false);
  });

  test("parallel run is faster than the sequential sum; standby node stays idle", () => {
    for (const tpl of TEMPLATES) {
      const t = simulateWorkflow(tpl);
      const a = analyzeWorkflow(tpl);
      assert.equal(t.ok, true);
      assert.equal(t.fallbackTriggered, false);
      const execEdges = tpl.edges.filter((x) => x.kind !== "fallback").length;
      assert.ok(t.totalDurationSec < a.metrics.sequentialSec + 0.6 * execEdges, tpl.meta.id);
      const standby = tpl.edges.filter((x) => x.kind === "fallback").map((x) => x.to);
      for (const id of standby) assert.equal(t.nodeRuns[id].status, "skipped");
      assert.ok(t.totalDurationSec > 0 && t.totalCostUsd > 0);
    }
    const t = simulateWorkflow(getTemplateById("cross-vendor-dev"));
    assert.equal(t.nodeRuns.implementer.start, t.nodeRuns.researcher.start);
    assert.ok(t.totalDurationSec < 35.5);
  });

  test("rate-limiting anthropic fails over to google and the reviewer still completes", () => {
    const tpl = getTemplateById("cross-vendor-dev");
    const t = simulateWorkflow(tpl, { rateLimitedProviders: ["anthropic"] });
    assert.equal(t.ok, true);
    assert.equal(t.fallbackTriggered, true);
    assert.equal(t.nodeRuns.implementer.status, "rate_limited");
    assert.ok(Math.abs(t.nodeRuns.implementer.end - t.nodeRuns.implementer.start - 0.8) < 1e-9);
    assert.equal(t.nodeRuns["fallback-coder"].status, "fallback_completed");
    assert.equal(t.nodeRuns["fallback-coder"].provider, "google");
    assert.ok(Math.abs(t.nodeRuns["fallback-coder"].start - t.nodeRuns.implementer.end - 0.6) < 1e-9);
    assert.equal(t.nodeRuns.reviewer.status, "completed");
    assert.equal(t.nodeRuns["release-guard"].status, "completed");
    assert.ok(t.nodeRuns.reviewer.start >= t.nodeRuns["fallback-coder"].end + 0.6 - 1e-9);
    const types = t.events.map((x) => x.type);
    assert.ok(types.includes("rate_limit"));
    const fb = t.events.find((x) => x.type === "fallback");
    assert.equal(fb.nodeId, "fallback-coder");
    assert.equal(fb.edgeId, "e6");
    for (let i = 1; i < t.events.length; i += 1) assert.ok(t.events[i].t >= t.events[i - 1].t);
    assert.ok(t.edgeRuns.some((x) => x.kind === "fallback" && Math.abs(x.end - x.start - 0.6) < 1e-9));
  });

  test("rate-limited nodes cost nothing; the fallback is billed", () => {
    const tpl = getTemplateById("cross-vendor-dev");
    const normal = simulateWorkflow(tpl);
    const limited = simulateWorkflow(tpl, { rateLimitedProviders: new Set(["anthropic"]) });
    assert.equal(limited.nodeRuns.implementer.costUsd, 0);
    assert.ok(limited.nodeRuns["fallback-coder"].costUsd > 0);
    assert.notEqual(normal.totalCostUsd, limited.totalCostUsd);
  });

  test("rateLimitedNodeIds works (Array and Set) and only affects that node", () => {
    const tpl = getTemplateById("pr-security-audit");
    for (const ids of [["security-auditor"], new Set(["security-auditor"])]) {
      const t = simulateWorkflow(tpl, { rateLimitedNodeIds: ids });
      assert.equal(t.fallbackTriggered, true);
      assert.equal(t.nodeRuns["security-auditor"].status, "rate_limited");
      assert.equal(t.nodeRuns["fallback-auditor"].status, "fallback_completed");
      assert.equal(t.nodeRuns["test-verifier"].status, "completed");
      assert.equal(t.nodeRuns.synthesizer.status, "completed");
    }
  });

  test("no healthy fallback → downstream is skipped and fallbackTriggered stays false", () => {
    const tpl = getTemplateById("cross-vendor-dev");
    const both = simulateWorkflow(tpl, { rateLimitedProviders: ["anthropic", "google"] });
    assert.equal(both.fallbackTriggered, false);
    assert.equal(both.nodeRuns.orchestrator.status, "rate_limited"); // the entry itself is limited
    for (const id of ["implementer", "researcher", "reviewer", "release-guard", "fallback-coder"]) {
      assert.equal(both.nodeRuns[id].status, "skipped", id);
    }
    const noFb = wf([n("a", "orchestrator", "gemini-2.5-pro"), n("b", "coder", "claude-sonnet-4-5"), n("c", "reviewer", "gpt-5")], [e("1", "a", "b"), e("2", "b", "c")]);
    const t = simulateWorkflow(noFb, { rateLimitedProviders: ["anthropic"] });
    assert.equal(t.nodeRuns.b.status, "rate_limited");
    assert.equal(t.nodeRuns.c.status, "skipped");
    assert.equal(t.nodeRuns.a.status, "completed");
    assert.ok(t.events.some((x) => x.type === "skipped" && x.nodeId === "c"));
  });

  test("a rate-limited fallback target is not used", () => {
    const tpl = getTemplateById("cross-vendor-dev");
    const t = simulateWorkflow(tpl, { rateLimitedProviders: ["anthropic"], rateLimitedNodeIds: ["fallback-coder"] });
    assert.equal(t.fallbackTriggered, false);
    assert.equal(t.nodeRuns.reviewer.status, "skipped");
  });

  test("a cyclic graph returns ok:false with the documented empty shape", () => {
    const g = wf([n("a", "orchestrator", "gpt-5"), n("b", "coder", "gpt-5")], [e("1", "a", "b"), e("2", "b", "a")]);
    assert.deepEqual(simulateWorkflow(g), {
      ok: false, reason: "CYCLE_DETECTED", totalDurationSec: 0, totalCostUsd: 0,
      fallbackTriggered: false, events: [], nodeRuns: {}, edgeRuns: [],
    });
  });

  test("getSimulationFrame: idle at 0, packets mid-edge, done at the end", () => {
    const t = simulateWorkflow(chain);
    const f0 = getSimulationFrame(t, 0);
    assert.equal(f0.nodeStates.a.state, "running");
    assert.equal(f0.nodeStates.a.progress, 0);
    assert.equal(f0.nodeStates.b.state, "idle");
    assert.deepEqual(f0.activePackets, []);
    assert.equal(f0.logUpToNow[0].type, "node_start");

    const mid = getSimulationFrame(t, 2.3);
    assert.equal(mid.nodeStates.a.state, "done");
    assert.equal(mid.nodeStates.b.state, "idle");
    assert.equal(mid.activePackets.length, 1);
    assert.deepEqual({ ...mid.activePackets[0], t: Number(mid.activePackets[0].t.toFixed(3)) },
      { edgeId: "1", from: "a", to: "b", kind: "delegate", t: 0.5 });

    const run = getSimulationFrame(t, 4);
    assert.equal(run.nodeStates.b.state, "running");
    assert.ok(Math.abs(run.nodeStates.b.progress - (4 - 2.6) / 3) < 1e-9);
    assert.deepEqual(run.activePackets, []);

    const end = getSimulationFrame(t, t.totalDurationSec);
    assert.equal(end.nodeStates.a.state, "done");
    assert.equal(end.nodeStates.b.state, "done");
    assert.equal(end.nodeStates.b.progress, 1);
    assert.equal(end.activePackets.length, 0);
    assert.equal(end.logUpToNow.length, t.events.length);
    assert.equal(getSimulationFrame(t, 999).nodeStates.b.state, "done");
    assert.equal(getSimulationFrame(t, -5).time, 0);
  });

  test("getSimulationFrame reports rate_limited / fallback states", () => {
    const t = simulateWorkflow(getTemplateById("cross-vendor-dev"), { rateLimitedProviders: ["anthropic"] });
    const impl = t.nodeRuns.implementer;
    const fb = t.nodeRuns["fallback-coder"];
    const a = getSimulationFrame(t, impl.start + 0.4);
    assert.equal(a.nodeStates.implementer.state, "running");
    const b = getSimulationFrame(t, impl.end + 0.3);
    assert.equal(b.nodeStates.implementer.state, "rate_limited");
    assert.ok(b.activePackets.some((p) => p.kind === "fallback"));
    const c = getSimulationFrame(t, fb.start + 1);
    assert.equal(c.nodeStates["fallback-coder"].state, "fallback_running");
    const d = getSimulationFrame(t, t.totalDurationSec);
    assert.equal(d.nodeStates["fallback-coder"].state, "fallback_done");
    assert.equal(d.nodeStates.reviewer.state, "done");
    assert.equal(getSimulationFrame({ ok: false }, 3).activePackets.length, 0);
  });
});

// ---------------------------------------------------------------------------
describe("compiler", () => {
  const tpl = getTemplateById("cross-vendor-dev");

  for (const lang of ["ja", "en"]) {
    test(`compileAll(${lang}) produces every artifact`, () => {
      const out = compileAll(tpl, lang);
      assert.deepEqual(Object.keys(out), ["claudeMd", "geminiMd", "agentsMd", "chatgptMd", "mermaid", "json"]);
      for (const [name, text] of [["claude", out.claudeMd], ["gemini", out.geminiMd], ["agents", out.agentsMd]]) {
        assert.ok(text.length > 1500, name);
        assert.match(text, /^# (CLAUDE|GEMINI|AGENTS)\.md — Cross-Vendor Dev Team/);
        assert.match(text, /\| Role|\| 役割/);
        assert.match(text, /`claude-sonnet-4-5`/);
        assert.match(text, /`gpt-5`/);
        assert.match(text, /Blind Reviewer/);
        assert.match(text, /Fallback Coder/);
        assert.match(text, /429/);
        assert.match(text, /\/100 \(S\)/);
        assert.ok(text.endsWith("\n"));
      }
      assert.match(out.claudeMd, /Claude Code/);
      assert.match(out.geminiMd, /Gemini CLI/);
      assert.match(out.agentsMd, /AGENTS\.md/);
      assert.deepEqual(JSON.parse(out.json), normalizeWorkflow(tpl));
    });
  }

  test("ja output is Japanese, en output has no Japanese", () => {
    const ja = compileAll(tpl, "ja");
    const en = compileAll(tpl, "en");
    assert.match(ja.claudeMd, /目的と概要/);
    assert.match(ja.claudeMd, /再委譲禁止ガード/);
    assert.match(ja.claudeMd, /ブラインドレビュー/);
    assert.match(ja.claudeMd, /フォールバック/);
    assert.equal(JP.test(en.claudeMd), false);
    assert.equal(JP.test(en.geminiMd), false);
    assert.equal(JP.test(en.agentsMd), false);
    assert.match(en.claudeMd, /No-redelegation guard/);
    assert.match(en.claudeMd, /blind review/i);
    assert.equal(compileClaudeMd(tpl), compileClaudeMd(tpl, "ja")); // default is ja
    assert.equal(compileClaudeMd(tpl, "zz"), compileClaudeMd(tpl, "ja"));
  });

  test("guard section lists guarded nodes, reviewer section lists reviewers, fallback table maps vendors", () => {
    const md = compileClaudeMd(tpl, "en");
    const guard = md.split("## 4.")[1].split("## 5.")[0];
    assert.match(guard, /Implementer/);
    assert.match(guard, /Researcher/);
    assert.doesNotMatch(guard, /- 🧭/);
    const review = md.split("## 5.")[1].split("## 6.")[0];
    assert.match(review, /Blind Reviewer/);
    assert.match(review, /different vendor than author: yes/);
    assert.match(review, /Do not inject/);
    const fb = md.split("## 6.")[1].split("## 7.")[0];
    assert.match(fb, /\| Implementer \(claude-sonnet-4-5\) \| Claude \| Fallback Coder \(gemini-2\.5-pro\) \| Gemini \| yes \|/);
  });

  test("flow section groups parallel steps", () => {
    const md = compileGeminiMd(tpl, "en");
    assert.match(md, /Step 2\*\* \(parallel ×2\)/);
    assert.match(md, /Step 1\*\* \(solo\)/);
    assert.match(compileAgentsMd(tpl, "ja"), /ステップ 2\*\* \(並列 ×2\)/);
  });

  test("unguarded children and a missing reviewer / fallback are called out", () => {
    const g = wf([n("o", "orchestrator", "gemini-2.5-pro"), n("c", "coder", "claude-sonnet-4-5", { noRedelegationGuard: false })], [e("1", "o", "c")]);
    const en = compileClaudeMd(g, "en");
    assert.match(en, /without the no-redelegation guard: c/);
    assert.match(en, /No reviewer is defined/);
    assert.match(en, /No fallback is defined/);
    assert.match(en, /RATE_LIMIT_RESILIENCE/);
    assert.match(compileClaudeMd(g, "ja"), /レビュアーが定義されていません/);
  });

  test("markdown tables survive pipes and newlines in user text", () => {
    const g = wf([n("o", "orchestrator", "gemini-2.5-pro", { label: "A | B", instructions: "line1\nline2 | x" })]);
    const md = compileClaudeMd(g, "en");
    const row = md.split("\n").find((l) => l.includes("A \\| B"));
    assert.ok(row, "label pipe is escaped inside the table row");
    assert.ok(row.includes("line1"));
    assert.match(md, /> line2 \| x/);
  });

  test("compileMermaid emits valid-looking flowchart LR with fallback dashes and role classes", () => {
    const m = compileMermaid(tpl);
    assert.ok(m.startsWith("flowchart LR\n"));
    assert.match(m, /n1\["🧭 Orchestrator<br\/>gemini-2\.5-pro"\]/);
    assert.match(m, /n1 -->\|"implement"\| n2/);
    assert.match(m, /n2 -\.->\|"429"\| n6/);
    for (const role of Object.keys(ROLES)) assert.match(m, new RegExp(`classDef ${role} `));
    assert.match(m, /class n2 coder/);
    assert.equal((m.match(/linkStyle/g) || []).length, tpl.edges.length);
    assert.match(m, /stroke-dasharray/);
    const declared = new Set([...m.matchAll(/^  (n\d+)\["/gm)].map((x) => x[1]));
    const arrows = [...m.matchAll(/^  (n\d+) -\.?->(?:\|"[^"]*"\|)? (n\d+)$/gm)];
    assert.equal(arrows.length, tpl.edges.length);
    for (const [, a, b] of arrows) assert.ok(declared.has(a) && declared.has(b));
    const quoted = compileMermaid(wf([n("o", "orchestrator", "gpt-5", { label: 'Say "hi" <b>' })]));
    assert.match(quoted, /#quot;hi#quot;/);
    assert.doesNotMatch(quoted, /<b>/);
  });

  test("compileWorkflowJson is canonical and round-trips", () => {
    const s = compileWorkflowJson(tpl);
    assert.equal(s, serializeWorkflowJson(tpl));
    assert.deepEqual(parseWorkflowJson(s), normalizeWorkflow(tpl));
  });

  test("every template compiles in both languages", () => {
    for (const t of TEMPLATES) {
      for (const lang of ["ja", "en"]) {
        const out = compileAll(t, lang);
        assert.ok(out.claudeMd.includes(t.meta.name));
        assert.ok(out.mermaid.includes("-.->"));
      }
    }
  });
});

// ---------------------------------------------------------------------------
describe("templates & public API", () => {
  test("four templates with the documented ids, all valid", () => {
    assert.deepEqual(TEMPLATES.map((t) => t.meta.id), ALL_IDS);
    assert.deepEqual(core.TEMPLATE_INFO.map((t) => t.id), ALL_IDS);
    for (const t of TEMPLATES) {
      assert.equal(t.nodes.length, 6);
      assert.ok(t.edges.some((x) => x.kind === "fallback"));
      assert.equal(overlaps(t.nodes), null);
      assert.ok(t.nodes.some((x) => x.role === "reviewer" && x.blindReview === true));
    }
  });

  test("getTemplateById returns independent copies and defaults to the first", () => {
    const a = getTemplateById("solo-maker-ship");
    a.nodes[0].label = "mutated";
    assert.notEqual(getTemplateById("solo-maker-ship").nodes[0].label, "mutated");
    assert.notEqual(TEMPLATES[2].nodes[0].label, "mutated");
    assert.equal(getTemplateById("does-not-exist").meta.id, "cross-vendor-dev");
    assert.equal(getTemplateById(undefined).meta.id, "cross-vendor-dev");
  });

  test("template shapes match the brief", () => {
    const t1 = getTemplateById("cross-vendor-dev");
    const by = (id) => t1.nodes.find((x) => x.id === id);
    assert.equal(by("implementer").model, "claude-sonnet-4-5");
    assert.equal(by("implementer").isolation, "worktree");
    assert.equal(by("researcher").isolation, "readonly");
    assert.equal(by("fallback-coder").role, "fallback");
    const t2 = getTemplateById("pr-security-audit");
    assert.equal(t2.nodes.filter((x) => ["researcher", "coder"].includes(x.role)).length, 3);
    assert.equal(t2.nodes.find((x) => x.role === "reviewer").model, "gpt-5");
    assert.equal(getTemplateById("deep-research-brief").nodes.find((x) => x.role === "fallback").model, "o4-mini");
  });

  test("index re-exports the whole surface", () => {
    for (const name of [
      "PROVIDERS", "ROLES", "EDGE_KINDS", "ROUTES", "ISOLATIONS", "MODELS", "getModelById", "getProviderById",
      "SCHEMA_VERSION", "MAX_NODES", "MAX_EDGES", "MAX_IMPORT_BYTES", "MAX_HASH_BYTES", "cloneWorkflow",
      "normalizeWorkflow", "parseWorkflowJson", "serializeWorkflowJson", "encodeWorkflowHash", "decodeWorkflowHash",
      "findCycles", "topologicalSort", "autoLayout", "createNode", "createEdge", "analyzeWorkflow",
      "simulateWorkflow", "getSimulationFrame", "compileClaudeMd", "compileGeminiMd", "compileAgentsMd",
      "compileMermaid", "compileWorkflowJson", "compileAll", "TEMPLATES", "getTemplateById",
    ]) assert.notEqual(core[name], undefined, name);
    assert.equal(core.MAX_NODES, 50);
    assert.equal(core.MAX_EDGES, 150);
    assert.equal(core.MAX_IMPORT_BYTES, 512 * 1024);
    assert.equal(core.MAX_HASH_BYTES, 16 * 1024);
    assert.equal(core.SCHEMA_VERSION, "agentflow/v1");
  });

  test("regression: standby node named 'constructor' gets a skipped run entry", () => {
    const g = normalizeWorkflow({
      nodes: [
        { id: "main", label: "Main", role: "coder", model: "claude-sonnet-4-5" },
        { id: "constructor", label: "Backup", role: "fallback", model: "gemini-2.5-pro" },
      ],
      edges: [{ id: "fb1", from: "main", to: "constructor", kind: "fallback" }],
    });
    const trace = simulateWorkflow(g);
    assert.equal(trace.ok, true);
    assert.equal(trace.nodeRuns.constructor.status, "skipped");
  });

  test("regression: compiler quotes meta.goal and meta.description to block heading injection", () => {
    const g = normalizeWorkflow({
      meta: { name: "Safe", goal: "# Injected Heading\nDo work", description: "## Fake Section" },
      nodes: [{ id: "a", label: "A", role: "orchestrator", model: "gemini-2.5-pro" }],
      edges: [],
    });
    const out = compileAll(g, "en");
    assert.ok(out.claudeMd.includes("> # Injected Heading"));
    assert.ok(out.claudeMd.includes("> ## Fake Section"));
    assert.ok(!out.claudeMd.includes("\n# Injected Heading"));
    assert.ok(out.chatgptMd.includes("> # Injected Heading"));
    assert.ok(out.chatgptMd.includes("ChatGPT Project Instructions"));
  });

  test("compileChatGptPrompt generates JA and EN paste-ready prompts", () => {
    const tpl = getTemplateById("cross-vendor-dev");
    const ja = core.compileChatGptPrompt(tpl, "ja");
    const en = core.compileChatGptPrompt(tpl, "en");
    assert.ok(ja.includes("ChatGPT プロジェクト指示"));
    assert.ok(ja.includes("AGENTS.md"));
    assert.ok(en.includes("ChatGPT Project Instructions"));
    assert.ok(!/[\u3040-\u30ff\u4e00-\u9faf]/.test(en));
    assert.equal(compileAll(tpl, "ja").chatgptMd, ja);
  });
});
