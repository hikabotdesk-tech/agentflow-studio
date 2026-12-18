// AgentFlow Studio — deterministic discrete-event simulation of a workflow,
// including 429 / rate-limit failover along `fallback` edges.
// Pure ES module; the returned trace is plain data and can be replayed with
// getSimulationFrame(trace, t).

import { findCycles, getExecutionEdges, getFallbackEdges, getStandbyNodeIds, topologicalSort } from "./graph.js";
import { getModelById } from "./models.js";

export const EDGE_TRAVEL_SEC = 0.6;
export const RATE_LIMIT_DETECT_SEC = 0.8;

const r3 = (n) => Math.round((n + Number.EPSILON) * 1000) / 1000;
const r4 = (n) => Math.round((n + Number.EPSILON) * 10000) / 10000;
const toSet = (v) => (v instanceof Set ? v : new Set(Array.isArray(v) ? v : []));

const EVENT_PRIORITY = Object.freeze({
  rate_limit: 0,
  node_done: 1,
  fallback: 2,
  handoff: 3,
  node_start: 4,
  skipped: 5,
  complete: 6,
});

function failure() {
  return {
    ok: false,
    reason: "CYCLE_DETECTED",
    totalDurationSec: 0,
    totalCostUsd: 0,
    fallbackTriggered: false,
    events: [],
    nodeRuns: {},
    edgeRuns: [],
  };
}

function costOf(node) {
  const m = getModelById(node.model);
  return r4((Number(node.estTokensK) || 0) * (m ? m.costPer1kUsd : 0));
}

/**
 * Simulate a workflow run.
 * @param {object} wf
 * @param {{rateLimitedProviders?: Array<string>|Set<string>, rateLimitedNodeIds?: Array<string>|Set<string>}} [options]
 */
export function simulateWorkflow(wf, options = {}) {
  if (findCycles(wf).hasCycle) return failure();

  const limitedProviders = toSet(options.rateLimitedProviders);
  const limitedNodes = toSet(options.rateLimitedNodeIds);
  const nodes = wf && Array.isArray(wf.nodes) ? wf.nodes : [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const standby = getStandbyNodeIds(wf);
  const isLimited = (n) => limitedProviders.has(n.provider) || limitedNodes.has(n.id);

  // execution graph between active (non-standby) nodes only
  const execIn = new Map(nodes.map((n) => [n.id, []]));
  for (const e of getExecutionEdges(wf)) {
    if (standby.has(e.from) || standby.has(e.to)) continue;
    execIn.get(e.to).push(e);
  }
  const fallbackOut = new Map(nodes.map((n) => [n.id, []]));
  for (const e of getFallbackEdges(wf)) fallbackOut.get(e.from).push(e);

  const events = [];
  const nodeRuns = Object.create(null);
  const edgeRuns = [];
  const push = (t, type, extra = {}) => events.push({ t: r3(t), type, ...extra });

  // outcome per active node: { readyAt, viaNodeId } when its output exists, else null
  const outcome = new Map();
  const failedAt = new Map(); // terminal time of nodes whose output is missing
  const usedFallbackTargets = new Set();
  let fallbackTriggered = false;

  const order = topologicalSort(wf).order.filter((id) => !standby.has(id));

  for (const id of order) {
    const node = byId.get(id);
    const incoming = execIn.get(id);

    // -- wait for all predecessors ------------------------------------------
    let startAt = 0;
    let blockedAt = null;
    const arrivals = [];
    for (const e of incoming) {
      const out = outcome.get(e.from);
      if (!out) {
        blockedAt = Math.max(blockedAt ?? 0, failedAt.get(e.from) ?? 0);
        continue;
      }
      const depart = out.readyAt;
      const arrive = r3(depart + EDGE_TRAVEL_SEC);
      arrivals.push({ e, depart, arrive, via: out.viaNodeId });
      startAt = Math.max(startAt, arrive);
    }

    if (blockedAt !== null) {
      // at least one upstream result never arrives → this node cannot run
      nodeRuns[id] = { nodeId: id, status: "skipped", start: null, end: null, provider: node.provider, costUsd: 0 };
      outcome.set(id, null);
      failedAt.set(id, blockedAt);
      push(blockedAt, "skipped", { nodeId: id });
      continue;
    }

    for (const a of arrivals) {
      edgeRuns.push({
        edgeId: a.e.id,
        from: a.e.from,
        to: a.e.to,
        kind: a.e.kind,
        start: r3(a.depart),
        end: a.arrive,
        viaNodeId: a.via,
      });
      push(a.depart, "handoff", { nodeId: a.e.from, edgeId: a.e.id, from: a.e.from, to: a.e.to });
    }
    startAt = r3(startAt);

    // -- run the node -------------------------------------------------------
    if (!isLimited(node)) {
      const end = r3(startAt + node.avgLatencySec);
      nodeRuns[id] = {
        nodeId: id,
        status: "completed",
        start: startAt,
        end,
        provider: node.provider,
        costUsd: costOf(node),
      };
      outcome.set(id, { readyAt: end, viaNodeId: null });
      push(startAt, "node_start", { nodeId: id });
      push(end, "node_done", { nodeId: id });
      continue;
    }

    // rate-limited: detect the 429 quickly, then try to fail over
    const limitEnd = r3(startAt + RATE_LIMIT_DETECT_SEC);
    nodeRuns[id] = {
      nodeId: id,
      status: "rate_limited",
      start: startAt,
      end: limitEnd,
      provider: node.provider,
      costUsd: 0,
      fallbackNodeId: null,
    };
    push(startAt, "node_start", { nodeId: id });
    push(limitEnd, "rate_limit", { nodeId: id, params: { provider: node.provider } });

    const edge = fallbackOut
      .get(id)
      .find((fe) => standby.has(fe.to) && !usedFallbackTargets.has(fe.to) && !isLimited(byId.get(fe.to)));
    if (!edge) {
      outcome.set(id, null);
      failedAt.set(id, limitEnd);
      continue;
    }

    const target = byId.get(edge.to);
    usedFallbackTargets.add(target.id);
    fallbackTriggered = true;
    const fbStart = r3(limitEnd + EDGE_TRAVEL_SEC);
    const fbEnd = r3(fbStart + target.avgLatencySec);
    edgeRuns.push({
      edgeId: edge.id,
      from: edge.from,
      to: edge.to,
      kind: edge.kind,
      start: limitEnd,
      end: fbStart,
      viaNodeId: null,
    });
    nodeRuns[id].fallbackNodeId = target.id;
    nodeRuns[target.id] = {
      nodeId: target.id,
      status: "fallback_completed",
      start: fbStart,
      end: fbEnd,
      provider: target.provider,
      costUsd: costOf(target),
      replacesNodeId: id,
    };
    push(limitEnd, "fallback", { nodeId: target.id, edgeId: edge.id, from: id, to: target.id });
    push(fbStart, "node_start", { nodeId: target.id });
    push(fbEnd, "node_done", { nodeId: target.id });
    // the standby node's result stands in for the failed node's output
    outcome.set(id, { readyAt: fbEnd, viaNodeId: target.id });
  }

  // standby nodes that were never triggered stay idle
  for (const n of nodes) {
    if (!(n.id in nodeRuns)) {
      nodeRuns[n.id] = { nodeId: n.id, status: "skipped", start: null, end: null, provider: n.provider, costUsd: 0 };
    }
  }

  let total = 0;
  let cost = 0;
  for (const run of Object.values(nodeRuns)) {
    if (run.end !== null) total = Math.max(total, run.end);
    cost += run.costUsd;
  }
  for (const er of edgeRuns) total = Math.max(total, er.end);
  total = r3(total);
  push(total, "complete");

  const ranked = events.map((ev, i) => ({ ev, i }));
  ranked.sort((a, b) => a.ev.t - b.ev.t || (EVENT_PRIORITY[a.ev.type] ?? 9) - (EVENT_PRIORITY[b.ev.type] ?? 9) || a.i - b.i);
  edgeRuns.sort((a, b) => a.start - b.start || a.end - b.end);

  return {
    ok: true,
    reason: null,
    totalDurationSec: total,
    totalCostUsd: r4(cost),
    fallbackTriggered,
    events: ranked.map((r) => r.ev),
    nodeRuns,
    edgeRuns,
  };
}

/**
 * Snapshot of a trace at `timeSec`.
 * @returns {{time:number, nodeStates:Object, activePackets:Array, logUpToNow:Array}}
 */
export function getSimulationFrame(trace, timeSec) {
  const t = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  const nodeStates = {};
  const activePackets = [];
  if (!trace || !trace.ok) return { time: t, nodeStates, activePackets, logUpToNow: [] };

  for (const [id, run] of Object.entries(trace.nodeRuns)) {
    if (run.status === "skipped" || run.start === null || t < run.start) {
      nodeStates[id] = { state: "idle", progress: 0 };
      continue;
    }
    const span = run.end - run.start;
    const finished = t >= run.end;
    const progress = finished || span <= 0 ? 1 : (t - run.start) / span;
    let state;
    if (run.status === "fallback_completed") state = finished ? "fallback_done" : "fallback_running";
    else if (run.status === "rate_limited") state = finished ? "rate_limited" : "running";
    else state = finished ? "done" : "running";
    nodeStates[id] = { state, progress };
  }

  for (const er of trace.edgeRuns) {
    if (t >= er.start && t < er.end) {
      activePackets.push({
        edgeId: er.edgeId,
        from: er.from,
        to: er.to,
        kind: er.kind,
        t: (t - er.start) / (er.end - er.start),
      });
    }
  }

  return { time: t, nodeStates, activePackets, logUpToNow: trace.events.filter((e) => e.t <= t) };
}
