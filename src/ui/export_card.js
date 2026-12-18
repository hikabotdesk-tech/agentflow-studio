/**
 * AgentFlow Studio — ui/export_card.js
 *
 * - renderShareCard / downloadShareCardPng: 1600×900 X (Twitter) showcase card
 * - recordDemoClip: scripted 6-second WebM of the live canvas (parallel run, then a 429 fallback demo)
 * - downloadBlob / downloadText helpers
 *
 * No DOM access at import time. No network, no innerHTML.
 */

import { simulateWorkflow, getSimulationFrame } from '../core/index.js';
import { drawGraph, computeFitView, providerColor, providerName, rgba, fitText, drawPill, edgeColor } from './canvas.js';
import { t } from './i18n.js';

export const CARD_WIDTH = 1600;
export const CARD_HEIGHT = 900;
export const CLIP_DURATION_S = 6;
export const SITE_URL = 'hikabotdesk-tech.github.io/agentflow-studio';

const FONT_SANS = 'system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", Meiryo, sans-serif';
const FONT_MONO = 'ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, monospace';
const GRADE_COLOR = { S: '#67e8f9', A: '#34d399', B: '#a3e635', C: '#f59e0b', D: '#fb7185' };
const KIND_ORDER = ['delegate', 'parallel', 'review', 'fallback'];

/* ------------------------------ file helpers ------------------------------ */

export function slugify(name, fallback = 'workflow') {
  const s = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return s || fallback;
}

/** Trigger a browser download for a Blob. */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function downloadText(text, filename, mime = 'text/plain;charset=utf-8') {
  downloadBlob(new Blob([text], { type: mime }), filename);
}

/* ------------------------- markdown syntax tinting -------------------------- */

/**
 * Split one Markdown line into coloured runs: [{ text, color, bold }].
 * Pure and DOM-free so it can be tested.
 */
export function tokenizeMdLine(line) {
  const base = '#c9d3e6';
  const heading = /^(#{1,6})(\s.*)?$/.exec(line);
  if (heading) return [{ text: line, color: '#38bdf8', bold: true }];
  const out = [];
  let rest = line;
  const bullet = /^(\s*)([-*]|\d+\.)(\s+)/.exec(rest);
  if (bullet) {
    out.push({ text: bullet[1], color: base, bold: false });
    out.push({ text: bullet[2], color: '#f59e0b', bold: true });
    out.push({ text: bullet[3], color: base, bold: false });
    rest = rest.slice(bullet[0].length);
  }
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)/g;
  let last = 0;
  let m;
  while ((m = re.exec(rest)) !== null) {
    if (m.index > last) out.push({ text: rest.slice(last, m.index), color: base, bold: false });
    if (m[1]) out.push({ text: m[1], color: '#34d399', bold: false });
    else out.push({ text: m[2], color: '#f8fafc', bold: true });
    last = m.index + m[0].length;
  }
  if (last < rest.length) out.push({ text: rest.slice(last), color: base, bold: false });
  return out;
}

/** First `max` lines of a Markdown document, collapsing runs of blank lines. */
export function snippetLines(text, max = 16) {
  const out = [];
  let blank = false;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    if (line === '') {
      if (out.length === 0 || blank) continue;
      blank = true;
    } else blank = false;
    out.push(line);
    if (out.length >= max) break;
  }
  return out;
}

/* ----------------------------- share card ---------------------------------- */

function rrPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawLogo(ctx, x, y, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 64, s / 64);
  const bg = ctx.createLinearGradient(0, 0, 64, 64);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(1, '#090b10');
  rrPath(ctx, 0, 0, 64, 64, 14);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#1e293b';
  ctx.stroke();
  const wire = ctx.createLinearGradient(12, 32, 52, 32);
  wire.addColorStop(0, '#38bdf8');
  wire.addColorStop(0.5, '#a78bfa');
  wire.addColorStop(1, '#f59e0b');
  ctx.strokeStyle = wire;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (const [a, b, c, d, e2, f] of [
    [18, 32, 26, 32, 26, 18],
    [18, 32, 26, 32, 26, 46],
  ]) {
    ctx.beginPath();
    ctx.moveTo(a, b);
    ctx.bezierCurveTo(c, d, e2, f, 34, f);
    ctx.stroke();
  }
  for (const f of [18, 46]) {
    ctx.beginPath();
    ctx.moveTo(34, f);
    ctx.bezierCurveTo(42, f, 42, 32, 48, 32);
    ctx.stroke();
  }
  for (const [cx, cy, r, c] of [
    [15, 32, 6, '#38bdf8'],
    [34, 18, 5.5, '#c084fc'],
    [34, 46, 5.5, '#34d399'],
    [50, 32, 6, '#f59e0b'],
  ]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = c;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#090b10';
    ctx.stroke();
  }
  ctx.restore();
}

function fmtCost(usd) {
  const v = Number(usd) || 0;
  return v >= 1 ? `$${v.toFixed(2)}` : v >= 0.1 ? `$${v.toFixed(2)}` : `$${v.toFixed(3)}`;
}

/**
 * Render the 1600×900 share card into `canvas` (its size is set here).
 * @param {HTMLCanvasElement|OffscreenCanvas} canvas
 */
export function renderShareCard(canvas, wf, analysis, compiled, lang) {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  const W = CARD_WIDTH;
  const H = CARD_HEIGHT;
  const grade = (analysis && analysis.grade) || 'S';
  const gradeCol = GRADE_COLOR[grade] || GRADE_COLOR.S;
  const metrics = (analysis && analysis.metrics) || {};
  const name = (wf && wf.meta && wf.meta.name) || 'Workflow';

  /* background */
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0a0d15');
  bg.addColorStop(1, '#070910');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  for (const [cx, cy, r, c] of [
    [260, 40, 700, 'rgba(56,189,248,0.10)'],
    [1500, 860, 640, 'rgba(192,132,252,0.10)'],
  ]) {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, c);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  /* header */
  drawLogo(ctx, 44, 24, 52);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `800 32px ${FONT_SANS}`;
  ctx.fillStyle = '#f4f7fd';
  ctx.fillText('AgentFlow', 108, 44);
  const aw = ctx.measureText('AgentFlow ').width;
  const brandGrad = ctx.createLinearGradient(108 + aw, 0, 108 + aw + 120, 0);
  brandGrad.addColorStop(0, '#38bdf8');
  brandGrad.addColorStop(1, '#c084fc');
  ctx.fillStyle = brandGrad;
  ctx.fillText('Studio', 108 + aw, 44);
  ctx.font = `500 15px ${FONT_SANS}`;
  ctx.fillStyle = '#8a95aa';
  ctx.fillText(fitText(ctx, t(lang, 'app.tagline'), 560), 110, 72);

  ctx.textAlign = 'right';
  ctx.font = `600 20px ${FONT_MONO}`;
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText(SITE_URL, W - 48, 46);
  ctx.font = `500 14px ${FONT_SANS}`;
  ctx.fillStyle = '#8a95aa';
  ctx.fillText(t(lang, 'app.privacy'), W - 48, 72);

  /* workflow name (centre) */
  ctx.font = `700 22px ${FONT_SANS}`;
  const nameText = fitText(ctx, name, 420);
  const nameW = ctx.measureText(nameText).width + 40;
  const nx = 700;
  rrPath(ctx, nx, 28, nameW, 40, 20);
  ctx.fillStyle = 'rgba(56,189,248,0.1)';
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(56,189,248,0.5)';
  ctx.stroke();
  ctx.fillStyle = '#e6f6ff';
  ctx.textAlign = 'left';
  ctx.fillText(nameText, nx + 20, 49);

  /* left: graph panel */
  const px = 40;
  const py = 104;
  const pw = 952;
  const ph = 756;
  ctx.save();
  rrPath(ctx, px, py, pw, ph, 22);
  ctx.clip();
  ctx.translate(px, py);
  const view = computeFitView(wf, pw, ph, 18, 1.85, 22);
  drawGraph(ctx, wf, {
    view,
    width: pw,
    height: ph,
    dpr: 1,
    time: 3.4,
    background: true,
    grid: true,
    ambient: true,
    showPorts: false,
    labels: { kind: (k) => t(lang, `kind.${k}`) },
  });
  ctx.restore();
  rrPath(ctx, px, py, pw, ph, 22);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(148,163,184,0.22)';
  ctx.stroke();

  /* graph panel overlays: counts + legend */
  ctx.textAlign = 'left';
  ctx.font = `600 14px ${FONT_SANS}`;
  ctx.fillStyle = 'rgba(9,11,16,0.7)';
  const cap = t(lang, 'lint.caption', { nodes: metrics.nodeCount ?? 0, edges: metrics.edgeCount ?? 0, providers: metrics.providerCount ?? 0 });
  const capW = ctx.measureText(cap).width + 28;
  rrPath(ctx, px + 18, py + 16, capW, 32, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(148,163,184,0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#c9d3e6';
  ctx.fillText(cap, px + 32, py + 33);

  let lx = px + 18;
  for (const kind of KIND_ORDER) {
    const col = edgeColor(kind);
    const label = t(lang, `kind.${kind}`);
    lx += drawPill(ctx, label, lx, py + ph - 42, {
      h: 26,
      padX: 12,
      font: `700 13px ${FONT_SANS}`,
      bg: 'rgba(9,11,16,0.85)',
      border: rgba(col, 0.75),
      color: col,
    }) + 8;
  }

  /* right: grade card */
  const rx = 1016;
  const rw = W - 40 - rx;
  const gy = 104;
  const gh = 188;
  rrPath(ctx, rx, gy, rw, gh, 22);
  const gg = ctx.createLinearGradient(rx, gy, rx + rw, gy + gh);
  gg.addColorStop(0, rgba(gradeCol, 0.2));
  gg.addColorStop(1, 'rgba(17,22,34,0.95)');
  ctx.fillStyle = gg;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = rgba(gradeCol, 0.55);
  ctx.stroke();

  const score = Math.max(0, Math.min(100, Number(analysis && analysis.score) || 0));
  const cx = rx + 100;
  const cy = gy + gh / 2;
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(148,163,184,0.18)';
  ctx.beginPath();
  ctx.arc(cx, cy, 62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.save();
  ctx.shadowColor = gradeCol;
  ctx.shadowBlur = 18;
  ctx.strokeStyle = gradeCol;
  ctx.beginPath();
  ctx.arc(cx, cy, 62, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * score) / 100);
  ctx.stroke();
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.font = `900 64px ${FONT_SANS}`;
  ctx.fillStyle = gradeCol;
  ctx.fillText(grade, cx, cy + 2);

  ctx.textAlign = 'left';
  ctx.font = `700 15px ${FONT_SANS}`;
  ctx.fillStyle = '#8a95aa';
  ctx.fillText(t(lang, 'lint.title').toUpperCase(), rx + 196, gy + 52);
  const headline = t(lang, 'hud.grade', { grade, score });
  let headSize = 44;
  ctx.font = `800 ${headSize}px ${FONT_SANS}`;
  while (headSize > 20 && ctx.measureText(headline).width > rw - 216) {
    headSize -= 2;
    ctx.font = `800 ${headSize}px ${FONT_SANS}`;
  }
  ctx.fillStyle = '#f4f7fd';
  ctx.fillText(headline, rx + 196, gy + 100);
  ctx.font = `600 20px ${FONT_SANS}`;
  ctx.fillStyle = gradeCol;
  ctx.fillText(fitText(ctx, t(lang, `grade.${grade}`), rw - 216), rx + 196, gy + 140);

  /* stat tiles */
  const ty = gy + gh + 16;
  const th = 96;
  const gap = 12;
  const tw = (rw - gap * 2) / 3;
  const tiles = [
    { v: `${Number(metrics.speedup || 1).toFixed(1)}×`, l: t(lang, 'card.speedup'), c: '#38bdf8' },
    { v: fmtCost(metrics.estimatedCostUsd), l: t(lang, 'card.cost'), c: '#34d399' },
    { v: String(metrics.providerCount ?? 0), l: t(lang, 'card.providers'), c: '#c084fc' },
  ];
  tiles.forEach((tile, i) => {
    const x = rx + i * (tw + gap);
    rrPath(ctx, x, ty, tw, th, 16);
    ctx.fillStyle = 'rgba(17,22,34,0.95)';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = rgba(tile.c, 0.45);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.font = `800 36px ${FONT_SANS}`;
    ctx.fillStyle = tile.c;
    ctx.fillText(tile.v, x + 18, ty + 38);
    ctx.font = `600 13px ${FONT_SANS}`;
    ctx.fillStyle = '#8a95aa';
    ctx.fillText(fitText(ctx, tile.l, tw - 32), x + 18, ty + 72);
  });

  /* provider badges */
  let bx = rx;
  const by = ty + th + 16;
  for (const pid of metrics.providersUsed || []) {
    const col = providerColor(pid);
    const label = providerName(pid);
    ctx.font = `700 15px ${FONT_SANS}`;
    const w = ctx.measureText(label).width + 44;
    if (bx + w > rx + rw) break;
    rrPath(ctx, bx, by, w, 34, 17);
    ctx.fillStyle = rgba(col, 0.15);
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = rgba(col, 0.6);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bx + 18, by + 17, 5, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#eaf0fb';
    ctx.fillText(label, bx + 32, by + 18);
    bx += w + 10;
  }

  /* compiled snippet */
  const sy = by + 34 + 18;
  const sh = H - 44 - sy;
  rrPath(ctx, rx, sy, rw, sh, 18);
  ctx.fillStyle = '#0a0d14';
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(148,163,184,0.25)';
  ctx.stroke();
  ctx.save();
  rrPath(ctx, rx, sy, rw, sh, 18);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  ctx.fillRect(rx, sy, rw, 40);
  for (const [i, c] of ['#fb7185', '#fbbf24', '#34d399'].entries()) {
    ctx.beginPath();
    ctx.arc(rx + 22 + i * 18, sy + 20, 5, 0, Math.PI * 2);
    ctx.fillStyle = c;
    ctx.fill();
  }
  ctx.textAlign = 'left';
  ctx.font = `700 14px ${FONT_MONO}`;
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText('CLAUDE.md', rx + 86, sy + 21);
  ctx.fillStyle = '#64708a';
  ctx.fillText('GEMINI.md  AGENTS.md  ChatGPT', rx + 186, sy + 21);

  const lines = snippetLines(compiled && compiled.claudeMd, 18);
  const lh = 23;
  let y = sy + 62;
  for (const line of lines) {
    if (y + lh > sy + sh - 6) break;
    let x = rx + 20;
    const maxX = rx + rw - 18;
    for (const tok of tokenizeMdLine(line)) {
      ctx.font = `${tok.bold ? '700' : '400'} 14.5px ${FONT_MONO}`;
      const room = maxX - x;
      if (room <= 8) break;
      const text = ctx.measureText(tok.text).width > room ? fitText(ctx, tok.text, room) : tok.text;
      ctx.fillStyle = tok.color;
      ctx.fillText(text, x, y);
      x += ctx.measureText(text).width;
    }
    y += lh;
  }
  const fade = ctx.createLinearGradient(0, sy + sh - 80, 0, sy + sh);
  fade.addColorStop(0, 'rgba(10,13,20,0)');
  fade.addColorStop(1, 'rgba(10,13,20,1)');
  ctx.fillStyle = fade;
  ctx.fillRect(rx, sy + sh - 80, rw, 80);
  ctx.restore();

  /* footer */
  ctx.textAlign = 'left';
  ctx.font = `500 14px ${FONT_SANS}`;
  ctx.fillStyle = '#6b7893';
  ctx.fillText(t(lang, 'card.footer'), 48, H - 22);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#7dd3fc';
  ctx.font = `600 14px ${FONT_MONO}`;
  ctx.fillText(`https://${SITE_URL}`, W - 48, H - 22);
  return canvas;
}

/** Render the card to an off-screen canvas and download it as PNG. */
export async function downloadShareCardPng(wf, analysis, compiled, lang) {
  const canvas = document.createElement('canvas');
  renderShareCard(canvas, wf, analysis, compiled, lang);
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png');
  });
  const filename = `agentflow-${slugify(wf && wf.meta && wf.meta.name)}.png`;
  downloadBlob(blob, filename);
  return { filename, bytes: blob.size };
}

/* ------------------------------ demo clip ----------------------------------- */

/** Best supported recorder MIME type, or '' to let the browser choose. */
export function pickRecorderMimeType(isTypeSupported) {
  const candidates = [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  if (typeof isTypeSupported !== 'function') return '';
  for (const c of candidates) {
    try {
      if (isTypeSupported(c)) return c;
    } catch {
      /* ignore */
    }
  }
  return '';
}

/**
 * Scripted timeline: the first half plays the normal parallel run, the second half
 * the rate-limit run. Each half holds its last frame briefly so the outcome is readable.
 * @returns {{phase:'parallel'|'chaos', simTime:number, progress:number}}
 */
export function clipScript(elapsedSec, durA, durB, total = CLIP_DURATION_S) {
  const half = total / 2;
  const e = Math.max(0, Math.min(total, elapsedSec));
  const phase = e < half ? 'parallel' : 'chaos';
  const local = phase === 'parallel' ? e : e - half;
  const progress = Math.min(1, local / (half * 0.9));
  const dur = phase === 'parallel' ? durA : durB;
  return { phase, simTime: progress * dur, progress: e / total };
}

/** Provider whose 429 makes the best demo: one that triggers a fallback, else the first one used. */
export function pickChaosProvider(wf) {
  const nodes = (wf && wf.nodes) || [];
  const order = [];
  const edges = (wf && wf.edges) || [];
  for (const e of edges) {
    if (e.kind !== 'fallback') continue;
    const from = nodes.find((n) => n.id === e.from);
    if (from && !order.includes(from.provider)) order.push(from.provider);
  }
  for (const n of nodes) if (!order.includes(n.provider)) order.push(n.provider);
  for (const pid of order) {
    const trace = simulateWorkflow(wf, { rateLimitedProviders: [pid] });
    if (trace.ok && trace.fallbackTriggered) return { provider: pid, rescued: true };
  }
  return { provider: order[0] || null, rescued: false };
}

/**
 * Record a 6-second demo of the live canvas (parallel run + 429 fallback) and download it.
 * @returns {Promise<{ok:true, filename:string, bytes:number}|{ok:false, reason:string, message?:string}>}
 */
export async function recordDemoClip(controller, wf, opts = {}) {
  const lang = opts.lang || 'en';
  const canvas = controller.canvas;
  if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') return { ok: false, reason: 'unsupported' };

  const traceA = simulateWorkflow(wf, {});
  if (!traceA.ok) return { ok: false, reason: traceA.reason || 'invalid' };
  const chaos = pickChaosProvider(wf);
  const traceB = chaos.provider ? simulateWorkflow(wf, { rateLimitedProviders: [chaos.provider] }) : traceA;
  const capA = t(lang, 'clip.parallel');
  const capB = chaos.provider
    ? t(lang, chaos.rescued ? 'clip.chaos' : 'clip.chaosStall', { provider: providerName(chaos.provider) })
    : capA;

  const prev = { selection: controller.selection, highlight: [...controller.highlight] };
  const mime = pickRecorderMimeType((m) => MediaRecorder.isTypeSupported(m));
  const stream = canvas.captureStream(30);
  let recorder;
  try {
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6_000_000 } : { videoBitsPerSecond: 6_000_000 });
  } catch (err) {
    stream.getTracks().forEach((tr) => tr.stop());
    return { ok: false, reason: 'unsupported', message: err && err.message };
  }

  const chunks = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };
  const stopped = new Promise((resolve, reject) => {
    recorder.onstop = resolve;
    recorder.onerror = (ev) => reject((ev && ev.error) || new Error('MediaRecorder error'));
  });

  try {
    controller.setSelection(null);
    controller.setHighlight([]);
    controller.fitView(false);
    controller.setSimFrame(getSimulationFrame(traceA, 0));
    controller.setCaption(capA, true);
    recorder.start(250);
    await new Promise((resolve) => {
      const t0 = performance.now();
      const step = (now) => {
        const elapsed = (now - t0) / 1000;
        if (elapsed >= CLIP_DURATION_S) {
          resolve();
          return;
        }
        const s = clipScript(elapsed, traceA.totalDurationSec, traceB.totalDurationSec);
        const trace = s.phase === 'parallel' ? traceA : traceB;
        controller.setSimFrame(getSimulationFrame(trace, s.simTime));
        controller.setCaption(s.phase === 'parallel' ? capA : capB, true);
        if (opts.onProgress) opts.onProgress(elapsed / CLIP_DURATION_S);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    recorder.stop();
    await stopped;
    const type = recorder.mimeType || mime || 'video/webm';
    const blob = new Blob(chunks, { type });
    if (blob.size === 0) throw new Error('empty recording');
    const filename = `agentflow-demo.${type.includes('mp4') ? 'mp4' : 'webm'}`;
    downloadBlob(blob, filename);
    return { ok: true, filename, bytes: blob.size };
  } catch (err) {
    return { ok: false, reason: 'error', message: err && err.message ? err.message : String(err) };
  } finally {
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {
      /* already stopped */
    }
    stream.getTracks().forEach((tr) => tr.stop());
    controller.setSimFrame(null);
    controller.setCaption(null, false);
    controller.setSelection(prev.selection);
    controller.setHighlight(prev.highlight);
  }
}
