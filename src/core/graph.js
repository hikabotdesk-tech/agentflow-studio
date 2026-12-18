// AgentFlow Studio — workflow graph model: validation, (de)serialisation,
// cycle detection, layering, auto-layout and node/edge factories.
// Pure ES module: no DOM, no network, no Node-only APIs (works in browsers too).

import {
  EDGE_KINDS,
  ISOLATIONS,
  PROVIDERS,
  ROLES,
  ROUTES,
  getModelById,
} from "./models.js";

export const SCHEMA_VERSION = "agentflow/v1";
export const MAX_NODES = 50;
export const MAX_EDGES = 150;
export const MAX_IMPORT_BYTES = 512 * 1024;
export const MAX_HASH_BYTES = 16 * 1024;

/** Default model per role (used by createNode and by normalisation fallbacks). */
export const DEFAULT_MODEL_BY_ROLE = Object.freeze({
  orchestrator: "gemini-2.5-pro",
  coder: "claude-sonnet-4-5",
  researcher: "gemini-2.5-flash",
  reviewer: "gpt-5",
  guard: "gemini-2.5-pro",
  fallback: "gemini-2.5-pro",
});

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const FALLBACK_KIND = "fallback";

// ---------------------------------------------------------------------------
// Sanitising helpers
// ---------------------------------------------------------------------------

const CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function cleanText(v, max, { multiline = false } = {}) {
  if (typeof v !== "string") return "";
  let s = v.replace(CTRL_RE, "");
  if (!multiline) s = s.replace(/[\r\n\t]+/g, " ");
  else s = s.replace(/\r\n?/g, "\n");
  s = s.trim();
  return s.length > max ? s.slice(0, max) : s;
}

function cleanId(v) {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const s = String(v)
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, "-")
    .replace(/^[^A-Za-z0-9]+/, "")
    .slice(0, 40);
  return s.length > 0 ? s : null;
}

function cleanNum(v, min, max, fallback) {
  let n = v;
  if (typeof n === "string" && n.trim() !== "") n = Number(n);
  if (typeof n !== "number" || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function cleanBool(v, fallback) {
  return typeof v === "boolean" ? v : fallback;
}

function titleCase(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function uniqueId(prefix, taken) {
  let n = 1;
  while (taken.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

// ---------------------------------------------------------------------------
// Clone / normalise
// ---------------------------------------------------------------------------

/** Deep clone of a plain workflow object. */
export function cloneWorkflow(wf) {
  return JSON.parse(JSON.stringify(wf));
}

function normalizeNode(raw, index, takenIds) {
  if (!isPlainObject(raw)) return null;
  let id = cleanId(raw.id);
  if (id === null) id = uniqueId("node-", takenIds);
  if (takenIds.has(id)) return null; // duplicate id → drop the later one

  const role = typeof raw.role === "string" && hasOwn(ROLES, raw.role) ? raw.role : "coder";
  const roleDef = ROLES[role];

  let model = cleanText(raw.model, 60);
  if (!model) model = DEFAULT_MODEL_BY_ROLE[role];
  const preset = getModelById(model);

  let provider = typeof raw.provider === "string" && hasOwn(PROVIDERS, raw.provider) ? raw.provider : null;
  if (provider === null) provider = preset ? preset.provider : "local";

  const route = typeof raw.route === "string" && ROUTES.includes(raw.route) ? raw.route : roleDef.defaultRoute;
  const isolation =
    typeof raw.isolation === "string" && ISOLATIONS.includes(raw.isolation) ? raw.isolation : roleDef.defaultIsolation;

  const label = cleanText(raw.label, 80) || `${titleCase(role)} ${index + 1}`;

  return {
    id,
    label,
    role,
    provider,
    model,
    route,
    x: Math.round(cleanNum(raw.x, -100000, 100000, 40 + (index % 4) * 300)),
    y: Math.round(cleanNum(raw.y, -100000, 100000, 40 + Math.floor(index / 4) * 140)),
    avgLatencySec: cleanNum(raw.avgLatencySec, 0.1, 3600, preset ? preset.defaultLatencySec : 5),
    estTokensK: cleanNum(raw.estTokensK, 0, 10000, preset ? preset.defaultTokensK : 10),
    noRedelegationGuard: cleanBool(raw.noRedelegationGuard, roleDef.defaultNoRedelegationGuard),
    blindReview: cleanBool(raw.blindReview, roleDef.defaultBlindReview),
    isolation,
    instructions: cleanText(raw.instructions, 2000, { multiline: true }),
  };
}

/**
 * Validate + sanitise an arbitrary value into a well-formed workflow.
 * Throws a descriptive Error when the input is unusable; otherwise returns a
 * brand-new object (the input is never mutated or aliased).
 */
export function normalizeWorkflow(raw) {
  if (!isPlainObject(raw)) throw new Error("Workflow must be a JSON object.");
  if (!Array.isArray(raw.nodes)) throw new Error('Workflow is missing a "nodes" array.');
  if (raw.nodes.length > MAX_NODES) {
    throw new Error(`Workflow has ${raw.nodes.length} nodes; the maximum is ${MAX_NODES}.`);
  }
  const rawEdges = raw.edges === undefined || raw.edges === null ? [] : raw.edges;
  if (!Array.isArray(rawEdges)) throw new Error('Workflow "edges" must be an array.');
  if (rawEdges.length > MAX_EDGES) {
    throw new Error(`Workflow has ${rawEdges.length} edges; the maximum is ${MAX_EDGES}.`);
  }

  const rawMeta = isPlainObject(raw.meta) ? raw.meta : {};
  const meta = {
    id: cleanId(rawMeta.id) || "workflow",
    name: cleanText(rawMeta.name, 80) || "Untitled Workflow",
    description: cleanText(rawMeta.description, 600, { multiline: true }),
    goal: cleanText(rawMeta.goal, 600, { multiline: true }),
    defaultLanguage: rawMeta.defaultLanguage === "en" ? "en" : "ja",
  };

  const nodes = [];
  const nodeIds = new Set();
  raw.nodes.forEach((rn, i) => {
    const node = normalizeNode(rn, i, nodeIds);
    if (node) {
      nodes.push(node);
      nodeIds.add(node.id);
    }
  });

  const edges = [];
  const edgeIds = new Set();
  const pairKeys = new Set();
  for (const re of rawEdges) {
    if (!isPlainObject(re)) continue;
    const from = cleanId(re.from);
    const to = cleanId(re.to);
    if (from === null || to === null || from === to) continue;
    if (!nodeIds.has(from) || !nodeIds.has(to)) continue;
    const kind = typeof re.kind === "string" && hasOwn(EDGE_KINDS, re.kind) ? re.kind : "delegate";
    const key = `${from}\u0000${to}\u0000${kind}`;
    if (pairKeys.has(key)) continue;
    pairKeys.add(key);
    let id = cleanId(re.id);
    if (id === null || edgeIds.has(id)) id = uniqueId("e", edgeIds);
    edgeIds.add(id);
    edges.push({ id, from, to, kind, label: cleanText(re.label, 60) });
  }

  return { schemaVersion: SCHEMA_VERSION, meta, nodes, edges };
}

// ---------------------------------------------------------------------------
// JSON + URL-hash (de)serialisation
// ---------------------------------------------------------------------------

const textEncoder = new TextEncoder();

function utf8ByteLength(s) {
  return textEncoder.encode(s).length;
}

/** Parse + validate JSON text. Throws descriptive errors. */
export function parseWorkflowJson(jsonText) {
  if (typeof jsonText !== "string") throw new Error("Workflow JSON must be provided as a string.");
  if (utf8ByteLength(jsonText) > MAX_IMPORT_BYTES) {
    throw new Error(`Workflow JSON is larger than ${MAX_IMPORT_BYTES} bytes.`);
  }
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`Invalid JSON: ${err && err.message ? err.message : String(err)}`);
  }
  return normalizeWorkflow(parsed);
}

/** Pretty-printed, normalised JSON. */
export function serializeWorkflowJson(wf) {
  return JSON.stringify(normalizeWorkflow(wf), null, 2);
}

function bytesToBase64Url(bytes) {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(str) {
  let b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4 !== 0) b64 += "=";
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** UTF-8 safe base64url of the compact normalised workflow JSON (no `#`). */
export function encodeWorkflowHash(wf) {
  const json = JSON.stringify(normalizeWorkflow(wf));
  return bytesToBase64Url(textEncoder.encode(json));
}

/** Inverse of encodeWorkflowHash. Returns `null` for anything invalid/oversized. */
export function decodeWorkflowHash(hashStr) {
  try {
    if (typeof hashStr !== "string") return null;
    let s = hashStr.startsWith("#") ? hashStr.slice(1) : hashStr;
    s = s.trim();
    if (s.length === 0 || s.length > MAX_HASH_BYTES) return null;
    if (!/^[A-Za-z0-9_-]+={0,2}$/.test(s)) return null;
    const bytes = base64UrlToBytes(s.replace(/=+$/, ""));
    if (bytes.length > MAX_IMPORT_BYTES) return null;
    const json = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return normalizeWorkflow(JSON.parse(json));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Structural helpers
// ---------------------------------------------------------------------------

const nodesOf = (wf) => (wf && Array.isArray(wf.nodes) ? wf.nodes : []);

/** Edges whose both endpoints exist (defensive for un-normalised input). */
function validEdgesOf(wf) {
  const edges = wf && Array.isArray(wf.edges) ? wf.edges : [];
  const ids = new Set(nodesOf(wf).map((n) => n.id));
  return edges.filter((e) => e && ids.has(e.from) && ids.has(e.to));
}

/** Edges that take part in execution ordering (everything except `fallback`). */
export function getExecutionEdges(wf) {
  return validEdgesOf(wf).filter((e) => e.kind !== FALLBACK_KIND);
}

/** Edges of kind `fallback`. */
export function getFallbackEdges(wf) {
  return validEdgesOf(wf).filter((e) => e.kind === FALLBACK_KIND && e.from !== e.to);
}

/**
 * Ids of "standby" nodes: they have at least one incoming `fallback` edge and
 * no incoming execution edge, i.e. they only run when a source is rate-limited.
 */
export function getStandbyNodeIds(wf) {
  const execIn = new Set(getExecutionEdges(wf).map((e) => e.to));
  const fbIn = new Set(getFallbackEdges(wf).map((e) => e.to));
  const out = new Set();
  for (const n of nodesOf(wf)) if (fbIn.has(n.id) && !execIn.has(n.id)) out.add(n.id);
  return out;
}

// ---------------------------------------------------------------------------
// Cycles & layering
// ---------------------------------------------------------------------------

/** Detect cycles over execution edges (`kind !== "fallback"`). */
export function findCycles(wf) {
  const nodes = nodesOf(wf);
  const adj = new Map(nodes.map((n) => [n.id, []]));
  for (const e of getExecutionEdges(wf)) adj.get(e.from).push(e.to);

  const color = new Map(); // undefined=white, 1=gray, 2=black
  const stack = [];
  const cycles = [];
  const seen = new Set();

  const visit = (u) => {
    color.set(u, 1);
    stack.push(u);
    for (const v of adj.get(u)) {
      const c = color.get(v);
      if (c === undefined) visit(v);
      else if (c === 1) {
        const cyc = stack.slice(stack.indexOf(v));
        // canonical rotation so the same cycle is reported once
        let min = 0;
        for (let i = 1; i < cyc.length; i += 1) if (cyc[i] < cyc[min]) min = i;
        const canon = cyc.slice(min).concat(cyc.slice(0, min));
        const key = canon.join("\u0000");
        if (!seen.has(key)) {
          seen.add(key);
          cycles.push(canon);
        }
      }
    }
    stack.pop();
    color.set(u, 2);
  };

  for (const n of nodes) if (color.get(n.id) === undefined) visit(n.id);
  return { hasCycle: cycles.length > 0, cycles };
}

function kahnLayers(ids, weighted) {
  const indeg = new Map(ids.map((id) => [id, 0]));
  const adj = new Map(ids.map((id) => [id, []]));
  for (const { from, to, w } of weighted) {
    adj.get(from).push({ to, w });
    indeg.set(to, indeg.get(to) + 1);
  }
  const levels = new Map(ids.map((id) => [id, 0]));
  const queue = ids.filter((id) => indeg.get(id) === 0);
  const order = [];
  for (let qi = 0; qi < queue.length; qi += 1) {
    const u = queue[qi];
    order.push(u);
    for (const { to, w } of adj.get(u)) {
      levels.set(to, Math.max(levels.get(to), levels.get(u) + w));
      indeg.set(to, indeg.get(to) - 1);
      if (indeg.get(to) === 0) queue.push(to);
    }
  }
  return { order, levels, complete: order.length === ids.length };
}

/**
 * Longest-path layering over execution edges. Standby (fallback-only) nodes are
 * given the level of the node they back up, so every node always has a level.
 * @returns {{order: string[], levels: Map<string, number>, hasCycle: boolean}}
 */
export function topologicalSort(wf) {
  const ids = nodesOf(wf).map((n) => n.id);
  const exec = getExecutionEdges(wf);
  const fb = getFallbackEdges(wf);
  const hasCycle = findCycles(wf).hasCycle;

  // 1) execution edges weigh 1, fallback edges weigh 0 (same column as source)
  let res = kahnLayers(ids, [
    ...exec.map((e) => ({ from: e.from, to: e.to, w: 1 })),
    ...fb.map((e) => ({ from: e.from, to: e.to, w: 0 })),
  ]);

  // 2) fallback edges closed a loop → execution-only layering + manual placement
  if (!res.complete) {
    res = kahnLayers(ids, exec.map((e) => ({ from: e.from, to: e.to, w: 1 })));
    if (res.complete) {
      for (const sid of getStandbyNodeIds(wf)) {
        const src = fb.find((e) => e.to === sid);
        if (src && res.levels.has(src.from)) res.levels.set(sid, res.levels.get(src.from));
      }
    }
  }

  const order = res.order.slice();
  const levels = res.levels;
  if (!res.complete) {
    // cyclic leftovers: park them together in one extra column
    const done = new Set(order);
    let maxLevel = -1;
    for (const id of order) maxLevel = Math.max(maxLevel, levels.get(id));
    for (const id of ids) {
      if (!done.has(id)) {
        order.push(id);
        levels.set(id, maxLevel + 1);
      }
    }
  }
  return { order, levels, hasCycle };
}

// ---------------------------------------------------------------------------
// Auto layout (layered, left → right; fallback nodes sit directly below the
// node they back up)
// ---------------------------------------------------------------------------

/**
 * Return a NEW workflow with clean, non-overlapping x/y coordinates.
 * @param {object} wf
 * @param {{nodeWidth?:number,nodeHeight?:number,colGap?:number,rowGap?:number,originX?:number,originY?:number}} [opts]
 */
export function autoLayout(wf, opts = {}) {
  const W = Number.isFinite(opts.nodeWidth) ? opts.nodeWidth : 210;
  const H = Number.isFinite(opts.nodeHeight) ? opts.nodeHeight : 92;
  const colGap = Number.isFinite(opts.colGap) ? opts.colGap : 90;
  const rowGap = Number.isFinite(opts.rowGap) ? opts.rowGap : 46;
  const originX = Number.isFinite(opts.originX) ? opts.originX : 40;
  const originY = Number.isFinite(opts.originY) ? opts.originY : 40;

  const out = cloneWorkflow(wf);
  const nodes = nodesOf(out);
  if (nodes.length === 0) return out;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const { levels } = topologicalSort(out);
  const execEdges = getExecutionEdges(out);
  const fbEdges = getFallbackEdges(out);

  // --- which nodes are stacked underneath another node? -------------------
  const execIn = new Set(execEdges.map((e) => e.to));
  const fbSrc = new Map();
  for (const n of nodes) {
    const incoming = fbEdges.filter((e) => e.to === n.id);
    if (incoming.length > 0 && (!execIn.has(n.id) || n.role === "fallback")) fbSrc.set(n.id, incoming[0].from);
  }
  for (const n of nodes) {
    // break fallback loops (A backs up B backs up A)
    const seen = new Set([n.id]);
    let cur = fbSrc.get(n.id);
    while (cur !== undefined && !seen.has(cur)) {
      seen.add(cur);
      cur = fbSrc.get(cur);
    }
    if (cur === n.id) fbSrc.delete(n.id);
  }
  const anchorOf = new Map();
  const resolve = (id) => {
    let cur = id;
    for (let i = 0; i <= nodes.length && fbSrc.has(cur); i += 1) cur = fbSrc.get(cur);
    return cur;
  };
  for (const n of nodes) anchorOf.set(n.id, resolve(n.id));

  // unit = anchor + the fallback nodes stacked below it (depth-first order)
  const units = new Map(); // anchorId -> string[]
  for (const n of nodes) if (anchorOf.get(n.id) === n.id) units.set(n.id, [n.id]);
  const childrenOf = (id) => nodes.filter((c) => fbSrc.get(c.id) === id).map((c) => c.id);
  for (const [anchor, list] of units) {
    const walk = (id) => {
      for (const c of childrenOf(id)) {
        if (!list.includes(c)) {
          list.push(c);
          walk(c);
        }
      }
    };
    walk(anchor);
  }

  // --- columns -----------------------------------------------------------
  const anchors = [...units.keys()];
  const distinct = [...new Set(anchors.map((a) => levels.get(a) ?? 0))].sort((a, b) => a - b);
  const colIndex = new Map(distinct.map((lv, i) => [lv, i]));
  const cols = distinct.map(() => []);
  for (const a of anchors) cols[colIndex.get(levels.get(a) ?? 0)].push(a);

  const unitHeight = (a) => {
    const k = units.get(a).length;
    return k * H + (k - 1) * rowGap;
  };
  const preds = new Map(anchors.map((a) => [a, []]));
  const succs = new Map(anchors.map((a) => [a, []]));
  for (const e of execEdges) {
    const fa = anchorOf.get(e.from);
    const ta = anchorOf.get(e.to);
    if (fa !== ta && preds.has(ta) && succs.has(fa)) {
      preds.get(ta).push(fa);
      succs.get(fa).push(ta);
    }
  }

  const unitY = new Map();
  const assignY = () => {
    const heights = cols.map((c) => c.reduce((s, a) => s + unitHeight(a), 0) + Math.max(0, c.length - 1) * rowGap);
    const maxH = Math.max(...heights);
    cols.forEach((c, ci) => {
      let y = originY + (maxH - heights[ci]) / 2;
      for (const a of c) {
        unitY.set(a, y);
        y += unitHeight(a) + rowGap;
      }
    });
  };
  assignY();

  const center = (a) => unitY.get(a) + unitHeight(a) / 2;
  const reorder = (ci, neighbours) => {
    const col = cols[ci];
    const keyed = col.map((a, i) => {
      const ns = neighbours.get(a);
      const bary = ns.length > 0 ? ns.reduce((s, n) => s + center(n), 0) / ns.length : center(a);
      return { a, i, bary };
    });
    keyed.sort((p, q) => p.bary - q.bary || p.i - q.i);
    cols[ci] = keyed.map((k) => k.a);
  };
  for (let sweep = 0; sweep < 4; sweep += 1) {
    for (let ci = 1; ci < cols.length; ci += 1) {
      reorder(ci, preds);
      assignY();
    }
    for (let ci = cols.length - 2; ci >= 0; ci -= 1) {
      reorder(ci, succs);
      assignY();
    }
  }

  // --- write coordinates -------------------------------------------------
  cols.forEach((col, ci) => {
    const x = Math.round(originX + ci * (W + colGap));
    for (const a of col) {
      units.get(a).forEach((id, i) => {
        const n = byId.get(id);
        n.x = x;
        n.y = Math.round(unitY.get(a) + i * (H + rowGap));
      });
    }
  });
  return out;
}

// ---------------------------------------------------------------------------
// Factories
// ---------------------------------------------------------------------------

/**
 * Create a new node of the given role with unique id and role defaults.
 * @param {string} role
 * @param {object[]} existingNodes
 * @param {{x:number,y:number}} [pos]
 */
export function createNode(role, existingNodes, pos) {
  const r = typeof role === "string" && hasOwn(ROLES, role) ? role : "coder";
  const roleDef = ROLES[r];
  const existing = Array.isArray(existingNodes) ? existingNodes : [];
  const taken = new Set(existing.map((n) => n.id));
  let n = 1;
  while (taken.has(`${r}-${n}`)) n += 1;
  const sameRole = existing.filter((x) => x.role === r).length;
  const model = getModelById(DEFAULT_MODEL_BY_ROLE[r]);

  let x = 40;
  let y = 40;
  if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
    x = Math.round(pos.x);
    y = Math.round(pos.y);
  } else if (existing.length > 0) {
    x = Math.round(Math.max(...existing.map((e) => (Number.isFinite(e.x) ? e.x : 0))) + 300);
    y = 40;
  }

  return {
    id: `${r}-${n}`,
    label: sameRole === 0 ? titleCase(r) : `${titleCase(r)} ${sameRole + 1}`,
    role: r,
    provider: model.provider,
    model: model.id,
    route: roleDef.defaultRoute,
    x,
    y,
    avgLatencySec: model.defaultLatencySec,
    estTokensK: model.defaultTokensK,
    noRedelegationGuard: roleDef.defaultNoRedelegationGuard,
    blindReview: roleDef.defaultBlindReview,
    isolation: roleDef.defaultIsolation,
    instructions: "",
  };
}

/**
 * Create an edge, or `null` for self-loops / duplicate (from, to, kind).
 */
export function createEdge(fromId, toId, kind, existingEdges, label = "") {
  const existing = Array.isArray(existingEdges) ? existingEdges : [];
  if (typeof fromId !== "string" || typeof toId !== "string" || fromId === toId) return null;
  const k = typeof kind === "string" && hasOwn(EDGE_KINDS, kind) ? kind : "delegate";
  if (existing.some((e) => e.from === fromId && e.to === toId && e.kind === k)) return null;
  return {
    id: uniqueId("e", new Set(existing.map((e) => e.id))),
    from: fromId,
    to: toId,
    kind: k,
    label: cleanText(label, 60),
  };
}
