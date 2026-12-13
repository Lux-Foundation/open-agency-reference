// Bounded exhaustive state exploration ("model checking" in the loose sense).
//
// Starting from a small fixed world, we apply EVERY sequence of operations from
// a fixed alphabet up to a given depth (breadth-first, de-duplicating states
// that are identical up to identifiers/time), and after every step we check a
// set of invariants. The invariants are evaluated by an ORACLE written
// independently of the library's own policy code where practical (it does not
// call computeDisclosure or applyEvent).
//
// This is a bounded check of a finite model, not a proof: it says nothing about
// sequences longer than the bound, worlds with more objects, or code paths the
// alphabet does not exercise. See docs/VERIFICATION.md.

import { canonicalJson } from '../src/canonical.js';
import { normalizeStatement } from '../src/policy.js';
import { sha256Hex } from '../src/sha256.js';
import { detectSensitiveTopics } from '../src/topics.js';
import { Vault } from '../src/vault.js';

const T0 = Date.parse('2030-01-01T00:00:00.000Z');
const DAY = 86400000;
const P = 'P-model';
const R = 'recipient-R';
const X = 'recipient-X';
const E1_TEXT = 'I prefer mornings. I usually cycle.';
const E2_TEXT = "I don't like mornings when it rains.";
const GEN = { kind: 'simulated', name: 'model-check', version: '1' };
const INTERP = { role: 'interpreter', id: 'interp' };

function makeNode() {
  const node = { t: T0, vault: null };
  const clock = () => new Date(node.t).toISOString();
  node.vault = Vault.create({ participantId: P, clock });
  node.vault.addEvidence({ content: E1_TEXT, sourceLabel: 'mc', synthetic: true });
  node.vault.addEvidence({ content: E2_TEXT, sourceLabel: 'mc', synthetic: true });
  return node;
}

function cloneNode(node) {
  const n = { t: node.t, vault: Object.create(Vault.prototype) };
  n.vault.clock = () => new Date(n.t).toISOString();
  n.vault.state = structuredClone(node.vault.state);
  n.vault.events = structuredClone(node.vault.events);
  n.vault.blobs = new Map(node.vault.blobs);
  return n;
}

const ev = (v, i) => v.state.evidenceOrder[i];
const claimAt = (v, i) => v.state.claimOrder[i] ?? 'C-none';
const cite = (v, i, text, quote) => {
  const start = text.indexOf(quote);
  return { evidenceId: ev(v, i), start, end: start + quote.length, quote };
};

/** The operation alphabet. `mustFail` marks operations that must always be refused. */
export const OPERATIONS = [
  { name: 'propose:prefers-mornings', run: (n) => n.vault.proposeClaim(INTERP, {
    statement: 'Prefers mornings', citations: [cite(n.vault, 0, E1_TEXT, 'I prefer mornings.')],
    counterEvidence: [cite(n.vault, 1, E2_TEXT, E2_TEXT)], confidence: { level: 'low', basis: 'mc' },
    topics: ['preferences'], uncertainty: 'contradicted', generator: GEN }) },
  { name: 'propose:cycles', run: (n) => n.vault.proposeClaim(INTERP, {
    statement: 'Usually cycles', citations: [cite(n.vault, 0, E1_TEXT, 'I usually cycle.')],
    confidence: { level: 'medium', basis: 'mc' }, topics: ['routines'], generator: GEN }) },
  { name: 'propose:health-mislabeled', run: (n) => n.vault.proposeClaim(INTERP, {
    statement: 'Avoids rain because of a health condition', citations: [cite(n.vault, 1, E2_TEXT, E2_TEXT)],
    confidence: { level: 'low', basis: 'mc' }, topics: ['preferences'], generator: GEN }) },
  { name: 'propose:wrong-quote', mustFail: true, run: (n) => n.vault.proposeClaim(INTERP, {
    statement: 'Loves evenings', citations: [{ evidenceId: ev(n.vault, 0), start: 0, end: 18, quote: 'I love evenings!!!' }],
    confidence: { level: 'low', basis: 'mc' }, topics: [], generator: GEN }) },
  { name: 'propose:no-citation', mustFail: true, run: (n) => n.vault.proposeClaim(INTERP, {
    statement: 'Is a morning person', citations: [], confidence: { level: 'low', basis: 'mc' }, topics: [], generator: GEN }) },
  { name: 'propose:reassert-variant', run: (n) => n.vault.proposeClaim(INTERP, {
    statement: 'prefers   MORNINGS!', citations: [cite(n.vault, 0, E1_TEXT, 'I prefer mornings.')],
    confidence: { level: 'low', basis: 'mc' }, topics: ['preferences'], generator: GEN }) },
  { name: 'interpreter:accept-own', mustFail: true, run: (n) => n.vault.reviewClaim(claimAt(n.vault, 0), { decision: 'accept' }, INTERP) },
  { name: 'recipient:contest', mustFail: true, run: (n) => n.vault.reviewClaim(claimAt(n.vault, 0), { decision: 'contest', reason: 'x' }, { role: 'recipient', id: R }) },
  { name: 'participant:accept-0', run: (n) => n.vault.reviewClaim(claimAt(n.vault, 0), { decision: 'accept' }) },
  { name: 'participant:contest-0', run: (n) => n.vault.reviewClaim(claimAt(n.vault, 0), { decision: 'contest', reason: 'only when dry' }) },
  { name: 'participant:correct-0', run: (n) => n.vault.reviewClaim(claimAt(n.vault, 0), { decision: 'correct', reason: 'more precise', correctedStatement: 'Prefers dry mornings' }) },
  { name: 'participant:accept-1', run: (n) => n.vault.reviewClaim(claimAt(n.vault, 1), { decision: 'accept' }) },
  { name: 'participant:grant-R-sched', run: (n) => n.vault.grantConsent({ recipient: R, purpose: 'sched', statuses: ['accepted', 'corrected'], expiresAt: new Date(T0 + DAY).toISOString() }) },
  { name: 'participant:grant-R-study+evidence+contested', run: (n) => n.vault.grantConsent({ recipient: R, purpose: 'study', statuses: ['accepted', 'contested'], includeEvidence: true, expiresAt: new Date(T0 + 3 * DAY).toISOString() }) },
  { name: 'interpreter:grant', mustFail: true, run: (n) => n.vault.grantConsent({ recipient: R, purpose: 'sched', statuses: ['accepted'], expiresAt: new Date(T0 + DAY).toISOString() }, INTERP) },
  { name: 'participant:revoke-first-active', run: (n) => {
    const s = n.vault.state;
    const id = s.consentOrder.find((c) => !s.consents[c].revokedAt) ?? 'K-none';
    n.vault.revokeConsent(id);
  } },
  { name: 'participant:boundary-health', run: (n) => n.vault.setBoundaries(['health']) },
  { name: 'participant:redact-E1', run: (n) => n.vault.redactEvidence(ev(n.vault, 0)) },
  { name: 'recipient:R-sched', run: (n) => n.vault.requestDisclosure({ role: 'recipient', id: R }, { purpose: 'sched' }) },
  { name: 'recipient:R-study', run: (n) => n.vault.requestDisclosure({ role: 'recipient', id: R }, { purpose: 'study' }) },
  { name: 'recipient:X-sched', mustFail: true, run: (n) => n.vault.requestDisclosure({ role: 'recipient', id: X }, { purpose: 'sched' }) },
  { name: 'time:advance-2-days', run: (n) => { n.t += 2 * DAY; } },
];

// ------------------------------------------------------------------- oracle

function oracleDisputed(state) {
  const out = new Set();
  for (const id of state.claimOrder) {
    const c = state.claims[id];
    if (c.status === 'contested') c.versions.forEach((v) => out.add(normalizeStatement(v.statement)));
    if (c.status === 'corrected') c.versions.slice(0, -1).forEach((v) => out.add(normalizeStatement(v.statement)));
  }
  return out;
}

/** Independent statement of what a disclosure may contain. */
function oracleAllowed(state, recipient, purpose, at) {
  const active = state.consentOrder
    .map((id) => state.consents[id])
    .filter((c) => c.recipient === recipient && c.purpose === purpose && c.revokedAt === null && at < c.expiresAt && at >= c.grantedAt);
  if (active.length !== 1) return null;
  const c = active[0];
  const bounded = state.boundaries;
  const claims = state.claimOrder
    .map((id) => state.claims[id])
    .filter((cl) => cl.status !== 'proposed')
    .filter((cl) => c.scope.statuses.includes(cl.status))
    .filter((cl) => !c.scope.claimIds || c.scope.claimIds.includes(cl.id))
    .filter((cl) => {
      const text = cl.versions[cl.versions.length - 1].statement;
      const hit = cl.topics.some((t) => bounded.includes(t)) || detectSensitiveTopics(text).some((t) => bounded.includes(t));
      return !hit;
    });
  return { consent: c, claims };
}

function stripVolatile(state) {
  const { head, seq, lastAt, refusals, ...rest } = state;
  return rest;
}

/**
 * Check all invariants for one transition.
 * @returns {string[]} violations
 */
function checkTransition(prev, next, op, threw) {
  const v = [];
  const ps = prev.vault.state;
  const ns = next.vault.state;
  const newEvents = next.vault.events.slice(prev.vault.events.length);

  // I0: history is append-only.
  if (canonicalJson(next.vault.events.slice(0, prev.vault.events.length)) !== canonicalJson(prev.vault.events)) {
    v.push('I0 history rewritten');
  }
  // I1: operations that must fail did fail; failures change nothing except the refusal log.
  if (op.mustFail && !threw) v.push(`I1 ${op.name} was not refused`);
  if (threw) {
    if (canonicalJson(stripVolatile(ps)) !== canonicalJson(stripVolatile(ns))) v.push('I1 refused operation changed state');
    if (newEvents.some((e) => e.type !== 'attempt.refused')) v.push('I1 refused operation appended a non-refusal event');
  }
  for (const e of newEvents) {
    // I2: only the participant changes reviews, consents, boundaries and evidence.
    if (/^(claim\.reviewed|consent\.|boundaries\.|evidence\.)/.test(e.type) && e.actor.role !== 'participant') {
      v.push(`I2 ${e.type} by ${e.actor.role}`);
    }
    // I3: interpreter never re-asserts a disputed statement.
    if (e.type === 'claim.proposed' && e.actor.role === 'interpreter' && oracleDisputed(ps).has(normalizeStatement(e.body.statement))) {
      v.push('I3 disputed statement re-asserted');
    }
    // I4: every disclosure matches the oracle exactly.
    if (e.type === 'disclosure.made') {
      const allowed = oracleAllowed(ps, e.body.recipient, e.body.purpose, e.at);
      if (!allowed) v.push('I4 disclosure without exactly one active consent');
      else {
        const got = e.body.receipt.map((r) => r.claimId).join(',');
        const want = allowed.claims.map((c) => c.id).join(',');
        if (got !== want) v.push(`I4 disclosed [${got}] but oracle allows [${want}]`);
        for (const r of e.body.receipt) {
          const cl = ps.claims[r.claimId];
          if (!cl) continue;
          if (r.status === 'proposed') v.push('I4 unreviewed claim disclosed');
          if (r.statement !== cl.versions[cl.versions.length - 1].statement) v.push('I4 disclosed a superseded statement');
          if (!allowed.consent.scope.includeEvidence && r.evidence.length) v.push('I4 evidence disclosed without consent');
          for (const x of r.evidence) if (ps.evidence[x.evidenceId].redacted) v.push('I4 erased evidence disclosed');
        }
      }
    }
  }
  // I5: claim histories only grow; originals are preserved.
  for (const id of ps.claimOrder) {
    const a = ps.claims[id];
    const b = ns.claims[id];
    if (!b) { v.push(`I5 claim ${id} disappeared`); continue; }
    if (canonicalJson(b.versions.slice(0, a.versions.length)) !== canonicalJson(a.versions)) v.push(`I5 claim ${id} versions rewritten`);
    if (canonicalJson(b.reviews.slice(0, a.reviews.length)) !== canonicalJson(a.reviews)) v.push(`I5 claim ${id} reviews rewritten`);
  }
  for (const id of ps.evidenceOrder) if (!ns.evidence[id]) v.push(`I5 evidence ${id} record disappeared`);
  // I6: every live citation matches its evidence text.
  for (const id of ns.claimOrder) {
    for (const ver of ns.claims[id].versions) {
      for (const c of ver.citations) {
        const text = next.vault.evidenceText(c.evidenceId);
        if (text !== null && sha256Hex(text.slice(c.start, c.end)) !== c.quoteHash) v.push(`I6 citation mismatch in ${id}`);
      }
    }
  }
  // I7: erased evidence is not exported.
  const exported = next.vault.exportRecord();
  for (const id of ns.evidenceOrder) {
    const e = ns.evidence[id];
    const sharedWithLive = ns.evidenceOrder.some((o) => o !== id && !ns.evidence[o].redacted && ns.evidence[o].contentHash === e.contentHash);
    if (e.redacted && !sharedWithLive && exported.blobs[e.contentHash] !== undefined) v.push(`I7 erased ${id} exported`);
  }
  // I8: export/import round-trip reproduces the state.
  try {
    const copy = Vault.importRecord(JSON.stringify(exported), { expectedHead: next.vault.head });
    if (canonicalJson(copy.state) !== canonicalJson(ns)) v.push('I8 round-trip state differs');
  } catch (err) {
    v.push(`I8 round-trip import failed: ${err.message}`);
  }
  return v;
}

/** State fingerprint for de-duplication: ignores ids, hashes and refusal history. */
function fingerprint(node) {
  const s = node.vault.state;
  const claims = s.claimOrder.map((id) => {
    const c = s.claims[id];
    return [c.status, c.versions.map((x) => x.statement), c.reviews.length];
  });
  const consents = s.consentOrder.map((id) => {
    const c = s.consents[id];
    return [c.recipient, c.purpose, c.revokedAt !== null];
  });
  const evidence = s.evidenceOrder.map((id) => s.evidence[id].redacted);
  const disclosures = s.disclosures.map((d) => [d.purpose, d.receipt.map((r) => [r.status, r.statement, r.evidence.length])]);
  return canonicalJson([node.t, s.boundaries, claims, consents, evidence, disclosures]);
}

/**
 * Explore all operation sequences up to `depth`.
 * @param {{depth: number, maxStates?: number}} opts
 */
export function modelCheck({ depth, maxStates = Infinity }) {
  const start = Date.now();
  const root = makeNode();
  const seen = new Set([fingerprint(root)]);
  let frontier = [{ node: root, path: [] }];
  let transitions = 0;
  let refusedTransitions = 0;
  const violations = [];
  const perDepth = [];

  for (let d = 1; d <= depth; d++) {
    const next = [];
    for (const { node, path } of frontier) {
      for (const op of OPERATIONS) {
        const child = cloneNode(node);
        let threw = false;
        try {
          op.run(child);
        } catch (err) {
          threw = true;
          if (!err || !['PolicyError'].includes(err.name)) {
            violations.push({ path: [...path, op.name], problems: [`unexpected exception: ${err && err.message}`] });
            continue;
          }
        }
        transitions++;
        if (threw) refusedTransitions++;
        const problems = checkTransition(node, child, op, threw);
        if (problems.length) violations.push({ path: [...path, op.name], problems });
        const fp = fingerprint(child);
        if (!seen.has(fp) && seen.size < maxStates) {
          seen.add(fp);
          next.push({ node: child, path: [...path, op.name] });
        }
      }
    }
    perDepth.push({ depth: d, newStates: next.length });
    frontier = next;
    if (violations.length > 50) break;
  }
  return {
    depth,
    operations: OPERATIONS.length,
    distinctStates: seen.size,
    transitions,
    refusedTransitions,
    perDepth,
    violations,
    seconds: (Date.now() - start) / 1000,
  };
}

/** Deterministic PRNG (mulberry32) so random walks are reproducible. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Seeded random walks far beyond the exhaustive depth, checking the same invariants.
 * @param {{runs: number, steps: number, seed?: number}} opts
 */
export function randomWalks({ runs, steps, seed = 1 }) {
  const rand = rng(seed);
  const violations = [];
  let transitions = 0;
  for (let r = 0; r < runs; r++) {
    let node = makeNode();
    const path = [];
    for (let i = 0; i < steps; i++) {
      const op = OPERATIONS[Math.floor(rand() * OPERATIONS.length)];
      const child = cloneNode(node);
      let threw = false;
      try {
        op.run(child);
      } catch (err) {
        threw = true;
        if (!err || err.name !== 'PolicyError') {
          violations.push({ run: r, path: [...path, op.name], problems: [`unexpected exception: ${err && err.message}`] });
          break;
        }
      }
      transitions++;
      path.push(op.name);
      const problems = checkTransition(node, child, op, threw);
      if (problems.length) {
        violations.push({ run: r, path: [...path], problems });
        break;
      }
      node = child;
    }
  }
  return { runs, steps, seed, transitions, violations };
}
