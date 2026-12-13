#!/usr/bin/env node
// Pre-publication audit of the git repository (tracked files AND full history).
//
//   node scripts/audit.mjs [--denylist <file>] [--json <out.json>] [--allow-identity "Name <email>"]
//
// --denylist: a local, NOT committed, file of terms (one per line, case-insensitive
// substrings; lines starting with "re:" are regular expressions) that must not appear,
// e.g. names of private projects. It is kept outside the repository so the list itself
// is not published. Plain terms match case-insensitively; "re:" patterns are case-sensitive.
//
// Exit code 1 if any blocking finding exists. "Review" findings are for a human to judge.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const args = process.argv.slice(2);
const argv = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };

const blocking = [];
const review = [];
const info = [];
const add = (list, check, where, text) => list.push({ check, where, text: String(text).slice(0, 160) });

// ------------------------------------------------------------------ inputs
const tracked = git('ls-files').split('\n').filter(Boolean);
const textFiles = tracked.filter((f) => !/\.(png|jpe?g|gif|ico|pdf|zip|gz)$/i.test(f));
const contents = new Map(textFiles.map((f) => [f, readFileSync(resolve(root, f), 'utf8')]));
// --allow-identity "Name <email>": an approved, published author identity. Only the exact
// author/committer header lines carrying it are exempt from the scans; the same name or address
// anywhere else (file contents, commit messages) is still reported.
const allowedIdentity = argv('--allow-identity');
const historyRaw = git('log', '--all', '-p', '--no-color', '--format=commit %H%nauthor %an <%ae>%ncommitter %cn <%ce>%n%n%B');
const history = allowedIdentity
  ? historyRaw.split('\n').filter((l) => l !== `author ${allowedIdentity}` && l !== `committer ${allowedIdentity}`).join('\n')
  : historyRaw;

// ----------------------------------------------------------------- secrets
const SECRET_PATTERNS = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ['Slack token', /\bxox[abpr]-[A-Za-z0-9-]{10,}/],
  ['API key (sk-)', /\bsk-[A-Za-z0-9_-]{20,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['assignment of secret', /\b(?:api[_-]?key|secret|passw(?:or)?d|token)\s*[:=]\s*['"][^'"\s]{8,}['"]/i],
];
function scanSecrets(label, text) {
  for (const [name, re] of SECRET_PATTERNS) {
    const m = re.exec(text);
    if (m) add(blocking, `secret: ${name}`, label, m[0]);
  }
}
for (const [f, t] of contents) scanSecrets(f, t);
scanSecrets('git history', history);

// ----------------------------------------------------- personal information
const user = userInfo().username;
const PII = [
  ['email address', /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, (m) => !/@(example\.(invalid|com|org)|anthropic\.com)$/i.test(m) && !/^noreply@/i.test(m)],
  ['home directory path', /\/(?:Users|home)\/[A-Za-z0-9._-]+/g, () => true],
  ['local username', new RegExp(`\\b${user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), () => true],
  ['phone number', /(?<![\w.:-])\+?\d{1,3}[ .-]?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/g, () => true],
  ['IP address (non-local)', /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (m) => !/^(127\.0\.0\.1|0\.0\.0\.0|192\.0\.2\.\d+)$/.test(m)],
];
function scanPII(label, text, list) {
  for (const [name, re, keep] of PII) {
    for (const m of text.matchAll(re)) if (keep(m[0])) add(list, `personal info: ${name}`, label, m[0]);
  }
}
for (const [f, t] of contents) scanPII(f, t, blocking);
scanPII('git history', history, blocking);

// ---------------------------------------------------- protected terms (local denylist)
const denyFile = argv('--denylist');
if (denyFile) {
  const terms = readFileSync(denyFile, 'utf8').split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
  const res = terms.map((t) => (t.startsWith('re:') ? new RegExp(t.slice(3)) : new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')));
  const scan = (label, text) => res.forEach((re, i) => { const m = re.exec(text); if (m) add(blocking, `protected term #${i + 1}`, label, `…${text.slice(Math.max(0, m.index - 30), m.index + 40).replace(/\s+/g, ' ')}…`); });
  for (const [f, t] of contents) scan(f, t);
  scan('git history', history);
  for (const f of tracked) scan('file path', f);
  info.push({ check: 'protected-term denylist', where: '(local file, not committed)', text: `${terms.length} terms checked` });
} else {
  add(review, 'protected terms', '(not run)', 'no --denylist given; protected-term scan skipped');
}

// ------------------------------------------------------ unsupported claims
const CLAIMS = /\b(production[- ]ready|battle[- ]tested|bank[- ]grade|military[- ]grade|unbreakable|unhackable|fully secure|100% (?:secure|private|safe)|guaranteed (?:privacy|security)|GDPR[- ]compliant|HIPAA[- ]compliant|compliant with|certified|clinically|scientifically (?:validated|proven)|validated by|proven to|state[- ]of[- ]the[- ]art)\b/gi;
const NEGATION = /\b(not|no|never|without|nor|isn't|aren't|does not|do not|has not|have not)\b/i;
for (const [f, t] of contents) {
  if (!/\.(md|html)$/.test(f)) continue;
  t.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(CLAIMS)) {
      (NEGATION.test(line) ? info : review).push({ check: `claim wording "${m[0]}"${NEGATION.test(line) ? ' (negated)' : ''}`, where: `${f}:${i + 1}`, text: line.trim().slice(0, 160) });
    }
  });
}

// ------------------------------------------------------------ dependencies
const pkg = JSON.parse(contents.get('package.json'));
for (const k of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) if (pkg[k] && Object.keys(pkg[k]).length) add(blocking, 'dependencies', 'package.json', `${k} present`);
if (pkg.private !== true) add(blocking, 'publication guard', 'package.json', '"private" is not true');
for (const f of tracked) if (/(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|node_modules\/)/.test(f)) add(review, 'lockfile or vendored modules', f, 'present');
info.push({ check: 'dependencies', where: 'package.json', text: 'none declared' });
info.push({ check: 'licence field', where: 'package.json', text: pkg.license });

// ------------------------------------------------------------ network code
const NET = /\bfetch\s*\(|XMLHttpRequest|\bWebSocket\b|\bEventSource\b|sendBeacon|['"]node:(?:http|https|net|tls|dgram|dns|http2)['"]/;
for (const [f, t] of contents) {
  if (!/\.(m?js|html)$/.test(f)) continue;
  t.split('\n').forEach((line, i) => { if (NET.test(line)) review.push({ check: 'network API reference', where: `${f}:${i + 1}`, text: line.trim().slice(0, 160) }); });
}

// ---------------------------------------------------------------- git state
const remotes = git('remote').trim();
if (remotes) add(blocking, 'git remote configured', '.git/config', remotes.replace(/\n/g, ', '));
else info.push({ check: 'git remotes', where: '.git', text: 'none' });
const branches = git('branch', '--all', '--format=%(refname:short)').trim().split('\n');
info.push({ check: 'git branches', where: '.git', text: branches.join(', ') });
const authors = [...new Set(git('log', '--all', '--format=%an <%ae>|%cn <%ce>').trim().split('\n').flatMap((l) => l.split('|')))];
info.push({ check: 'git authors/committers', where: '.git', text: authors.join('; ') });
if (allowedIdentity) info.push({ check: 'approved author identity (exempt in author/committer lines only)', where: '.git', text: allowedIdentity });
const commits = git('rev-list', '--all', '--count').trim();
info.push({ check: 'git commits', where: '.git', text: commits });
const everPaths = new Set(git('log', '--all', '--format=', '--name-only').split('\n').filter(Boolean));
const removed = [...everPaths].filter((p) => !tracked.includes(p));
if (removed.length) add(review, 'files in history but not in HEAD', '.git', removed.join(', '));
const dirty = git('status', '--porcelain').trim();
if (dirty) add(review, 'uncommitted changes', 'working tree', dirty.split('\n').length + ' path(s)');

// --------------------------------------------------------------- file sizes
for (const f of tracked) {
  const size = statSync(resolve(root, f)).size;
  if (size > 1024 * 1024) add(review, 'large file', f, `${size} bytes`);
}
for (const f of tracked) if (!textFiles.includes(f)) add(review, 'binary file', f, 'check provenance and licence');

// ------------------------------------------------------------------ report
const report = { generatedAt: new Date().toISOString(), trackedFiles: tracked.length, blocking, review, info };
console.log(`Audit of ${tracked.length} tracked files and ${commits} commit(s)`);
for (const [title, list] of [['BLOCKING', blocking], ['REVIEW', review], ['INFO', info]]) {
  console.log(`\n${title} (${list.length})`);
  for (const x of list) console.log(`  [${x.check}] ${x.where}: ${x.text}`);
}
if (argv('--json')) writeFileSync(argv('--json'), JSON.stringify(report, null, 2) + '\n');
process.exitCode = blocking.length ? 1 : 0;
