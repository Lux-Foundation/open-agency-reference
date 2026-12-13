#!/usr/bin/env node
// Bounded exhaustive exploration of the reference implementation.
//   node scripts/model-check.mjs [depth=5] [--write]
import { writeFileSync } from 'node:fs';
import { modelCheck, OPERATIONS } from '../verification/model-check.js';

const depth = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 5);
const r = modelCheck({ depth });
console.log(`depth ${r.depth}, ${r.operations} operations: ${r.distinctStates} distinct states, ${r.transitions} transitions (${r.refusedTransitions} refused), ${r.seconds}s`);
console.log(`violations: ${r.violations.length}`);
for (const v of r.violations.slice(0, 20)) console.log(' ', v.path.join(' → '), '::', v.problems.join('; '));
if (process.argv.includes('--write')) {
  const out = { ...r, operationNames: OPERATIONS.map((o) => o.name), node: process.version };
  writeFileSync(`evaluation/model-check-depth${depth}.json`, JSON.stringify(out, null, 2) + '\n');
  console.log(`wrote evaluation/model-check-depth${depth}.json`);
}
process.exitCode = r.violations.length ? 1 : 0;
