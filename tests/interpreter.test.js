import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSyntheticVault, SYNTHETIC_EVIDENCE } from '../examples/synthetic.js';
import { interpret, runSimulatedInterpreter, splitSentences } from '../src/interpreter.js';

test('sentence splitting keeps exact offsets', () => {
  const t = '  I prefer tea.  I usually walk!\nNo pattern here';
  for (const s of splitSentences(t)) assert.equal(t.slice(s.start, s.end), s.text);
});

test('every proposal quotes its evidence exactly and is labelled simulated', () => {
  const ev = SYNTHETIC_EVIDENCE.map((e, i) => ({ id: `E${i}`, text: e.content }));
  const { proposals } = interpret(ev, { boundaries: [] });
  assert.ok(proposals.length >= 5);
  for (const p of proposals) {
    assert.equal(p.generator.kind, 'simulated');
    for (const c of [...p.citations, ...p.counterEvidence]) {
      const text = ev.find((e) => e.id === c.evidenceId).text;
      assert.equal(text.slice(c.start, c.end), c.quote);
    }
  }
});

test('contradictions lower confidence and are stated', () => {
  const { proposals } = interpret([
    { id: 'a', text: 'I prefer morning sessions. I prefer morning sessions. I prefer morning sessions.' },
    { id: 'b', text: "I don't like morning sessions when it rains." },
  ]);
  const p = proposals.find((x) => x.statement === 'Prefers morning sessions');
  assert.equal(p.citations.length, 3);
  assert.equal(p.counterEvidence.length, 1);
  assert.equal(p.confidence.level, 'low');
  assert.ok(p.uncertainty.length > 0);
});

test('three uncontradicted statements give high confidence; one gives low', () => {
  const { proposals } = interpret([{ id: 'a', text: 'I usually walk. I usually walk. I usually walk. I prefer tea.' }]);
  assert.equal(proposals.find((p) => p.statement === 'Usually walk').confidence.level, 'high');
  assert.equal(proposals.find((p) => p.statement === 'Prefers tea').confidence.level, 'low');
});

test('bounded sentences are declined, not interpreted', () => {
  const { proposals, declined } = interpret([{ id: 'a', text: 'I prefer my therapist on Mondays. I prefer tea.' }], { boundaries: ['health'] });
  assert.equal(declined.length, 1);
  assert.deepEqual(proposals.map((p) => p.statement), ['Prefers tea']);
});

test('running against the synthetic record is deterministic and idempotent', () => {
  const clockAt = () => { let t = Date.parse('2026-02-01T00:00:00Z'); return () => new Date((t += 1000)).toISOString(); };
  const v1 = createSyntheticVault({ clock: clockAt() });
  const v2 = createSyntheticVault({ clock: clockAt() });
  const r1 = runSimulatedInterpreter(v1);
  runSimulatedInterpreter(v2);
  assert.equal(v1.head, v2.head, 'same inputs and clock must give the same hash chain');
  assert.ok(r1.proposed.length > 0);
  assert.equal(r1.declined.length, 1, 'the health sentence is declined under default boundaries');
  const again = runSimulatedInterpreter(v1);
  assert.equal(again.proposed.length, 0);
  assert.equal(again.skipped, r1.proposed.length);
});

test('after the participant contests a claim, re-running does not re-assert it', () => {
  const v = createSyntheticVault();
  const r = runSimulatedInterpreter(v);
  for (const id of r.proposed) v.reviewClaim(id, { decision: 'contest', reason: 'no' });
  const again = runSimulatedInterpreter(v);
  assert.equal(again.proposed.length, 0);
});
