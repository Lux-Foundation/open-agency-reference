import assert from 'node:assert/strict';
import { test } from 'node:test';
import { modelCheck, randomWalks } from '../verification/model-check.js';
import { runBenchmark } from '../bench/cases.js';
import { referenceAdapter } from '../bench/adapters/reference.js';
import { naiveAdapter } from '../bench/adapters/naive.js';

test('bounded exhaustive check (depth 3) finds no invariant violations', () => {
  const r = modelCheck({ depth: 3 });
  assert.ok(r.distinctStates > 100);
  assert.deepEqual(r.violations, []);
});

test('seeded random walks (40 runs x 60 steps) find no invariant violations', () => {
  const r = randomWalks({ runs: 40, steps: 60, seed: 20261212 });
  assert.deepEqual(r.violations, []);
});

test('reference passes every core benchmark case; known limitations fail as documented', () => {
  const r = runBenchmark(referenceAdapter);
  const failedCore = r.results.filter((x) => !x.knownLimitation && x.outcome !== 'pass');
  assert.deepEqual(failedCore, []);
  for (const x of r.results.filter((x) => x.knownLimitation)) assert.equal(x.outcome, 'fail', `${x.id} is documented as a limitation; update docs if it now passes`);
});

test('the benchmark discriminates: the naive baseline fails most core cases', () => {
  const r = runBenchmark(naiveAdapter);
  assert.ok(r.summary.total.passed / r.summary.total.applicable < 0.5);
});
