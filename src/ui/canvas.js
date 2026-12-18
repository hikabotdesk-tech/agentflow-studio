/**
 * AgentFlow Studio — ui/canvas.js
 *
 * High-DPI 2D canvas renderer + pointer controller for the workflow graph.
 *  - drawGraph(): pure renderer shared by the live canvas and the share-card exporter
 *  - FlowCanvasController: pan / zoom / drag / connect / select, ambient pulses,
 *    simulation packets, touch + pinch support.
 *
 * No DOM access at import time. No innerHTML anywhere.
 */

import { EDGE_KINDS, ROLES, getModelById, getProviderById } from '../core/index.js';

export const NODE_W = 210;
export const NODE_H = 92;
export const GRID = 10;
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2.5;
const NARROW_MIN_ZOOM = 0.42;

const TAU = Math.PI * 2;
const FONT_SANS = 'system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", Meiryo, sans-serif';
const FONT_MONO = 'ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, monospace';
const PORT_R = 5;
const PORT_HIT = 13;
const EDGE_KIND_ORDER = ['delegate', 'parallel', 'review', 'fallback'];

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const snap = (v) => Math.round(v / GRID) * GRID;

/* ------------------------------ colour helpers ------------------------------ */

export function providerColor(id) {
  const p = getProviderById(id);
  return p ? p.color : '#94a3b8';
}

export function providerName(id) {
  const p = getProviderById(id);
  return p ? p.shortName || p.name : String(id);
}

export function edgeColor(kind) {
  return Object.prototype.hasOwnProperty.call(EDGE_KINDS, kind) ? EDGE_KINDS[kind].color : '#94a3b8';
}

export function roleIcon(role) {
  return Object.prototype.hasOwnProperty.call(ROLES, role) ? ROLES[role].icon : '◆';
}

export function rgba(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return `rgba(148,163,184,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function nextEdgeKind(kind) {
  const i = EDGE_KIND_ORDER.indexOf(kind);
  return EDGE_KIND_ORDER[(i + 1) % EDGE_KIND_ORDER.length];
}

/* ------------------------------ geometry ------------------------------------ */

export const outPort = (n) => ({ x: n.x + NODE_W, y: n.y + NODE_H / 2 });
export const inPort = (n) => ({ x: n.x, y: n.y + NODE_H / 2 });

function bezierBetween(p0, p3) {
  const dx = p3.x - p0.x;
  const off = dx >= 0 ? clamp(dx * 0.5, 48, 190) : clamp(-dx * 0.5 + 80, 80, 260);
  return [p0, { x: p0.x + off, y: p0.y }, { x: p3.x - off, y: p3.y }, p3];
}

/** Four bezier control points from `from`'s output port to `to`'s input port. */
export function getEdgeBezierPoints(from, to) {
  return bezierBetween(outPort(from), inPort(to));
}

export function bezierPoint(pts, t) {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * pts[0].x + b * pts[1].x + c * pts[2].x + d * pts[3].x,
    y: a * pts[0].y + b * pts[1].y + c * pts[2].y + d * pts[3].y,
  };
}

function bezierTangent(pts, t) {
  const u = 1 - t;
  const a = 3 * u * u;
  const b = 6 * u * t;
  const c = 3 * t * t;
  return {
    x: a * (pts[1].x - pts[0].x) + b * (pts[2].x - pts[1].x) + c * (pts[3].x - pts[2].x),
    y: a * (pts[1].y - pts[0].y) + b * (pts[2].y - pts[1].y) + c * (pts[3].y - pts[2].y),
  };
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function distToBezier(pts, px, py) {
  let best = Infinity;
  let prev = pts[0];
  for (let i = 1; i <= 28; i += 1) {
    const cur = bezierPoint(pts, i / 28);
    best = Math.min(best, distToSegment(px, py, prev.x, prev.y, cur.x, cur.y));
    prev = cur;
  }
  return best;
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

/** Axis-aligned bounds of all nodes, or null for an empty workflow. */
export function graphBounds(wf) {
  const nodes = wf && Array.isArray(wf.nodes) ? wf.nodes : [];
  if (nodes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y - 16);
    maxX = Math.max(maxX, n.x + NODE_W);
    maxY = Math.max(maxY, n.y + NODE_H);
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

/** View that centres the graph inside a width×height box. */
export function computeFitView(wf, width, height, padding = 56, maxK = 1.4, topExtra = 0) {
  const b = graphBounds(wf);
  if (!b || width <= 0 || height <= 0) return { x: width / 2, y: height / 2, k: 1 };
  const availW = Math.max(40, width - padding * 2);
  const availH = Math.max(40, height - padding * 2 - topExtra);
  const k = clamp(Math.min(availW / b.w, availH / b.h), MIN_ZOOM, maxK);
  return {
    k,
    x: (width - b.w * k) / 2 - b.minX * k,
    y: topExtra + (height - topExtra - b.h * k) / 2 - b.minY * k,
  };
}

/* ------------------------------ canvas primitives --------------------------- */

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

export function fitText(ctx, text, maxW) {
  const s = String(text);
  if (ctx.measureText(s).width <= maxW) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${s.slice(0, mid)}…`).width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return `${s.slice(0, lo)}…`;
}

/** Draw a rounded text pill; (x, y) is the top-left. Returns the pill width. */
export function drawPill(ctx, text, x, y, o = {}) {
  const h = o.h || 16;
  const padX = o.padX === undefined ? 7 : o.padX;
  ctx.font = o.font || `600 10px ${FONT_SANS}`;
  const w = Math.ceil(ctx.measureText(text).width) + padX * 2;
  if (o.glow && o.scalePx) {
    ctx.save();
    ctx.shadowColor = o.glow;
    ctx.shadowBlur = 14 * o.scalePx;
  }
  rr(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = o.bg || 'rgba(255,255,255,0.06)';
  ctx.fill();
  if (o.glow && o.scalePx) ctx.restore();
  if (o.border) {
    ctx.lineWidth = 1;
    ctx.strokeStyle = o.border;
    ctx.stroke();
  }
  ctx.fillStyle = o.color || '#c9d3e6';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX, y + h / 2 + 0.5);
  return w;
}

function pillWidth(ctx, text, font, padX) {
  ctx.font = font;
  return Math.ceil(ctx.measureText(text).width) + padX * 2;
}

function drawShieldBadge(ctx, cx, cy) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, TAU);
  ctx.fillStyle = 'rgba(52,211,153,0.16)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(52,211,153,0.75)';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -5.2);
  ctx.lineTo(4.3, -3.5);
  ctx.lineTo(4.3, 0.8);
  ctx.quadraticCurveTo(4.3, 4.2, 0, 5.8);
  ctx.quadraticCurveTo(-4.3, 4.2, -4.3, 0.8);
  ctx.lineTo(-4.3, -3.5);
  ctx.closePath();
  ctx.fillStyle = '#34d399';
  ctx.fill();
  ctx.restore();
}

function drawBlindBadge(ctx, cx, cy) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, TAU);
  ctx.fillStyle = 'rgba(245,158,11,0.16)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(245,158,11,0.75)';
  ctx.stroke();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = '#fbbf24';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-5.4, 0);
  ctx.quadraticCurveTo(0, -5.6, 5.4, 0);
  ctx.quadraticCurveTo(0, 5.6, -5.4, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 1.6, 0, TAU);
  ctx.fillStyle = '#fbbf24';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-4.6, 4.6);
  ctx.lineTo(4.6, -4.6);
  ctx.strokeStyle = '#090b10';
  ctx.lineWidth = 3.2;
  ctx.stroke();
  ctx.strokeStyle = '#fb7185';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

function drawCheckBadge(ctx, cx, cy, color) {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, 9.5, 0, TAU);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(cx - 4.2, cy + 0.2);
  ctx.lineTo(cx - 1.2, cy + 3.2);
  ctx.lineTo(cx + 4.4, cy - 3.2);
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#04120c';
  ctx.stroke();
}

/* ------------------------------ frame normalisation ------------------------- */

/**
 * Normalise a getSimulationFrame() result into lookup-friendly structures.
 * Tolerates both plain-object and Map node-state tables.
 */
export function normalizeFrame(frame) {
  if (!frame) return null;
  const nodes = new Map();
  const put = (id, v) => {
    if (id === undefined || id === null) return;
    if (typeof v === 'string') nodes.set(id, { state: v, progress: v === 'done' || v === 'fallback_done' ? 1 : 0 });
    else if (v && typeof v === 'object') {
      nodes.set(id, { state: v.state || v.status || 'idle', progress: clamp(Number(v.progress) || 0, 0, 1) });
    }
  };
  const ns = frame.nodeStates;
  if (ns instanceof Map) ns.forEach((v, k) => put(k, v));
  else if (ns && typeof ns === 'object') Object.keys(ns).forEach((k) => put(k, ns[k]));
  const packets = [];
  for (const p of Array.isArray(frame.activePackets) ? frame.activePackets : []) {
    if (p && p.edgeId !== undefined) packets.push({ edgeId: p.edgeId, t: clamp(Number(p.t) || 0, 0, 1), kind: p.kind });
  }
  return { nodes, packets };
}

/* ------------------------------ the renderer -------------------------------- */

/**
 * Draw the graph. `o` options:
 *  view{x,y,k}, width, height, dpr, time, background, grid, ambient, showPorts,
 *  selection{type,id}, hoverNodeId, hoverEdgeId, hoverPortNodeId, connectTargetId,
 *  highlight:Set, frame (normalised), linkPreview{fromId,x,y}, labels{rateLimit,fallback,kind(fn)}
 */
export function drawGraph(ctx, wf, o) {
  const view = o.view || { x: 0, y: 0, k: 1 };
  const k = view.k;
  const time = o.time || 0;
  const scalePx = (o.dpr || 1) * k;
  const nodes = wf && Array.isArray(wf.nodes) ? wf.nodes : [];
  const edges = wf && Array.isArray(wf.edges) ? wf.edges : [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const frame = o.frame || null;
  const highlight = o.highlight || new Set();
  const labels = o.labels || {};
  const kindLabel = typeof labels.kind === 'function' ? labels.kind : (kind) => kind;

  if (o.background) drawBackground(ctx, o.width, o.height, view, o.grid !== false);

  ctx.save();
  ctx.translate(view.x, view.y);
  ctx.scale(k, k);

  /* geometry */
  const geom = new Map();
  for (const e of edges) {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (a && b) geom.set(e.id, getEdgeBezierPoints(a, b));
  }
  const activeEdges = new Set(frame ? frame.packets.map((p) => p.edgeId) : []);

  /* wires */
  for (const e of edges) {
    const pts = geom.get(e.id);
    if (!pts) continue;
    drawWire(ctx, e, pts, {
      selected: o.selection && o.selection.type === 'edge' && o.selection.id === e.id,
      hover: o.hoverEdgeId === e.id,
      active: activeEdges.has(e.id),
      simulating: !!frame,
      time,
      scalePx,
    });
  }

  /* ambient dots / simulation packets */
  if (frame) {
    for (const p of frame.packets) {
      const pts = geom.get(p.edgeId);
      const edge = edges.find((e) => e.id === p.edgeId);
      if (pts) drawPacket(ctx, pts, p.t, edgeColor(p.kind || (edge && edge.kind)), scalePx);
    }
  } else if (o.ambient) {
    for (const e of edges) {
      const pts = geom.get(e.id);
      if (pts) drawAmbient(ctx, e, pts, time);
    }
  }

  /* nodes */
  for (const n of nodes) {
    drawNode(ctx, n, {
      time,
      scalePx,
      selected: !!o.selection && o.selection.type === 'node' && o.selection.id === n.id,
      hover: o.hoverNodeId === n.id,
      highlighted: highlight.has(n.id),
      state: frame ? frame.nodes.get(n.id) || { state: 'idle', progress: 0 } : null,
      showPorts: o.showPorts !== false,
      portHover: o.hoverPortNodeId === n.id,
      connectTarget: o.connectTargetId === n.id,
      connecting: !!o.linkPreview,
      labels,
    });
  }

  /* edge labels on top of nodes */
  for (const e of edges) {
    const pts = geom.get(e.id);
    if (!pts) continue;
    const mid = bezierPoint(pts, 0.5);
    const text = e.label ? `${kindLabel(e.kind)} · ${e.label}` : kindLabel(e.kind);
    const col = edgeColor(e.kind);
    const sel = o.selection && o.selection.type === 'edge' && o.selection.id === e.id;
    ctx.font = `700 10px ${FONT_SANS}`;
    const w = Math.ceil(ctx.measureText(text).width) + 14;
    drawPill(ctx, text, mid.x - w / 2, mid.y - 9, {
      h: 18,
      font: `700 10px ${FONT_SANS}`,
      bg: sel ? rgba(col, 0.38) : 'rgba(10,13,20,0.92)',
      border: rgba(col, sel ? 1 : 0.65),
      color: sel ? '#ffffff' : col,
      glow: sel ? col : null,
      scalePx,
    });
  }

  /* link preview while dragging from an output port */
  if (o.linkPreview) {
    const from = byId.get(o.linkPreview.fromId);
    if (from) {
      const pts = bezierBetween(outPort(from), { x: o.linkPreview.x, y: o.linkPreview.y });
      ctx.save();
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.setLineDash([7, 6]);
      ctx.lineDashOffset = -time * 30;
      ctx.strokeStyle = o.connectTargetId ? '#34d399' : '#38bdf8';
      ctx.shadowColor = ctx.strokeStyle;
      ctx.shadowBlur = 12 * scalePx;
      strokeBezier(ctx, pts);
      ctx.restore();
    }
  }

  ctx.restore();
}

function strokeBezier(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  ctx.bezierCurveTo(pts[1].x, pts[1].y, pts[2].x, pts[2].y, pts[3].x, pts[3].y);
  ctx.stroke();
}

function drawBackground(ctx, w, h, view, grid) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#0b0f18');
  g.addColorStop(1, '#080a10');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const glow = ctx.createRadialGradient(w * 0.5, h * 0.4, 10, w * 0.5, h * 0.4, Math.max(w, h) * 0.7);
  glow.addColorStop(0, 'rgba(56,189,248,0.07)');
  glow.addColorStop(1, 'rgba(56,189,248,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  if (!grid) return;
  let step = 24 * view.k;
  while (step < 12) step *= 2;
  const ox = ((view.x % step) + step) % step;
  const oy = ((view.y % step) + step) % step;
  ctx.fillStyle = 'rgba(148,163,184,0.2)';
  const s = Math.max(1, Math.min(2, view.k * 1.4));
  for (let x = ox; x < w; x += step) {
    for (let y = oy; y < h; y += step) ctx.fillRect(x - s / 2, y - s / 2, s, s);
  }
}

function drawWire(ctx, e, pts, st) {
  const col = edgeColor(e.kind);
  const dashed = e.kind === 'fallback';
  const width = st.selected ? 3.6 : st.hover ? 3.1 : st.active ? 3.2 : 2.2;
  const alpha = st.active || st.selected || st.hover ? 1 : st.simulating ? 0.5 : 0.82;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (dashed) {
    ctx.setLineDash([9, 7]);
    ctx.lineDashOffset = -st.time * 22;
  }
  if (st.selected || st.active || st.hover) {
    ctx.shadowColor = col;
    ctx.shadowBlur = (st.selected ? 16 : 12) * st.scalePx;
  }
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = col;
  ctx.lineWidth = width;
  strokeBezier(ctx, pts);
  ctx.restore();

  /* arrow head */
  const tip = pts[3];
  const tan = bezierTangent(pts, 1);
  const ang = Math.atan2(tan.y, tan.x);
  const len = 9;
  ctx.save();
  ctx.translate(tip.x - Math.cos(ang) * (PORT_R + 2), tip.y - Math.sin(ang) * (PORT_R + 2));
  ctx.rotate(ang);
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-len, -len * 0.5);
  ctx.lineTo(-len, len * 0.5);
  ctx.closePath();
  ctx.fillStyle = col;
  ctx.fill();
  ctx.restore();
}

function drawAmbient(ctx, e, pts, time) {
  const col = edgeColor(e.kind);
  const seed = hashStr(e.id);
  const count = e.kind === 'fallback' ? 1 : 2;
  const speed = e.kind === 'fallback' ? 0.07 : 0.15;
  for (let j = 0; j < count; j += 1) {
    const t = (time * speed + seed + j / count) % 1;
    const p = bezierPoint(pts, t);
    const a = Math.sin(Math.PI * t);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.6, 0, TAU);
    ctx.fillStyle = rgba(col, 0.15 + 0.5 * a);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(p.x, p.y, 6, 0, TAU);
    ctx.fillStyle = rgba(col, 0.08 * a);
    ctx.fill();
  }
}

function drawPacket(ctx, pts, t, color, scalePx) {
  const TRAIL = 11;
  for (let s = TRAIL; s >= 0; s -= 1) {
    const tt = t - s * 0.02;
    if (tt < 0) continue;
    const p = bezierPoint(pts, tt);
    const f = 1 - s / (TRAIL + 1);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.4 + 3.4 * f, 0, TAU);
    ctx.fillStyle = rgba(color, 0.12 + 0.7 * f * f);
    ctx.fill();
  }
  const head = bezierPoint(pts, t);
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 18 * scalePx;
  ctx.beginPath();
  ctx.arc(head.x, head.y, 4.6, 0, TAU);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(head.x, head.y, 2.6, 0, TAU);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawNode(ctx, n, st) {
  const x = n.x;
  const y = n.y;
  const col = providerColor(n.provider);
  const roleCol = Object.prototype.hasOwnProperty.call(ROLES, n.role) ? ROLES[n.role].color : col;
  const state = st.state ? st.state.state : null;
  const pulse = 0.5 + 0.5 * Math.sin(st.time * 5);
  const labels = st.labels || {};

  let ring = null;
  let ringGlow = 0;
  if (st.highlighted) {
    ring = '#fde68a';
    ringGlow = 14 + 8 * pulse;
  }
  if (st.selected) {
    ring = '#e0f2fe';
    ringGlow = 18;
  } else if (st.hover && !ring) {
    ring = rgba(col, 0.9);
    ringGlow = 10;
  }
  if (state === 'running') {
    ring = ring || col;
    ringGlow = Math.max(ringGlow, 16 + 14 * pulse);
  } else if (state === 'rate_limited') {
    ring = '#f43f5e';
    ringGlow = 16 + 14 * pulse;
  } else if (state === 'fallback_running') {
    ring = '#fbbf24';
    ringGlow = 16 + 14 * pulse;
  } else if (state === 'fallback_done') {
    ring = '#fb7185';
    ringGlow = 12;
  } else if (state === 'done' && !ring) {
    ring = rgba('#34d399', 0.85);
    ringGlow = 8;
  }

  /* drop shadow + body */
  ctx.save();
  if (ring) {
    ctx.shadowColor = ring;
    ctx.shadowBlur = ringGlow * st.scalePx;
  } else {
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 14 * st.scalePx;
    ctx.shadowOffsetY = 5 * st.scalePx;
  }
  rr(ctx, x, y, NODE_W, NODE_H, 14);
  const body = ctx.createLinearGradient(0, y, 0, y + NODE_H);
  body.addColorStop(0, 'rgba(31,40,60,0.97)');
  body.addColorStop(1, 'rgba(16,21,33,0.98)');
  ctx.fillStyle = body;
  ctx.fill();
  ctx.restore();

  /* border */
  rr(ctx, x, y, NODE_W, NODE_H, 14);
  ctx.lineWidth = ring ? 2.2 : 1.2;
  ctx.strokeStyle = ring || rgba(col, 0.38);
  ctx.stroke();

  /* provider colour bar */
  ctx.save();
  rr(ctx, x, y, NODE_W, NODE_H, 14);
  ctx.clip();
  const bar = ctx.createLinearGradient(x, 0, x + NODE_W, 0);
  bar.addColorStop(0, col);
  bar.addColorStop(1, rgba(roleCol, 0.9));
  ctx.fillStyle = bar;
  ctx.fillRect(x, y, NODE_W, 5);
  /* progress bar */
  if (st.state && st.state.progress > 0) {
    const prog = clamp(st.state.progress, 0, 1);
    const pc =
      state === 'rate_limited' ? '#f43f5e' : state === 'fallback_running' || state === 'fallback_done' ? '#fbbf24' : state === 'done' ? '#34d399' : col;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(x, y + NODE_H - 5, NODE_W, 5);
    ctx.fillStyle = pc;
    ctx.fillRect(x, y + NODE_H - 5, NODE_W * prog, 5);
  }
  ctx.restore();

  /* role icon + label */
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `18px ${FONT_SANS}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(roleIcon(n.role), x + 13, y + 28);
  const badges = (n.noRedelegationGuard ? 1 : 0) + (n.blindReview ? 1 : 0);
  ctx.font = `700 14px ${FONT_SANS}`;
  ctx.fillStyle = '#f4f7fd';
  ctx.fillText(fitText(ctx, n.label, NODE_W - 46 - badges * 24 - 8), x + 40, y + 28);

  /* badges (top right, inside) */
  let bx = x + NODE_W - 20;
  if (n.noRedelegationGuard) {
    drawShieldBadge(ctx, bx, y + 28);
    bx -= 24;
  }
  if (n.blindReview) drawBlindBadge(ctx, bx, y + 28);

  /* model badge */
  const model = getModelById(n.model);
  const modelText = model ? model.label : String(n.model || '');
  ctx.font = `600 11px ${FONT_SANS}`;
  const mw = Math.min(NODE_W - 24, Math.ceil(ctx.measureText(modelText).width) + 27);
  rr(ctx, x + 12, y + 43, mw, 19, 9.5);
  ctx.fillStyle = rgba(col, 0.16);
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = rgba(col, 0.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + 22, y + 52.5, 3.2, 0, TAU);
  ctx.fillStyle = col;
  ctx.fill();
  ctx.fillStyle = '#e2e8f6';
  ctx.fillText(fitText(ctx, modelText, mw - 27), x + 31, y + 53);

  /* micro pills */
  let px = x + 12;
  const font = `600 9.5px ${FONT_MONO}`;
  px += drawPill(ctx, n.route, px, y + 68, { h: 15, font, color: '#9fb0cb', bg: 'rgba(148,163,184,0.1)', padX: 6 }) + 5;
  drawPill(ctx, n.isolation, px, y + 68, { h: 15, font, color: '#9fb0cb', bg: 'rgba(148,163,184,0.1)', padX: 6 });

  /* ports */
  if (st.showPorts) {
    const outR = st.portHover ? 8 : PORT_R;
    const op = outPort(n);
    ctx.save();
    if (st.portHover) {
      ctx.shadowColor = col;
      ctx.shadowBlur = 14 * st.scalePx;
    }
    ctx.beginPath();
    ctx.arc(op.x, op.y, outR, 0, TAU);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#090b10';
    ctx.stroke();
    ctx.restore();

    const inR = st.connectTarget ? 8 : st.connecting ? 6.5 : PORT_R;
    const ip = inPort(n);
    ctx.save();
    if (st.connectTarget) {
      ctx.shadowColor = '#34d399';
      ctx.shadowBlur = 16 * st.scalePx;
    }
    ctx.beginPath();
    ctx.arc(ip.x, ip.y, inR, 0, TAU);
    ctx.fillStyle = st.connectTarget ? '#34d399' : '#0e1220';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = st.connectTarget ? '#d1fae5' : col;
    ctx.stroke();
    ctx.restore();
  }

  /* simulation status badges */
  if (state === 'done' || state === 'fallback_done') drawCheckBadge(ctx, x + NODE_W, y, state === 'done' ? '#34d399' : '#fb7185');
  if (state === 'rate_limited') {
    const rlText = labels.rateLimit || '429 RATE LIMIT';
    drawPill(ctx, rlText, x + NODE_W - pillWidth(ctx, rlText, `800 11px ${FONT_SANS}`, 9), y - 24, {
      h: 20,
      padX: 9,
      font: `800 11px ${FONT_SANS}`,
      bg: `rgba(244,63,94,${0.55 + 0.4 * pulse})`,
      border: '#fecdd3',
      color: '#ffffff',
      glow: '#f43f5e',
      scalePx: st.scalePx,
    });
  } else if (state === 'fallback_running' || state === 'fallback_done') {
    const fbText = labels.fallback || 'FALLBACK';
    drawPill(ctx, fbText, x + NODE_W - pillWidth(ctx, fbText, `800 11px ${FONT_SANS}`, 9), y - 24, {
      h: 20,
      padX: 9,
      font: `800 11px ${FONT_SANS}`,
      bg: `rgba(245,158,11,${0.5 + 0.4 * pulse})`,
      border: '#fde68a',
      color: '#1a1204',
      glow: '#f59e0b',
      scalePx: st.scalePx,
    });
  }
}

/* ============================== controller ================================== */

export class FlowCanvasController {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{callbacks?:object, labels?:object}} [options]
   * callbacks: onSelect(sel|null), onBeforeMutate(), onCommit(reason), onConnect(fromId,toId), onCycleEdge(edgeId)
   */
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cb = options.callbacks || {};
    this.labels = options.labels || {};
    this.wf = { nodes: [], edges: [] };
    this.view = { x: 0, y: 0, k: 1 };
    this.targetView = null;
    this.selection = null;
    this.highlight = new Set();
    this.frame = null;
    this.hover = { nodeId: null, edgeId: null, portNodeId: null };
    this.drag = null;
    this.pointers = new Map();
    this.lastTap = { key: '', t: 0 };
    this.caption = null;
    this.brandMark = false;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.dirty = true;
    this.needsFit = true;
    this.visible = true;
    this.raf = 0;
    this.lastDraw = 0;
    this.lastTs = 0;
    this.reduceMotion = false;
    this.topInset = 44;
    this._bind();
  }

  /* ----------------------------- lifecycle ----------------------------- */

  _bind() {
    const c = this.canvas;
    this._onDown = (e) => this._pointerDown(e);
    this._onMove = (e) => this._pointerMove(e);
    this._onUp = (e) => this._pointerUp(e);
    this._onCancel = (e) => this._pointerUp(e, true);
    this._onWheel = (e) => this._wheel(e);
    this._onKey = (e) => this._keyDown(e);
    this._onLeave = () => {
      if (!this.drag) this._setHover(null, null, null);
    };
    c.addEventListener('pointerdown', this._onDown);
    c.addEventListener('pointermove', this._onMove);
    c.addEventListener('pointerup', this._onUp);
    c.addEventListener('pointercancel', this._onCancel);
    c.addEventListener('pointerleave', this._onLeave);
    c.addEventListener('wheel', this._onWheel, { passive: false });
    c.addEventListener('keydown', this._onKey);
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    if (typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reduceMotion = mq.matches;
      mq.addEventListener?.('change', (e) => {
        this.reduceMotion = e.matches;
        this.dirty = true;
      });
    }
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(c);
    }
    if (typeof IntersectionObserver !== 'undefined') {
      this._io = new IntersectionObserver((entries) => {
        this.visible = entries.some((en) => en.isIntersecting);
        if (this.visible) this.dirty = true;
      });
      this._io.observe(c);
    }
    this.resize();
    this.start();
  }

  start() {
    if (this.raf) return;
    const loop = (ts) => {
      this.raf = requestAnimationFrame(loop);
      this._tick(ts);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  destroy() {
    this.stop();
    const c = this.canvas;
    c.removeEventListener('pointerdown', this._onDown);
    c.removeEventListener('pointermove', this._onMove);
    c.removeEventListener('pointerup', this._onUp);
    c.removeEventListener('pointercancel', this._onCancel);
    c.removeEventListener('pointerleave', this._onLeave);
    c.removeEventListener('wheel', this._onWheel);
    c.removeEventListener('keydown', this._onKey);
    if (this._ro) this._ro.disconnect();
    if (this._io) this._io.disconnect();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(0, Math.floor(rect.width));
    const h = Math.max(0, Math.floor(rect.height));
    const dpr = clamp(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 1, 3);
    if (w === this.width && h === this.height && dpr === this.dpr) return;
    this.width = w;
    this.height = h;
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    if (this.needsFit && w > 0 && h > 0 && this.wf.nodes.length > 0) {
      this.fitView(false);
      this.needsFit = false;
    }
    this.dirty = true;
  }

  /* ------------------------------ state setters ------------------------ */

  setWorkflow(wf, { fit = false } = {}) {
    this.wf = wf;
    if (fit) {
      if (this.width > 0 && this.height > 0) this.fitView(false);
      else this.needsFit = true;
    }
    this.dirty = true;
  }

  setSelection(sel) {
    this.selection = sel && sel.id ? { type: sel.type, id: sel.id } : null;
    this.dirty = true;
  }

  setHighlight(ids) {
    this.highlight = new Set(ids || []);
    this.dirty = true;
  }

  setSimFrame(frame) {
    this.frame = normalizeFrame(frame);
    this.dirty = true;
  }

  setLabels(labels) {
    this.labels = labels || {};
    this.dirty = true;
  }

  /** Caption pill + watermark used while recording the demo clip. */
  setCaption(text, brandMark = this.brandMark) {
    this.caption = text || null;
    this.brandMark = !!brandMark;
    this.dirty = true;
  }

  requestRender() {
    this.dirty = true;
  }

  /* --------------------------------- view ------------------------------ */

  fitView(animated = true) {
    const narrow = this.width <= 640;
    let target = computeFitView(this.wf, this.width, this.height, narrow ? 20 : 56, 1.4, narrow ? 84 : this.topInset);
    const b = graphBounds(this.wf);
    if (narrow && b && target.k < NARROW_MIN_ZOOM) {
      // keep nodes legible on phones: anchor the left edge and let the user pan
      const k = NARROW_MIN_ZOOM;
      target = { k, x: 16 - b.minX * k, y: 84 + (this.height - 84 - b.h * k) / 2 - b.minY * k };
    }
    if (animated && !this.reduceMotion) this.targetView = target;
    else {
      this.view = target;
      this.targetView = null;
    }
    this.dirty = true;
  }

  zoomBy(factor, cx = this.width / 2, cy = this.height / 2) {
    const base = this.targetView || this.view;
    const k = clamp(base.k * factor, MIN_ZOOM, MAX_ZOOM);
    const f = k / base.k;
    const next = { k, x: cx - (cx - base.x) * f, y: cy - (cy - base.y) * f };
    if (this.reduceMotion) {
      this.view = next;
      this.targetView = null;
    } else this.targetView = next;
    this.dirty = true;
  }

  /** World coordinates of the visible canvas centre. */
  viewCenterWorld() {
    return this.screenToWorld(this.width / 2, this.height / 2);
  }

  screenToWorld(sx, sy) {
    return { x: (sx - this.view.x) / this.view.k, y: (sy - this.view.y) / this.view.k };
  }

  _local(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  /* ------------------------------- hit testing ------------------------- */

  /** Map client coordinates to what lies underneath. */
  hitTest(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    return this._hitLocal(clientX - r.left, clientY - r.top);
  }

  _hitLocal(sx, sy) {
    const w = this.screenToWorld(sx, sy);
    const k = this.view.k;
    const nodes = this.wf.nodes || [];
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const op = outPort(nodes[i]);
      if (Math.hypot(w.x - op.x, w.y - op.y) <= Math.max(PORT_HIT, 22 / Math.max(k, 0.25))) {
        return { type: 'port', nodeId: nodes[i].id, port: 'out', world: w };
      }
    }
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const n = nodes[i];
      if (w.x >= n.x && w.x <= n.x + NODE_W && w.y >= n.y && w.y <= n.y + NODE_H) return { type: 'node', nodeId: n.id, world: w };
    }
    const byId = new Map(nodes.map((n) => [n.id, n]));
    let best = null;
    let bestD = 9 / k;
    for (const e of this.wf.edges || []) {
      const a = byId.get(e.from);
      const b = byId.get(e.to);
      if (!a || !b) continue;
      const d = distToBezier(getEdgeBezierPoints(a, b), w.x, w.y);
      if (d <= bestD) {
        bestD = d;
        best = e.id;
      }
    }
    if (best) return { type: 'edge', edgeId: best, world: w };
    return { type: 'none', world: w };
  }

  /* ------------------------------ interaction -------------------------- */

  _setHover(nodeId, edgeId, portNodeId) {
    const h = this.hover;
    if (h.nodeId === nodeId && h.edgeId === edgeId && h.portNodeId === portNodeId) return;
    this.hover = { nodeId, edgeId, portNodeId };
    this.dirty = true;
  }

  _cursor(name) {
    if (this.canvas.style.cursor !== name) this.canvas.style.cursor = name;
  }

  _select(sel) {
    this.setSelection(sel);
    if (this.cb.onSelect) this.cb.onSelect(sel);
  }

  _pointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.canvas.focus({ preventScroll: true });
    const p = this._local(e);
    this.pointers.set(e.pointerId, p);
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic events may not be capturable */
    }
    this.targetView = null;

    if (this.pointers.size === 2) {
      if (this.drag && this.drag.mode === 'node' && this.drag.started && this.cb.onCommit) {
        this.cb.onCommit('move');
      }
      const [a, b] = [...this.pointers.values()];
      this.drag = { mode: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, k0: this.view.k, view0: { ...this.view } };
      return;
    }

    const hit = this._hitLocal(p.x, p.y);
    const base = { sx: p.x, sy: p.y, moved: false, view0: { ...this.view } };
    if (hit.type === 'port') {
      this._select({ type: 'node', id: hit.nodeId });
      this.drag = { ...base, mode: 'connect', fromId: hit.nodeId, targetId: null, world: hit.world };
    } else if (hit.type === 'node') {
      const n = this.wf.nodes.find((x) => x.id === hit.nodeId);
      this._select({ type: 'node', id: hit.nodeId });
      this.drag = { ...base, mode: 'node', nodeId: hit.nodeId, ox: hit.world.x - n.x, oy: hit.world.y - n.y, started: false };
      this._cursor('grabbing');
    } else if (hit.type === 'edge') {
      this._select({ type: 'edge', id: hit.edgeId });
      this.drag = { ...base, mode: 'edge', edgeId: hit.edgeId };
    } else {
      this.drag = { ...base, mode: 'pan' };
      this._cursor('grabbing');
    }
    this.dirty = true;
  }

  _pointerMove(e) {
    const p = this._local(e);
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
    const d = this.drag;

    if (!d) {
      const hit = this._hitLocal(p.x, p.y);
      this._setHover(
        hit.type === 'node' || hit.type === 'port' ? hit.nodeId : null,
        hit.type === 'edge' ? hit.edgeId : null,
        hit.type === 'port' ? hit.nodeId : null,
      );
      this._cursor(hit.type === 'port' ? 'crosshair' : hit.type === 'node' ? 'move' : hit.type === 'edge' ? 'pointer' : 'grab');
      return;
    }

    if (d.mode === 'pinch') {
      if (this.pointers.size < 2) return;
      const [a, b] = [...this.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const k = clamp(d.k0 * (dist / d.dist), MIN_ZOOM, MAX_ZOOM);
      const f = k / d.view0.k;
      this.view = { k, x: cx - (cx - d.view0.x) * f, y: cy - (cy - d.view0.y) * f };
      this.dirty = true;
      return;
    }

    const dx = p.x - d.sx;
    const dy = p.y - d.sy;
    if (!d.moved && Math.hypot(dx, dy) > 3) d.moved = true;

    if (d.mode === 'pan') {
      this.view = { k: this.view.k, x: d.view0.x + dx, y: d.view0.y + dy };
    } else if (d.mode === 'node' && d.moved) {
      const n = this.wf.nodes.find((x) => x.id === d.nodeId);
      if (!n) return;
      if (!d.started) {
        d.started = true;
        if (this.cb.onBeforeMutate) this.cb.onBeforeMutate();
      }
      const w = this.screenToWorld(p.x, p.y);
      n.x = snap(w.x - d.ox);
      n.y = snap(w.y - d.oy);
    } else if (d.mode === 'connect') {
      const w = this.screenToWorld(p.x, p.y);
      d.world = w;
      const hit = this._hitLocal(p.x, p.y);
      const tid = hit.type === 'node' || hit.type === 'port' ? hit.nodeId : null;
      d.targetId = tid && tid !== d.fromId ? tid : null;
      this._cursor(d.targetId ? 'copy' : 'crosshair');
    }
    this.dirty = true;
  }

  _pointerUp(e, cancelled = false) {
    this.pointers.delete(e.pointerId);
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* not captured */
    }
    const d = this.drag;
    if (!d) return;
    if (d.mode === 'pinch') {
      if (this.pointers.size < 2) this.drag = null;
      return;
    }
    this.drag = null;
    this._cursor('grab');

    if (d.mode === 'node' && d.started && this.cb.onCommit) this.cb.onCommit('move');
    if (!cancelled) {
      if (d.mode === 'connect' && d.targetId && this.cb.onConnect) this.cb.onConnect(d.fromId, d.targetId);
      if (d.mode === 'pan' && !d.moved) {
        if (this._isDoubleTap('empty', '')) this.fitView(true);
        else this._select(null);
      }
      if (d.mode === 'edge' && !d.moved && this._isDoubleTap('edge', d.edgeId) && this.cb.onCycleEdge) this.cb.onCycleEdge(d.edgeId);
    }
    this.dirty = true;
  }

  _isDoubleTap(type, id) {
    const key = `${type}:${id}`;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dbl = this.lastTap.key === key && now - this.lastTap.t < 380;
    this.lastTap = dbl ? { key: '', t: 0 } : { key, t: now };
    return dbl;
  }

  _wheel(e) {
    e.preventDefault();
    const p = this._local(e);
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    const factor = Math.exp(-clamp(delta, -240, 240) * 0.0016);
    const k = clamp(this.view.k * factor, MIN_ZOOM, MAX_ZOOM);
    const f = k / this.view.k;
    this.view = { k, x: p.x - (p.x - this.view.x) * f, y: p.y - (p.y - this.view.y) * f };
    this.targetView = null;
    this.dirty = true;
  }

  _keyDown(e) {
    if (e.key === 'Escape' && this.drag) {
      this.drag = null;
      this.dirty = true;
      return;
    }
    const sel = this.selection;
    if (!sel || sel.type !== 'node' || !e.key.startsWith('Arrow')) return;
    const n = this.wf.nodes.find((x) => x.id === sel.id);
    if (!n) return;
    e.preventDefault();
    const step = e.shiftKey ? GRID * 5 : GRID;
    if (this.cb.onBeforeMutate) this.cb.onBeforeMutate();
    if (e.key === 'ArrowLeft') n.x -= step;
    else if (e.key === 'ArrowRight') n.x += step;
    else if (e.key === 'ArrowUp') n.y -= step;
    else n.y += step;
    if (this.cb.onCommit) this.cb.onCommit('move');
    this.dirty = true;
  }

  /* -------------------------------- render ----------------------------- */

  _tick(ts) {
    if (!this.visible || this.width === 0 || this.height === 0) return;
    const dt = this.lastTs ? Math.min(0.1, (ts - this.lastTs) / 1000) : 0.016;
    this.lastTs = ts;

    let animating = false;
    if (this.targetView) {
      const f = 1 - Math.exp(-dt * 11);
      const v = this.view;
      const t = this.targetView;
      v.x += (t.x - v.x) * f;
      v.y += (t.y - v.y) * f;
      v.k += (t.k - v.k) * f;
      if (Math.abs(t.x - v.x) < 0.3 && Math.abs(t.y - v.y) < 0.3 && Math.abs(t.k - v.k) < 0.001) {
        this.view = { ...t };
        this.targetView = null;
      }
      animating = true;
    }
    const live = !!this.frame || !!this.drag || animating || !!this.caption;
    const ambient = !this.reduceMotion && (this.wf.edges || []).length > 0;
    if (!this.dirty && !live && !ambient) return;
    if (!this.dirty && !live && ts - this.lastDraw < 33) return;
    this.lastDraw = ts;
    this.dirty = false;
    this._draw(ts / 1000, ambient);
  }

  _draw(time, ambient) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const d = this.drag;
    const connect = d && d.mode === 'connect' ? d : null;
    drawGraph(ctx, this.wf, {
      view: this.view,
      width: this.width,
      height: this.height,
      dpr: this.dpr,
      time,
      background: true,
      grid: true,
      ambient: ambient && !this.frame,
      showPorts: true,
      selection: this.selection,
      hoverNodeId: this.hover.nodeId,
      hoverEdgeId: this.hover.edgeId,
      hoverPortNodeId: this.hover.portNodeId,
      connectTargetId: connect ? connect.targetId : null,
      highlight: this.highlight,
      frame: this.frame,
      linkPreview: connect ? { fromId: connect.fromId, x: connect.world.x, y: connect.world.y } : null,
      labels: this.labels,
    });
    if (this.caption) this._drawCaption(ctx);
    if (this.brandMark) this._drawBrand(ctx);
  }

  _drawCaption(ctx) {
    ctx.save();
    ctx.font = `700 16px ${FONT_SANS}`;
    const w = Math.ceil(ctx.measureText(this.caption).width) + 36;
    const x = (this.width - w) / 2;
    const y = this.height - 58;
    rr(ctx, x, y, w, 36, 18);
    ctx.fillStyle = 'rgba(9,11,16,0.86)';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(56,189,248,0.7)';
    ctx.stroke();
    ctx.fillStyle = '#f1f5ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.caption, this.width / 2, y + 18.5);
    ctx.restore();
  }

  _drawBrand(ctx) {
    ctx.save();
    ctx.font = `800 13px ${FONT_SANS}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(226,232,246,0.85)';
    ctx.fillText(this.labels.brand || 'AgentFlow Studio', this.width - 16, 22);
    ctx.restore();
  }
}
