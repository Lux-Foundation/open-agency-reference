#!/usr/bin/env node
// Assemble a locally staged release candidate for review. Publishes nothing.
//   node scripts/stage-release.mjs <tag> <evidenceDir> [--denylist <file>]
// Writes release/<version>/ with: source archive, git bundle (full history),
// standalone demo, evidence, audit report, file manifest and SHA256SUMS.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const [tag, evidenceDir] = process.argv.slice(2);
if (!tag || !evidenceDir) { console.error('usage: stage-release.mjs <tag> <evidenceDir> [--denylist <file>]'); process.exit(2); }
const di = process.argv.indexOf('--denylist');
const denylist = di >= 0 ? process.argv[di + 1] : undefined;
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

const version = tag.replace(/^v/, '');
const commit = git('rev-list', '-n', '1', tag).trim();
const out = join(root, 'release', version);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const name = `open-agency-reference-${version}`;
git('archive', '--format=tar.gz', `--prefix=${name}/`, '-o', join(out, `${name}.tar.gz`), tag);
git('bundle', 'create', join(out, `${name}.git-bundle`), tag);
execFileSync(process.execPath, ['scripts/build-standalone.mjs'], { cwd: root });
cpSync(join(root, 'dist/open-agency-demo.html'), join(out, 'open-agency-demo.html'));
cpSync(resolve(evidenceDir), join(out, 'evidence'), { recursive: true });
const audit = spawnSync(process.execPath, ['scripts/audit.mjs', '--json', join(out, 'audit-report.json'), ...(denylist ? ['--denylist', denylist] : [])], { cwd: root, encoding: 'utf8' });
writeFileSync(join(out, 'audit-report.txt'), audit.stdout + (audit.stderr || ''));

// File manifest of the tagged tree
const files = git('ls-tree', '-r', '--long', tag).trim().split('\n').map((l) => {
  const [meta, path] = l.split('\t');
  const [, , blob, size] = meta.split(/\s+/);
  const content = execFileSync('git', ['cat-file', 'blob', blob], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
  return { path, bytes: Number(size), sha256: createHash('sha256').update(content).digest('hex') };
});
writeFileSync(join(out, 'file-manifest.json'), JSON.stringify({ tag, commit, files }, null, 2) + '\n');

// SHA256SUMS of the staged artifacts
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const sums = walk(out).filter((p) => !p.endsWith('SHA256SUMS')).sort().map((p) => `${sha(p)}  ${relative(out, p)}`);
writeFileSync(join(out, 'SHA256SUMS'), sums.join('\n') + '\n');
console.log(`staged ${tag} (${commit}) in ${out}\n  ${files.length} files in tree; audit exit ${audit.status}; ${sums.length} artifacts hashed`);
if (!existsSync(join(out, 'evidence', 'summary.json'))) console.log('  WARNING: evidence/summary.json missing');
