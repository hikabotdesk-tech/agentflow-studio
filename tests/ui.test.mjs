/**
 * AgentFlow Studio — UI / security-policy / repository tests (node --test).
 *
 * Covers: i18n symmetry, index.html ↔ app.js wiring, the strict CSP and
 * zero-innerHTML / zero-network policy, OGP + Twitter cards, the pure canvas /
 * export helpers, a smoke render of every template onto a stub 2D context,
 * and OSS repository hygiene. Browser-only code is imported only where it has
 * no top-level DOM access.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, sep } from 'node:path';

import { DICT, SUPPORTED_LANGS, detectLang, hasKey, t, tOr } from '../src/ui/i18n.js';
import { ROLES, EDGE_KINDS, ROUTES, ISOLATIONS, TEMPLATES, analyzeWorkflow, compileAll, simulateWorkflow, getSimulationFrame } from '../src/core/index.js';
import * as C from '../src/ui/canvas.js';
import * as X from '../src/ui/export_card.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const SITE = 'https://hikabotdesk-tech.github.io/agentflow-studio/';

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const rel = (p) => relative(ROOT, p).split(sep).join('/');
const allFiles = walk(ROOT).filter((p) => !rel(p).startsWith('tests/'));
const uiFiles = allFiles.filter((p) => rel(p).startsWith('src/ui/'));
const webFiles = allFiles.filter((p) => /\.(html|js|css)$/.test(p) && (rel(p) === 'index.html' || rel(p).startsWith('src/')));

/** Drop whole-line comments so doc comments may mention forbidden names. */
function codeOnly(text) {
  return text
    .split('\n')
    .filter((line) => {
      const s = line.trim();
      return !(s.startsWith('//') || s.startsWith('/*') || s.startsWith('*'));
    })
    .join('\n');
}

const html = read('index.html');
const appJs = read('src/ui/app.js');

/* ------------------------------------------------------------------------ */

describe('i18n — JA / EN dictionaries', () => {
  test('supports exactly ja and en', () => {
    assert.deepEqual([...SUPPORTED_LANGS], ['ja', 'en']);
    assert.deepEqual(Object.keys(DICT).sort(), ['en', 'ja']);
  });

  test('keys are strictly symmetric', () => {
    const ja = Object.keys(DICT.ja).sort();
    const en = Object.keys(DICT.en).sort();
    assert.deepEqual(
      ja.filter((k) => !en.includes(k)),
      [],
      'keys only in ja',
    );
    assert.deepEqual(
      en.filter((k) => !ja.includes(k)),
      [],
      'keys only in en',
    );
    assert.ok(ja.length > 150, `expected a complete dictionary, got ${ja.length} keys`);
  });

  test('no empty or non-string values; {params} match between languages', () => {
    for (const lang of SUPPORTED_LANGS) {
      for (const [k, v] of Object.entries(DICT[lang])) {
        assert.equal(typeof v, 'string', `${lang}:${k}`);
        assert.ok(v.trim().length > 0, `${lang}:${k} is empty`);
      }
    }
    const params = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    for (const k of Object.keys(DICT.ja)) {
      assert.equal(params(DICT.ja[k]), params(DICT.en[k]), `param mismatch in ${k}`);
    }
  });

  test('t() interpolates safely and falls back sensibly', () => {
    assert.equal(t('en', 'hud.grade', { grade: 'S', score: 100 }), 'Grade S · 100/100');
    assert.equal(t('ja', 'hud.cost', { cost: '$0.12' }), '$0.12/実行');
    assert.equal(t('en', 'sim.chaosPill', { provider: 'Claude' }), 'Claude 429');
    assert.equal(t('en', 'toast.copied', {}), 'Copied: {name}', 'missing params stay visible');
    assert.equal(t('xx', 'tb.reset'), DICT.en['tb.reset'], 'unknown language falls back to English');
    assert.equal(t('en', 'no.such.key'), 'no.such.key');
    assert.equal(t('en', 'toast.copied', { name: '$&{x}' }), 'Copied: $&{x}', 'replacement patterns are not interpreted');
    assert.equal(tOr('en', 'role.coder', 'x'), 'Coder');
    assert.equal(tOr('en', 'role.nope', 'x'), 'x');
    assert.ok(hasKey('ja', 'app.tagline') && !hasKey('ja', 'nope'));
  });

  test('detectLang: stored choice wins, then browser language', () => {
    assert.equal(detectLang('en', ['ja-JP']), 'en');
    assert.equal(detectLang('ja', ['en-US']), 'ja');
    assert.equal(detectLang(null, ['ja-JP', 'en']), 'ja');
    assert.equal(detectLang(null, ['en-US', 'ja']), 'en');
    assert.equal(detectLang(null, 'ja'), 'ja');
    assert.equal(detectLang(null, []), 'en');
    assert.equal(detectLang('fr', ['fr-FR']), 'en');
  });

  test('every linter finding id has title / body / fix / ok text', () => {
    const wf = TEMPLATES[0];
    const ids = analyzeWorkflow(wf).findings.map((f) => f.id);
    assert.equal(ids.length, 8, 'the linter reports 8 checks');
    for (const id of ids) {
      for (const part of ['title', 'body', 'fix', 'ok']) assert.ok(hasKey('ja', `finding.${id}.${part}`), `missing finding.${id}.${part}`);
    }
  });

  test('roles, edge kinds, routes, isolations, templates, grades and event types are all covered', () => {
    for (const r of Object.keys(ROLES)) assert.ok(hasKey('en', `role.${r}`), `role.${r}`);
    for (const k of Object.keys(EDGE_KINDS)) assert.ok(hasKey('en', `kind.${k}`), `kind.${k}`);
    for (const r of ROUTES) assert.ok(hasKey('en', `route.${r}`), `route.${r}`);
    for (const i of ISOLATIONS) assert.ok(hasKey('en', `iso.${i}`), `iso.${i}`);
    for (const g of ['S', 'A', 'B', 'C', 'D']) assert.ok(hasKey('en', `grade.${g}`), `grade.${g}`);
    assert.equal(TEMPLATES.length, 4);
    for (const tpl of TEMPLATES) {
      assert.ok(hasKey('en', `tpl.${tpl.meta.id}.title`), `tpl.${tpl.meta.id}.title`);
      assert.ok(hasKey('en', `tpl.${tpl.meta.id}.desc`), `tpl.${tpl.meta.id}.desc`);
    }
    // every event type the simulator can emit must have a ticker message
    const types = new Set();
    for (const tpl of TEMPLATES) {
      for (const pid of [null, 'anthropic', 'google', 'openai']) {
        const trace = simulateWorkflow(tpl, pid ? { rateLimitedProviders: [pid] } : {});
        for (const ev of trace.events) types.add(ev.type);
      }
    }
    for (const type of types) assert.ok(hasKey('en', `sim.ev.${type}`), `sim.ev.${type}`);
    assert.ok(hasKey('en', 'sim.reason.CYCLE_DETECTED'));
  });
});

/* ------------------------------------------------------------------------ */

describe('index.html ↔ JS wiring', () => {
  const htmlIds = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);

  test('html ids are unique', () => {
    const dupes = htmlIds.filter((id, i) => htmlIds.indexOf(id) !== i);
    assert.deepEqual(dupes, []);
  });

  test('every id looked up by app.js exists in index.html', () => {
    const ids = new Set();
    for (const m of appJs.matchAll(/getElementById\(\s*['"`]([\w-]+)['"`]\s*\)/g)) ids.add(m[1]);
    for (const m of appJs.matchAll(/\$\(\s*['"]([\w-]+)['"]\s*\)/g)) ids.add(m[1]);
    for (const m of appJs.matchAll(/\bid:\s*'(\w+)'/g)) ids.add(m[1]); // ADD_BUTTONS table
    for (const suffix of ['Compiler', 'Linter', 'Inspector']) {
      ids.add(`tab${suffix}`);
      ids.add(`panel${suffix}`);
    }
    assert.ok(ids.size > 40, `expected many ids, found ${ids.size}`);
    for (const id of ids) assert.ok(htmlIds.includes(id), `#${id} is used by app.js but missing from index.html`);
  });

  test('aria-controls / for / describedby targets exist', () => {
    for (const m of html.matchAll(/aria-(?:controls|describedby|labelledby)="([^"]+)"/g)) {
      for (const id of m[1].split(/\s+/)) assert.ok(htmlIds.includes(id), `dangling reference to #${id}`);
    }
    for (const m of html.matchAll(/\sfor="([^"]+)"/g)) assert.ok(htmlIds.includes(m[1]), `dangling for="${m[1]}"`);
  });

  test('the canvas, tabs, simulator, share kit and toast required by the product exist', () => {
    for (const id of ['flowCanvas', 'simPlay', 'simScrub', 'chaosPills', 'exportCard', 'exportVideo', 'copyShareUrl', 'toast', 'langToggle', 'tabCompiler', 'tabLinter', 'tabInspector', 'copyOut', 'downloadOut', 'fmtTabs', 'importFile']) {
      assert.ok(htmlIds.includes(id), `#${id}`);
    }
    assert.match(html, /<canvas[^>]*id="flowCanvas"/);
    assert.match(html, /id="toast"[^>]*role="status"/);
    assert.match(html, /<input[^>]*id="importFile"[^>]*accept="\.json,application\/json"/);
    assert.match(html, /<input[^>]*id="simScrub"[^>]*type="range"/);
  });

  test('all data-i18n keys in index.html exist in both dictionaries', () => {
    const keys = new Set();
    for (const m of html.matchAll(/data-i18n(?:-aria|-title)?="([^"]+)"/g)) keys.add(m[1]);
    assert.ok(keys.size > 40);
    for (const k of keys) {
      assert.ok(hasKey('ja', k) && hasKey('en', k), `missing i18n key ${k}`);
    }
  });

  test('literal i18n keys used in JS exist in both dictionaries', () => {
    const keys = new Set();
    for (const file of ['src/ui/app.js', 'src/ui/export_card.js']) {
      const src = read(file);
      for (const m of src.matchAll(/\b(?:tr|trOr|t)\(\s*(?:state\.lang,\s*|lang,\s*)?'([a-z][\w.-]*\.[\w.-]+)'/g)) keys.add(m[1]);
      for (const m of src.matchAll(/\b(?:tr|trOr|t)\(\s*(?:state\.lang,\s*|lang,\s*)?`([a-z][\w.-]*\.[\w.-]+)`/g)) {
        if (!m[1].includes('${')) keys.add(m[1]);
      }
    }
    assert.ok(keys.size > 50, `found ${keys.size} keys`);
    for (const k of keys) assert.ok(hasKey('ja', k) && hasKey('en', k), `missing i18n key ${k}`);
  });

  test('app.js imports only names that core/index.js really exports', async () => {
    const core = await import('../src/core/index.js');
    const m = /import\s*\{([^}]+)\}\s*from\s*'\.\.\/core\/index\.js'/.exec(appJs);
    assert.ok(m, 'app.js must import from ../core/index.js');
    const names = m[1].split(',').map((s) => s.trim()).filter(Boolean);
    for (const n of names) assert.ok(n in core, `core does not export ${n}`);
  });
});

/* ------------------------------------------------------------------------ */

describe('security & privacy policy', () => {
  test('CSP meta is present and strict', () => {
    const m = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html);
    assert.ok(m, 'CSP <meta> missing');
    const csp = m[1];
    for (const d of [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
      "connect-src 'self'",
      "font-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'none'",
    ]) {
      assert.ok(csp.includes(d), `CSP lacks: ${d}`);
    }
    assert.ok(!/unsafe-inline|unsafe-eval|\*|https?:/.test(csp.replace(/'self'/g, '')), 'CSP must not allow inline/eval/remote sources');
  });

  test('index.html has no inline script, inline style, <style>, or inline event handlers', () => {
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      assert.match(m[1], /\ssrc="[^"h][^"]*"/, 'scripts must be local files');
      assert.equal(m[2].trim(), '', 'no inline script bodies');
    }
    assert.ok(!/<style[\s>]/i.test(html), 'no <style> element');
    assert.ok(!/\sstyle\s*=/i.test(html), 'no inline style attributes (blocked by CSP)');
    assert.ok(!/\son[a-z]+\s*=/i.test(html.replace(/data-[\w-]+="[^"]*"/g, '')), 'no inline event handlers');
  });

  test('zero innerHTML / outerHTML / insertAdjacentHTML / document.write / eval in src/ui and index.html', () => {
    const forbidden = [/\binnerHTML\b/, /\bouterHTML\b/, /\binsertAdjacentHTML\b/, /\bdocument\.write\b/, /\beval\s*\(/, /\bnew\s+Function\b/, /setAttribute\(\s*['"]style['"]/, /\.srcdoc\b/];
    const targets = [join(ROOT, 'index.html'), ...uiFiles.filter((p) => p.endsWith('.js'))];
    assert.ok(uiFiles.some((p) => p.endsWith('app.js')));
    for (const file of targets) {
      const code = codeOnly(readFileSync(file, 'utf8'));
      for (const re of forbidden) assert.ok(!re.test(code), `${rel(file)} contains ${re}`);
    }
  });

  test('zero network APIs anywhere in src/ and index.html', () => {
    const forbidden = [/\bfetch\s*\(/, /\bXMLHttpRequest\b/, /\bWebSocket\b/, /\bEventSource\b/, /\bsendBeacon\b/, /\bimportScripts\b/, /\bnavigator\.serviceWorker\b/, /\bimport\s*\(\s*['"`]https?:/];
    for (const file of webFiles.filter((p) => !p.endsWith('.css'))) {
      const code = codeOnly(readFileSync(file, 'utf8'));
      for (const re of forbidden) assert.ok(!re.test(code), `${rel(file)} contains ${re}`);
    }
  });

  test('no remote scripts, stylesheets, fonts or imports', () => {
    for (const m of html.matchAll(/<(script|link|img|iframe|source|video|audio|object|embed)\b([^>]*)>/gi)) {
      const tag = m[1].toLowerCase();
      const attrs = m[2];
      const url = /\s(?:src|href)="([^"]+)"/.exec(attrs);
      if (!url || !/^(?:https?:)?\/\//i.test(url[1])) continue;
      assert.ok(tag === 'link' && /rel="canonical"/.test(attrs), `remote <${tag}> ${url[1]}`);
    }
    for (const file of webFiles) {
      const text = readFileSync(file, 'utf8');
      if (file.endsWith('.css')) {
        assert.ok(!/@import/i.test(text), `${rel(file)} uses @import`);
        assert.ok(!/url\(\s*['"]?(?:https?:)?\/\//i.test(text), `${rel(file)} references a remote url()`);
        assert.ok(!/@font-face/i.test(text), `${rel(file)} must not load web fonts`);
      }
      if (file.endsWith('.js')) {
        const code = codeOnly(text);
        for (const m of code.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
          assert.ok(['hikabotdesk-tech.github.io', 'github.com'].includes(m[1].toLowerCase()), `${rel(file)} references ${m[0]}`);
        }
      }
    }
  });

  test('external links are only <a href>, and open safely', () => {
    for (const m of html.matchAll(/<a\b([^>]*)>/gi)) {
      if (/href="https?:/.test(m[1]) && /target="_blank"/.test(m[1])) assert.match(m[1], /rel="[^"]*noopener[^"]*"/);
    }
    assert.match(html, /href="https:\/\/github\.com\/hikabotdesk-tech\/agentflow-studio"/);
  });

  test('the DOM is only ever built with createElement / textContent', () => {
    const code = codeOnly(appJs);
    assert.match(code, /document\.createElement/);
    assert.match(code, /textContent/);
    assert.ok(!/DOMParser|createContextualFragment/.test(code));
  });
});

/* ------------------------------------------------------------------------ */

describe('OGP & Twitter card', () => {
  const meta = (attr, name) => {
    const m = new RegExp(`<meta\\s+${attr}="${name}"\\s+content="([^"]*)"`).exec(html);
    return m ? m[1] : null;
  };

  test('required Open Graph tags point at the GitHub Pages site', () => {
    for (const p of ['og:title', 'og:description', 'og:type', 'og:url', 'og:image', 'og:image:width', 'og:image:height']) {
      assert.ok(meta('property', p), `${p} missing`);
    }
    assert.equal(meta('property', 'og:url'), SITE);
    assert.equal(meta('property', 'og:image'), `${SITE}og-image.png`);
    assert.equal(meta('property', 'og:image:width'), '1600');
    assert.equal(meta('property', 'og:image:height'), '900');
  });

  test('Twitter summary_large_image card', () => {
    assert.equal(meta('name', 'twitter:card'), 'summary_large_image');
    assert.ok(meta('name', 'twitter:title'));
    assert.ok(meta('name', 'twitter:description'));
    assert.equal(meta('name', 'twitter:image'), `${SITE}og-image.png`);
  });

  test('basic head hygiene', () => {
    assert.match(html, /<!doctype html>/i);
    assert.match(html, /<html lang="ja">/);
    assert.match(html, /<meta name="viewport"/);
    assert.match(html, /<link rel="canonical" href="https:\/\/hikabotdesk-tech\.github\.io\/agentflow-studio\/">/);
    assert.match(html, /<link rel="icon" href="favicon\.svg"/);
    assert.match(html, /<script type="module" src="src\/ui\/app\.js">/);
    assert.match(html, /ブラウザ内完結・サーバー送信ゼロ/);
  });
});

/* ------------------------------------------------------------------------ */

describe('canvas geometry (pure helpers)', () => {
  test('node size contract', () => {
    assert.equal(C.NODE_W, 210);
    assert.equal(C.NODE_H, 92);
  });

  test('getEdgeBezierPoints runs from the output port to the input port', () => {
    const a = { x: 100, y: 50 };
    const b = { x: 500, y: 250 };
    const pts = C.getEdgeBezierPoints(a, b);
    assert.equal(pts.length, 4);
    assert.deepEqual(pts[0], { x: 100 + C.NODE_W, y: 50 + C.NODE_H / 2 });
    assert.deepEqual(pts[3], { x: 500, y: 250 + C.NODE_H / 2 });
    assert.ok(pts[1].x > pts[0].x && pts[2].x < pts[3].x, 'forward edges leave rightwards and arrive from the left');
    const back = C.getEdgeBezierPoints(b, a);
    assert.ok(back[1].x > back[0].x, 'back edges still leave the output port rightwards');
    const mid = C.bezierPoint(pts, 0.5);
    assert.ok(mid.x > pts[0].x && mid.x < pts[3].x);
    assert.deepEqual(C.bezierPoint(pts, 0), pts[0]);
    assert.deepEqual(C.bezierPoint(pts, 1), pts[3]);
  });

  test('snap, clamp and edge-kind cycling', () => {
    assert.equal(C.snap(14), 10);
    assert.equal(C.snap(15), 20);
    assert.equal(C.snap(-14), -10);
    assert.equal(C.clamp(5, 0, 3), 3);
    const seen = [];
    let k = 'delegate';
    for (let i = 0; i < 4; i += 1) {
      k = C.nextEdgeKind(k);
      seen.push(k);
    }
    assert.deepEqual(seen, ['parallel', 'review', 'fallback', 'delegate']);
    for (const kind of Object.keys(EDGE_KINDS)) assert.ok(C.nextEdgeKind(kind) in EDGE_KINDS);
  });

  test('computeFitView centres every template inside the viewport', () => {
    for (const tpl of TEMPLATES) {
      const v = C.computeFitView(tpl, 900, 600, 56, 1.4);
      assert.ok(v.k >= C.MIN_ZOOM && v.k <= 1.4);
      const b = C.graphBounds(tpl);
      assert.ok(b.minX * v.k + v.x >= 0 && b.maxX * v.k + v.x <= 900, `${tpl.meta.id} overflows horizontally`);
      assert.ok(b.minY * v.k + v.y >= 0 && b.maxY * v.k + v.y <= 600, `${tpl.meta.id} overflows vertically`);
    }
    assert.deepEqual(C.computeFitView({ nodes: [], edges: [] }, 800, 400), { x: 400, y: 200, k: 1 });
  });

  test('normalizeFrame understands getSimulationFrame output', () => {
    const wf = TEMPLATES[0];
    const trace = simulateWorkflow(wf, { rateLimitedProviders: ['anthropic'] });
    assert.ok(trace.ok);
    const mid = C.normalizeFrame(getSimulationFrame(trace, trace.totalDurationSec / 2));
    assert.ok(mid.nodes.size === wf.nodes.length);
    for (const v of mid.nodes.values()) assert.ok(v.progress >= 0 && v.progress <= 1 && typeof v.state === 'string');
    const end = C.normalizeFrame(getSimulationFrame(trace, trace.totalDurationSec));
    assert.ok([...end.nodes.values()].some((n) => n.state === 'rate_limited'), 'a 429 badge state exists at the end');
    assert.ok([...end.nodes.values()].some((n) => n.state === 'fallback_done'), 'the fallback finished');
    assert.equal(C.normalizeFrame(null), null);
  });
});

/* ------------------------------------------------------------------------ */

describe('export helpers (pure)', () => {
  test('share card geometry and URL constants', () => {
    assert.equal(X.CARD_WIDTH, 1600);
    assert.equal(X.CARD_HEIGHT, 900);
    assert.equal(X.CLIP_DURATION_S, 6);
    assert.equal(X.SITE_URL, 'hikabotdesk-tech.github.io/agentflow-studio');
  });

  test('clipScript: 3 s parallel run then 3 s rate-limit run, each holding its last frame', () => {
    const a = X.clipScript(0, 20, 30);
    assert.equal(a.phase, 'parallel');
    assert.equal(a.simTime, 0);
    const midA = X.clipScript(1.35, 20, 30);
    assert.equal(midA.phase, 'parallel');
    assert.ok(midA.simTime > 0 && midA.simTime < 20);
    const holdA = X.clipScript(2.9, 20, 30);
    assert.equal(holdA.simTime, 20, 'first half holds on the final frame');
    const b = X.clipScript(3.0, 20, 30);
    assert.equal(b.phase, 'chaos');
    assert.equal(b.simTime, 0);
    const endB = X.clipScript(6, 20, 30);
    assert.equal(endB.simTime, 30);
    assert.equal(X.clipScript(99, 20, 30).progress, 1);
    assert.equal(X.clipScript(-5, 20, 30).simTime, 0);
    let prev = -1;
    for (let e = 0; e <= 3; e += 0.1) {
      const s = X.clipScript(e, 20, 30);
      assert.ok(s.simTime >= prev, 'monotonic within a phase');
      prev = s.simTime;
    }
  });

  test('pickRecorderMimeType prefers X-ready MP4 and degrades gracefully to WebM', () => {
    assert.equal(X.pickRecorderMimeType(() => true), 'video/mp4;codecs=avc1.42E01E');
    assert.equal(X.pickRecorderMimeType((m) => m.startsWith('video/webm')), 'video/webm;codecs=vp9');
    assert.equal(X.pickRecorderMimeType((m) => m === 'video/webm'), 'video/webm');
    assert.equal(X.pickRecorderMimeType((m) => m === 'video/mp4'), 'video/mp4');
    assert.equal(X.pickRecorderMimeType(() => false), '');
    assert.equal(X.pickRecorderMimeType(undefined), '');
    assert.equal(X.pickRecorderMimeType(() => { throw new Error('boom'); }), '');
  });

  test('pickChaosProvider finds a provider whose 429 triggers a fallback', () => {
    for (const tpl of TEMPLATES) {
      const pick = X.pickChaosProvider(tpl);
      assert.ok(pick.provider, `${tpl.meta.id}: provider`);
      assert.equal(pick.rescued, true, `${tpl.meta.id}: templates ship a working fallback`);
      assert.ok(simulateWorkflow(tpl, { rateLimitedProviders: [pick.provider] }).fallbackTriggered);
    }
  });

  test('markdown tokenizer / snippet helpers', () => {
    assert.deepEqual(X.tokenizeMdLine('# Title'), [{ text: '# Title', color: '#38bdf8', bold: true }]);
    const toks = X.tokenizeMdLine('- run `npm test` for **all**');
    assert.equal(toks.map((x) => x.text).join(''), '- run `npm test` for **all**');
    assert.ok(toks.some((x) => x.text === '`npm test`' && x.color === '#34d399'));
    assert.ok(toks.some((x) => x.text === '**all**' && x.bold));
    assert.deepEqual(X.snippetLines('\n\n# A\n\n\n\nbody\nmore', 10), ['# A', '', 'body', 'more']);
    assert.equal(X.snippetLines('a\nb\nc', 2).length, 2);
    assert.deepEqual(X.snippetLines(undefined), []);
  });

  test('slugify produces safe filenames', () => {
    assert.equal(X.slugify('Cross-Vendor Dev Team'), 'cross-vendor-dev-team');
    assert.equal(X.slugify('クロスベンダー'), 'workflow');
    assert.equal(X.slugify('../../etc/passwd'), 'etc-passwd');
    assert.equal(X.slugify(''), 'workflow');
  });
});

/* ------------------------------------------------------------------------ */

/** A 2D-context stub that accepts every call, so render code can be smoke-tested in Node. */
function stubContext() {
  const calls = { fillText: [], count: 0 };
  const target = {};
  const ctx = new Proxy(target, {
    get(_, prop) {
      if (prop === 'measureText') return (s) => ({ width: String(s).length * 7 });
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (prop === 'fillText') return (s) => { calls.fillText.push(String(s)); calls.count += 1; };
      if (prop === 'calls') return calls;
      if (prop in target) return target[prop];
      return () => { calls.count += 1; };
    },
    set(_, prop, value) {
      target[prop] = value;
      return true;
    },
  });
  return ctx;
}

describe('rendering smoke tests (stub 2D context)', () => {
  for (const tpl of TEMPLATES) {
    for (const lang of SUPPORTED_LANGS) {
      test(`share card renders for ${tpl.meta.id} / ${lang}`, () => {
        const ctx = stubContext();
        const canvas = { width: 0, height: 0, getContext: () => ctx };
        const analysis = analyzeWorkflow(tpl);
        const compiled = compileAll(tpl, lang);
        X.renderShareCard(canvas, tpl, analysis, compiled, lang);
        assert.equal(canvas.width, 1600);
        assert.equal(canvas.height, 900);
        const text = ctx.calls.fillText.join('\n');
        assert.match(text, /AgentFlow/);
        assert.ok(text.includes('hikabotdesk-tech.github.io/agentflow-studio'));
        assert.ok(text.includes(`Grade ${analysis.grade}`) || text.includes(`グレード ${analysis.grade}`), 'grade headline');
        assert.ok(text.includes(tpl.nodes[0].label), 'node labels are drawn');
        assert.ok(ctx.calls.count > 400, 'a rich scene is drawn');
      });
    }
  }

  test('drawGraph handles empty graphs, simulation frames, selection and link previews', () => {
    const ctx = stubContext();
    C.drawGraph(ctx, { nodes: [], edges: [] }, { view: { x: 0, y: 0, k: 1 }, width: 400, height: 300, dpr: 1, background: true, grid: true, ambient: true });
    const tpl = TEMPLATES[0];
    const trace = simulateWorkflow(tpl, { rateLimitedProviders: ['anthropic'] });
    for (const f of [0, 0.3, 0.6, 1]) {
      const frame = C.normalizeFrame(getSimulationFrame(trace, trace.totalDurationSec * f));
      C.drawGraph(ctx, tpl, {
        view: { x: 20, y: 30, k: 0.8 },
        width: 900,
        height: 600,
        dpr: 2,
        time: f * 10,
        background: true,
        grid: true,
        frame,
        selection: { type: 'node', id: tpl.nodes[1].id },
        hoverEdgeId: tpl.edges[0].id,
        highlight: new Set([tpl.nodes[0].id]),
        linkPreview: { fromId: tpl.nodes[0].id, x: 400, y: 300 },
        connectTargetId: tpl.nodes[2].id,
        labels: { rateLimit: '429 RATE LIMIT', fallback: 'FALLBACK', kind: (k) => k },
      });
    }
    assert.ok(ctx.calls.fillText.some((s) => s.includes('429 RATE LIMIT')), 'the 429 badge is drawn when a node is rate limited');
  });

  test('drawGraph tolerates dangling edges', () => {
    const ctx = stubContext();
    const wf = { nodes: [TEMPLATES[0].nodes[0]], edges: [{ id: 'x', from: 'nope', to: TEMPLATES[0].nodes[0].id, kind: 'delegate', label: '' }] };
    C.drawGraph(ctx, wf, { view: { x: 0, y: 0, k: 1 }, width: 300, height: 200, dpr: 1 });
  });
});

/* ------------------------------------------------------------------------ */

describe('CSS', () => {
  const css = read('src/ui/style.css');

  test('uses system fonts only and defines the responsive breakpoints', () => {
    assert.match(css, /system-ui/);
    assert.match(css, /@media \(max-width: 1080px\)/);
    assert.match(css, /@media \(max-width: 640px\)/);
    assert.match(css, /:focus-visible/);
    assert.match(css, /prefers-reduced-motion/);
    assert.match(css, /#090b10/);
  });

  test('styles every class the JS and HTML rely on', () => {
    const classes = new Set();
    for (const m of html.matchAll(/class="([^"]+)"/g)) m[1].split(/\s+/).forEach((c) => classes.add(c));
    for (const m of appJs.matchAll(/class:\s*'([^'$]+)'/g)) m[1].split(/\s+/).forEach((c) => classes.add(c));
    const skip = new Set(['visually-hidden', 'is-par', 'icon', 'templates', 'muted', 'small', 'is-ok', 'is-alert', 'is-active', 'is-faded', 'is-show', 'is-error', 'is-recording', 'sev-pass']);
    for (const c of classes) {
      if (skip.has(c) || !c) continue;
      assert.ok(css.includes(`.${c}`), `style.css has no rule for .${c}`);
    }
  });
});

/* ------------------------------------------------------------------------ */

describe('repository hygiene', () => {
  test('required files exist', () => {
    for (const f of ['LICENSE', '.nojekyll', 'favicon.svg', 'package.json', '.github/workflows/ci.yml', 'index.html', 'src/ui/app.js', 'src/ui/canvas.js', 'src/ui/export_card.js', 'src/ui/i18n.js', 'src/ui/style.css']) {
      assert.ok(existsSync(join(ROOT, f)), `${f} is missing`);
    }
  });

  test('package.json has zero dependencies and runs the tests', () => {
    const pkg = JSON.parse(read('package.json'));
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
      assert.equal(Object.keys(pkg[field] || {}).length, 0, `${field} must be empty`);
    }
    assert.equal(pkg.type, 'module');
    assert.equal(pkg.license, 'MIT');
    assert.match(pkg.scripts.test, /node --test/);
  });

  test('LICENSE is MIT and CI runs node --test', () => {
    assert.match(read('LICENSE'), /MIT License/);
    assert.match(read('.github/workflows/ci.yml'), /node --test/);
  });

  test('favicon is a self-contained SVG without scripts or remote references', () => {
    const svg = read('favicon.svg');
    assert.match(svg, /<svg\b/);
    assert.ok(!/<script|https?:\/\/(?!www\.w3\.org)/.test(svg));
  });
});
