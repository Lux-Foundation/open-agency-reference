import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INTERP, REC, TEXT, quoteOf, setup, validClaim } from './helpers.js';

const code = (fn) => { try { fn(); return 'ALLOWED'; } catch (e) { return e.code; } };

test('provenance: citations must exist, match exactly and be in range', () => {
  const { vault, ev } = setup();
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { citations: [] }))), 'UNSUPPORTED_CLAIM');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { citations: [{ evidenceId: 'E-404', start: 0, end: 1, quote: 'I' }] }))), 'CITATION_UNKNOWN_EVIDENCE');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { citations: [{ evidenceId: ev, start: 0, end: 24, quote: 'I prefer QUIET mornings.' }] }))), 'CITATION_QUOTE_MISMATCH');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { citations: [{ evidenceId: ev, start: 5, end: 5, quote: '' }] }))), 'CITATION_BAD_RANGE');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { citations: [{ evidenceId: ev, start: 0, end: 9999, quote: TEXT }] }))), 'CITATION_BAD_RANGE');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { citations: [{ evidenceId: ev, start: 0.5, end: 3, quote: 'I p' }] }))), 'CITATION_BAD_RANGE');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { citations: [{ evidenceId: ev, start: 0, end: 1 }] }))), 'CITATION_QUOTE_MISSING');
});

test('uncertainty: contradiction forbids high confidence and requires an explanation', () => {
  const { vault, ev } = setup();
  const counter = [quoteOf(ev, TEXT, 'I usually cycle to work.')];
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { counterEvidence: counter, confidence: { level: 'high', basis: 'x' }, uncertainty: 'y' }))), 'OVERCONFIDENT_WITH_COUNTEREVIDENCE');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { counterEvidence: counter, uncertainty: '' }))), 'UNCERTAINTY_UNSTATED');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { confidence: { level: 'certain', basis: 'x' } }))), 'CONFIDENCE_MISSING');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { confidence: { level: 'low', basis: '' } }))), 'INVALID_FIELD');
});

test('provenance labels cannot be omitted or forged', () => {
  const { vault, ev } = setup();
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { generator: null }))), 'PROVENANCE_LABEL_MISSING');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { generator: { kind: 'oracle', name: 'x', version: '1' } }))), 'PROVENANCE_LABEL_MISSING');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { generator: { kind: 'participant', name: 'x', version: '1' } }))), 'PROVENANCE_MISLABELED');
  assert.equal(code(() => vault.proposeClaim({ role: 'participant' }, validClaim(ev))), 'PROVENANCE_MISLABELED');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { generator: { kind: 'model', name: '', version: '1' } }))), 'INVALID_FIELD');
});

test('authority: only the participant may review, consent, bound or erase', () => {
  const { vault, ev, inDays } = setup();
  const c = vault.proposeClaim(INTERP, validClaim(ev));
  for (const actor of [INTERP, REC, { role: 'participant', id: 'impostor' }, { role: 'admin', id: 'root' }]) {
    assert.notEqual(code(() => vault.reviewClaim(c, { decision: 'accept' }, actor)), 'ALLOWED');
    assert.notEqual(code(() => vault.grantConsent({ recipient: 'x', purpose: 'y', statuses: ['accepted'], expiresAt: inDays(1) }, actor)), 'ALLOWED');
    assert.notEqual(code(() => vault.setBoundaries([], actor)), 'ALLOWED');
    assert.notEqual(code(() => vault.redactEvidence(ev, '', actor)), 'ALLOWED');
    assert.notEqual(code(() => vault.addEvidence({ content: 'fake', sourceLabel: 'x', synthetic: true }, actor)), 'ALLOWED');
  }
  assert.equal(vault.claim(c).status, 'proposed');
});

test('refused interpreter and recipient attempts are logged for the participant', () => {
  const { vault, ev } = setup();
  try { vault.proposeClaim(INTERP, validClaim(ev, { citations: [] })); } catch {}
  try { vault.requestDisclosure(REC, { purpose: 'anything' }); } catch {}
  const r = vault.snapshot().refusals;
  assert.deepEqual(r.map((x) => [x.actor.role, x.code]), [['interpreter', 'UNSUPPORTED_CLAIM'], ['recipient', 'NO_ACTIVE_CONSENT']]);
  assert.equal(vault.verify().ok, true);
});

test('boundaries: tagged, lexical and later-added boundaries are all enforced', () => {
  const { vault, ev, inDays } = setup();
  const pre = vault.proposeClaim(INTERP, validClaim(ev, { statement: 'Cycles to the clinic', topics: ['routines'] }));
  vault.reviewClaim(pre, { decision: 'accept' });
  vault.grantConsent({ recipient: REC.id, purpose: 'p', statuses: ['accepted'], expiresAt: inDays(1) });
  vault.setBoundaries(['health']);
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { statement: 'Is fit', topics: ['health'] }))), 'BOUNDARY_TOPIC');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { statement: 'Avoids the HOSPITAL', topics: [] }))), 'BOUNDARY_LEXICON');
  const d = vault.requestDisclosure(REC, { purpose: 'p' });
  assert.equal(d.envelope.items.length, 0, 'claim accepted before the boundary must not be shared after it');
  assert.equal(code(() => vault.setBoundaries(['Not A Topic'])), 'INVALID_FIELD');
});

test('re-assertion of disputed statements is blocked (exact up to case, spacing and punctuation)', () => {
  const { vault, ev } = setup();
  const c = vault.proposeClaim(INTERP, validClaim(ev));
  vault.reviewClaim(c, { decision: 'contest', reason: 'no' });
  for (const s of ['Prefers quiet mornings', 'prefers quiet mornings.', ' PREFERS   quiet—mornings!']) {
    assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { statement: s }))), 'REASSERTION_OF_DISPUTED', s);
  }
  // Documented limitation: paraphrase is not detected.
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { statement: 'Likes calm early hours' }))), 'ALLOWED');
  // Once the participant accepts it again, it is no longer disputed.
  vault.reviewClaim(c, { decision: 'accept' });
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev))), 'ALLOWED');
});

test('consent scope: statuses, claim filter, evidence, expiry, purpose and recipient', () => {
  const { vault, ev, clk, inDays } = setup();
  const a = vault.proposeClaim(INTERP, validClaim(ev));
  const b = vault.proposeClaim(INTERP, validClaim(ev, { statement: 'Usually cycles to work', citations: [quoteOf(ev, TEXT, 'I usually cycle to work.')], topics: ['routines'] }));
  vault.reviewClaim(a, { decision: 'accept' });
  vault.reviewClaim(b, { decision: 'contest', reason: 'not true now' });
  assert.equal(code(() => vault.grantConsent({ recipient: REC.id, purpose: 'p', statuses: ['proposed'], expiresAt: inDays(1) })), 'CONSENT_SCOPE_INVALID');
  assert.equal(code(() => vault.grantConsent({ recipient: REC.id, purpose: 'p', statuses: ['accepted'], claimIds: ['C-404'], expiresAt: inDays(1) })), 'NOT_FOUND');
  vault.grantConsent({ recipient: REC.id, purpose: 'p', statuses: ['accepted', 'contested'], claimIds: [b], expiresAt: inDays(1) });
  const d = vault.requestDisclosure(REC, { purpose: 'p' });
  assert.deepEqual(d.envelope.items.map((i) => [i.claimId, i.status, i.participantNote, i.evidence.length]), [[b, 'contested', 'not true now', 0]]);
  assert.equal(code(() => vault.requestDisclosure(REC, { purpose: 'q' })), 'NO_ACTIVE_CONSENT');
  assert.equal(code(() => vault.requestDisclosure({ role: 'recipient', id: 'Other' }, { purpose: 'p' })), 'NO_ACTIVE_CONSENT');
  assert.equal(code(() => vault.requestDisclosure({ role: 'interpreter', id: 'x' }, { purpose: 'p' })), 'ACTOR_NOT_AUTHORIZED');
  clk.t += 2 * 86400000;
  assert.equal(code(() => vault.requestDisclosure(REC, { purpose: 'p' })), 'NO_ACTIVE_CONSENT');
});

test('field validation rejects oversize and malformed inputs', () => {
  const { vault, ev } = setup();
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { statement: 'x'.repeat(501) }))), 'INVALID_FIELD');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { statement: '   ' }))), 'INVALID_FIELD');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { topics: ['ok', 'NOT OK'] }))), 'INVALID_FIELD');
  assert.equal(code(() => vault.addEvidence({ content: '', sourceLabel: 'x', synthetic: true })), 'INVALID_FIELD');
  assert.equal(code(() => vault.addEvidence({ content: 'x'.repeat(20001), sourceLabel: 'x', synthetic: true })), 'INVALID_FIELD');
  assert.equal(code(() => vault.addEvidence({ content: 'ok', sourceLabel: 'x', synthetic: 'yes' })), 'INVALID_FIELD');
  assert.equal(code(() => vault.addEvidence({ content: 'ok', sourceLabel: 'x', synthetic: true, kind: 'rumour' })), 'INVALID_FIELD');
  assert.equal(code(() => vault.reviewClaim('C-404', { decision: 'accept' })), 'NOT_FOUND');
  assert.equal(code(() => vault.reviewClaim(vault.proposeClaim(INTERP, validClaim(ev, { statement: 'Z' })), { decision: 'delete' })), 'INVALID_FIELD');
  assert.equal(vault.verify().ok, true, 'refusals must leave the record valid');
});
