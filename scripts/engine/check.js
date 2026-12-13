// Cross-engine check: runs the whole benchmark and a bounded model check in any JavaScript
// engine that supports ES modules, and prints a digest of every case outcome so the results can
// be compared with the committed Node.js results.
//
//   node scripts/engine/check.js
//   jsc -m scripts/engine/check.js        (JavaScriptCore, the engine in Safari)
//
// The shims are imported first and replace nothing that the engine already provides.
import './shims.js';
import { runBenchmark } from '../../bench/cases.js';
import { referenceAdapter } from '../../bench/adapters/reference.js';
import { naiveAdapter } from '../../bench/adapters/naive.js';
import { modelCheck, randomWalks } from '../../verification/model-check.js';
import { sha256Hex } from '../../src/sha256.js';

const log = typeof print === 'function' && typeof console === 'undefined' ? print : (...a) => console.log(...a);
const env = typeof globalThis.process !== 'undefined' ? `Node.js ${globalThis.process.version}` : 'shell without Node.js APIs';
const outcomes = [referenceAdapter, naiveAdapter].map((a) => {
  const r = runBenchmark(a);
  return { adapter: r.adapter, total: `${r.summary.total.passed}/${r.summary.total.applicable}`, outcomes: r.results.map((x) => `${x.id}:${x.outcome}`).join(',') };
});
for (const o of outcomes) log(`benchmark ${o.adapter}: ${o.total} core; outcome digest ${sha256Hex(o.outcomes).slice(0, 16)}`);
const mc = modelCheck({ depth: 4 });
log(`model check depth 4: ${mc.distinctStates} states, ${mc.transitions} transitions, ${mc.violations.length} violations`);
const rw = randomWalks({ runs: 50, steps: 40, seed: 7 });
log(`random walks 50x40: ${rw.violations.length} violations`);
log(`sha256("abc") = ${sha256Hex('abc')}`);
log(`environment: ${env}`);
