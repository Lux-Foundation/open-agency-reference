// Consent-scoped disclosure.
//
// computeDisclosure() is the single place that decides what a recipient may
// receive. It is used both when a disclosure happens and when an imported log
// is replayed, so a log containing a disclosure that exceeds consent is rejected.

import { canonicalJson } from './canonical.js';
import { PolicyError } from './errors.js';
import { sha256Hex } from './sha256.js';
import { detectSensitiveTopics } from './topics.js';
import { own } from './util.js';

/** Statuses a consent may cover. Unreviewed ("proposed") claims can never be disclosed. */
export const SHAREABLE_STATUSES = Object.freeze(['accepted', 'corrected', 'contested']);

/**
 * @param {object} consent
 * @param {string} at ISO timestamp
 */
export function isConsentActive(consent, at) {
  return !consent.revokedAt && at < consent.expiresAt && at >= consent.grantedAt;
}

/**
 * Finds the single active consent for (recipient, purpose) at time `at`.
 * @returns {object | null}
 */
export function findActiveConsent(state, recipient, purpose, at) {
  for (const id of state.consentOrder) {
    const c = own(state.consents, id);
    if (c.recipient === recipient && c.purpose === purpose && isConsentActive(c, at)) return c;
  }
  return null;
}

/**
 * Is the claim excluded by the participant's inference boundaries?
 * A claim is excluded if it is tagged with a bounded topic OR its current
 * statement contains a lexicon term for a bounded topic.
 */
export function claimHitsBoundary(state, claim) {
  const bounded = new Set(state.boundaries);
  if (bounded.size === 0) return false;
  if (claim.topics.some((t) => bounded.has(t))) return true;
  const current = claim.versions[claim.versions.length - 1].statement;
  return detectSensitiveTopics(current).some((t) => bounded.has(t));
}

/**
 * @param {object} state           derived record state
 * @param {(hash: string) => string | undefined} getBlob
 * @param {{recipient: string, purpose: string, at: string}} request
 * @param {{unverifiable?: (evidenceId: string) => boolean}} [opts]
 * @returns {{consentId: string, receipt: object[], payload: object[], payloadHash: string | null}}
 */
export function computeDisclosure(state, getBlob, request, opts = {}) {
  const { recipient, purpose, at } = request;
  const consent = findActiveConsent(state, recipient, purpose, at);
  if (!consent) {
    throw new PolicyError('NO_ACTIVE_CONSENT', `no active consent for recipient "${recipient}" and purpose "${purpose}"`);
  }
  const statuses = new Set(consent.scope.statuses);
  const idFilter = consent.scope.claimIds ? new Set(consent.scope.claimIds) : null;
  const receipt = [];
  const payload = [];
  let verifiable = true;

  for (const claimId of state.claimOrder) {
    const claim = own(state.claims, claimId);
    if (claim.status === 'proposed') continue; // never disclose unreviewed interpretations
    if (!statuses.has(claim.status)) continue;
    if (idFilter && !idFilter.has(claimId)) continue;
    if (claimHitsBoundary(state, claim)) continue;

    const version = claim.versions[claim.versions.length - 1];
    const lastReview = claim.reviews[claim.reviews.length - 1];
    const base = {
      claimId,
      version: version.n,
      statement: version.statement,
      status: claim.status,
      author: version.author,
      generatorKind: claim.generator.kind,
      confidence: claim.confidence.level,
      participantNote: lastReview && lastReview.reason ? lastReview.reason : null,
    };
    const r = { ...base, evidence: [] };
    const p = { ...base, evidence: [] };
    if (consent.scope.includeEvidence) {
      for (const cit of version.citations) {
        const ev = own(state.evidence, cit.evidenceId);
        if (!ev || ev.redacted) continue;
        const content = getBlob(ev.contentHash);
        if (content === undefined) {
          if (opts.unverifiable && opts.unverifiable(cit.evidenceId)) {
            verifiable = false;
            r.evidence.push({ evidenceId: cit.evidenceId, start: cit.start, end: cit.end, quoteHash: null });
            continue;
          }
          throw new PolicyError('BLOB_MISSING', `content for evidence ${cit.evidenceId} is missing`);
        }
        const quote = content.slice(cit.start, cit.end);
        r.evidence.push({ evidenceId: cit.evidenceId, start: cit.start, end: cit.end, quoteHash: sha256Hex(quote) });
        p.evidence.push({ evidenceId: cit.evidenceId, quote });
      }
    }
    receipt.push(r);
    payload.push(p);
  }

  const envelope = { recipient, purpose, consentId: consent.id, at, items: payload };
  return {
    consentId: consent.id,
    receipt,
    payload,
    payloadHash: verifiable ? sha256Hex(canonicalJson(envelope)) : null,
  };
}

/**
 * Compares a stored receipt with a recomputed one. `null` quoteHash in the
 * recomputed receipt (unverifiable after redaction) matches any stored value.
 */
export function receiptsMatch(stored, recomputed) {
  if (!Array.isArray(stored) || stored.length !== recomputed.length) return false;
  for (let i = 0; i < stored.length; i++) {
    const a = stored[i];
    const b = recomputed[i];
    if (!a || typeof a !== 'object' || Array.isArray(a)) return false;
    const { evidence: ea, ...ra } = a;
    const { evidence: eb, ...rb } = b;
    if (canonicalJson(ra) !== canonicalJson(rb)) return false;
    if (!Array.isArray(ea) || ea.length !== eb.length) return false;
    for (let j = 0; j < ea.length; j++) {
      const x = ea[j];
      const y = eb[j];
      if (!x || typeof x !== 'object' || Object.keys(x).length !== 4) return false;
      if (x.evidenceId !== y.evidenceId || x.start !== y.start || x.end !== y.end) return false;
      if (y.quoteHash !== null && x.quoteHash !== y.quoteHash) return false;
      if (typeof x.quoteHash !== 'string' || !/^[0-9a-f]{64}$/.test(x.quoteHash)) return false;
    }
  }
  return true;
}
