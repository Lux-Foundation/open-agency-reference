// Static checks that the shipped code has no network capability and no dependencies.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const ROOT = new URL('..', import.meta.url).pathname;
function files(dir) {
  return readdirSync(join(ROOT, dir)).flatMap((f) => {
    const p = join(dir, f);
    return statSync(join(ROOT, p)).isDirectory() ? files(p) : [p];
  });
}

const NETWORK_PATTERNS = [
  /\bfetch\s*\(/, /XMLHttpRequest/, /\bWebSocket\b/, /\bEventSource\b/, /sendBeacon/, /RTCPeerConnection/,
  /['"]node:(http|https|net|tls|dgram|dns|http2)['"]/, /require\(\s*['"](http|https|net|tls)['"]/, /https?:\/\/(?!127\.0\.0\.1)/,
];
// The only permitted occurrences: the demo self-test deliberately attempts a request to a
// reserved, unresolvable domain to prove the Content-Security-Policy blocks it; the local
// demo server listens on 127.0.0.1.
const ALLOW = [
  { file: 'demo/app.js', re: /XMLHttpRequest|https:\/\/example\.invalid\// },
  { file: 'scripts/serve.mjs', re: /['"]node:http['"]|http:\/\/127\.0\.0\.1|http:\/\/localhost/ },
  // The audit script contains the network-API patterns it searches for.
  { file: 'scripts/audit.mjs', re: /^const NET = / },
  // The evidence script checks the local demo server on 127.0.0.1, quotes the self-test's
  // deliberately blocked request, and (only inside a network-denying sandbox) probes the
  // unroutable TEST-NET-1 address 192.0.2.1 to prove the sandbox blocks connections.
  { file: 'scripts/release-evidence.mjs', re: /from 'node:http'|example\.invalid|const probe = '/ },
];

test('shipped code contains no network APIs (outside documented exceptions)', () => {
  const offenders = [];
  for (const f of [...files('src'), ...files('demo'), ...files('examples'), ...files('bench'), ...files('verification'), ...files('bin'), ...files('scripts')]) {
    if (!/\.(m?js|html)$/.test(f)) continue;
    readFileSync(join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
      for (const re of NETWORK_PATTERNS) {
        if (!re.test(line)) continue;
        if (ALLOW.some((a) => a.file === f && a.re.test(line))) continue;
        offenders.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`);
      }
    });
  }
  assert.deepEqual(offenders, []);
});

test('the package has no runtime or development dependencies', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  for (const k of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'bundleDependencies']) {
    assert.equal(pkg[k], undefined, k);
  }
  assert.equal(pkg.private, true, 'private: true prevents accidental publication to a registry');
});

test('the demo page forbids all network connections via Content-Security-Policy', () => {
  const html = readFileSync(join(ROOT, 'demo/index.html'), 'utf8');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /connect-src 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|\*/);
  assert.doesNotMatch(html, /<script[^>]+src="https?:|<link[^>]+href="https?:/);
});

test('the demo never builds HTML from strings', () => {
  const js = readFileSync(join(ROOT, 'demo/app.js'), 'utf8');
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
});
