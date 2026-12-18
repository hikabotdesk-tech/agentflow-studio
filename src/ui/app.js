/**
 * AgentFlow Studio — ui/app.js
 *
 * Wires the DOM, the canvas controller and the pure core engine together.
 * All dynamic DOM is built with createElement / textContent (never innerHTML).
 */

import {
  PROVIDERS,
  ROLES,
  EDGE_KINDS,
  ROUTES,
  ISOLATIONS,
  MODELS,
  getModelById,
  MAX_NODES,
  MAX_EDGES,
  MAX_IMPORT_BYTES,
  MAX_HASH_BYTES,
  cloneWorkflow,
  parseWorkflowJson,
  serializeWorkflowJson,
  encodeWorkflowHash,
  decodeWorkflowHash,
  findCycles,
  autoLayout,
  createNode,
  createEdge,
  analyzeWorkflow,
  simulateWorkflow,
  getSimulationFrame,
  compileAll,
  TEMPLATES,
  getTemplateById,
} from '../core/index.js';
import { FlowCanvasController, NODE_W, NODE_H, snap, nextEdgeKind, providerColor, providerName } from './canvas.js';
import { downloadShareCardPng, recordDemoClip, downloadText } from './export_card.js';
import { LANG_STORAGE_KEY, applyTranslations, detectLang, hasKey, t } from './i18n.js';

/* ------------------------------ constants ---------------------------------- */

const DEFAULT_TEMPLATE_ID = 'cross-vendor-dev';
const WF_STORAGE_KEY = 'agentflow.workflow.v1';
const HISTORY_LIMIT = 40;
const SIM_SPEED = 2; // simulated seconds per real second
const EDIT_COALESCE_MS = 1500;
const RING_C = 2 * Math.PI * 52;

const FORMATS = Object.freeze([
  { key: 'claudeMd', file: 'CLAUDE.md', label: 'CLAUDE.md', mime: 'text/markdown;charset=utf-8', kind: 'md' },
  { key: 'geminiMd', file: 'GEMINI.md', label: 'GEMINI.md', mime: 'text/markdown;charset=utf-8', kind: 'md' },
  { key: 'agentsMd', file: 'AGENTS.md', label: 'AGENTS.md (Codex)', mime: 'text/markdown;charset=utf-8', kind: 'md' },
  { key: 'chatgptMd', file: 'chatgpt-instructions.md', label: 'ChatGPT', mime: 'text/markdown;charset=utf-8', kind: 'md' },
  { key: 'mermaid', file: 'flow.mmd', label: 'flow.mmd', mime: 'text/plain;charset=utf-8', kind: 'mermaid' },
  { key: 'json', file: 'workflow.json', label: 'workflow.json', mime: 'application/json;charset=utf-8', kind: 'json' },
]);

const ADD_BUTTONS = Object.freeze([
  { id: 'addOrchestrator', role: 'orchestrator' },
  { id: 'addCoder', role: 'coder' },
  { id: 'addResearcher', role: 'researcher' },
  { id: 'addReviewer', role: 'reviewer' },
  { id: 'addFallback', role: 'fallback' },
]);

/* -------------------------------- state ------------------------------------ */

const state = {
  lang: 'ja',
  wf: null,
  selection: null, // { type: 'node'|'edge', id }
  past: [],
  future: [],
  editKey: null,
  editAt: 0,
  analysis: null,
  compiled: null,
  fmt: 'claudeMd',
  tab: 'compiler',
  activeFinding: null,
  chaos: new Set(),
  trace: null,
  simTime: 0,
  playing: false,
  recording: false,
  signatures: { templates: '', chaos: '', fmt: '' },
};

let controller = null;
let refreshQueued = false;
let refreshInspectorFlag = false;
let simLast = 0;
let toastTimer = 0;
let toastHideTimer = 0;

/* ------------------------------- DOM helpers ------------------------------- */

function $(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el;
}

/** Tiny element builder: h('div', { class, text, onClick, value, ... }, ...children). */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden') el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) {
    if (c === undefined || c === null || c === false) continue;
    el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return el;
}

const tr = (key, params) => t(state.lang, key, params);
const trOr = (key, fallback) => (hasKey(state.lang, key) || hasKey('en', key) ? tr(key) : fallback);
const labelOf = (id) => {
  const n = state.wf.nodes.find((x) => x.id === id);
  return n ? n.label : tr('insp.missingNode');
};
const findNode = (wf, id) => wf.nodes.find((n) => n.id === id);
const findEdge = (wf, id) => wf.edges.find((e) => e.id === id);
const fmtSec = (v) => `${(Math.round(v * 10) / 10).toFixed(1)}s`;
const fmtCost = (usd) => {
  const v = Number(usd) || 0;
  return v >= 0.01 ? `$${v.toFixed(2)}` : `$${v.toFixed(3)}`;
};

function storedLang() {
  try {
    return localStorage.getItem(LANG_STORAGE_KEY);
  } catch {
    return null;
  }
}

function storeLang(lang) {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    /* storage may be blocked */
  }
}

function loadStoredWorkflow() {
  try {
    const raw = localStorage.getItem(WF_STORAGE_KEY);
    if (!raw) return null;
    return parseWorkflowJson(raw);
  } catch {
    return null;
  }
}

function storeWorkflow(wf) {
  try {
    localStorage.setItem(WF_STORAGE_KEY, serializeWorkflowJson(wf));
  } catch {
    /* storage may be blocked or full */
  }
}

/* -------------------------------- toast ------------------------------------ */

function toast(message, kind = '') {
  const el = $('toast');
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  el.textContent = message;
  el.className = `toast${kind ? ` is-${kind}` : ''}`;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('is-show'));
  toastTimer = setTimeout(
    () => {
      el.classList.remove('is-show');
      toastHideTimer = setTimeout(() => {
        el.hidden = true;
      }, 300);
    },
    kind === 'error' ? 4800 : 2600,
  );
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h('textarea', { 'aria-hidden': 'true', tabindex: '-1', class: 'visually-hidden' });
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

/* ------------------------------ history ------------------------------------ */

function pushHistory() {
  state.past.push(cloneWorkflow(state.wf));
  if (state.past.length > HISTORY_LIMIT) state.past.shift();
  state.future = [];
  state.editKey = null;
}

/** Apply a mutation with history. `key` coalesces rapid edits of the same field. */
function mutate(fn, { key = null, inspector = true } = {}) {
  const now = performance.now();
  if (!key || key !== state.editKey || now - state.editAt > EDIT_COALESCE_MS) pushHistory();
  state.editKey = key;
  state.editAt = now;
  fn(state.wf);
  queueRefresh({ inspector });
}

function restore(wf) {
  state.wf = wf;
  state.editKey = null;
  controller.setWorkflow(state.wf);
  queueRefresh({ inspector: true });
}

function undo() {
  if (state.past.length === 0) return toast(tr('toast.nothingToUndo'));
  state.future.push(cloneWorkflow(state.wf));
  restore(state.past.pop());
  return undefined;
}

function redo() {
  if (state.future.length === 0) return toast(tr('toast.nothingToRedo'));
  state.past.push(cloneWorkflow(state.wf));
  restore(state.future.pop());
  return undefined;
}

function updateHistoryButtons() {
  $('undoBtn').disabled = state.past.length === 0;
  $('redoBtn').disabled = state.future.length === 0;
}

/* ------------------------------ refresh pipeline --------------------------- */

function queueRefresh({ inspector = true } = {}) {
  refreshInspectorFlag = refreshInspectorFlag || inspector;
  if (refreshQueued) return;
  refreshQueued = true;
  requestAnimationFrame(() => {
    refreshQueued = false;
    const withInspector = refreshInspectorFlag;
    refreshInspectorFlag = false;
    refresh({ inspector: withInspector });
  });
}

function refresh({ inspector = true } = {}) {
  const wf = state.wf;
  if (state.selection) {
    const ok = state.selection.type === 'node' ? findNode(wf, state.selection.id) : findEdge(wf, state.selection.id);
    if (!ok) state.selection = null;
  }
  state.analysis = analyzeWorkflow(wf);
  state.compiled = compileAll(wf, state.lang);
  const providers = new Set(wf.nodes.map((n) => n.provider));
  for (const p of [...state.chaos]) if (!providers.has(p)) state.chaos.delete(p);
  rebuildTrace();

  controller.setWorkflow(wf);
  controller.setSelection(state.selection);
  applyFindingHighlight();
  renderHud();
  renderLinter();
  renderCompiler();
  renderChaos();
  renderTemplates();
  renderSim();
  renderCanvasDesc();
  storeWorkflow(wf);
  if (inspector) renderInspector();
  updateHistoryButtons();
}

/* ------------------------------ selection ---------------------------------- */

function select(sel, { focusTab = true } = {}) {
  state.selection = sel && sel.id ? { type: sel.type, id: sel.id } : null;
  controller.setSelection(state.selection);
  renderInspector();
  if (state.selection && focusTab) setTab('inspector');
}

/* -------------------------------- tabs ------------------------------------- */

const TAB_IDS = Object.freeze({ compiler: 'Compiler', linter: 'Linter', inspector: 'Inspector' });

function setTab(name) {
  state.tab = name;
  for (const [key, suffix] of Object.entries(TAB_IDS)) {
    const active = key === name;
    const tab = $(`tab${suffix}`);
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    $(`panel${suffix}`).hidden = !active;
  }
  if (name === 'inspector') renderInspector();
}

function bindTabs() {
  const order = Object.keys(TAB_IDS);
  for (const [key, suffix] of Object.entries(TAB_IDS)) {
    const tab = $(`tab${suffix}`);
    tab.addEventListener('click', () => setTab(key));
    tab.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const i = order.indexOf(key);
      const next = order[(i + (e.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length];
      setTab(next);
      $(`tab${TAB_IDS[next]}`).focus();
    });
  }
}

/* ------------------------------- HUD / desc -------------------------------- */

function renderHud() {
  const a = state.analysis;
  const m = a.metrics;
  const grade = $('hudGrade');
  grade.className = `hud-chip hud-grade g-${a.grade}`;
  grade.textContent = tr('hud.grade', { grade: a.grade, score: a.score });
  $('hudSpeedup').textContent = tr('hud.speedup', { x: Number(m.speedup).toFixed(1) });
  $('hudCost').textContent = tr('hud.cost', { cost: fmtCost(m.estimatedCostUsd) });
  $('hudProviders').textContent = tr('hud.providers', { n: m.providerCount });
}

function renderCanvasDesc() {
  $('canvasDesc').textContent = tr('canvas.desc', { nodes: state.wf.nodes.length, edges: state.wf.edges.length });
}

/* ------------------------------ templates ---------------------------------- */

function renderTemplates() {
  const box = $('templatePills');
  const sig = `${state.lang}|${TEMPLATES.map((x) => x.meta.id).join(',')}`;
  if (state.signatures.templates !== sig) {
    state.signatures.templates = sig;
    box.replaceChildren();
    for (const tpl of TEMPLATES) {
      const id = tpl.meta.id;
      const first = tpl.nodes[0];
      const btn = h(
        'button',
        {
          class: 'pill',
          type: 'button',
          'data-template': id,
          title: trOr(`tpl.${id}.desc`, tpl.meta.description || ''),
          onClick: () => loadTemplate(id),
        },
        h('span', { class: 'dot', 'aria-hidden': 'true' }),
        trOr(`tpl.${id}.title`, tpl.meta.name),
      );
      if (first) btn.firstChild.style.color = providerColor(first.provider);
      box.appendChild(btn);
    }
  }
  for (const btn of box.children) {
    btn.classList.toggle('is-active', btn.getAttribute('data-template') === state.wf.meta.id);
  }
}

function loadTemplate(id, { announce = true } = {}) {
  pushHistory();
  state.wf = getTemplateById(id);
  state.selection = null;
  state.activeFinding = null;
  stopPlayback(true);
  controller.setWorkflow(state.wf, { fit: true });
  queueRefresh({ inspector: true });
  if (announce) toast(tr('toast.templateLoaded', { name: trOr(`tpl.${id}.title`, state.wf.meta.name) }), 'ok');
}

/* ------------------------------ compiler panel ----------------------------- */

function renderFormatTabs() {
  const box = $('fmtTabs');
  if (state.signatures.fmt !== 'built') {
    state.signatures.fmt = 'built';
    box.replaceChildren();
    for (const f of FORMATS) {
      box.appendChild(
        h('button', {
          class: 'fmt-tab',
          type: 'button',
          role: 'tab',
          'data-fmt': f.key,
          text: f.label || f.file,
          onClick: () => {
            state.fmt = f.key;
            renderCompiler();
          },
        }),
      );
    }
  }
  for (const btn of box.children) {
    const active = btn.getAttribute('data-fmt') === state.fmt;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }
}

/** Split one output line into coloured runs. Pure; returns [{ cls, text }]. */
function tintLine(kind, line) {
  if (kind === 'json') {
    const out = [];
    const re = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}[\],])/g;
    let last = 0;
    let m;
    while ((m = re.exec(line)) !== null) {
      if (m.index > last) out.push({ cls: '', text: line.slice(last, m.index) });
      if (m[1] !== undefined) {
        out.push({ cls: m[2] ? 'tk-key' : 'tk-str', text: m[1] });
        if (m[2]) out.push({ cls: 'tk-punc', text: m[2] });
      } else if (m[3] !== undefined) out.push({ cls: 'tk-num', text: m[3] });
      else if (m[4] !== undefined) out.push({ cls: 'tk-kw', text: m[4] });
      else out.push({ cls: 'tk-punc', text: m[5] });
      last = m.index + m[0].length;
    }
    if (last < line.length) out.push({ cls: '', text: line.slice(last) });
    return out;
  }
  if (kind === 'mermaid') {
    if (/^\s*%%/.test(line)) return [{ cls: 'tk-cmt', text: line }];
    const out = [];
    const re = /("[^"]*")|(-\.->|==>|-->|---|-\.-|\|[^|]*\|)|\b(graph|flowchart|subgraph|end|classDef|class|style|linkStyle|direction)\b/g;
    let last = 0;
    let m;
    while ((m = re.exec(line)) !== null) {
      if (m.index > last) out.push({ cls: '', text: line.slice(last, m.index) });
      out.push({ cls: m[1] ? 'tk-str' : m[2] ? 'tk-bullet' : 'tk-kw', text: m[0] });
      last = m.index + m[0].length;
    }
    if (last < line.length) out.push({ cls: '', text: line.slice(last) });
    return out;
  }
  /* markdown */
  if (/^#{1,6}(\s|$)/.test(line)) return [{ cls: 'tk-h', text: line }];
  if (/^\s*```/.test(line) || /^\s*<!--.*-->\s*$/.test(line)) return [{ cls: 'tk-cmt', text: line }];
  const out = [];
  let rest = line;
  const bullet = /^(\s*)([-*]|\d+\.)(\s+)/.exec(rest);
  if (bullet) {
    out.push({ cls: '', text: bullet[1] }, { cls: 'tk-bullet', text: bullet[2] }, { cls: '', text: bullet[3] });
    rest = rest.slice(bullet[0].length);
  }
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\|)/g;
  let last = 0;
  let m;
  while ((m = re.exec(rest)) !== null) {
    if (m.index > last) out.push({ cls: '', text: rest.slice(last, m.index) });
    out.push({ cls: m[1] ? 'tk-code' : m[2] ? 'tk-bold' : 'tk-punc', text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < rest.length) out.push({ cls: '', text: rest.slice(last) });
  return out;
}

function renderCompiler() {
  renderFormatTabs();
  const fmt = FORMATS.find((f) => f.key === state.fmt) || FORMATS[0];
  const text = state.compiled[fmt.key] || '';
  const lines = text.split('\n');
  const frag = document.createDocumentFragment();
  for (const line of lines) {
    const row = h('span', { class: 'ln' });
    const runs = tintLine(fmt.kind, line);
    if (runs.length === 0) row.textContent = '​';
    for (const run of runs) {
      if (run.cls) row.appendChild(h('span', { class: run.cls, text: run.text }));
      else row.appendChild(document.createTextNode(run.text));
    }
    frag.appendChild(row);
  }
  $('codeOut').replaceChildren(frag);
  $('outFile').textContent = fmt.file;
  $('outMeta').textContent = tr('out.lines', { n: lines.length });
}

async function copyOutput() {
  const fmt = FORMATS.find((f) => f.key === state.fmt) || FORMATS[0];
  const ok = await copyText(state.compiled[fmt.key] || '');
  toast(ok ? tr('toast.copied', { name: fmt.file }) : tr('toast.copyFail'), ok ? 'ok' : 'error');
}

function downloadOutput() {
  const fmt = FORMATS.find((f) => f.key === state.fmt) || FORMATS[0];
  downloadText(state.compiled[fmt.key] || '', fmt.file, fmt.mime);
  toast(tr('toast.downloaded', { name: fmt.file }), 'ok');
}

/* ------------------------------ linter panel -------------------------------- */

function costBreakdown(wf) {
  const execIn = new Set(wf.edges.filter((e) => e.kind !== 'fallback').map((e) => e.to));
  const fbIn = new Set(wf.edges.filter((e) => e.kind === 'fallback').map((e) => e.to));
  const per = new Map();
  for (const n of wf.nodes) {
    if (fbIn.has(n.id) && !execIn.has(n.id)) continue; // standby nodes only cost money when triggered
    const m = getModelById(n.model);
    const usd = (Number(n.estTokensK) || 0) * (m ? m.costPer1kUsd : 0);
    per.set(n.provider, (per.get(n.provider) || 0) + usd);
  }
  return [...per].map(([provider, usd]) => ({ provider, usd })).sort((a, b) => b.usd - a.usd);
}

function renderLinter() {
  const a = state.analysis;
  const m = a.metrics;
  $('scoreCard').className = `score-card g-${a.grade}`;
  $('ringGrade').textContent = a.grade;
  $('ringScore').textContent = String(a.score);
  $('ringArc').style.strokeDasharray = `${((RING_C * a.score) / 100).toFixed(2)} ${RING_C.toFixed(2)}`;
  $('scoreCaption').textContent = `${tr(`grade.${a.grade}`)} · ${tr('lint.caption', { nodes: m.nodeCount, edges: m.edgeCount, providers: m.providerCount })} · ${tr('lint.speedup', { x: Number(m.speedup).toFixed(1) })}`;

  const seq = Math.max(m.sequentialSec, 0.0001);
  $('barSeq').style.width = '100%';
  $('barPar').style.width = `${Math.max(2, Math.min(100, (m.parallelSec / seq) * 100)).toFixed(1)}%`;
  $('valSeq').textContent = fmtSec(m.sequentialSec);
  $('valPar').textContent = fmtSec(m.parallelSec);

  /* cost by provider */
  const rows = costBreakdown(state.wf);
  const total = rows.reduce((s, r) => s + r.usd, 0);
  const list = $('costList');
  list.replaceChildren();
  for (const r of rows) {
    const col = providerColor(r.provider);
    const share = total > 0 ? (r.usd / total) * 100 : 0;
    const bar = h('i');
    bar.style.width = `${Math.max(share > 0 ? 3 : 0, share).toFixed(1)}%`;
    bar.style.background = col;
    const dot = h('i');
    dot.style.background = col;
    list.appendChild(
      h(
        'li',
        { class: 'cost-row' },
        h('span', { class: 'name' }, dot, providerName(r.provider)),
        h('span', { class: 'track' }, bar),
        h('output', { text: fmtCost(r.usd) }),
      ),
    );
  }
  list.appendChild(h('li', { class: 'muted small', text: tr('lint.costNote') }));

  /* findings */
  const order = { error: 0, warn: 1, pass: 2 };
  const findings = [...a.findings].sort((x, y) => (order[x.severity] ?? 1) - (order[y.severity] ?? 1));
  const issues = findings.filter((f) => f.severity !== 'pass').length;
  $('findingCount').textContent = String(issues);
  const box = $('findingList');
  box.replaceChildren();
  if (issues === 0) box.appendChild(h('li', {}, h('div', { class: 'finding is-ok sev-pass' }, h('p', { class: 'f-title', text: `✓ ${tr('lint.allClear')}` }))));
  for (const f of findings) box.appendChild(h('li', {}, renderFinding(f)));
}

function renderFinding(f) {
  const known = hasKey('en', `finding.${f.id}.title`);
  const base = known ? `finding.${f.id}` : 'finding.unknown';
  const params = { ...f.params, id: f.id };
  const active = state.activeFinding === f.id;
  const onClick = () => toggleFinding(f.id);

  if (f.severity === 'pass') {
    const okText = known && hasKey(state.lang, `${base}.ok`) ? tr(`${base}.ok`, params) : tr(`${base}.title`, params);
    return h(
      'button',
      { class: `finding is-ok sev-pass${active ? ' is-active' : ''}`, type: 'button', 'aria-pressed': String(active), onClick },
      h('span', { class: 'f-head' }, h('span', { class: 'f-sev', text: `✓ ${tr('lint.sev.pass')}` }), h('span', { class: 'f-title', text: okText })),
    );
  }
  const sev = f.severity === 'error' ? 'error' : 'warn';
  const chips = (f.nodeIds || []).map((id) => h('span', { class: 'node-chip', text: labelOf(id) }));
  const fix = tr(`${base}.fix`, params);
  return h(
    'button',
    { class: `finding sev-${sev}${active ? ' is-active' : ''}`, type: 'button', 'aria-pressed': String(active), onClick },
    h('span', { class: 'f-head' }, h('span', { class: 'f-sev', text: tr(`lint.sev.${sev}`) }), h('span', { class: 'f-title', text: tr(`${base}.title`, params) })),
    h('p', { class: 'f-body', text: tr(`${base}.body`, params) }),
    fix && fix !== '—' ? h('p', { class: 'f-fix' }, h('b', { text: `${tr('lint.fixLabel')}: ` }), fix) : null,
    chips.length ? h('span', { class: 'f-nodes', 'aria-label': tr('lint.nodesLabel') }, chips) : null,
  );
}

function toggleFinding(id) {
  state.activeFinding = state.activeFinding === id ? null : id;
  applyFindingHighlight();
  renderLinter();
}

function applyFindingHighlight() {
  const f = state.activeFinding && state.analysis.findings.find((x) => x.id === state.activeFinding);
  controller.setHighlight(f ? f.nodeIds : []);
}

/* ------------------------------ inspector ---------------------------------- */

function field(label, control, extraClass = '') {
  return h('label', { class: `field ${extraClass}`.trim() }, h('span', { class: 'field-label', text: label }), control);
}

function textInput(value, maxLength, onInput) {
  return h('input', { class: 'input', type: 'text', maxlength: maxLength, value, onInput: (e) => onInput(e.target.value) });
}

function selectInput(options, value, onChange) {
  const sel = h('select', { class: 'select', onChange: (e) => onChange(e.target.value) });
  for (const o of options) {
    if (o.group) {
      const g = h('optgroup', { label: o.group });
      for (const c of o.items) g.appendChild(h('option', { value: c.value, text: c.label }));
      sel.appendChild(g);
    } else sel.appendChild(h('option', { value: o.value, text: o.label }));
  }
  sel.value = value;
  return sel;
}

function numberInput(value, min, max, step, onInput) {
  return h('input', {
    class: 'input',
    type: 'number',
    min,
    max,
    step,
    value: String(value),
    onInput: (e) => {
      const v = Number(e.target.value);
      if (e.target.value !== '' && Number.isFinite(v)) onInput(Math.min(max, Math.max(min, v)));
    },
  });
}

function checkInput(title, hint, checked, onChange) {
  return h(
    'label',
    { class: 'check' },
    h('input', { type: 'checkbox', checked, onChange: (e) => onChange(e.target.checked) }),
    h('span', {}, h('b', { text: title }), h('small', { text: hint })),
  );
}

function renderInspector() {
  const body = $('inspectorBody');
  const title = $('inspectorTitle');
  body.replaceChildren();
  const sel = state.selection;
  const wf = state.wf;

  if (sel && sel.type === 'node' && findNode(wf, sel.id)) {
    const node = findNode(wf, sel.id);
    const id = sel.id;
    const key = (f) => `node:${id}:${f}`;
    const upd = (f, fn) => (v) => mutate((w) => fn(findNode(w, id), v), { key: key(f), inspector: false });
    title.textContent = `${tr('insp.nodeTitle')}: ${node.label}`;
    const isPreset = MODELS.some((m) => m.id === node.model);
    const modelGroups = [
      ...Object.values(PROVIDERS)
        .map((p) => ({
          group: p.shortName || p.name,
          items: MODELS.filter((m) => m.provider === p.id).map((m) => ({ value: m.id, label: m.label })),
        }))
        .filter((g) => g.items.length > 0),
      { value: '__custom__', label: tr('insp.customModel') },
    ];

    const labelEl = textInput(node.label, 80, upd('label', (n, v) => { n.label = v || n.label; }));
    labelEl.addEventListener('blur', () => {
      const cur = findNode(state.wf, id);
      if (cur && !labelEl.value.trim()) labelEl.value = cur.label;
    });

    const customControls = !isPreset
      ? [
          field(
            tr('insp.customModelId'),
            h('input', {
              class: 'input',
              type: 'text',
              maxlength: 60,
              placeholder: tr('insp.customModelPlaceholder'),
              value: node.model,
              onInput: (e) => upd('customModel', (n, v) => { n.model = v.trim() || n.model; })(e.target.value),
            }),
          ),
          field(
            tr('insp.provider'),
            selectInput(
              Object.values(PROVIDERS).map((p) => ({ value: p.id, label: p.shortName || p.name })),
              node.provider,
              (v) => mutate((w) => { findNode(w, id).provider = v; }),
            ),
          ),
        ]
      : [h('p', { class: 'insp-hint', text: `${tr('insp.provider')}: ${providerName(node.provider)}` })];

    body.append(
      field(tr('insp.label'), labelEl),
      field(tr('insp.role'), selectInput(Object.keys(ROLES).map((r) => ({ value: r, label: `${ROLES[r].icon} ${trOr(`role.${r}`, r)}` })), node.role, (v) => mutate((w) => { findNode(w, id).role = v; }))),
      field(
        tr('insp.model'),
        selectInput(modelGroups, isPreset ? node.model : '__custom__', (v) => {
          if (v === '__custom__') {
            mutate((w) => {
              const n = findNode(w, id);
              if (MODELS.some((m) => m.id === n.model)) n.model = `${n.model}-custom`;
            });
            return;
          }
          const m = getModelById(v);
          mutate((w) => {
            const n = findNode(w, id);
            n.model = v;
            if (m) n.provider = m.provider;
          });
        }),
      ),
      ...customControls,
      h(
        'div',
        { class: 'field-row' },
        field(tr('insp.route'), selectInput(ROUTES.map((r) => ({ value: r, label: trOr(`route.${r}`, r) })), node.route, (v) => mutate((w) => { findNode(w, id).route = v; }))),
        field(tr('insp.isolation'), selectInput(ISOLATIONS.map((r) => ({ value: r, label: trOr(`iso.${r}`, r) })), node.isolation, (v) => mutate((w) => { findNode(w, id).isolation = v; }))),
      ),
      h(
        'div',
        { class: 'field-row' },
        field(tr('insp.latency'), numberInput(node.avgLatencySec, 0.1, 3600, 0.5, upd('lat', (n, v) => { n.avgLatencySec = v; }))),
        field(tr('insp.tokens'), numberInput(node.estTokensK, 0, 10000, 1, upd('tok', (n, v) => { n.estTokensK = v; }))),
      ),
      checkInput(tr('insp.guard'), tr('insp.guardHint'), node.noRedelegationGuard, (v) => mutate((w) => { findNode(w, id).noRedelegationGuard = v; }, { inspector: false })),
      checkInput(tr('insp.blind'), tr('insp.blindHint'), node.blindReview, (v) => mutate((w) => { findNode(w, id).blindReview = v; }, { inspector: false })),
      field(
        tr('insp.instructions'),
        h('textarea', { class: 'textarea', maxlength: 2000, value: node.instructions, onInput: (e) => upd('ins', (n, v) => { n.instructions = v; })(e.target.value) }),
      ),
      h(
        'div',
        { class: 'insp-actions' },
        h('button', { class: 'btn', type: 'button', text: `⧉ ${tr('insp.duplicate')}`, onClick: () => duplicateNode(id) }),
        h('button', { class: 'btn btn-danger', type: 'button', text: `🗑 ${tr('insp.delete')}`, onClick: () => deleteSelection() }),
      ),
    );
    return;
  }

  if (sel && sel.type === 'edge' && findEdge(wf, sel.id)) {
    const edge = findEdge(wf, sel.id);
    const id = sel.id;
    title.textContent = tr('insp.edgeTitle');
    const kindOptions = Object.keys(EDGE_KINDS).map((k) => ({ value: k, label: trOr(`kind.${k}`, k) }));
    body.append(
      h('div', { class: 'conn', text: tr('insp.connection', { from: labelOf(edge.from), to: labelOf(edge.to) }) }),
      field(tr('insp.kind'), selectInput(kindOptions, edge.kind, (v) => setEdgeKind(id, v))),
      field(
        tr('insp.edgeLabel'),
        textInput(edge.label || '', 60, (v) => mutate((w) => { findEdge(w, id).label = v; }, { key: `edge:${id}:label`, inspector: false })),
      ),
      h('div', { class: 'insp-actions' }, h('button', { class: 'btn btn-danger', type: 'button', text: `🗑 ${tr('insp.deleteEdge')}`, onClick: () => deleteSelection() })),
    );
    return;
  }

  title.textContent = tr('insp.metaTitle');
  body.append(
    field(tr('insp.name'), textInput(wf.meta.name || '', 80, (v) => mutate((w) => { w.meta.name = v; }, { key: 'meta:name', inspector: false }))),
    field(
      tr('insp.goal'),
      h('textarea', { class: 'textarea', maxlength: 600, value: wf.meta.goal || '', onInput: (e) => mutate((w) => { w.meta.goal = e.target.value; }, { key: 'meta:goal', inspector: false }) }),
    ),
    field(
      tr('insp.description'),
      h('textarea', { class: 'textarea', maxlength: 600, value: wf.meta.description || '', onInput: (e) => mutate((w) => { w.meta.description = e.target.value; }, { key: 'meta:desc', inspector: false }) }),
    ),
    h('p', { class: 'insp-hint', text: tr('insp.emptyHint') }),
  );
}

/* ------------------------------ graph edits -------------------------------- */

function setEdgeKind(edgeId, kind) {
  const e = findEdge(state.wf, edgeId);
  if (!e || e.kind === kind) return;
  if (state.wf.edges.some((x) => x.id !== edgeId && x.from === e.from && x.to === e.to && x.kind === kind)) {
    toast(tr('toast.edgeExists'), 'error');
    renderInspector();
    return;
  }
  mutate((w) => { findEdge(w, edgeId).kind = kind; });
}

function cycleEdgeKind(edgeId) {
  const e = findEdge(state.wf, edgeId);
  if (!e) return;
  let kind = e.kind;
  for (let i = 0; i < 4; i += 1) {
    kind = nextEdgeKind(kind);
    if (!state.wf.edges.some((x) => x.id !== edgeId && x.from === e.from && x.to === e.to && x.kind === kind)) {
      setEdgeKind(edgeId, kind);
      return;
    }
  }
  toast(tr('toast.edgeExists'), 'error');
}

function freeSpot(wf, x, y) {
  let px = snap(x);
  let py = snap(y);
  for (let i = 0; i < 24; i += 1) {
    const hit = wf.nodes.some((n) => Math.abs(n.x - px) < NODE_W - 10 && Math.abs(n.y - py) < NODE_H - 10);
    if (!hit) break;
    px += 30;
    py += 40;
  }
  return { x: px, y: py };
}

function defaultEdgeKind(targetRole) {
  if (targetRole === 'fallback') return 'fallback';
  if (targetRole === 'reviewer') return 'review';
  return 'delegate';
}

function addNode(role) {
  if (state.wf.nodes.length >= MAX_NODES) return toast(tr('toast.limitNodes', { max: MAX_NODES }), 'error');
  const c = controller.viewCenterWorld();
  const pos = freeSpot(state.wf, c.x - NODE_W / 2, c.y - NODE_H / 2);
  const parent = state.selection && state.selection.type === 'node' ? findNode(state.wf, state.selection.id) : null;
  let created = null;
  mutate((w) => {
    created = createNode(role, w.nodes, pos);
    w.nodes.push(created);
    if (parent && role !== 'orchestrator' && w.edges.length < MAX_EDGES) {
      const e = createEdge(parent.id, created.id, defaultEdgeKind(role), w.edges);
      if (e) w.edges.push(e);
    }
  });
  select({ type: 'node', id: created.id });
  toast(tr('toast.nodeAdded', { label: created.label }), 'ok');
  return undefined;
}

function duplicateNode(id) {
  if (state.wf.nodes.length >= MAX_NODES) return toast(tr('toast.limitNodes', { max: MAX_NODES }), 'error');
  const src = findNode(state.wf, id);
  if (!src) return undefined;
  let created = null;
  mutate((w) => {
    created = createNode(src.role, w.nodes, { x: src.x + 30, y: src.y + 40 });
    const copy = cloneWorkflow({ n: src }).n;
    Object.assign(created, copy, { id: created.id, x: snap(src.x + 30), y: snap(src.y + 40), label: `${src.label} (copy)`.slice(0, 80) });
    w.nodes.push(created);
  });
  select({ type: 'node', id: created.id });
  return undefined;
}

function deleteSelection() {
  const sel = state.selection;
  if (!sel) return;
  if (sel.type === 'node') {
    mutate((w) => {
      w.nodes = w.nodes.filter((n) => n.id !== sel.id);
      w.edges = w.edges.filter((e) => e.from !== sel.id && e.to !== sel.id);
    });
    toast(tr('toast.nodeDeleted'));
  } else {
    mutate((w) => {
      w.edges = w.edges.filter((e) => e.id !== sel.id);
    });
    toast(tr('toast.edgeDeleted'));
  }
  state.selection = null;
  controller.setSelection(null);
}

function connectNodes(fromId, toId) {
  if (fromId === toId) return toast(tr('toast.selfLoop'), 'error');
  if (state.wf.edges.length >= MAX_EDGES) return toast(tr('toast.limitEdges', { max: MAX_EDGES }), 'error');
  const target = findNode(state.wf, toId);
  const kind = defaultEdgeKind(target ? target.role : '');
  const probe = createEdge(fromId, toId, kind, state.wf.edges);
  if (!probe) return toast(tr('toast.edgeExists'), 'error');
  let created = null;
  mutate((w) => {
    created = createEdge(fromId, toId, kind, w.edges);
    w.edges.push(created);
  });
  select({ type: 'edge', id: created.id });
  toast(tr('toast.edgeCreated', { from: labelOf(fromId), to: labelOf(toId) }), 'ok');
  if (kind !== 'fallback' && findCycles(state.wf).hasCycle) toast(tr('toast.cycleWarning'), 'error');
  return undefined;
}

function runAutoLayout() {
  mutate((w) => {
    const laid = autoLayout(w);
    for (const n of w.nodes) {
      const ln = findNode(laid, n.id);
      if (ln) {
        n.x = ln.x;
        n.y = ln.y;
      }
    }
  });
  controller.fitView(true);
  toast(tr('toast.layoutDone'), 'ok');
}

function resetWorkflow() {
  const known = TEMPLATES.some((x) => x.meta.id === state.wf.meta.id);
  loadTemplate(known ? state.wf.meta.id : DEFAULT_TEMPLATE_ID, { announce: false });
  toast(tr('toast.resetDone'), 'ok');
}

/* ------------------------------ import / share ----------------------------- */

async function importFile(file) {
  if (!file) return;
  if (file.size > MAX_IMPORT_BYTES) return toast(tr('toast.importTooBig', { max: `${Math.round(MAX_IMPORT_BYTES / 1024)} KB` }), 'error');
  try {
    const text = await file.text();
    if (text.trim() === '') return toast(tr('toast.importEmpty'), 'error');
    const wf = parseWorkflowJson(text);
    pushHistory();
    state.wf = wf;
    state.selection = null;
    state.activeFinding = null;
    stopPlayback(true);
    controller.setWorkflow(wf, { fit: true });
    queueRefresh({ inspector: true });
    toast(tr('toast.importOk', { name: file.name }), 'ok');
  } catch (err) {
    toast(tr('toast.importFail', { msg: err && err.message ? err.message : String(err) }), 'error');
  }
  return undefined;
}

function shareUrl() {
  const base = location.href.split('#')[0];
  const encoded = encodeWorkflowHash(state.wf);
  return { url: `${base}#wf=${encoded}`, encoded };
}

async function copyShare() {
  try {
    const { url, encoded } = shareUrl();
    if (encoded.length > MAX_HASH_BYTES) {
      return toast(tr('toast.shareTooLarge', { max: `${Math.round(MAX_HASH_BYTES / 1024)} KB` }), 'error');
    }
    const ok = await copyText(url);
    if (!ok) return toast(tr('toast.copyFail'), 'error');
    try {
      history.replaceState(null, '', new URL(url).hash);
    } catch {
      /* file:// and sandboxed frames may refuse */
    }
    toast(url.length > 8000 ? tr('toast.shareTooLong') : tr('toast.shareCopied'), 'ok');
  } catch (err) {
    toast(tr('toast.error', { msg: err && err.message ? err.message : String(err) }), 'error');
  }
  return undefined;
}

/* ------------------------------ simulator ---------------------------------- */

function rebuildTrace() {
  state.trace = simulateWorkflow(state.wf, { rateLimitedProviders: [...state.chaos] });
  const total = state.trace.ok ? state.trace.totalDurationSec : 0;
  if (!state.trace.ok) state.playing = false;
  state.simTime = Math.min(state.simTime, total);
}

function eventText(ev) {
  const key = `sim.ev.${ev.type}`;
  const provider = ev.params && ev.params.provider ? providerName(ev.params.provider) : '';
  const params = {
    type: ev.type,
    node: ev.nodeId ? labelOf(ev.nodeId) : '',
    from: ev.from ? labelOf(ev.from) : '',
    to: ev.to ? labelOf(ev.to) : '',
    provider,
  };
  return tr(hasKey('en', key) ? key : 'sim.ev.other', params);
}

function renderSim() {
  const trace = state.trace;
  const total = trace.ok ? trace.totalDurationSec : 0;
  const finished = trace.ok && total > 0 && state.simTime >= total;
  const idle = !state.playing && state.simTime === 0;

  const play = $('simPlay');
  play.textContent = state.playing ? tr('sim.pause') : finished ? tr('sim.replay') : tr('sim.play');
  play.setAttribute('aria-pressed', String(state.playing));
  play.disabled = !trace.ok;
  $('simScrub').value = String(total > 0 ? Math.round((state.simTime / total) * 1000) : 0);
  $('simScrub').disabled = !trace.ok;
  $('simTime').textContent = `${fmtSec(state.simTime)} / ${fmtSec(total)}`;

  const ticker = $('simTicker');
  let cls = 'ticker';
  let text = tr('sim.idle');
  if (!trace.ok) {
    text = tr('sim.blocked', { reason: trOr(`sim.reason.${trace.reason}`, tr('sim.reason.unknown')) });
    cls += ' is-alert';
  } else if (!idle) {
    const frame = getSimulationFrame(trace, state.simTime);
    const meaningful = frame.logUpToNow.filter((ev) => ev.type !== 'handoff');
    const last = meaningful[meaningful.length - 1] || frame.logUpToNow[frame.logUpToNow.length - 1];
    if (finished) {
      text = tr('sim.finished', { sec: (Math.round(total * 10) / 10).toFixed(1), cost: fmtCost(trace.totalCostUsd) });
      cls += trace.fallbackTriggered ? ' is-alert' : ' is-ok';
    } else if (last) {
      text = `[${fmtSec(last.t)}] ${eventText(last)}`;
      if (last.type === 'rate_limit' || last.type === 'fallback') cls += ' is-alert';
    }
    if (!state.recording) controller.setSimFrame(frame);
  }
  if (idle && !state.recording) controller.setSimFrame(null);
  ticker.className = cls;
  ticker.textContent = text;
}

function simLoop(ts) {
  if (!state.playing) return;
  const total = state.trace.ok ? state.trace.totalDurationSec : 0;
  const dt = Math.min(0.1, (ts - simLast) / 1000);
  simLast = ts;
  state.simTime = Math.min(total, state.simTime + dt * SIM_SPEED);
  if (state.simTime >= total) state.playing = false;
  renderSim();
  if (state.playing) requestAnimationFrame(simLoop);
}

function startPlayback({ restart = false } = {}) {
  if (!state.trace.ok) {
    toast(tr('sim.blocked', { reason: trOr(`sim.reason.${state.trace.reason}`, tr('sim.reason.unknown')) }), 'error');
    return;
  }
  if (restart || state.simTime >= state.trace.totalDurationSec) state.simTime = 0;
  state.playing = true;
  simLast = performance.now();
  renderSim();
  requestAnimationFrame(simLoop);
}

function stopPlayback(reset = false) {
  state.playing = false;
  if (reset) state.simTime = 0;
  if (state.trace) renderSim();
}

function togglePlayback() {
  if (state.playing) stopPlayback();
  else startPlayback();
}

function renderChaos() {
  const box = $('chaosPills');
  const used = [];
  for (const n of state.wf.nodes) if (!used.includes(n.provider)) used.push(n.provider);
  const ids = Object.keys(PROVIDERS).filter((id) => used.includes(id));
  for (const id of used) if (!ids.includes(id)) ids.push(id);
  const sig = `${state.lang}|${ids.join(',')}`;
  if (state.signatures.chaos !== sig) {
    state.signatures.chaos = sig;
    box.replaceChildren();
    if (ids.length === 0) box.appendChild(h('span', { class: 'muted small', text: tr('sim.chaosNone') }));
    for (const id of ids) {
      const dot = h('span', { class: 'dot', 'aria-hidden': 'true' });
      dot.style.color = providerColor(id);
      box.appendChild(
        h(
          'button',
          {
            class: 'pill pill-chaos',
            type: 'button',
            'data-provider': id,
            'aria-pressed': 'false',
            onClick: () => toggleChaos(id),
          },
          dot,
          tr('sim.chaosPill', { provider: providerName(id) }),
        ),
      );
    }
  }
  for (const btn of box.querySelectorAll('[data-provider]')) {
    btn.setAttribute('aria-pressed', String(state.chaos.has(btn.getAttribute('data-provider'))));
  }
}

function toggleChaos(id) {
  if (state.chaos.has(id)) state.chaos.delete(id);
  else state.chaos.add(id);
  rebuildTrace();
  renderChaos();
  state.simTime = 0;
  if (state.chaos.size > 0) startPlayback({ restart: true });
  else stopPlayback(true);
}

/* ------------------------------ share kit ---------------------------------- */

async function exportCard() {
  const btn = $('exportCard');
  btn.disabled = true;
  try {
    const res = await downloadShareCardPng(state.wf, state.analysis, state.compiled, state.lang);
    toast(tr('toast.cardSaved', { name: res.filename }), 'ok');
  } catch (err) {
    toast(tr('toast.cardFail', { msg: err && err.message ? err.message : String(err) }), 'error');
  } finally {
    btn.disabled = false;
  }
}

async function exportVideo() {
  if (state.recording) return;
  if (typeof MediaRecorder === 'undefined' || typeof $('flowCanvas').captureStream !== 'function') {
    toast(tr('toast.videoUnsupported'), 'error');
    return;
  }
  stopPlayback(true);
  state.recording = true;
  const btn = $('exportVideo');
  const status = $('recStatus');
  btn.disabled = true;
  $('stage').classList.add('is-recording');
  status.hidden = false;
  status.textContent = tr('share.recording', { p: 0 });
  try {
    const res = await recordDemoClip(controller, state.wf, {
      lang: state.lang,
      onProgress: (p) => {
        status.textContent = tr('share.recording', { p: Math.round(p * 100) });
      },
    });
    if (res.ok) toast(tr('toast.videoSaved', { name: res.filename }), 'ok');
    else if (res.reason === 'unsupported') toast(tr('toast.videoUnsupported'), 'error');
    else toast(tr('toast.videoFail', { msg: res.message || res.reason }), 'error');
  } finally {
    state.recording = false;
    btn.disabled = false;
    status.hidden = true;
    $('stage').classList.remove('is-recording');
    controller.setSelection(state.selection);
    applyFindingHighlight();
    renderSim();
  }
}

/* ------------------------------ language ----------------------------------- */

function controllerLabels() {
  return {
    rateLimit: tr('canvas.rateLimit'),
    fallback: tr('canvas.fallbackBadge'),
    brand: tr('canvas.captionBrand'),
    kind: (k) => trOr(`kind.${k}`, k),
  };
}

function applyLang(lang, { persist = true } = {}) {
  state.lang = lang;
  document.documentElement.lang = lang;
  if (persist) storeLang(lang);
  applyTranslations(document, lang);
  for (const span of document.querySelectorAll('#langToggle [data-lang]')) {
    span.classList.toggle('is-active', span.getAttribute('data-lang') === lang);
  }
  state.signatures.templates = '';
  state.signatures.chaos = '';
  controller.setLabels(controllerLabels());
  if (state.wf) refresh({ inspector: true });
}

/* ------------------------------ keyboard ----------------------------------- */

function isTyping(target) {
  if (!target || !target.tagName) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable === true;
}

function onKeyDown(e) {
  if (state.recording) return;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  const typing = isTyping(e.target);

  if (mod && key === 'z' && !typing) {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  } else if (mod && key === 'y' && !typing) {
    e.preventDefault();
    redo();
  } else if (!mod && (e.key === 'Delete' || e.key === 'Backspace') && !typing && state.selection) {
    e.preventDefault();
    deleteSelection();
  } else if (!mod && e.key === ' ' && !typing) {
    const tag = e.target && e.target.tagName;
    if (tag === 'BUTTON' || tag === 'A' || tag === 'PRE' || tag === 'CODE' || (e.target && e.target.getAttribute && e.target.getAttribute('role') === 'tab')) return;
    e.preventDefault();
    togglePlayback();
  }
}

/* --------------------------------- init ------------------------------------ */

function loadInitialWorkflow() {
  const m = /^#wf=(.+)$/.exec(location.hash);
  if (m) {
    const wf = decodeWorkflowHash(m[1]);
    if (wf) return { wf, invalid: false, fromHash: true };
    return { wf: getTemplateById(DEFAULT_TEMPLATE_ID), invalid: true, fromHash: false };
  }
  const saved = loadStoredWorkflow();
  if (saved) return { wf: saved, invalid: false, fromHash: false };
  return { wf: getTemplateById(DEFAULT_TEMPLATE_ID), invalid: false, fromHash: false };
}

function onHashChange() {
  const m = /^#wf=(.+)$/.exec(location.hash);
  if (!m) return;
  const wf = decodeWorkflowHash(m[1]);
  if (!wf) {
    toast(tr('toast.hashInvalid'), 'error');
    return;
  }
  pushHistory();
  state.wf = wf;
  state.selection = null;
  state.activeFinding = null;
  stopPlayback(true);
  controller.setWorkflow(wf, { fit: true });
  queueRefresh({ inspector: true });
  toast(tr('toast.loadedFromHash'));
}

function bindUi() {
  $('langToggle').addEventListener('click', () => applyLang(state.lang === 'ja' ? 'en' : 'ja'));
  for (const { id, role } of ADD_BUTTONS) $(id).addEventListener('click', () => addNode(role));
  $('autoLayoutBtn').addEventListener('click', runAutoLayout);
  $('undoBtn').addEventListener('click', undo);
  $('redoBtn').addEventListener('click', redo);
  $('resetBtn').addEventListener('click', resetWorkflow);
  $('importBtn').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    importFile(file);
  });
  $('shareLinkBtn').addEventListener('click', copyShare);
  $('copyShareUrl').addEventListener('click', copyShare);
  $('zoomIn').addEventListener('click', () => controller.zoomBy(1.25));
  $('zoomOut').addEventListener('click', () => controller.zoomBy(1 / 1.25));
  $('fitView').addEventListener('click', () => controller.fitView(true));
  $('simPlay').addEventListener('click', togglePlayback);
  $('simReset').addEventListener('click', () => stopPlayback(true));
  $('simScrub').addEventListener('input', (e) => {
    state.playing = false;
    const total = state.trace.ok ? state.trace.totalDurationSec : 0;
    state.simTime = (Number(e.target.value) / 1000) * total;
    renderSim();
  });
  $('exportCard').addEventListener('click', exportCard);
  $('exportVideo').addEventListener('click', exportVideo);
  $('copyOut').addEventListener('click', copyOutput);
  $('downloadOut').addEventListener('click', downloadOutput);
  $('flowCanvas').addEventListener('pointerdown', () => $('stageHint').classList.add('is-faded'), { once: true });
  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('hashchange', onHashChange);
  bindTabs();
}

function init() {
  state.lang = detectLang(storedLang());
  controller = new FlowCanvasController($('flowCanvas'), {
    labels: controllerLabels(),
    callbacks: {
      onSelect: (sel) => {
        state.selection = sel;
        renderInspector();
        if (sel) setTab('inspector');
      },
      onBeforeMutate: () => pushHistory(),
      onCommit: () => queueRefresh({ inspector: true }),
      onConnect: (from, to) => connectNodes(from, to),
      onCycleEdge: (id) => cycleEdgeKind(id),
    },
  });
  const { wf, invalid, fromHash } = loadInitialWorkflow();
  state.wf = wf;
  controller.setWorkflow(wf, { fit: true });
  bindUi();
  setTab('compiler');
  applyLang(state.lang, { persist: false });
  if (invalid) toast(tr('toast.hashInvalid'), 'error');
  else if (fromHash) toast(tr('toast.loadedFromHash'));
}

try {
  init();
} catch (err) {
  const msg = err && err.message ? err.message : String(err);
  try {
    toast(`${t(detectLang(storedLang()), 'toast.error', { msg })}`, 'error');
  } catch {
    /* DOM not ready enough for a toast */
  }
  throw err;
}
