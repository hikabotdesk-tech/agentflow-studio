// AgentFlow Studio — static architecture linter + metrics for a workflow.
// Pure ES module; emits machine-readable findings (id + severity + params) so the
// UI can localise them.

import { findCycles, getExecutionEdges, getFallbackEdges, getStandbyNodeIds } from "./graph.js";
import { getModelById } from "./models.js";

const round = (n, d) => {
  const f = 10 ** d;
  return Math.round((n + Number.EPSILON) * f) / f;
};

const DEDUCT = Object.freeze({
  NO_CYCLE: 35,
  SINGLE_ENTRY: 10,
  ORPHAN_NODES: 10,
  LEAF_NO_REDELEGATE: 12,
  CROSS_VENDOR_REVIEW: 12,
  BLIND_REVIEW_PROMPT: 10,
  RATE_LIMIT_RESILIENCE: 12,
  PROVIDER_CONCENTRATION: 10,
});

export function gradeForScore(score) {
  if (score >= 92) return "S";
  if (score >= 80) return "A";
  if (score >= 65) return "B";
  if (score >= 50) return "C";
  return "D";
}

/** Longest path (sum of node latencies) over the active execution DAG. */
function criticalPathSec(activeNodes, execEdges) {
  const ids = new Set(activeNodes.map((n) => n.id));
  const lat = new Map(activeNodes.map((n) => [n.id, Number(n.avgLatencySec) || 0]));
  const edges = execEdges.filter((e) => ids.has(e.from) && ids.has(e.to));
  const indeg = new Map(activeNodes.map((n) => [n.id, 0]));
  const adj = new Map(activeNodes.map((n) => [n.id, []]));
  for (const e of edges) {
    adj.get(e.from).push(e.to);
    indeg.set(e.to, indeg.get(e.to) + 1);
  }
  const finish = new Map();
  const start = new Map(activeNodes.map((n) => [n.id, 0]));
  const queue = activeNodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  let best = 0;
  for (let i = 0; i < queue.length; i += 1) {
    const u = queue[i];
    const f = start.get(u) + lat.get(u);
    finish.set(u, f);
    best = Math.max(best, f);
    for (const v of adj.get(u)) {
      start.set(v, Math.max(start.get(v), f));
      indeg.set(v, indeg.get(v) - 1);
      if (indeg.get(v) === 0) queue.push(v);
    }
  }
  return queue.length === activeNodes.length ? best : null; // null → cycle
}

/**
 * Analyse a workflow.
 * @returns {{score:number, grade:string, findings:Array, metrics:object}}
 */
export function analyzeWorkflow(wf) {
  const nodes = wf && Array.isArray(wf.nodes) ? wf.nodes : [];
  const allEdges = wf && Array.isArray(wf.edges) ? wf.edges : [];
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const execEdges = getExecutionEdges(wf);
  const fbEdges = getFallbackEdges(wf);
  const standby = getStandbyNodeIds(wf);
  const active = nodes.filter((n) => !standby.has(n.id));
  const cycleInfo = findCycles(wf);

  const providersUsed = [];
  for (const n of nodes) if (n.provider && !providersUsed.includes(n.provider)) providersUsed.push(n.provider);

  const findings = [];
  const add = (id, severity, nodeIds = [], params = {}) => findings.push({ id, severity, nodeIds, params });

  // 1. NO_CYCLE ------------------------------------------------------------
  {
    const inCycle = [...new Set(cycleInfo.cycles.flat())];
    add("NO_CYCLE", cycleInfo.hasCycle ? "error" : "pass", inCycle, { cycleCount: cycleInfo.cycles.length });
  }

  // 2. SINGLE_ENTRY --------------------------------------------------------
  const degree = new Map(nodes.map((n) => [n.id, 0]));
  const execIn = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of [...execEdges, ...fbEdges]) {
    degree.set(e.from, degree.get(e.from) + 1);
    degree.set(e.to, degree.get(e.to) + 1);
  }
  for (const e of execEdges) execIn.set(e.to, execIn.get(e.to) + 1);
  const orphanIds = nodes.length > 1 ? nodes.filter((n) => degree.get(n.id) === 0).map((n) => n.id) : [];
  {
    const orphanSet = new Set(orphanIds);
    const roots = active.filter((n) => execIn.get(n.id) === 0 && !orphanSet.has(n.id)).map((n) => n.id);
    add("SINGLE_ENTRY", roots.length >= 1 && roots.length <= 2 ? "pass" : "warn", roots, { rootCount: roots.length });
  }

  // 3. ORPHAN_NODES --------------------------------------------------------
  add("ORPHAN_NODES", orphanIds.length > 0 ? "warn" : "pass", orphanIds, { count: orphanIds.length });

  // 4. LEAF_NO_REDELEGATE --------------------------------------------------
  {
    const children = nodes.filter((n) => n.route !== "parent" && n.role !== "orchestrator");
    const unguarded = children.filter((n) => n.noRedelegationGuard !== true).map((n) => n.id);
    add("LEAF_NO_REDELEGATE", unguarded.length > 0 ? "warn" : "pass", unguarded, {
      childCount: children.length,
      unguardedCount: unguarded.length,
    });
  }

  // reviewers / primary worker ---------------------------------------------
  const reviewEdgeTargets = new Set(allEdges.filter((e) => e && e.kind === "review").map((e) => e.to));
  const reviewers = active.filter((n) => n.role === "reviewer" || reviewEdgeTargets.has(n.id));
  const reviewerIds = new Set(reviewers.map((n) => n.id));
  const pick = (pred) => active.find((n) => !reviewerIds.has(n.id) && pred(n));
  const primary =
    pick((n) => n.role === "coder") ||
    pick((n) => n.role === "researcher") ||
    pick((n) => n.role !== "orchestrator" && n.role !== "guard" && n.role !== "fallback") ||
    pick((n) => n.role === "orchestrator") ||
    null;

  // 5. CROSS_VENDOR_REVIEW -------------------------------------------------
  let hasCrossVendorReview = false;
  {
    if (reviewers.length === 0) {
      add("CROSS_VENDOR_REVIEW", "warn", [], { reason: "NO_REVIEWER" });
    } else if (!primary) {
      add("CROSS_VENDOR_REVIEW", "warn", reviewers.map((n) => n.id), { reason: "NO_WORKER" });
    } else {
      const cross = reviewers.filter((r) => r.provider !== primary.provider);
      hasCrossVendorReview = cross.length > 0;
      if (hasCrossVendorReview) {
        add("CROSS_VENDOR_REVIEW", "pass", cross.map((n) => n.id), {
          authorProvider: primary.provider,
          reviewerProviders: [...new Set(cross.map((n) => n.provider))],
        });
      } else {
        add("CROSS_VENDOR_REVIEW", "warn", reviewers.map((n) => n.id), {
          reason: "SAME_PROVIDER",
          authorProvider: primary.provider,
        });
      }
    }
  }

  // 6. BLIND_REVIEW_PROMPT -------------------------------------------------
  {
    const notBlind = reviewers.filter((n) => n.blindReview !== true).map((n) => n.id);
    add("BLIND_REVIEW_PROMPT", notBlind.length > 0 ? "warn" : "pass", notBlind, {
      reviewerCount: reviewers.length,
      notBlindCount: notBlind.length,
    });
  }

  // 7. RATE_LIMIT_RESILIENCE -----------------------------------------------
  let crossFallbacks = [];
  {
    crossFallbacks = fbEdges.filter((e) => {
      const a = nodeById.get(e.from);
      const b = nodeById.get(e.to);
      return a && b && a.provider !== b.provider;
    });
    if (crossFallbacks.length > 0) {
      add("RATE_LIMIT_RESILIENCE", "pass", [...new Set(crossFallbacks.map((e) => e.from))], {
        fallbackCount: fbEdges.length,
        crossProviderCount: crossFallbacks.length,
      });
    } else {
      add("RATE_LIMIT_RESILIENCE", "warn", [...new Set(fbEdges.map((e) => e.from))], {
        reason: fbEdges.length === 0 ? "NO_FALLBACK" : "SAME_PROVIDER",
        fallbackCount: fbEdges.length,
        crossProviderCount: 0,
      });
    }
  }

  // 8. PROVIDER_CONCENTRATION ----------------------------------------------
  {
    const concentrated = nodes.length >= 2 && providersUsed.length < 2;
    add("PROVIDER_CONCENTRATION", concentrated ? "warn" : "pass", concentrated ? nodes.map((n) => n.id) : [], {
      providerCount: providersUsed.length,
      providers: providersUsed.slice(),
    });
  }

  // score ------------------------------------------------------------------
  let score = 100;
  for (const f of findings) {
    if (f.severity === "error") score -= DEDUCT[f.id] ?? 35;
    else if (f.severity === "warn") score -= DEDUCT[f.id] ?? 10;
  }
  score = Math.max(0, Math.min(100, score));

  // metrics ----------------------------------------------------------------
  const sequentialSec = round(active.reduce((s, n) => s + (Number(n.avgLatencySec) || 0), 0), 2);
  let parallelSec = sequentialSec;
  if (!cycleInfo.hasCycle) {
    const cp = criticalPathSec(active, execEdges);
    if (cp !== null) parallelSec = round(cp, 2);
  }
  const speedup = parallelSec > 0 ? Math.max(1, round(sequentialSec / parallelSec, 2)) : 1;
  const estimatedCostUsd = round(
    active.reduce((s, n) => {
      const m = getModelById(n.model);
      return s + (Number(n.estTokensK) || 0) * (m ? m.costPer1kUsd : 0);
    }, 0),
    4,
  );

  return {
    score,
    grade: gradeForScore(score),
    findings,
    metrics: {
      nodeCount: nodes.length,
      edgeCount: allEdges.length,
      providerCount: providersUsed.length,
      providersUsed,
      sequentialSec,
      parallelSec,
      speedup,
      estimatedCostUsd,
      fallbackCount: fbEdges.length,
      hasCrossVendorReview,
    },
  };
}
