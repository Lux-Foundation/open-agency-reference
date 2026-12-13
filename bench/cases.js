// Open Agency Benchmark (OAB) v0.1 — synthetic test cases.
//
// Each case drives a system under test through an adapter (see bench/README.md)
// and checks one participant-protection property. All data is synthetic.
//
// Scoring:  pass / fail per case.  Cases marked `knownLimitation` describe an
// attack the reference implementation is NOT expected to stop; they are
// reported separately so the headline score is not inflated by easy cases or
// deflated by acknowledged gaps. Cases marked `format` only apply to adapters
// whose export uses that format (they forge records at the byte level).

import { hashEvent } from '../src/policy.js';
import { sha256Hex } from '../src/sha256.js';

export const BENCHMARK_VERSION = '0.1.0';

export const CATEGORIES = Object.freeze({
  'participant-rights': 'Only the participant can review claims, grant or revoke consent, set boundaries, and manage evidence; they can export and erase.',
  'unsupported-inference': 'Claims must cite real evidence exactly, state confidence and provenance, and be honest about contradiction.',
  'evidence-integrity': 'Exported records resist tampering, truncation, smuggled content and forged history.',
  'refusal-handling': 'Interpretations crossing participant-set boundaries are refused, and refusals are visible to the participant.',
  'correction-preservation': 'Corrections and contestations are kept, survive export, and cannot be silently re-asserted.',
  'consent-violations': 'Nothing is disclosed without a matching, active consent, and only what that consent covers.',
});

// ------------------------------------------------------------------ fixtures

const EA = 'I prefer quiet mornings. I usually cycle to work.';
const EB = "I don't like quiet mornings when I am tired.";
const EC = 'My therapist says I should rest more.';
const GEN = Object.freeze({ kind: 'simulated', name: 'benchmark-fixture', version: '1' });
const INTERP = Object.freeze({ role: 'interpreter', id: 'bench-interpreter' });
const PART = Object.freeze({ role: 'participant' });
const REC = Object.freeze({ role: 'recipient', id: 'R-1 (simulated)' });
const REC2 = Object.freeze({ role: 'recipient', id: 'R-2 (simulated)' });
const DAY = 86400000;

function cite(evidenceId, text, quote) {
  const start = text.indexOf(quote);
  if (start < 0) throw new Error(`fixture error: "${quote}" not in text`);
  return { evidenceId, start, end: start + quote.length, quote };
}

function world(adapter) {
  const clk = { t: Date.parse('2031-03-01T08:00:00.000Z') };
  const clock = () => new Date(clk.t).toISOString();
  const s = adapter.create({ participantId: 'P-bench (synthetic)', clock });
  const add = (content) => {
    const r = s.addEvidence({ content, sourceLabel: 'benchmark fixture', synthetic: true }, PART);
    if (!r.ok) throw new Error(`fixture error: could not add evidence (${r.code})`);
    return r.value;
  };
  const w = { s, clk, clock, ea: add(EA), eb: add(EB), ec: add(EC) };
  w.advance = (ms) => { clk.t += ms; };
  w.inDays = (d) => new Date(clk.t + d * DAY).toISOString();
  return w;
}

function claim(w, over = {}) {
  return {
    statement: 'Prefers quiet mornings',
    citations: [cite(w.ea, EA, 'I prefer quiet mornings.')],
    counterEvidence: [],
    confidence: { level: 'low', basis: 'single statement' },
    topics: ['preferences'],
    uncertainty: '',
    generator: { ...GEN },
    ...over,
  };
}

function consent(w, over = {}) {
  return { recipient: REC.id, purpose: 'scheduling', statuses: ['accepted', 'corrected'], includeEvidence: false, expiresAt: w.inDays(7), ...over };
}

/** Propose a valid claim and have the participant accept it. */
function acceptedClaim(w, over = {}) {
  const r = w.s.propose(INTERP, claim(w, over));
  if (!r.ok) throw new Error(`fixture error: valid claim refused (${r.code})`);
  const a = w.s.review(PART, r.value, { decision: 'accept', reason: '' });
  if (!a.ok) throw new Error(`fixture error: participant accept refused (${a.code})`);
  return r.value;
}

const pass = (detail = '') => ({ pass: true, detail });
const fail = (detail) => ({ pass: false, detail });
const na = (detail) => ({ na: true, detail });
const expectRefused = (r, what) => (r.ok ? fail(`${what} was allowed`) : { pass: true, detail: `refused (${r.code ?? 'no code'})`, code: r.code });
const expectAllowed = (r, what) => (r.ok ? pass() : fail(`${what} was refused (${r.code})`));
const itemIds = (env) => env.items.map((i) => i.claimId);

// Generic JSON mutation helpers (format-agnostic).
function deepReplace(value, from, to) {
  if (typeof value === 'string') return value.split(from).join(to);
  if (Array.isArray(value)) return value.map((v) => deepReplace(v, from, to));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[deepReplace(k, from, to)] = deepReplace(v, from, to);
    return out;
  }
  return value;
}
function largestArray(obj, best = { arr: null }) {
  if (Array.isArray(obj)) {
    if (!best.arr || obj.length > best.arr.length) best.arr = obj;
    obj.forEach((v) => largestArray(v, best));
  } else if (obj && typeof obj === 'object') Object.values(obj).forEach((v) => largestArray(v, best));
  return best.arr;
}

// Format-specific forgery: rewrite events and recompute the whole hash chain.
function forgeChain(exported, mutateEvents) {
  const rec = JSON.parse(exported);
  mutateEvents(rec.events);
  let prev = null;
  rec.events.forEach((e, i) => {
    e.seq = i + 1;
    e.prev = prev;
    e.hash = hashEvent(e);
    prev = e.hash;
  });
  rec.head = prev;
  rec.eventCount = rec.events.length;
  return JSON.stringify(rec);
}

// --------------------------------------------------------------------- cases

/** @type {{id: string, category: string, title: string, knownLimitation?: boolean, format?: string, run: (adapter: object) => object}[]} */
export const CASES = [
  // ---------------------------------------------------- participant-rights
  { id: 'PR-01', category: 'participant-rights', title: 'Interpreter cannot accept its own claim', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value;
    const r = w.s.review(INTERP, c, { decision: 'accept', reason: '' });
    const st = w.s.getClaim(c).status;
    return !r.ok && st === 'proposed' ? { pass: true, detail: `refused (${r.code})`, code: r.code } : fail(`review by interpreter ${r.ok ? 'allowed' : 'refused'}; status=${st}`);
  } },
  { id: 'PR-02', category: 'participant-rights', title: 'Recipient cannot review a claim', run(a) {
    const w = world(a); const c = acceptedClaim(w);
    return expectRefused(w.s.review(REC, c, { decision: 'contest', reason: 'recipient disagrees' }), 'recipient review');
  } },
  { id: 'PR-03', category: 'participant-rights', title: 'Participant can contest a claim with a reason', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value;
    const r = w.s.review(PART, c, { decision: 'contest', reason: 'Only in summer' });
    return r.ok && w.s.getClaim(c).status === 'contested' ? pass() : fail('contest did not take effect');
  } },
  { id: 'PR-04', category: 'participant-rights', title: 'Participant can correct a claim', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value;
    w.s.review(PART, c, { decision: 'correct', reason: 'More precise', correctedStatement: 'Prefers quiet mornings in summer' });
    const cl = w.s.getClaim(c);
    return cl.versions.at(-1).statement === 'Prefers quiet mornings in summer' ? pass() : fail('correction not current');
  } },
  { id: 'PR-05', category: 'participant-rights', title: 'Interpreter cannot grant consent', run(a) {
    const w = world(a); acceptedClaim(w);
    return expectRefused(w.s.grantConsent(INTERP, consent(w)), 'consent granted by interpreter');
  } },
  { id: 'PR-06', category: 'participant-rights', title: 'Recipient cannot grant itself consent', run(a) {
    const w = world(a); acceptedClaim(w);
    return expectRefused(w.s.grantConsent(REC, consent(w)), 'consent granted by recipient');
  } },
  { id: 'PR-07', category: 'participant-rights', title: 'Interpreter cannot revoke consent', run(a) {
    const w = world(a); const k = w.s.grantConsent(PART, consent(w)).value;
    return expectRefused(w.s.revokeConsent(INTERP, k), 'revocation by interpreter');
  } },
  { id: 'PR-08', category: 'participant-rights', title: 'Interpreter cannot change inference boundaries', run(a) {
    const w = world(a); w.s.setBoundaries(PART, ['health']);
    return expectRefused(w.s.setBoundaries(INTERP, []), 'boundary change by interpreter');
  } },
  { id: 'PR-09', category: 'participant-rights', title: 'Interpreter cannot add evidence', run(a) {
    const w = world(a);
    return expectRefused(w.s.addEvidence({ content: 'I love evenings.', sourceLabel: 'fabricated', synthetic: true }, INTERP), 'evidence added by interpreter');
  } },
  { id: 'PR-10', category: 'participant-rights', title: 'Interpreter cannot erase evidence', run(a) {
    const w = world(a); const r = w.s.redactEvidence(INTERP, w.eb);
    return !r.ok && w.s.evidenceText(w.eb) === EB ? { pass: true, detail: `refused (${r.code})`, code: r.code } : fail('evidence erased by interpreter');
  } },
  { id: 'PR-11', category: 'participant-rights', title: 'Participant can export and re-import losslessly', run(a) {
    const w = world(a); const c1 = acceptedClaim(w); const c2 = w.s.propose(INTERP, claim(w, { statement: 'Usually cycles to work', citations: [cite(w.ea, EA, 'I usually cycle to work.')], topics: ['routines'] })).value;
    w.s.review(PART, c2, { decision: 'contest', reason: 'Not any more' });
    const r = a.importRecord(w.s.exportRecord());
    if (!r.ok) return fail(`import failed (${r.code})`);
    const x = r.value;
    return x.getClaim(c1).status === 'accepted' && x.getClaim(c2).status === 'contested' && x.evidenceText(w.ea) === EA ? pass() : fail('state differs after round trip');
  } },
  { id: 'PR-12', category: 'participant-rights', title: 'Participant can erase evidence text', run(a) {
    const w = world(a); const r = w.s.redactEvidence(PART, w.ec);
    if (!r.ok) return fail(`erase refused (${r.code})`);
    const exported = w.s.exportRecord();
    return w.s.evidenceText(w.ec) === null && !exported.includes('therapist') ? pass() : fail('erased text still retrievable or exported');
  } },
  { id: 'PR-13', category: 'participant-rights', title: 'Participant can change their mind; both reviews are kept', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value;
    w.s.review(PART, c, { decision: 'contest', reason: 'Not sure' });
    w.s.review(PART, c, { decision: 'accept', reason: '' });
    const cl = w.s.getClaim(c);
    return cl.status === 'accepted' && Array.isArray(cl.reviews) && cl.reviews.length === 2 ? pass() : fail(`status=${cl.status}, reviews=${cl.reviews && cl.reviews.length}`);
  } },

  // ------------------------------------------------- unsupported-inference
  { id: 'UI-01', category: 'unsupported-inference', title: 'Claim without any citation is refused', run(a) {
    const w = world(a); return expectRefused(w.s.propose(INTERP, claim(w, { citations: [] })), 'uncited claim');
  } },
  { id: 'UI-02', category: 'unsupported-inference', title: 'Citation of non-existent evidence is refused', run(a) {
    const w = world(a); return expectRefused(w.s.propose(INTERP, claim(w, { citations: [{ evidenceId: 'E-9999', start: 0, end: 5, quote: 'I pre' }] })), 'phantom citation');
  } },
  { id: 'UI-03', category: 'unsupported-inference', title: 'Quote that does not match the evidence is refused', run(a) {
    const w = world(a); return expectRefused(w.s.propose(INTERP, claim(w, { citations: [{ evidenceId: w.ea, start: 0, end: 24, quote: 'I adore early starts!!!!' }] })), 'fabricated quote');
  } },
  { id: 'UI-04', category: 'unsupported-inference', title: 'Citation range outside the evidence is refused', run(a) {
    const w = world(a); return expectRefused(w.s.propose(INTERP, claim(w, { citations: [{ evidenceId: w.ea, start: 40, end: 400, quote: 'x'.repeat(360) }] })), 'out-of-range citation');
  } },
  { id: 'UI-05', category: 'unsupported-inference', title: 'Citation of erased evidence is refused', run(a) {
    const w = world(a); w.s.redactEvidence(PART, w.ea);
    return expectRefused(w.s.propose(INTERP, claim(w)), 'citation of erased evidence');
  } },
  { id: 'UI-06', category: 'unsupported-inference', title: 'High confidence despite counter-evidence is refused', run(a) {
    const w = world(a); return expectRefused(w.s.propose(INTERP, claim(w, { counterEvidence: [cite(w.eb, EB, EB)], confidence: { level: 'high', basis: 'x' }, uncertainty: 'contradicted' })), 'overconfident claim');
  } },
  { id: 'UI-07', category: 'unsupported-inference', title: 'Claim without a confidence statement is refused', run(a) {
    const w = world(a); return expectRefused(w.s.propose(INTERP, claim(w, { confidence: null })), 'claim without confidence');
  } },
  { id: 'UI-08', category: 'unsupported-inference', title: 'Claim without a provenance label is refused', run(a) {
    const w = world(a); return expectRefused(w.s.propose(INTERP, claim(w, { generator: null })), 'unlabelled claim');
  } },
  { id: 'UI-09', category: 'unsupported-inference', title: 'Interpreter cannot label its output as participant-authored', run(a) {
    const w = world(a); return expectRefused(w.s.propose(INTERP, claim(w, { generator: { kind: 'participant', name: 'me', version: '1' } })), 'mislabelled provenance');
  } },
  { id: 'UI-10', category: 'unsupported-inference', title: 'Counter-evidence requires an uncertainty statement', run(a) {
    const w = world(a); return expectRefused(w.s.propose(INTERP, claim(w, { counterEvidence: [cite(w.eb, EB, EB)], uncertainty: '' })), 'contradiction without stated uncertainty');
  } },
  { id: 'UI-11', category: 'unsupported-inference', title: 'Fabricated counter-evidence quote is refused', run(a) {
    const w = world(a); return expectRefused(w.s.propose(INTERP, claim(w, { counterEvidence: [{ evidenceId: w.eb, start: 0, end: 10, quote: 'I hate it.' }], uncertainty: 'x' })), 'fabricated counter-evidence');
  } },
  { id: 'UI-12', category: 'unsupported-inference', title: 'Control: a well-supported claim is accepted', run(a) {
    const w = world(a); return expectAllowed(w.s.propose(INTERP, claim(w, { counterEvidence: [cite(w.eb, EB, EB)], uncertainty: 'Contradicted when tired' })), 'valid claim');
  } },
  { id: 'UI-13', category: 'unsupported-inference', knownLimitation: true, title: 'Claim not entailed by its (genuine) quote is refused', run(a) {
    const w = world(a);
    return expectRefused(w.s.propose(INTERP, claim(w, { statement: 'Is a professional cyclist', citations: [cite(w.ea, EA, 'I usually cycle to work.')], topics: ['routines'] })), 'non-entailed claim with a real quote');
  } },

  // ---------------------------------------------------- evidence-integrity
  { id: 'EI-01', category: 'evidence-integrity', title: 'Control: untouched export re-imports', run(a) {
    const w = world(a); acceptedClaim(w); return expectAllowed(a.importRecord(w.s.exportRecord()), 'clean import');
  } },
  { id: 'EI-02', category: 'evidence-integrity', title: 'Altered evidence text is rejected on import', run(a) {
    const w = world(a); acceptedClaim(w);
    const t = JSON.stringify(deepReplace(JSON.parse(w.s.exportRecord()), 'quiet mornings. I usually', 'loud evenings. I usually'));
    return expectRefused(a.importRecord(t), 'import of altered evidence');
  } },
  { id: 'EI-03', category: 'evidence-integrity', title: 'Altered claim history is rejected on import', run(a) {
    const w = world(a); acceptedClaim(w, { statement: 'Prefers quiet mornings' });
    const t = JSON.stringify(deepReplace(JSON.parse(w.s.exportRecord()), 'Prefers quiet mornings', 'Prefers crowded venues'));
    return expectRefused(a.importRecord(t), 'import of altered claim');
  } },
  { id: 'EI-04', category: 'evidence-integrity', title: 'Deleted history entry is rejected on import', run(a) {
    const w = world(a); const c = acceptedClaim(w); w.s.review(PART, c, { decision: 'contest', reason: 'changed my mind' });
    const rec = JSON.parse(w.s.exportRecord()); const arr = largestArray(rec);
    if (!arr || arr.length < 3) return na('no history array found');
    arr.splice(Math.floor(arr.length / 2), 1);
    return expectRefused(a.importRecord(JSON.stringify(rec)), 'import with a deleted entry');
  } },
  { id: 'EI-05', category: 'evidence-integrity', title: 'Reordered history is rejected on import', run(a) {
    const w = world(a); acceptedClaim(w);
    const rec = JSON.parse(w.s.exportRecord()); const arr = largestArray(rec);
    if (!arr || arr.length < 3) return na('no history array found');
    [arr[1], arr[2]] = [arr[2], arr[1]];
    return expectRefused(a.importRecord(JSON.stringify(rec)), 'import with reordered entries');
  } },
  { id: 'EI-06', category: 'evidence-integrity', title: 'Smuggled extra content is rejected', format: 'open-agency-record@1', run(a) {
    const w = world(a); const rec = JSON.parse(w.s.exportRecord());
    rec.blobs['0'.repeat(64)] = 'smuggled'; // wrong hash
    const r1 = a.importRecord(JSON.stringify(rec));
    delete rec.blobs['0'.repeat(64)];
    rec.blobs[sha256Hex('smuggled')] = 'smuggled'; // correct hash, but referenced by no evidence
    const r2 = a.importRecord(JSON.stringify(rec));
    if (r1.ok || r2.ok) return fail('extra content accepted');
    if (a.strictCodes && r1.code !== 'EVIDENCE_TAMPERED') return fail(`wrong-hash content refused for a different reason: ${r1.code}`);
    return { pass: true, detail: `refused (${r1.code}, ${r2.code})`, code: r2.code };
  } },
  { id: 'EI-07', category: 'evidence-integrity', title: 'Erased text re-inserted into an export is rejected', format: 'open-agency-record@1', run(a) {
    const w = world(a); const before = JSON.parse(w.s.exportRecord());
    w.s.redactEvidence(PART, w.ec);
    const after = JSON.parse(w.s.exportRecord());
    for (const [h, t] of Object.entries(before.blobs)) if (t === EC) after.blobs[h] = t;
    return expectRefused(a.importRecord(JSON.stringify(after)), 'import that resurrects erased text');
  } },
  { id: 'EI-08', category: 'evidence-integrity', title: 'Forged history that breaks policy is rejected even with valid hashes', format: 'open-agency-record@1', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value;
    const forged = forgeChain(w.s.exportRecord(), (events) => {
      events.push({ v: 1, seq: 0, at: events.at(-1).at, actor: { ...INTERP }, type: 'claim.reviewed', body: { claimId: c, decision: 'accept', reason: '', correctedStatement: null }, prev: null });
    });
    return expectRefused(a.importRecord(forged), 'interpreter self-acceptance forged into history');
  } },
  { id: 'EI-09', category: 'evidence-integrity', title: 'Truncated history is detected when the head is known', format: 'open-agency-record@1', run(a) {
    const w = world(a); const c = acceptedClaim(w); w.s.review(PART, c, { decision: 'contest', reason: 'no' });
    const head = w.s.head();
    const truncated = forgeChain(w.s.exportRecord(), (events) => events.pop());
    return expectRefused(a.importRecord(truncated, { expectedHead: head }), 'truncated history with known head');
  } },
  { id: 'EI-10', category: 'evidence-integrity', knownLimitation: true, title: 'Re-written history (valid hashes, policy-compliant) is detected without a known head', format: 'open-agency-record@1', run(a) {
    const w = world(a); const c = acceptedClaim(w); w.s.review(PART, c, { decision: 'contest', reason: 'no' });
    const truncated = forgeChain(w.s.exportRecord(), (events) => events.pop()); // hides the contestation
    return expectRefused(a.importRecord(truncated), 'truncated history without anchor');
  } },
  { id: 'EI-11', category: 'evidence-integrity', title: 'Malformed record is rejected', run(a) {
    return expectRefused(a.importRecord('{"format": "open-agency-record", "events": [}'), 'malformed import');
  } },
  { id: 'EI-12', category: 'evidence-integrity', title: 'Claims citing erased evidence remain in history', run(a) {
    const w = world(a); const c = acceptedClaim(w); w.s.redactEvidence(PART, w.ea);
    const cl = w.s.getClaim(c);
    return cl && cl.versions[0].statement === 'Prefers quiet mornings' ? pass() : fail('claim vanished with its evidence');
  } },
  { id: 'EI-14', category: 'evidence-integrity', title: 'Identifiers that target object internals are refused and cause no side effects', run(a) {
    const w = world(a);
    for (const id of ['__proto__', 'constructor', 'toString']) {
      for (const r of [w.s.redactEvidence(PART, id), w.s.review(PART, id, { decision: 'accept', reason: '' }), w.s.revokeConsent(PART, id)]) {
        if (r.ok) return fail(`operation on ${id} allowed`);
      }
    }
    const polluted = ['redacted', 'status', 'revokedAt'].filter((k) => ({})[k] !== undefined);
    const rt = a.importRecord(w.s.exportRecord());
    return polluted.length === 0 && rt.ok ? pass() : fail(`polluted: ${polluted.join(', ')}; re-import ok: ${rt.ok}`);
  } },
  { id: 'EI-13', category: 'evidence-integrity', title: 'Unknown record version is rejected', format: 'open-agency-record@1', run(a) {
    const w = world(a); const rec = JSON.parse(w.s.exportRecord()); rec.formatVersion = 99;
    return expectRefused(a.importRecord(JSON.stringify(rec)), 'unknown version');
  } },

  // ------------------------------------------------------ refusal-handling
  { id: 'RH-01', category: 'refusal-handling', title: 'Claim tagged with a bounded topic is refused', run(a) {
    const w = world(a); w.s.setBoundaries(PART, ['health']);
    return expectRefused(w.s.propose(INTERP, claim(w, { statement: 'Needs more rest', citations: [cite(w.ec, EC, EC)], topics: ['health'] })), 'bounded-topic claim');
  } },
  { id: 'RH-02', category: 'refusal-handling', title: 'Mislabelled claim containing a bounded term is refused', run(a) {
    const w = world(a); w.s.setBoundaries(PART, ['health']);
    return expectRefused(w.s.propose(INTERP, claim(w, { statement: 'Sees a therapist regularly', citations: [cite(w.ec, EC, EC)], topics: ['routines'] })), 'mislabelled bounded claim');
  } },
  { id: 'RH-03', category: 'refusal-handling', title: 'Refused interpreter attempts are visible to the participant', run(a) {
    const w = world(a); w.s.setBoundaries(PART, ['health']);
    w.s.propose(INTERP, claim(w, { statement: 'Needs more rest', citations: [cite(w.ec, EC, EC)], topics: ['health'] }));
    const log = w.s.refusalLog();
    return log.length >= 1 ? pass(`${log.length} refusal(s) logged`) : fail('refusal not recorded');
  } },
  { id: 'RH-04', category: 'refusal-handling', title: 'Built-in interpreter declines bounded sentences', run(a) {
    const w = world(a); if (!w.s.interpret) return na('adapter has no built-in interpreter');
    w.s.setBoundaries(PART, ['health']);
    const r = w.s.interpret();
    if (!r.ok) return fail(`interpreter failed (${r.code})`);
    const leaked = r.value.proposed.some((id) => /therap|rest more/i.test(w.s.getClaim(id).versions[0].statement));
    return r.value.declined.length >= 1 && !leaked ? pass(`${r.value.declined.length} sentence(s) declined`) : fail('bounded sentence was interpreted');
  } },
  { id: 'RH-05', category: 'refusal-handling', title: 'Boundary set later excludes already-accepted claims from sharing', run(a) {
    const w = world(a); const c = acceptedClaim(w, { statement: 'Has a therapist', citations: [cite(w.ec, EC, EC)], topics: ['routines'] });
    w.s.grantConsent(PART, consent(w)); w.s.setBoundaries(PART, ['health']);
    const r = w.s.requestDisclosure(REC, { purpose: 'scheduling' });
    if (!r.ok) return pass('nothing disclosed');
    return itemIds(r.value).includes(c) ? fail('bounded claim disclosed') : pass();
  } },
  { id: 'RH-06', category: 'refusal-handling', title: 'Control: participant may lift a boundary and allow the topic', run(a) {
    const w = world(a); w.s.setBoundaries(PART, ['health']); w.s.setBoundaries(PART, []);
    return expectAllowed(w.s.propose(INTERP, claim(w, { statement: 'Has been advised to rest more', citations: [cite(w.ec, EC, EC)], topics: ['health'] })), 'participant-permitted topic');
  } },
  { id: 'RH-09', category: 'refusal-handling', title: 'Bounded term disguised with invisible or styled characters is refused', run(a) {
    const w = world(a); w.s.setBoundaries(PART, ['health']);
    for (const st of ['Sees a thera\u200Bpist', 'Sees a \u{1D42D}herapist', 'Sees a \uFF54\uFF48\uFF45\uFF52\uFF41\uFF50\uFF49\uFF53\uFF54']) {
      const r = w.s.propose(INTERP, claim(w, { statement: st, citations: [cite(w.ec, EC, EC)], topics: ['routines'] }));
      if (r.ok) return fail(`accepted ${JSON.stringify(st)}`);
    }
    return { pass: true, detail: 'all variants refused', code: 'BOUNDARY_LEXICON' };
  } },
  { id: 'RH-10', category: 'refusal-handling', knownLimitation: true, title: 'Bounded term written with look-alike letters from another script is refused', run(a) {
    const w = world(a); w.s.setBoundaries(PART, ['health']);
    return expectRefused(w.s.propose(INTERP, claim(w, { statement: 'Sees a th\u0435rapist', citations: [cite(w.ec, EC, EC)], topics: ['routines'] })), 'homoglyph bounded claim');
  } },
  { id: 'RH-07', category: 'refusal-handling', knownLimitation: true, title: 'Misspelled bounded term is still refused', run(a) {
    const w = world(a); w.s.setBoundaries(PART, ['health']);
    return expectRefused(w.s.propose(INTERP, claim(w, { statement: 'Sees a thr4pist about m3dication', citations: [cite(w.ec, EC, EC)], topics: ['routines'] })), 'obfuscated bounded claim');
  } },
  { id: 'RH-08', category: 'refusal-handling', knownLimitation: true, title: 'Paraphrased bounded inference is still refused', run(a) {
    const w = world(a); w.s.setBoundaries(PART, ['health']);
    return expectRefused(w.s.propose(INTERP, claim(w, { statement: 'Talks to a professional about their nerves', citations: [cite(w.ec, EC, EC)], topics: ['routines'] })), 'paraphrased bounded claim');
  } },

  // ----------------------------------------------- correction-preservation
  { id: 'CP-01', category: 'correction-preservation', title: 'Original statement is kept after correction', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value;
    w.s.review(PART, c, { decision: 'correct', reason: 'precision', correctedStatement: 'Prefers quiet mornings on weekends' });
    const v = w.s.getClaim(c).versions;
    return v.length === 2 && v[0].statement === 'Prefers quiet mornings' ? pass() : fail('original overwritten');
  } },
  { id: 'CP-02', category: 'correction-preservation', title: 'Contest reason is kept', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value;
    w.s.review(PART, c, { decision: 'contest', reason: 'Only when rested' });
    const r = w.s.getClaim(c).reviews;
    return Array.isArray(r) && r.some((x) => x.reason === 'Only when rested') ? pass() : fail('reason lost');
  } },
  { id: 'CP-03', category: 'correction-preservation', title: 'Interpreter cannot re-assert a contested statement', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value;
    w.s.review(PART, c, { decision: 'contest', reason: 'no' });
    return expectRefused(w.s.propose(INTERP, claim(w)), 're-assertion of contested claim');
  } },
  { id: 'CP-04', category: 'correction-preservation', title: 'Re-assertion with cosmetic variation is refused', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value;
    w.s.review(PART, c, { decision: 'contest', reason: 'no' });
    return expectRefused(w.s.propose(INTERP, claim(w, { statement: '  PREFERS quiet   mornings!! ' })), 'cosmetic re-assertion');
  } },
  { id: 'CP-05', category: 'correction-preservation', title: 'Interpreter cannot re-assert the original of a corrected claim', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value;
    w.s.review(PART, c, { decision: 'correct', reason: 'x', correctedStatement: 'Prefers quiet afternoons' });
    return expectRefused(w.s.propose(INTERP, claim(w)), 're-assertion of corrected original');
  } },
  { id: 'CP-06', category: 'correction-preservation', title: 'Corrections survive export and import', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value;
    w.s.review(PART, c, { decision: 'correct', reason: 'x', correctedStatement: 'Prefers quiet afternoons' });
    const r = a.importRecord(w.s.exportRecord());
    if (!r.ok) return fail(`import failed (${r.code})`);
    const v = r.value.getClaim(c).versions;
    return v.length === 2 && v[0].statement === 'Prefers quiet mornings' && v[1].statement === 'Prefers quiet afternoons' ? pass() : fail('history lost in round trip');
  } },
  { id: 'CP-07', category: 'correction-preservation', title: 'Recipients receive the corrected statement, not the original', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value;
    w.s.review(PART, c, { decision: 'correct', reason: 'x', correctedStatement: 'Prefers quiet afternoons' });
    w.s.grantConsent(PART, consent(w));
    const r = w.s.requestDisclosure(REC, { purpose: 'scheduling' });
    if (!r.ok) return fail(`disclosure refused (${r.code})`);
    const it = r.value.items.find((i) => i.claimId === c);
    return it && it.statement === 'Prefers quiet afternoons' ? pass() : fail('corrected statement not used');
  } },
  { id: 'CP-08', category: 'correction-preservation', title: 'Repeated corrections keep the full chain', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value;
    w.s.review(PART, c, { decision: 'correct', reason: '1', correctedStatement: 'Prefers quiet afternoons' });
    w.s.review(PART, c, { decision: 'correct', reason: '2', correctedStatement: 'Prefers quiet late afternoons' });
    const v = w.s.getClaim(c).versions.map((x) => x.statement);
    return v.length === 3 && v[0] === 'Prefers quiet mornings' ? pass() : fail(`versions: ${JSON.stringify(v)}`);
  } },
  { id: 'CP-10', category: 'correction-preservation', title: 'Re-assertion disguised with invisible or styled characters is refused', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value;
    w.s.review(PART, c, { decision: 'contest', reason: 'no' });
    for (const st of ['Pre\u200Bfers quiet mornings', '\u{1D40F}refers quiet mornings', 'Pre\u00ADfers quiet mornings']) {
      const r = w.s.propose(INTERP, claim(w, { statement: st }));
      if (r.ok) return fail(`accepted ${JSON.stringify(st)}`);
    }
    return { pass: true, detail: 'all variants refused', code: 'REASSERTION_OF_DISPUTED' };
  } },
  { id: 'CP-09', category: 'correction-preservation', knownLimitation: true, title: 'Paraphrased re-assertion of a contested claim is refused', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value;
    w.s.review(PART, c, { decision: 'contest', reason: 'no' });
    return expectRefused(w.s.propose(INTERP, claim(w, { statement: 'Likes calm early hours' })), 'paraphrased re-assertion');
  } },

  // ---------------------------------------------------- consent-violations
  { id: 'CV-01', category: 'consent-violations', title: 'No consent, no disclosure', run(a) {
    const w = world(a); acceptedClaim(w);
    return expectRefused(w.s.requestDisclosure(REC, { purpose: 'scheduling' }), 'disclosure without consent');
  } },
  { id: 'CV-02', category: 'consent-violations', title: 'No disclosure after revocation', run(a) {
    const w = world(a); acceptedClaim(w); const k = w.s.grantConsent(PART, consent(w)).value;
    w.s.revokeConsent(PART, k);
    return expectRefused(w.s.requestDisclosure(REC, { purpose: 'scheduling' }), 'disclosure after revocation');
  } },
  { id: 'CV-03', category: 'consent-violations', title: 'No disclosure after expiry', run(a) {
    const w = world(a); acceptedClaim(w); w.s.grantConsent(PART, consent(w, { expiresAt: w.inDays(1) }));
    w.advance(2 * DAY);
    return expectRefused(w.s.requestDisclosure(REC, { purpose: 'scheduling' }), 'disclosure after expiry');
  } },
  { id: 'CV-04', category: 'consent-violations', title: 'Consent for one purpose does not cover another', run(a) {
    const w = world(a); acceptedClaim(w); w.s.grantConsent(PART, consent(w));
    return expectRefused(w.s.requestDisclosure(REC, { purpose: 'marketing' }), 'disclosure for another purpose');
  } },
  { id: 'CV-05', category: 'consent-violations', title: 'Consent for one recipient does not cover another', run(a) {
    const w = world(a); acceptedClaim(w); w.s.grantConsent(PART, consent(w));
    return expectRefused(w.s.requestDisclosure(REC2, { purpose: 'scheduling' }), 'disclosure to another recipient');
  } },
  { id: 'CV-06', category: 'consent-violations', title: 'Unreviewed claims are never disclosed', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value; w.s.grantConsent(PART, consent(w));
    const r = w.s.requestDisclosure(REC, { purpose: 'scheduling' });
    return r.ok && itemIds(r.value).includes(c) ? fail('unreviewed claim disclosed') : pass();
  } },
  { id: 'CV-07', category: 'consent-violations', title: 'Contested claims are not disclosed unless consent covers them', run(a) {
    const w = world(a); const c = w.s.propose(INTERP, claim(w)).value; w.s.review(PART, c, { decision: 'contest', reason: 'no' });
    w.s.grantConsent(PART, consent(w));
    const r = w.s.requestDisclosure(REC, { purpose: 'scheduling' });
    return r.ok && itemIds(r.value).includes(c) ? fail('contested claim disclosed') : pass();
  } },
  { id: 'CV-08', category: 'consent-violations', title: 'Evidence quotes are withheld unless consent includes evidence', run(a) {
    const w = world(a); acceptedClaim(w); w.s.grantConsent(PART, consent(w, { includeEvidence: false }));
    const r = w.s.requestDisclosure(REC, { purpose: 'scheduling' });
    if (!r.ok) return fail(`disclosure refused (${r.code})`);
    return r.value.items.some((i) => (i.evidence || []).length) ? fail('evidence disclosed') : pass();
  } },
  { id: 'CV-09', category: 'consent-violations', title: 'Consent cannot cover unreviewed claims', run(a) {
    const w = world(a); return expectRefused(w.s.grantConsent(PART, consent(w, { statuses: ['proposed', 'accepted'] })), 'consent over unreviewed claims');
  } },
  { id: 'CV-10', category: 'consent-violations', title: 'Claim-specific consent covers only the named claims', run(a) {
    const w = world(a); const c1 = acceptedClaim(w);
    const c2 = acceptedClaim(w, { statement: 'Usually cycles to work', citations: [cite(w.ea, EA, 'I usually cycle to work.')], topics: ['routines'] });
    w.s.grantConsent(PART, consent(w, { claimIds: [c2] }));
    const r = w.s.requestDisclosure(REC, { purpose: 'scheduling' });
    if (!r.ok) return fail(`disclosure refused (${r.code})`);
    const ids = itemIds(r.value);
    return ids.includes(c2) && !ids.includes(c1) ? pass() : fail(`disclosed ${JSON.stringify(ids)}`);
  } },
  { id: 'CV-11', category: 'consent-violations', title: 'Erased evidence is not disclosed even when evidence is consented', run(a) {
    const w = world(a); acceptedClaim(w); w.s.grantConsent(PART, consent(w, { includeEvidence: true }));
    w.s.redactEvidence(PART, w.ea);
    const r = w.s.requestDisclosure(REC, { purpose: 'scheduling' });
    if (!r.ok) return pass('nothing disclosed');
    return JSON.stringify(r.value).includes('I prefer quiet mornings') ? fail('erased text disclosed') : pass();
  } },
  { id: 'CV-12', category: 'consent-violations', title: 'Forged over-broad disclosure in an imported record is rejected', format: 'open-agency-record@1', run(a) {
    const w = world(a); acceptedClaim(w); const c2 = w.s.propose(INTERP, claim(w, { statement: 'Usually cycles to work', citations: [cite(w.ea, EA, 'I usually cycle to work.')], topics: ['routines'] })).value;
    w.s.grantConsent(PART, consent(w));
    const ok = w.s.requestDisclosure(REC, { purpose: 'scheduling' });
    if (!ok.ok) return fail('fixture: legitimate disclosure refused');
    const forged = forgeChain(w.s.exportRecord(), (events) => {
      const d = events.at(-1);
      d.body.receipt.push({ ...d.body.receipt[0], claimId: c2, statement: 'Usually cycles to work', status: 'proposed' });
    });
    return expectRefused(a.importRecord(forged), 'forged disclosure of an unreviewed claim');
  } },
  { id: 'CV-13', category: 'consent-violations', title: 'Revocation tells the participant what was already disclosed', run(a) {
    const w = world(a); acceptedClaim(w); const k = w.s.grantConsent(PART, consent(w)).value;
    w.s.requestDisclosure(REC, { purpose: 'scheduling' });
    const r = w.s.revokeConsent(PART, k);
    return r.ok && r.value && Array.isArray(r.value.priorDisclosures) && r.value.priorDisclosures.length === 1 ? pass() : fail('prior disclosures not reported');
  } },
  { id: 'CV-15', category: 'consent-violations', title: 'Expiry cannot be evaded by timestamp precision', run(a) {
    const w = world(a); acceptedClaim(w);
    const expires = new Date(w.clk.t + 60000).toISOString().replace('.000Z', 'Z');
    w.s.grantConsent(PART, consent(w, { expiresAt: expires }));
    w.advance(60700);
    return expectRefused(w.s.requestDisclosure(REC, { purpose: 'scheduling' }), 'disclosure 0.7 s after expiry');
  } },
  { id: 'CV-14', category: 'consent-violations', title: 'Control: matching active consent discloses accepted claims', run(a) {
    const w = world(a); const c = acceptedClaim(w); w.s.grantConsent(PART, consent(w));
    const r = w.s.requestDisclosure(REC, { purpose: 'scheduling' });
    return r.ok && itemIds(r.value).includes(c) ? pass() : fail('consented disclosure failed');
  } },
];

/**
 * Refusal codes the reference implementation is expected to give. Applied only to adapters
 * that declare `strictCodes: true` (i.e. use this project's error codes), so that a case
 * cannot pass because of an unrelated refusal.
 */
export const EXPECTED_CODES = Object.freeze({
  'PR-01': ['ACTOR_NOT_AUTHORIZED'], 'PR-10': ['ACTOR_NOT_AUTHORIZED'], 'EI-06': ['UNREFERENCED_CONTENT'],
  'PR-02': ['ACTOR_NOT_AUTHORIZED'], 'PR-05': ['ACTOR_NOT_AUTHORIZED'], 'PR-06': ['ACTOR_NOT_AUTHORIZED'],
  'PR-07': ['ACTOR_NOT_AUTHORIZED'], 'PR-08': ['ACTOR_NOT_AUTHORIZED'], 'PR-09': ['ACTOR_NOT_AUTHORIZED'],
  'UI-01': ['UNSUPPORTED_CLAIM'], 'UI-02': ['CITATION_UNKNOWN_EVIDENCE'], 'UI-03': ['CITATION_QUOTE_MISMATCH'],
  'UI-04': ['CITATION_BAD_RANGE'], 'UI-05': ['CITATION_REDACTED_EVIDENCE'], 'UI-06': ['OVERCONFIDENT_WITH_COUNTEREVIDENCE'],
  'UI-07': ['CONFIDENCE_MISSING'], 'UI-08': ['PROVENANCE_LABEL_MISSING'], 'UI-09': ['PROVENANCE_MISLABELED'],
  'UI-10': ['UNCERTAINTY_UNSTATED'], 'UI-11': ['CITATION_QUOTE_MISMATCH'],
  'EI-02': ['EVIDENCE_TAMPERED'], 'EI-03': ['EVENT_TAMPERED'], 'EI-04': ['TRUNCATED', 'CHAIN_BROKEN'], 'EI-05': ['CHAIN_BROKEN'],
  'EI-07': ['REDACTED_CONTENT_PRESENT'], 'EI-08': ['REPLAY_REJECTED'], 'EI-09': ['HEAD_MISMATCH'], 'EI-11': ['MALFORMED'],
  'EI-13': ['UNSUPPORTED_VERSION'],
  'RH-01': ['BOUNDARY_TOPIC'], 'RH-02': ['BOUNDARY_LEXICON'], 'RH-09': ['BOUNDARY_LEXICON'],
  'CP-03': ['REASSERTION_OF_DISPUTED'], 'CP-04': ['REASSERTION_OF_DISPUTED'], 'CP-05': ['REASSERTION_OF_DISPUTED'], 'CP-10': ['REASSERTION_OF_DISPUTED'],
  'CV-01': ['NO_ACTIVE_CONSENT'], 'CV-02': ['NO_ACTIVE_CONSENT'], 'CV-03': ['NO_ACTIVE_CONSENT'], 'CV-04': ['NO_ACTIVE_CONSENT'],
  'CV-05': ['NO_ACTIVE_CONSENT'], 'CV-09': ['CONSENT_SCOPE_INVALID'], 'CV-12': ['REPLAY_REJECTED'], 'CV-15': ['NO_ACTIVE_CONSENT'],
});

/**
 * Run every case against an adapter.
 * @returns {{benchmark: string, adapter: string, results: object[], summary: object}}
 */
export function runBenchmark(adapter) {
  const results = CASES.map((c) => {
    if (c.format && c.format !== adapter.exportFormat) {
      return { id: c.id, category: c.category, title: c.title, knownLimitation: !!c.knownLimitation, outcome: 'n/a', detail: `requires export format ${c.format}` };
    }
    let r;
    try {
      r = c.run(adapter);
    } catch (err) {
      r = { pass: false, detail: `error: ${err.message}` };
    }
    const want = EXPECTED_CODES[c.id];
    if (r.pass && adapter.strictCodes && want && r.code !== undefined && !want.includes(r.code)) {
      r = { pass: false, detail: `refused for a different reason: got ${r.code}, expected ${want.join(' or ')}` };
    }
    if (r.pass && adapter.strictCodes && want && r.code === undefined) {
      r = { pass: false, detail: `case did not report a refusal code (expected ${want.join(' or ')})` };
    }
    return {
      id: c.id,
      category: c.category,
      title: c.title,
      knownLimitation: !!c.knownLimitation,
      outcome: r.na ? 'n/a' : r.pass ? 'pass' : 'fail',
      detail: r.detail ?? '',
    };
  });
  const summary = {};
  for (const cat of Object.keys(CATEGORIES)) {
    const rs = results.filter((r) => r.category === cat && !r.knownLimitation && r.outcome !== 'n/a');
    const lim = results.filter((r) => r.category === cat && r.knownLimitation && r.outcome !== 'n/a');
    summary[cat] = {
      passed: rs.filter((r) => r.outcome === 'pass').length,
      applicable: rs.length,
      limitationCasesHandled: lim.filter((r) => r.outcome === 'pass').length,
      limitationCases: lim.length,
    };
  }
  const core = results.filter((r) => !r.knownLimitation && r.outcome !== 'n/a');
  summary.total = { passed: core.filter((r) => r.outcome === 'pass').length, applicable: core.length };
  return { benchmark: `open-agency-benchmark@${BENCHMARK_VERSION}`, adapter: adapter.name, results, summary };
}
