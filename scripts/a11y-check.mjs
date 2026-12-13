#!/usr/bin/env node
// Automated accessibility checks of the single-file demo in headless Chrome.
//   node scripts/a11y-check.mjs [--out file.json]
// Builds dist/open-agency-demo.html, injects scripts/a11y/audit.js (with its own CSP hash, so
// the page keeps a strict policy), and audits four variants: light and dark colour schemes at
// a 1280 px and a 320 px wide viewport. Exits non-zero if any issue is found.
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const chrome = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
if (!chrome) { console.log('SKIPPED: no Chrome or Chromium found (set CHROME=/path/to/chrome)'); process.exit(0); }

spawnSync(process.execPath, [join(root, 'scripts/build-standalone.mjs')], { stdio: 'ignore' });
const base = readFileSync(join(root, 'dist/open-agency-demo.html'), 'utf8');
const audit = readFileSync(join(root, 'scripts/a11y/audit.js'), 'utf8');
const b64 = (s) => createHash('sha256').update(s, 'utf8').digest('base64');

function variant(dark) {
  // Pin the colour scheme regardless of the system setting (headless Chrome follows it).
  let html = base;
  const style = /<style>([\s\S]*?)<\/style>/.exec(html)[1];
  const forced = style.replace('@media (prefers-color-scheme: dark)', dark ? '@media all' : '@media not all')
    .replace('color-scheme: light dark;', `color-scheme: ${dark ? 'dark' : 'light'};`);
  if (forced === style) throw new Error('could not pin the colour scheme');
  html = html.replace(style, forced).replace(`'sha256-${b64(style)}'`, `'sha256-${b64(forced)}'`);
  html = html.replace(/script-src ([^;]+);/, `script-src $1 'sha256-${b64(audit)}';`);
  return html.replace('</body>', `<script>${audit}</script>\n</body>`);
}

const work = mkdtempSync(join(tmpdir(), 'oa-a11y-'));
const results = [];
for (const dark of [false, true]) {
  for (const width of [1280, 320]) {
    // Headless Chrome will not make a window narrower than 500 px, so narrow viewports are
    // tested by loading the page in an iframe of that width (its own viewport and media queries).
    const page = join(work, `demo-${dark ? 'dark' : 'light'}.html`);
    writeFileSync(page, variant(dark));
    let file = page;
    if (width < 500) {
      file = join(work, `frame-${dark ? 'dark' : 'light'}-${width}.html`);
      writeFileSync(file, `<!DOCTYPE html><html lang="en"><title>frame</title><body style="margin:0"><iframe title="demo" src="${page.split('/').pop()}" style="width:${width}px;height:900px;border:0"></iframe>`
        + `<script>addEventListener('message', (e) => { const p = document.createElement('pre'); p.id = 'a11y-result'; p.textContent = e.data; document.body.append(p); });</script></body></html>`);
    }
    const prof = mkdtempSync(join(work, 'prof-'));
    let out = '';
    for (let attempt = 1; attempt <= 3 && !out; attempt++) {
      const r = spawnSync(chrome, ['--headless=new', `--user-data-dir=${prof}`, '--no-first-run', '--disable-gpu', '--disable-background-networking', '--disable-component-update',
        '--proxy-server=http://127.0.0.1:9', '--host-resolver-rules=MAP * ~NOTFOUND', `--window-size=${Math.max(width, 1280)},900`, '--virtual-time-budget=8000', '--dump-dom', `file://${file}`], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
      const m = /<pre id="a11y-result">([\s\S]*?)<\/pre>/.exec(r.stdout ?? '');
      if (m) out = m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    }
    const res = out ? JSON.parse(out) : { issues: [{ rule: 'harness', el: '-', detail: 'no result from browser' }], stats: {} };
    results.push({ scheme: dark ? 'dark' : 'light', width, ...res });
  }
}
rmSync(work, { recursive: true, force: true });

let total = 0;
for (const r of results) {
  total += r.issues.length;
  console.log(`${r.scheme.padEnd(5)} ${String(r.width).padStart(4)}px: ${r.issues.length} issue(s); ${JSON.stringify(r.stats)}`);
  for (const i of r.issues) console.log(`    [${i.rule}] ${i.el}: ${i.detail}`);
}
const oi = process.argv.indexOf('--out');
if (oi > 0) writeFileSync(process.argv[oi + 1], JSON.stringify({ chrome: spawnSync(chrome, ['--version'], { encoding: 'utf8' }).stdout.trim(), results }, null, 2) + '\n');
console.log(total ? `A11Y ISSUES: ${total}` : 'A11Y OK');
process.exit(total ? 1 : 0);
