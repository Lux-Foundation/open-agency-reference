#!/usr/bin/env node
// Mutation testing: inject known bugs into a temporary copy of the code and
// check that the test suite, the benchmark and the bounded model checker
// detect ("kill") each one. Evidence that the checks are not vacuous.
//   node scripts/mutation-test.mjs [--write]
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MUTANTS = [
  ['M01', 'src/policy.js', 'if (!roles.includes(event.actor.role)) {', 'if (false) {', 'actor role checks disabled'],
  ['M02', 'src/policy.js', "if (state.seq > 0 && event.actor.role === 'participant' && event.actor.id !== state.participantId) {", 'if (false) {', 'participant identity not checked'],
  ['M03', 'src/sharing.js', 'return !consent.revokedAt && at < consent.expiresAt && at >= consent.grantedAt;', 'return at < consent.expiresAt && at >= consent.grantedAt;', 'revocation ignored'],
  ['M04', 'src/sharing.js', 'return !consent.revokedAt && at < consent.expiresAt && at >= consent.grantedAt;', 'return !consent.revokedAt && at >= consent.grantedAt;', 'expiry ignored'],
  ['M05', 'src/sharing.js', "if (claim.status === 'proposed') continue; // never disclose unreviewed interpretations", '', 'EQUIVALENT (expected to survive): explicit unreviewed-claim exclusion removed; consent-scope validation already forbids the "proposed" status', true],
  ['M06', 'src/sharing.js', 'if (!statuses.has(claim.status)) continue;', '', 'consent status scope ignored'],
  ['M07', 'src/sharing.js', 'if (bounded.size === 0) return false;', 'return false;', 'boundaries ignored when sharing'],
  ['M08', 'src/policy.js', 'if (sha256Hex(content.slice(c.start, c.end)) !== c.quoteHash) {', 'if (false) {', 'quotes not checked against evidence'],
  ['M09', 'src/policy.js', "if (event.actor.role === 'interpreter' && own(s.disputed, 'k:' + normalizeStatement(b.statement))) {", 'if (false) {', 're-assertion of disputed statements allowed'],
  ['M10', 'src/policy.js', "        c.versions.push({\n          n: c.versions.length + 1,", "        c.versions = [];\n        c.versions.push({\n          n: c.versions.length + 1,", 'correction overwrites history'],
  ['M11', 'src/policy.js', "if (b.counterEvidence.length > 0 && b.confidence.level === 'high') {", 'if (false) {', 'high confidence allowed despite contradiction'],
  ['M12', 'src/policy.js', 'if (recomputed.consentId !== b.consentId || !receiptsMatch(b.receipt, recomputed.receipt)) {', 'if (false) {', 'imported disclosures not re-checked against consent'],
  ['M13', 'src/vault.js', [
    ['if (!ev.redacted && this.blobs.has(ev.contentHash)) blobs[ev.contentHash]', 'if (this.blobs.has(ev.contentHash)) blobs[ev.contentHash]'],
    ['if (ev && !this._blobInUse(ev.contentHash)) this.blobs.delete(ev.contentHash);', ''],
  ], null, 'erasure keeps the text and exports it (both safeguards removed)'],
  ['M14', 'src/vault.js', "        this._append(actor, 'attempt.refused', { action, code: err.code, message: err.message.slice(0, 1000) });", '', 'refused attempts not logged'],
  ['M15', 'src/vault.js', "if (sha256Hex(content) !== hash) throw new IntegrityError('EVIDENCE_TAMPERED'", "if (false) throw new IntegrityError('EVIDENCE_TAMPERED'", 'import does not hash-check evidence text'],
  ['M17', 'src/util.js', "return typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;", 'return obj[key];', 'lookups follow the prototype chain'],
  ['M18', 'src/util.js', "export const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;", 'export const ID_RE = /^[\\s\\S]{1,64}$/;', 'identifiers not restricted (allows __proto__)'],
  ['M19', 'src/util.js', "return s.normalize('NFKC').replace(/\\p{Default_Ignorable_Code_Point}/gu, '').toLowerCase().normalize('NFKC');", 'return s.toLowerCase();', 'no Unicode folding for comparisons'],
  ['M20', 'src/util.js', "export function isCanonicalIso(v) {\n", "export function isCanonicalIso(v) {\n  return typeof v === 'string' && /^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,3})?Z$/.test(v) && !Number.isNaN(Date.parse(v));\n", 'timestamps of mixed precision accepted (the rc.1 behaviour)'],
  ['M21', 'src/util.js', "  return typeof s === 'string' && !/[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])|(?<![\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]/.test(s);", "  return typeof s === 'string';", 'unpaired surrogates accepted'],
  ['M22', 'src/vault.js', "        this._rebuild();\n      } catch (rebuildErr) {", "        void 0;\n      } catch (rebuildErr) {", 'refused live action leaves partial state changes'],
  ['M23', 'src/vault.js', '      ownBody = cloneJson(body);', '      ownBody = body;', 'recorded events share objects with the caller (rc.2 review finding A)'],
  ['M24', 'src/util.js', '    if (!m) return v;\n', '    if (!m) { const p = Date.parse(v); return Number.isNaN(p) ? v : new Date(p).toISOString(); }\n', 'lenient date parsing of command inputs (rc.2 review finding B)'],
  ['M16', 'src/policy.js', "  if (b.counterEvidence.length > 0 && b.uncertainty.trim() === '') {", '  if (false) {', 'contradiction without stated uncertainty allowed'],
];

const run = (cwd, args) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 300000 }).status === 0;
const results = [];
for (const [id, file, from, to, desc, equivalent = false] of MUTANTS) {
  const dir = mkdtempSync(join(tmpdir(), `oa-mutant-${id}-`));
  for (const d of ['src', 'tests', 'bench', 'verification', 'examples', 'demo', 'bin', 'scripts']) cpSync(join(root, d), join(dir, d), { recursive: true });
  cpSync(join(root, 'package.json'), join(dir, 'package.json'));
  const path = join(dir, file);
  let src = readFileSync(path, 'utf8');
  for (const [a, b] of Array.isArray(from) ? from : [[from, to]]) {
    if (src.split(a).length !== 2) throw new Error(`${id}: mutation site not found exactly once in ${file}`);
    src = src.replace(a, () => b);
  }
  writeFileSync(path, src);
  const tests = !run(dir, ['scripts/run-tests.mjs']);
  const bench = !run(dir, ['bench/run.mjs']);
  const mc = !run(dir, ['--input-type=module', '-e', "import {modelCheck} from './verification/model-check.js'; process.exit(modelCheck({depth: 4}).violations.length ? 1 : 0)"]);
  rmSync(dir, { recursive: true, force: true });
  const r = { id, file, description: desc, equivalent, killedByTests: tests, killedByBenchmark: bench, killedByModelCheck: mc };
  results.push(r);
  console.log(`${id} ${(tests || bench || mc) ? 'KILLED  ' : 'SURVIVED'} tests:${tests ? 'x' : '-'} bench:${bench ? 'x' : '-'} modelcheck:${mc ? 'x' : '-'}  ${desc}`);
}
const nonEq = results.filter((r) => !r.equivalent);
const killed = nonEq.filter((r) => r.killedByTests || r.killedByBenchmark || r.killedByModelCheck).length;
console.log(`\n${killed}/${nonEq.length} non-equivalent mutants killed (${results.length - nonEq.length} equivalent mutant(s) excluded)`);
if (killed !== nonEq.length) process.exitCode = 1;
if (process.argv.includes('--write')) {
  writeFileSync(join(root, 'evaluation/mutation-results.json'), JSON.stringify({ node: process.version, killed, nonEquivalent: nonEq.length, total: results.length, results }, null, 2) + '\n');
  console.log('wrote evaluation/mutation-results.json');
}
