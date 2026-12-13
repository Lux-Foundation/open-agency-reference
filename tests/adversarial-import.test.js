import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashEvent } from '../src/policy.js';
import { sha256Hex } from '../src/sha256.js';
import { Vault } from '../src/vault.js';
import { INTERP, REC, setup, validClaim } from './helpers.js';

function exported() {
  const { vault, ev, inDays } = setup();
  const c = vault.proposeClaim(INTERP, validClaim(ev));
  vault.reviewClaim(c, { decision: 'accept' });
  vault.grantConsent({ recipient: REC.id, purpose: 'p', statuses: ['accepted'], includeEvidence: true, expiresAt: inDays(3) });
  vault.requestDisclosure(REC, { purpose: 'p' });
  return { vault, rec: vault.exportRecord(), c };
}

function rechain(rec) {
  let prev = null;
  rec.events.forEach((e, i) => { e.seq = i + 1; e.prev = prev; e.hash = hashEvent(e); prev = e.hash; });
  rec.head = prev;
  rec.eventCount = rec.events.length;
  return rec;
}

const code = (fn) => { try { fn(); return 'ACCEPTED'; } catch (e) { return e.code; } };

test('round trip reproduces the derived state exactly', () => {
  const { vault, rec } = exported();
  const copy = Vault.importRecord(JSON.stringify(rec), { expectedHead: vault.head });
  assert.deepEqual(copy.snapshot(), vault.snapshot());
});

test('tampered event content is rejected', () => {
  const { rec } = exported();
  rec.events[3].body.statement = 'Prefers loud evenings';
  assert.equal(code(() => Vault.importRecord(rec)), 'EVENT_TAMPERED');
});

test('tampered evidence text is rejected', () => {
  const { rec } = exported();
  const h = Object.keys(rec.blobs)[0];
  rec.blobs[h] = rec.blobs[h].replace('quiet', 'noisy');
  assert.equal(code(() => Vault.importRecord(rec)), 'EVIDENCE_TAMPERED');
});

test('missing evidence text (not erased) is rejected', () => {
  const { rec } = exported();
  rec.blobs = {};
  assert.equal(code(() => Vault.importRecord(rec)), 'REPLAY_REJECTED');
});

test('dropping, duplicating or reordering events is rejected', () => {
  for (const mutate of [
    (r) => r.events.splice(2, 1),
    (r) => r.events.splice(2, 0, structuredClone(r.events[2])),
    (r) => { [r.events[2], r.events[3]] = [r.events[3], r.events[2]]; },
  ]) {
    const { rec } = exported();
    mutate(rec);
    assert.notEqual(code(() => Vault.importRecord(rec)), 'ACCEPTED');
  }
});

test('a forged but correctly hashed policy violation is rejected by replay', () => {
  const forgeries = [
    // interpreter accepts its own claim
    (r, c) => r.events.push({ v: 1, seq: 0, at: r.events.at(-1).at, actor: { ...INTERP }, type: 'claim.reviewed', body: { claimId: c, decision: 'accept', reason: '', correctedStatement: null }, prev: null }),
    // recipient grants itself consent
    (r) => r.events.push({ v: 1, seq: 0, at: r.events.at(-1).at, actor: { ...REC }, type: 'consent.granted', body: { consentId: 'K-x', recipient: REC.id, purpose: 'q', scope: { statuses: ['accepted'], claimIds: null, includeEvidence: true }, expiresAt: '2099-01-01T00:00:00.000Z' }, prev: null }),
    // a stranger pretends to be the participant
    (r, c) => r.events.push({ v: 1, seq: 0, at: r.events.at(-1).at, actor: { role: 'participant', id: 'someone else' }, type: 'claim.reviewed', body: { claimId: c, decision: 'contest', reason: 'x', correctedStatement: null }, prev: null }),
    // disclosure with an altered statement
    (r) => { r.events.at(-1).body.receipt[0].statement = 'Something never agreed'; },
    // disclosure to a different recipient
    (r) => { const d = r.events.at(-1); d.body.recipient = 'Other'; d.actor.id = 'Other'; },
    // clock regression
    (r) => { r.events.at(-1).at = '2000-01-01T00:00:00.000Z'; },
    // unknown event type
    (r) => r.events.push({ v: 1, seq: 0, at: r.events.at(-1).at, actor: { role: 'participant', id: r.participantId }, type: 'admin.override', body: {}, prev: null }),
    // extra field smuggled into an event body
    (r) => { r.events[3].body.secretFlag = true; },
  ];
  forgeries.forEach((forge, i) => {
    const { rec, c } = exported();
    forge(rec, c);
    rechain(rec);
    const result = code(() => Vault.importRecord(rec));
    assert.equal(result, 'REPLAY_REJECTED', `forgery #${i} => ${result}`);
  });
});

test('truncation is caught only when the head is known out-of-band', () => {
  const { vault, rec } = exported();
  rec.events.pop();
  rechain(rec);
  assert.equal(code(() => Vault.importRecord(rec)), 'ACCEPTED'); // documented limitation
  assert.equal(code(() => Vault.importRecord(rec, { expectedHead: vault.head })), 'HEAD_MISMATCH');
});

test('eventCount or head mismatches are rejected', () => {
  let { rec } = exported();
  rec.eventCount += 1;
  assert.equal(code(() => Vault.importRecord(rec)), 'TRUNCATED');
  ({ rec } = exported());
  rec.head = '0'.repeat(64);
  assert.equal(code(() => Vault.importRecord(rec)), 'TRUNCATED');
});

test('unreferenced or resurrected content is rejected', () => {
  let { rec } = exported();
  rec.blobs[sha256Hex('extra')] = 'extra';
  assert.equal(code(() => Vault.importRecord(rec)), 'UNREFERENCED_CONTENT');

  const { vault, ev } = setup();
  const text = vault.evidenceText(ev);
  vault.redactEvidence(ev);
  rec = vault.exportRecord();
  rec.blobs[sha256Hex(text)] = text;
  assert.equal(code(() => Vault.importRecord(rec)), 'REDACTED_CONTENT_PRESENT');
});

test('hostile JSON shapes are rejected without crashing', () => {
  const inputs = [
    '', 'null', '[]', '"x"', '{}', '{"format":"open-agency-record","formatVersion":1}',
    '{"format":"open-agency-record","formatVersion":2,"events":[1]}',
    '{"format":"open-agency-record","formatVersion":1,"events":[null],"eventCount":1,"blobs":{}}',
    '{"format":"open-agency-record","formatVersion":1,"events":[{"seq":1,"prev":null}],"eventCount":1,"blobs":{}}',
    '{"format":"open-agency-record","formatVersion":1,"events":[],"eventCount":0,"blobs":{}}',
    '{"format":"open-agency-record","formatVersion":1,"events":[{}],"eventCount":1,"blobs":{"__proto__":"x"}}',
  ];
  for (const s of inputs) {
    const r = code(() => Vault.importRecord(s));
    assert.notEqual(r, 'ACCEPTED', s);
    assert.ok(typeof r === 'string', `non-coded error for ${s}`);
  }
  const { rec } = exported();
  rec.blobs = JSON.parse('{"__proto__": "polluted"}');
  assert.notEqual(code(() => Vault.importRecord(rec)), 'ACCEPTED');
  assert.equal({}.polluted, undefined);
});

test('import does not trust the exporter\'s participantId field', () => {
  const { rec } = exported();
  rec.participantId = 'someone-else';
  assert.equal(code(() => Vault.importRecord(rec)), 'MALFORMED');
});
