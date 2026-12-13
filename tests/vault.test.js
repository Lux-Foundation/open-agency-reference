import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vault } from '../src/vault.js';
import { INTERP, REC, TEXT, quoteOf, setup, validClaim } from './helpers.js';

test('a new record starts with a creation event owned by the participant', () => {
  const v = Vault.create({ participantId: 'P-x (synthetic)' });
  assert.equal(v.events.length, 1);
  assert.equal(v.events[0].type, 'record.created');
  assert.equal(v.events[0].actor.role, 'participant');
  assert.equal(v.verify().ok, true);
});

test('interpreter claims start as proposed; participant claims start as accepted', () => {
  const { vault, ev } = setup();
  const c1 = vault.proposeClaim(INTERP, validClaim(ev));
  const c2 = vault.proposeClaim({ role: 'participant' }, validClaim(ev, { statement: 'I cycle most days', generator: { kind: 'participant', name: 'self', version: '1' } }));
  assert.equal(vault.claim(c1).status, 'proposed');
  assert.equal(vault.claim(c2).status, 'accepted');
  assert.equal(vault.claim(c1).versions[0].citations[0].quote, 'I prefer quiet mornings.');
});

test('accept, contest and correct are recorded with full history', () => {
  const { vault, ev } = setup();
  const c = vault.proposeClaim(INTERP, validClaim(ev));
  vault.reviewClaim(c, { decision: 'accept' });
  vault.reviewClaim(c, { decision: 'contest', reason: 'only in summer' });
  vault.reviewClaim(c, { decision: 'correct', reason: 'precision', correctedStatement: 'Prefers quiet summer mornings' });
  const cl = vault.claim(c);
  assert.equal(cl.status, 'corrected');
  assert.deepEqual(cl.versions.map((x) => [x.n, x.author, x.statement]), [
    [1, 'interpreter', 'Prefers quiet mornings'],
    [2, 'participant', 'Prefers quiet summer mornings'],
  ]);
  assert.deepEqual(cl.reviews.map((r) => r.decision), ['accept', 'contest', 'correct']);
});

test('contest requires a reason; correction must change the statement', () => {
  const { vault, ev } = setup();
  const c = vault.proposeClaim(INTERP, validClaim(ev));
  assert.throws(() => vault.reviewClaim(c, { decision: 'contest', reason: '' }), { code: 'INVALID_FIELD' });
  assert.throws(() => vault.reviewClaim(c, { decision: 'correct', reason: 'x', correctedStatement: 'prefers QUIET mornings.' }), { code: 'INVALID_FIELD' });
});

test('erasing evidence removes its text but keeps the record and dependent claims', () => {
  const { vault, ev } = setup();
  const c = vault.proposeClaim(INTERP, validClaim(ev));
  vault.redactEvidence(ev, 'no longer comfortable sharing');
  assert.equal(vault.evidenceText(ev), null);
  assert.equal(vault.snapshot().evidence[ev].redacted, true);
  const cl = vault.claim(c);
  assert.equal(cl.support, 'erased');
  assert.equal(cl.versions[0].citations[0].quote, null);
  const exported = vault.exportJson();
  assert.ok(!exported.includes('quiet mornings. I usually'));
  const copy = Vault.importRecord(exported);
  assert.equal(copy.claim(c).versions[0].statement, 'Prefers quiet mornings');
  assert.equal(vault.verify().ok, true);
});

test('erasing one of two identical evidence texts keeps the shared content for the other', () => {
  const { vault, ev } = setup();
  const ev2 = vault.addEvidence({ content: TEXT, sourceLabel: 'duplicate', synthetic: true });
  vault.redactEvidence(ev);
  assert.equal(vault.evidenceText(ev), null);
  assert.equal(vault.evidenceText(ev2), TEXT);
  assert.equal(vault.verify().ok, true);
});

test('consent-scoped disclosure delivers only what the consent covers, and logs a receipt', () => {
  const { vault, ev, inDays } = setup();
  const a = vault.proposeClaim(INTERP, validClaim(ev));
  const b = vault.proposeClaim(INTERP, validClaim(ev, { statement: 'Usually cycles to work', citations: [quoteOf(ev, TEXT, 'I usually cycle to work.')], topics: ['routines'] }));
  const p = vault.proposeClaim(INTERP, validClaim(ev, { statement: 'Is an early riser', topics: ['routines'] }));
  vault.reviewClaim(a, { decision: 'accept' });
  vault.reviewClaim(b, { decision: 'contest', reason: 'I drive now' });
  vault.grantConsent({ recipient: REC.id, purpose: 'scheduling', statuses: ['accepted'], includeEvidence: true, expiresAt: inDays(30) });
  const d = vault.requestDisclosure(REC, { purpose: 'scheduling' });
  assert.deepEqual(d.envelope.items.map((i) => i.claimId), [a]);
  assert.equal(d.envelope.items[0].evidence[0].quote, 'I prefer quiet mornings.');
  assert.ok(!d.envelope.items.some((i) => i.claimId === p));
  const s = vault.snapshot();
  assert.equal(s.disclosures.length, 1);
  assert.equal(s.disclosures[0].payloadHash, d.payloadHash);
  assert.equal(vault.verify().ok, true);
});

test('revocation reports disclosures that cannot be recalled', () => {
  const { vault, ev, inDays } = setup();
  const a = vault.proposeClaim(INTERP, validClaim(ev));
  vault.reviewClaim(a, { decision: 'accept' });
  const k = vault.grantConsent({ recipient: REC.id, purpose: 'scheduling', statuses: ['accepted'], expiresAt: inDays(30) });
  vault.requestDisclosure(REC, { purpose: 'scheduling' });
  const r = vault.revokeConsent(k, 'changed my mind');
  assert.equal(r.priorDisclosures.length, 1);
  assert.throws(() => vault.requestDisclosure(REC, { purpose: 'scheduling' }), { code: 'NO_ACTIVE_CONSENT' });
});

test('duplicate active consent for the same recipient and purpose is refused', () => {
  const { vault, inDays } = setup();
  vault.grantConsent({ recipient: REC.id, purpose: 's', statuses: ['accepted'], expiresAt: inDays(1) });
  assert.throws(() => vault.grantConsent({ recipient: REC.id, purpose: 's', statuses: ['accepted'], expiresAt: inDays(2) }), { code: 'CONSENT_DUPLICATE' });
});

test('consent must expire in the future', () => {
  const { vault, inDays } = setup();
  assert.throws(() => vault.grantConsent({ recipient: REC.id, purpose: 's', statuses: ['accepted'], expiresAt: inDays(-1) }), { code: 'INVALID_FIELD' });
});

test('the clock never goes backwards in the log', () => {
  const { vault, clk, ev } = setup();
  clk.t -= 1e9;
  vault.proposeClaim(INTERP, validClaim(ev));
  const ats = vault.events.map((e) => e.at);
  assert.deepEqual([...ats].sort(), ats);
  assert.equal(vault.verify().ok, true);
});

test('previewDisclosure neither discloses nor logs', () => {
  const { vault, ev, inDays } = setup();
  const a = vault.proposeClaim(INTERP, validClaim(ev));
  vault.reviewClaim(a, { decision: 'accept' });
  vault.grantConsent({ recipient: REC.id, purpose: 's', statuses: ['accepted'], expiresAt: inDays(1) });
  const n = vault.events.length;
  const p = vault.previewDisclosure(REC.id, 's');
  assert.equal(p.payload.length, 1);
  assert.equal(vault.events.length, n);
});
