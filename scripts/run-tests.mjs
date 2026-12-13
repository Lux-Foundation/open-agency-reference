#!/usr/bin/env node
// Runs every tests/*.test.js file with the built-in test runner. Listing the files explicitly
// (instead of `node --test tests/`) behaves the same on Node.js 20, 22, 24 and 26 and on every
// operating system, because no shell glob expansion is involved.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = readdirSync(join(root, 'tests')).filter((f) => f.endsWith('.test.js')).sort().map((f) => join('tests', f));
const r = spawnSync(process.execPath, ['--test', ...process.argv.slice(2), ...files], { cwd: root, stdio: 'inherit' });
process.exit(r.status ?? 1);
