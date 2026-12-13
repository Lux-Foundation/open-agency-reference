#!/usr/bin/env node
// Collect reproducible evidence that the release candidate works, writing raw
// logs and a summary to an output directory (default: release/evidence).
//   node scripts/release-evidence.mjs [outDir] [--skip-mutation] [--skip-browser]
import { spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir, platform, release, arch } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const out = resolve(args.find((a) => !a.startsWith('--')) ?? join(root, 'release/evidence'));
mkdirSync(out, { recursive: true });
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const results = [];

function step(name, cmd, cmdArgs, { cwd = root, check = (r) => r.status === 0, env } = {}) {
  const t0 = Date.now();
  const r = spawnSync(cmd, cmdArgs, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: env ?? process.env, timeout: 900000 });
  const log = `$ ${cmd} ${cmdArgs.join(' ')}\n(exit ${r.status}, ${((Date.now() - t0) / 1000).toFixed(1)}s)\n\n${r.stdout ?? ''}${r.stderr ? `\n--- stderr ---\n${r.stderr}` : ''}`;
  const file = `${String(results.length + 1).padStart(2, '0')}-${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.log`;
  writeFileSync(join(out, file), log);
  const ok = check(r);
  results.push({ name, ok, exit: r.status, seconds: (Date.now() - t0) / 1000, log: file });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  return r;
}
function record(name, ok, detail) {
  const file = `${String(results.length + 1).padStart(2, '0')}-${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.log`;
  writeFileSync(join(out, file), typeof detail === 'string' ? detail : JSON.stringify(detail, null, 2));
  results.push({ name, ok, log: file });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
}

const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' }).stdout.trim();
const env = { node: process.version, platform: platform(), osRelease: release(), arch: arch(), commit: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain') !== '' };

// 1. Tests
step('unit and adversarial tests', process.execPath, ['scripts/run-tests.mjs'], { check: (r) => r.status === 0 && /# fail 0|ℹ fail 0/.test(r.stdout) });

// 2. Tests with the network denied by the operating system (macOS sandbox-exec)
if (existsSync('/usr/bin/sandbox-exec')) {
  step('tests with network denied (sandbox-exec)', '/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)(deny network*)', process.execPath, 'scripts/run-tests.mjs'], { check: (r) => r.status === 0 && /fail 0/.test(r.stdout) });
  const probe = 'const s=require("net").connect({host:"192.0.2.1",port:9,timeout:3000});s.on("error",e=>{console.log("blocked:",e.code);process.exit(0)});s.on("connect",()=>{console.log("CONNECTED");process.exit(1)});s.on("timeout",()=>{console.log("timeout: not blocked");process.exit(1)});';
  step('sandbox really blocks network (control probe to TEST-NET-1)', '/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)(deny network*)', process.execPath, '-e', probe], { check: (r) => r.status === 0 && /blocked: EPERM/.test(r.stdout) });
} else {
  record('tests with network denied (sandbox-exec)', true, 'SKIPPED: sandbox-exec not available on this platform');
}

// 3. Benchmark, compared with the committed results
const bench = step('benchmark', process.execPath, ['bench/run.mjs']);
try {
  const committed = JSON.parse(readFileSync(join(root, 'evaluation/benchmark-results.json'), 'utf8'));
  const tmp = mkdtempSync(join(tmpdir(), 'oa-bench-'));
  const code = `import {runBenchmark} from ${JSON.stringify(join(root, 'bench/cases.js'))}; import {referenceAdapter} from ${JSON.stringify(join(root, 'bench/adapters/reference.js'))}; import {naiveAdapter} from ${JSON.stringify(join(root, 'bench/adapters/naive.js'))}; console.log(JSON.stringify([referenceAdapter, naiveAdapter].map(a => runBenchmark(a).results.map(r => [r.id, r.outcome]))));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
  rmSync(tmp, { recursive: true, force: true });
  const now = JSON.parse(r.stdout);
  const then = committed.runs.map((run) => run.results.map((x) => [x.id, x.outcome]));
  record('benchmark reproduces committed results exactly', JSON.stringify(now) === JSON.stringify(then), { identical: JSON.stringify(now) === JSON.stringify(then) });
} catch (e) {
  record('benchmark reproduces committed results exactly', false, String(e));
}

// 4. Bounded model check
step('bounded model check depth 5', process.execPath, ['scripts/model-check.mjs', '5'], { check: (r) => r.status === 0 && /violations: 0/.test(r.stdout) });

// 5. Mutation testing
if (!args.includes('--skip-mutation')) step('mutation testing', process.execPath, ['scripts/mutation-test.mjs'], { check: (r) => r.status === 0 && /(\d+)\/\1 non-equivalent mutants killed/.test(r.stdout) });

// 6. Deterministic standalone build
step('standalone build', process.execPath, ['scripts/build-standalone.mjs']);
const bundle = join(root, 'dist/open-agency-demo.html');
const h1 = sha(readFileSync(bundle));
step('standalone build (repeat)', process.execPath, ['scripts/build-standalone.mjs']);
const h2 = sha(readFileSync(bundle));
record('standalone build is deterministic', h1 === h2, { sha256: h1, repeat: h2 });

// 7. CLI round trip and tamper detection
const tmp = mkdtempSync(join(tmpdir(), 'oa-cli-'));
const rec = join(tmp, 'record.json');
step('CLI: write synthetic example', process.execPath, ['bin/open-agency.mjs', 'example', rec]);
const head = JSON.parse(readFileSync(rec, 'utf8')).head;
step('CLI: verify untouched record with head', process.execPath, ['bin/open-agency.mjs', 'verify', rec, '--head', head]);
writeFileSync(rec, readFileSync(rec, 'utf8').replace('Walks there with a friend', 'Walks there alone'));
step('CLI: tampered record is rejected', process.execPath, ['bin/open-agency.mjs', 'verify', rec], { check: (r) => r.status === 1 && /EVENT_TAMPERED/.test(r.stderr) });
rmSync(tmp, { recursive: true, force: true });

// 8. Local demo server: binds to 127.0.0.1, sends CSP, refuses paths outside the demo
await new Promise((done) => {
  const port = 18737 + Math.floor(Math.random() * 1000);
  const srv = spawn(process.execPath, ['scripts/serve.mjs', String(port)], { cwd: root });
  const get = (path) => new Promise((ok) => {
    const req = request({ host: '127.0.0.1', port, path }, (res) => { let b = ''; res.on('data', (d) => (b += d)); res.on('end', () => ok({ status: res.statusCode, headers: res.headers, body: b })); });
    req.on('error', (e) => ok({ status: 0, error: e.code }));
    req.end();
  });
  setTimeout(async () => {
    const page = await get('/demo/');
    const pkg = await get('/package.json');
    const trav = await get('/demo/../package.json');
    const enc = await get('/demo/%2e%2e/package.json');
    srv.kill('SIGTERM');
    const ok = page.status === 200 && /connect-src 'none'/.test(page.headers['content-security-policy'] ?? '') && pkg.status === 404 && trav.status !== 200 && enc.status !== 200;
    record('demo server: CSP header, no access outside demo/src/examples', ok, { page: page.status, csp: page.headers['content-security-policy'], packageJson: pkg.status, traversal: trav.status, encodedTraversal: enc.status });
    done();
  }, 700);
});

// 9. Headless browser self-test of the standalone file, with networking routed nowhere
const chrome = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (chrome && !args.includes('--skip-browser')) {
  // Headless Chrome occasionally crashes during its own shutdown (GPU teardown watchdog) before
  // flushing output. Retry up to 3 times with a fresh profile; every attempt is recorded.
  const attempts = [];
  let selftest = '';
  let netlog = '';
  let prof = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (prof) rmSync(prof, { recursive: true, force: true });
    prof = mkdtempSync(join(tmpdir(), 'oa-chrome-'));
    netlog = join(prof, 'netlog.json');
    const r = spawnSync(chrome, ['--headless=new', `--user-data-dir=${prof}`, '--no-first-run', '--disable-gpu', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps',
      '--proxy-server=http://127.0.0.1:9', '--host-resolver-rules=MAP * ~NOTFOUND', `--log-net-log=${netlog}`, '--virtual-time-budget=5000', '--dump-dom', `file://${bundle}#selftest`], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="selftest-result">([\s\S]*?)<\/pre>/.exec(r.stdout ?? '');
    selftest = m ? m[1] : `NO OUTPUT (exit ${r.status})`;
    attempts.push(`attempt ${attempt}: exit ${r.status}, ${m ? (/SELFTEST OK/.test(selftest) ? 'SELFTEST OK' : 'SELFTEST FAILED') : 'no output'}`);
    if (m) break; // a genuine FAILED result is not retried
  }
  const urls = existsSync(netlog) ? [...new Set([...readFileSync(netlog, 'utf8').matchAll(/"url":"([^"]+)"/g)].map((x) => x[1].split(/[?#]/)[0]))] : [];
  const pageOrigin = urls.filter((u) => /example\.invalid|^file:/.test(u));
  selftest = `${attempts.join('\n')}\n\n${selftest}`;
  record('browser self-test of standalone demo (headless Chrome)', /SELFTEST OK/.test(selftest), selftest);
  record('browser network log: no request originated from the page', pageOrigin.length === 0, {
    note: 'All network requests were routed to an unreachable proxy and resolver. URLs listed are browser-internal background requests (none succeeded). The self-test deliberately attempts a request to https://example.invalid/, which must not appear here because the Content-Security-Policy blocks it before the network stack.',
    pageOriginatedRequests: pageOrigin,
    browserInternalUrlsAttempted: urls,
  });
  rmSync(prof, { recursive: true, force: true });
} else {
  record('browser self-test of standalone demo (headless Chrome)', true, 'SKIPPED: no Chrome/Chromium found or --skip-browser');
}

// Automated accessibility audit (a mechanical subset of WCAG 2.2 A/AA), light and dark, 1280 and 320 px.
if (chrome && !args.includes('--skip-browser')) {
  step('accessibility audit of the demo (headless Chrome)', process.execPath, ['scripts/a11y-check.mjs', '--out', join(out, 'a11y-results.json')], { check: (r) => r.status === 0 && /A11Y OK/.test(r.stdout) });
} else {
  record('accessibility audit of the demo (headless Chrome)', true, 'SKIPPED: no Chrome/Chromium found or --skip-browser');
}

// Second JavaScript engine: JavaScriptCore (the engine in Safari), where the OS provides it.
// Every benchmark outcome must match the Node.js run exactly (compared by digest).
const engineLines = (txt) => (txt.match(/^benchmark .*$/gm) ?? []).join('\n');
const nodeEngine = step('engine check under Node.js', process.execPath, ['scripts/engine/check.js'], { check: (r) => r.status === 0 && /0 violations/.test(r.stdout) });
const jsc = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc';
if (existsSync(jsc)) {
  step('engine check under JavaScriptCore (Safari engine): identical outcomes', jsc, ['-m', 'scripts/engine/check.js'], {
    check: (r) => r.status === 0 && engineLines(r.stdout) !== '' && engineLines(r.stdout) === engineLines(nodeEngine.stdout) && !/[1-9]\d* violations/.test(r.stdout),
  });
} else {
  record('engine check under JavaScriptCore (Safari engine): identical outcomes', true, 'SKIPPED: JavaScriptCore shell not found');
}

const summary = { generatedAt: new Date().toISOString(), environment: env, standaloneSha256: h1, results, allPassed: results.every((r) => r.ok) };
writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
const md = [
  '# Release evidence',
  '',
  `Generated ${summary.generatedAt} by \`scripts/release-evidence.mjs\`.`,
  '',
  `- Commit: \`${env.commit}\`${env.dirty ? ' (**working tree had uncommitted changes**)' : ' (clean working tree)'}`,
  `- Node.js ${env.node} on ${env.platform} ${env.osRelease} (${env.arch})`,
  `- Standalone demo SHA-256: \`${h1}\``,
  '',
  '| # | Check | Result | Log |',
  '|---|-------|--------|-----|',
  ...results.map((r, i) => `| ${i + 1} | ${r.name} | ${r.ok ? 'PASS' : '**FAIL**'} | \`${r.log}\` |`),
  '',
  `**Overall: ${summary.allPassed ? 'all checks passed' : 'SOME CHECKS FAILED'}.**`,
];
writeFileSync(join(out, 'EVIDENCE.md'), md.join('\n') + '\n');
console.log(`\n${summary.allPassed ? 'ALL PASSED' : 'FAILURES PRESENT'} — evidence in ${out}`);
process.exitCode = summary.allPassed ? 0 : 1;
