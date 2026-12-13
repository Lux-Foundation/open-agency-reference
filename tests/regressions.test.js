// Regression tests for findings of the independent pre-release review (rc.1).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashEvent } from '../src/policy.js';
import { Vault } from '../src/vault.js';
import { INTERP, REC, setup, validClaim } from './helpers.js';

const code = (fn) => { try { fn(); return 'ALLOWED'; } catch (e) { return e.code ?? `UNCODED ${e.name}: ${e.message}`; } };
const DANGEROUS_IDS = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'prototype', ' C-1', 'a b', '', 'x'.repeat(65)];

function rechain(rec) {
  let prev = null;
  rec.events.forEach((e, i) => { e.seq = i + 1; e.prev = prev; e.hash = hashEvent(e); prev = e.hash; });
  rec.head = prev; rec.eventCount = rec.events.length;
  return rec;
}

test('R1: dangerous identifiers are refused by every command and do not pollute Object.prototype', () => {
  const { vault, ev } = setup();
  for (const id of DANGEROUS_IDS) {
    for (const fn of [
      () => vault.redactEvidence(id),
      () => vault.reviewClaim(id, { decision: 'accept' }),
      () => vault.revokeConsent(id),
      () => vault.grantConsent({ recipient: 'r', purpose: 'p', statuses: ['accepted'], claimIds: [id], expiresAt: '2099-01-01T00:00:00.000Z' }),
      () => vault.proposeClaim(INTERP, validClaim(ev, { citations: [{ evidenceId: id, start: 0, end: 1, quote: 'I' }] })),
    ]) {
      const r = code(fn);
      assert.ok(['INVALID_ID', 'NOT_FOUND', 'CITATION_UNKNOWN_EVIDENCE'].includes(r), `${JSON.stringify(id)} -> ${r}`);
    }
  }
  for (const k of ['redacted', 'status', 'revokedAt', 'versions']) assert.equal({}[k], undefined, `Object.prototype.${k} polluted`);
  assert.equal(vault.verify().ok, true);
});

test('R1: forged events using dangerous identifiers are rejected on import with coded errors', () => {
  const { vault } = setup();
  const base = vault.exportRecord();
  const P = { role: 'participant', id: base.participantId };
  const at = base.events.at(-1).at;
  const bodies = [
    ['evidence.redacted', { evidenceId: '__proto__', reason: '' }],
    ['claim.reviewed', { claimId: 'toString', decision: 'accept', reason: '', correctedStatement: null }],
    ['consent.revoked', { consentId: 'constructor', reason: '' }],
    ['consent.granted', { consentId: '__proto__', recipient: 'r', purpose: 'p', scope: { statuses: ['accepted'], claimIds: null, includeEvidence: false }, expiresAt: '2099-01-01T00:00:00.000Z' }],
  ];
  for (const [type, body] of bodies) {
    const rec = structuredClone(base);
    rec.events.push({ v: 1, seq: 0, at, actor: P, type, body, prev: null });
    const r = code(() => Vault.importRecord(rechain(rec)));
    assert.equal(r, 'REPLAY_REJECTED', `${type}: ${r}`);
  }
  assert.equal({}.redacted, undefined);
  assert.equal({}.revokedAt, undefined);
});

test('R2: malformed but correctly hashed events never cause uncoded errors on import', () => {
  const { vault, ev, inDays } = setup();
  const c = vault.proposeClaim(INTERP, validClaim(ev));
  vault.reviewClaim(c, { decision: 'accept' });
  vault.grantConsent({ recipient: REC.id, purpose: 'p', statuses: ['accepted'], includeEvidence: true, expiresAt: inDays(1) });
  vault.requestDisclosure(REC, { purpose: 'p' });
  const base = vault.exportRecord();
  const mutations = [
    (r) => { r.events.at(-1).body.receipt = [null]; },
    (r) => { r.events.at(-1).body.receipt = [[]]; },
    (r) => { r.events.at(-1).body.receipt = 'x'; },
    (r) => { r.events.at(-1).body.receipt[0].evidence = [null]; },
    (r) => { r.events.at(-1).body.receipt[0].evidence = 'x'; },
    (r) => { r.events.at(-1).body = null; },
    (r) => { r.events.at(-1).body = []; },
    (r) => { r.events.at(-1).actor = null; },
    (r) => { r.events[3].body.citations = [null]; },
    (r) => { r.events[3].body.citations = 'x'; },
    (r) => { r.events[3].body.confidence = []; },
    (r) => { r.events[3].body.topics = null; },
    (r) => { r.events[3].body.generator = 5; },
    (r) => { r.events[2].body.source = null; },
    (r) => { r.events[4].body.decision = { toString: 1 }; },
  ];
  mutations.forEach((m, i) => {
    const rec = structuredClone(base);
    m(rec);
    let result;
    try { rechain(rec); result = code(() => Vault.importRecord(rec)); } catch { result = 'UNHASHABLE'; }
    assert.ok(/^(REPLAY_REJECTED|MALFORMED|UNHASHABLE|EVENT_TAMPERED|CHAIN_BROKEN)$/.test(result), `mutation #${i}: ${result}`);
  });
});

test('R2: unknown top-level fields in a record are rejected', () => {
  const { vault } = setup();
  const rec = vault.exportRecord();
  rec.notes = 'smuggled text';
  assert.equal(code(() => Vault.importRecord(rec)), 'MALFORMED');
});

test('R3: import time is roughly linear (20,000 events well under the limit)', () => {
  const clk = { t: Date.parse('2030-01-01T00:00:00.000Z') };
  const v = Vault.create({ participantId: 'P', clock: () => new Date((clk.t += 1000)).toISOString() });
  const ev = v.addEvidence({ content: 'I prefer tea.', sourceLabel: 's', synthetic: true });
  for (let i = 0; v.events.length < 19990; i++) {
    const c = v.proposeClaim(INTERP, validClaim(ev, { statement: `Prefers tea ${i}`, citations: [{ evidenceId: ev, start: 0, end: 13, quote: 'I prefer tea.' }] }));
    v.reviewClaim(c, { decision: 'contest', reason: 'no' });
  }
  const t0 = Date.now();
  Vault.importRecord(v.exportJson());
  const secs = (Date.now() - t0) / 1000;
  assert.ok(secs < 15, `import of ${v.events.length} events took ${secs}s`);
});

test('R4: timestamps must be canonical; expiry cannot be evaded by precision', () => {
  const clk = { t: Date.parse('2030-01-01T00:00:00.000Z') };
  const v = Vault.create({ participantId: 'P', clock: () => new Date(clk.t).toISOString() });
  const ev = v.addEvidence({ content: 'I prefer tea.', sourceLabel: 's', synthetic: true });
  const c = v.proposeClaim(INTERP, validClaim(ev, { statement: 'Prefers tea', citations: [{ evidenceId: ev, start: 0, end: 13, quote: 'I prefer tea.' }] }));
  v.reviewClaim(c, { decision: 'accept' });
  v.grantConsent({ recipient: REC.id, purpose: 'p', statuses: ['accepted'], expiresAt: '2030-01-01T00:01:00Z' }); // normalised to .000Z
  clk.t += 60700; // 00:01:00.700, after expiry
  assert.equal(code(() => v.requestDisclosure(REC, { purpose: 'p' })), 'NO_ACTIVE_CONSENT');
  assert.equal(code(() => v.grantConsent({ recipient: 'x', purpose: 'p', statuses: ['accepted'], expiresAt: '2031-02-30T00:00:00.000Z' })), 'INVALID_FIELD');
  assert.equal(code(() => v.grantConsent({ recipient: 'x', purpose: 'p', statuses: ['accepted'], expiresAt: 'soon' })), 'INVALID_FIELD');
  // Forged non-canonical timestamps in an import are rejected.
  const rec = v.exportRecord();
  rec.events.at(-1).at = rec.events.at(-1).at.replace(/\.\d{3}Z$/, 'Z');
  assert.match(rec.events.at(-1).at, /:\d{2}Z$/);
  assert.equal(code(() => Vault.importRecord(rechain(rec))), 'REPLAY_REJECTED');
});

test('R5: unpaired surrogates are refused everywhere', () => {
  const { vault, ev } = setup();
  assert.equal(code(() => vault.addEvidence({ content: 'I prefer tea \uD800', sourceLabel: 's', synthetic: true })), 'INVALID_FIELD');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { statement: 'Prefers \uDFFF' }))), 'INVALID_FIELD');
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { citations: [{ evidenceId: ev, start: 0, end: 1, quote: '\uDFFF' }] }))), 'CITATION_QUOTE_MISMATCH');
  const c = vault.proposeClaim(INTERP, validClaim(ev));
  assert.equal(code(() => vault.reviewClaim(c, { decision: 'contest', reason: 'x\uD800' })), 'INVALID_FIELD');
  const rec = vault.exportRecord();
  const h = Object.keys(rec.blobs)[0];
  rec.blobs[h] = rec.blobs[h] + '\uD800';
  assert.equal(code(() => Vault.importRecord(rec)), 'MALFORMED');
  assert.equal(vault.verify().ok, true);
});

test('R6: invisible and styled characters do not evade re-assertion or boundary checks', () => {
  const { vault, ev } = setup();
  const c = vault.proposeClaim(INTERP, validClaim(ev));
  vault.reviewClaim(c, { decision: 'contest', reason: 'no' });
  for (const s of ['𝐏refers quiet mornings', 'Pre​fers quiet mornings', 'Pre­fers quiet mornings', 'Prefers⁠ quiet mornings', 'ＰＲＥＦＥＲＳ quiet mornings']) {
    assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { statement: s }))), 'REASSERTION_OF_DISPUTED', JSON.stringify(s));
  }
  vault.setBoundaries(['health']);
  for (const s of ['Sees a thera​pist', 'Sees a 𝐭herapist', 'Sees a THERAPIST', 'Sees a ｔｈｅｒａｐｉｓｔ']) {
    assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { statement: s, topics: [] }))), 'BOUNDARY_LEXICON', JSON.stringify(s));
  }
  // Documented limitation: look-alike letters from another script are not folded.
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev, { statement: 'Sees a thеrapist', topics: [] }))), 'ALLOWED');
});

test('R10: tampering is rejected with the specific integrity code', () => {
  const { vault, ev } = setup();
  const c = vault.proposeClaim(INTERP, validClaim(ev));
  vault.reviewClaim(c, { decision: 'accept' });
  const cases = [
    [(r) => r.events.splice(2, 1), 'TRUNCATED'], // eventCount no longer matches
    [(r) => { r.events.splice(2, 1); r.eventCount -= 1; }, 'CHAIN_BROKEN'],
    [(r) => { r.events.splice(2, 0, structuredClone(r.events[2])); r.eventCount += 1; }, 'CHAIN_BROKEN'],
    [(r) => { [r.events[2], r.events[3]] = [r.events[3], r.events[2]]; }, 'CHAIN_BROKEN'],
    [(r) => { r.events[3].body.statement = 'x'; }, 'EVENT_TAMPERED'],
  ];
  for (const [m, expected] of cases) {
    const rec = vault.exportRecord();
    m(rec);
    assert.equal(code(() => Vault.importRecord(rec)), expected);
  }
});

// ---- findings of the rc.2 re-review

test('R11: changing the caller\'s arrays after an action cannot alter the log or disable G7', () => {
  const { vault, ev } = setup();
  const statuses = ['accepted'];
  vault.grantConsent({ recipient: REC.id, purpose: 'p', statuses, expiresAt: '2099-01-01T00:00:00.000Z' });
  statuses.push('contested');
  const claim = validClaim(ev);
  const c = vault.proposeClaim(INTERP, claim);
  claim.topics.push('changed'); claim.confidence.level = 'high'; claim.generator.kind = 'participant';
  vault.reviewClaim(c, { decision: 'contest', reason: 'no' });
  const topics = ['finance'];
  vault.setBoundaries(topics);
  topics.push('religion');
  // A refused participant action triggers a rebuild of the state from the log.
  assert.equal(code(() => vault.reviewClaim(c, { decision: 'contest', reason: '' })), 'INVALID_FIELD');
  // The contested statement must still be protected against re-assertion.
  assert.equal(code(() => vault.proposeClaim(INTERP, validClaim(ev))), 'REASSERTION_OF_DISPUTED');
  assert.equal(vault.verify().ok, true);
  assert.deepEqual(vault.snapshot().boundaries, ['finance']);
  assert.ok(Object.isFrozen(vault.events.at(-1)) && Object.isFrozen(vault.events.at(-1).body));
});

test('R12: date inputs are accepted only with an explicit zone and in-range fields', () => {
  const { vault } = setup();
  const grant = (expiresAt, purpose) => code(() => vault.grantConsent({ recipient: 'x', purpose, statuses: ['accepted'], expiresAt }));
  for (const [i, bad] of ['2099-01-01 junk', '2099-01-01T00:00:00', '2099-01-01T24:00:00Z', '2099-02-30T00:00:00Z', '2099-01-01', 'Jan 1 2099', '2099-01-01T00:60:00Z'].entries()) {
    assert.equal(grant(bad, `bad-${i}`), 'INVALID_FIELD', bad);
  }
  assert.equal(grant('2099-01-01T00:00:00Z', 'ok-1'), 'ALLOWED');
  assert.equal(grant('2099-01-01T01:00:00+01:00', 'ok-2'), 'ALLOWED');
  const k = vault.snapshot().consentOrder.at(-1);
  assert.equal(vault.snapshot().consents[k].expiresAt, '2099-01-01T00:00:00.000Z');
});
