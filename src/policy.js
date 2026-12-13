// The policy gate and state reducer.
//
// Every change to a record is an event. applyEvent() validates the event
// against the current derived state and returns the next state, or throws a
// PolicyError. The same function is used for live actions and for replaying
// an imported log, so imported data cannot bypass any guarantee.

import { canonicalJson } from './canonical.js';
import { PolicyError } from './errors.js';
import { computeDisclosure, receiptsMatch, SHAREABLE_STATUSES } from './sharing.js';
import { sha256Hex } from './sha256.js';
import { detectSensitiveTopics, isTopicId } from './topics.js';
import { foldText, ID_RE, isCanonicalIso, isWellFormed, own } from './util.js';

export const RECORD_SCHEMA = 'open-agency/record@1';
export const ROLES = Object.freeze(['participant', 'interpreter', 'recipient']);
export const CONFIDENCE_LEVELS = Object.freeze(['low', 'medium', 'high']);
export const GENERATOR_KINDS = Object.freeze(['simulated', 'model', 'participant']);
export const EVIDENCE_KINDS = Object.freeze(['note', 'message', 'form', 'observation']);
export const DECISIONS = Object.freeze(['accept', 'contest', 'correct']);

export const LIMITS = Object.freeze({
  content: 20000,
  statement: 500,
  reason: 1000,
  label: 120,
  citations: 20,
  topics: 10,
  boundaries: 40,
});


/** A fresh, empty derived state. */
export function emptyState() {
  return {
    schema: RECORD_SCHEMA,
    participantId: null,
    createdAt: null,
    lastAt: null,
    seq: 0,
    head: null,
    evidence: {},
    evidenceOrder: [],
    claims: {},
    claimOrder: [],
    consents: {},
    consentOrder: [],
    boundaries: [],
    disclosures: [],
    refusals: [],
    // Derived index: "k:" + normalised statement -> number of claims currently disputing it.
    disputed: {},
  };
}

/** Fold (NFKC, drop invisible characters, lowercase), strip punctuation, collapse whitespace: used to detect re-assertion. */
export function normalizeStatement(s) {
  return foldText(s)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fail(code, message, detail) {
  throw new PolicyError(code, message, detail);
}

function requireString(v, name, max, { allowEmpty = false } = {}) {
  if (typeof v !== 'string') fail('INVALID_FIELD', `${name} must be a string`);
  if (!allowEmpty && v.trim() === '') fail('INVALID_FIELD', `${name} must not be empty`);
  if (v.length > max) fail('INVALID_FIELD', `${name} exceeds ${max} characters`);
  if (!isWellFormed(v)) fail('INVALID_FIELD', `${name} contains an unpaired surrogate character`);
}

function requireId(v, name) {
  if (typeof v !== 'string' || !ID_RE.test(v)) fail('INVALID_ID', `${name} must be an identifier (letters, digits, . _ : -; max 64)`);
}

function requireIso(v, name) {
  if (!isCanonicalIso(v)) {
    fail('INVALID_FIELD', `${name} must be a timestamp of the form YYYY-MM-DDTHH:MM:SS.sssZ`);
  }
}

function requireKeys(obj, allowed, name) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail('INVALID_FIELD', `${name} must be an object`);
  for (const k of Object.keys(obj)) {
    if (!allowed.includes(k)) fail('INVALID_FIELD', `${name} has unexpected field "${k}"`);
  }
}

function requireRole(event, ...roles) {
  if (!roles.includes(event.actor.role)) {
    fail('ACTOR_NOT_AUTHORIZED', `${event.type} may only be performed by: ${roles.join(', ')}`, {
      role: event.actor.role,
    });
  }
}

/**
 * Validates citation records {evidenceId, start, end, quoteHash} against the
 * state and evidence content.
 */
function checkCitations(state, citations, ctx, name) {
  if (!Array.isArray(citations)) fail('INVALID_FIELD', `${name} must be an array`);
  if (citations.length > LIMITS.citations) fail('INVALID_FIELD', `${name} has too many entries`);
  for (const c of citations) {
    requireKeys(c, ['evidenceId', 'start', 'end', 'quoteHash'], `${name} entry`);
    requireId(c.evidenceId, 'citation evidenceId');
    const ev = own(state.evidence, c.evidenceId);
    if (!ev) fail('CITATION_UNKNOWN_EVIDENCE', `cited evidence ${c.evidenceId} does not exist`);
    if (ev.redacted) fail('CITATION_REDACTED_EVIDENCE', `cited evidence ${c.evidenceId} has been redacted`);
    if (!Number.isInteger(c.start) || !Number.isInteger(c.end) || c.start < 0 || c.end <= c.start) {
      fail('CITATION_BAD_RANGE', `citation range ${c.start}..${c.end} is invalid`);
    }
    if (typeof c.quoteHash !== 'string' || !/^[0-9a-f]{64}$/.test(c.quoteHash)) {
      fail('INVALID_FIELD', 'citation quoteHash must be a SHA-256 hex digest');
    }
    const content = ctx.getBlob(ev.contentHash);
    if (content === undefined) {
      if (ctx.eventuallyRedacted && ctx.eventuallyRedacted.has(c.evidenceId)) continue; // unverifiable after erasure
      fail('BLOB_MISSING', `content for evidence ${c.evidenceId} is missing`);
    }
    if (c.end > content.length) fail('CITATION_BAD_RANGE', `citation range exceeds evidence length`);
    if (sha256Hex(content.slice(c.start, c.end)) !== c.quoteHash) {
      fail('CITATION_QUOTE_MISMATCH', `quoted text does not match evidence ${c.evidenceId} at ${c.start}..${c.end}`);
    }
  }
}

function checkBoundaries(state, statement, topics) {
  const bounded = new Set(state.boundaries);
  const tagged = topics.filter((t) => bounded.has(t));
  if (tagged.length) fail('BOUNDARY_TOPIC', `claim is tagged with bounded topic(s): ${tagged.join(', ')}`, { topics: tagged });
  const detected = detectSensitiveTopics(statement).filter((t) => bounded.has(t));
  if (detected.length) {
    fail('BOUNDARY_LEXICON', `claim text matches bounded topic(s): ${detected.join(', ')}`, { topics: detected });
  }
}

/** Normalised statements a claim currently disputes: all versions if contested, superseded versions if corrected. */
function disputedBy(c) {
  if (c.status === 'contested') return c.versions.map((v) => normalizeStatement(v.statement));
  if (c.status === 'corrected') return c.versions.slice(0, -1).map((v) => normalizeStatement(v.statement));
  return [];
}

function indexDisputes(s, c, delta) {
  for (const key of disputedBy(c)) {
    const k = 'k:' + key;
    const n = (own(s.disputed, k) ?? 0) + delta;
    if (n > 0) s.disputed[k] = n;
    else delete s.disputed[k];
  }
}

function checkEnvelope(state, event) {
  requireKeys(event, ['v', 'seq', 'at', 'actor', 'type', 'body', 'prev', 'hash'], 'event');
  if (event.v !== 1) fail('UNSUPPORTED_VERSION', `event version ${event.v} is not supported`);
  if (event.seq !== state.seq + 1) fail('SEQUENCE_GAP', `expected seq ${state.seq + 1}, got ${event.seq}`);
  requireIso(event.at, 'event.at');
  if (state.lastAt && event.at < state.lastAt) fail('CLOCK_REGRESSION', 'event timestamp is earlier than the previous event');
  requireKeys(event.actor, ['role', 'id'], 'event.actor');
  if (!ROLES.includes(event.actor.role)) fail('INVALID_FIELD', `unknown actor role "${event.actor.role}"`);
  requireString(event.actor.id, 'event.actor.id', LIMITS.label);
  if (event.prev !== state.head) fail('CHAIN_BROKEN', 'event.prev does not match the current head');
  if (!event.body || typeof event.body !== 'object' || Array.isArray(event.body)) fail('INVALID_FIELD', 'event.body must be an object');
}

/** Hash of an event without its own `hash` field. */
export function hashEvent(event) {
  const { hash, ...rest } = event;
  return sha256Hex(canonicalJson(rest));
}

/**
 * Validate `event` against `state` and return the next state.
 * @param {object} state
 * @param {object} event
 * @param {{getBlob: (h: string) => string | undefined, eventuallyRedacted?: Set<string>}} ctx
 */
export function applyEvent(state, event, ctx, opts = {}) {
  checkEnvelope(state, event);
  let h;
  try {
    h = hashEvent(event);
  } catch {
    fail('INVALID_FIELD', 'event contains values that cannot be hashed');
  }
  if (h !== event.hash) fail('CHAIN_BROKEN', `event ${event.seq} hash does not match its contents`);

  // Live actions work on a copy so a refused event leaves the state untouched. Import replay
  // passes {mutate: true}: a failure there discards the whole import, and copying the state
  // for every event would make import time quadratic.
  const s = opts.mutate ? state : structuredClone(state);
  const b = event.body;
  const at = event.at;

  if (state.seq === 0 && event.type !== 'record.created') fail('INVALID_FIELD', 'first event must be record.created');
  if (state.seq > 0 && event.actor.role === 'participant' && event.actor.id !== state.participantId) {
    fail('ACTOR_NOT_AUTHORIZED', 'participant actions must come from the record owner');
  }

  switch (event.type) {
    case 'record.created': {
      if (state.seq !== 0) fail('INVALID_FIELD', 'record.created may only be the first event');
      requireRole(event, 'participant');
      requireKeys(b, ['schema', 'participantId'], 'body');
      if (b.schema !== RECORD_SCHEMA) fail('UNSUPPORTED_VERSION', `schema ${b.schema} is not supported`);
      requireString(b.participantId, 'participantId', LIMITS.label);
      if (event.actor.id !== b.participantId) fail('ACTOR_NOT_AUTHORIZED', 'record must be created by its participant');
      s.participantId = b.participantId;
      s.createdAt = at;
      break;
    }

    case 'evidence.added': {
      requireRole(event, 'participant');
      requireKeys(b, ['evidenceId', 'kind', 'contentHash', 'length', 'source', 'capturedAt'], 'body');
      requireId(b.evidenceId, 'evidenceId');
      if (own(s.evidence, b.evidenceId)) fail('DUPLICATE_ID', `evidence ${b.evidenceId} already exists`);
      if (!EVIDENCE_KINDS.includes(b.kind)) fail('INVALID_FIELD', `unknown evidence kind "${b.kind}"`);
      if (typeof b.contentHash !== 'string' || !/^[0-9a-f]{64}$/.test(b.contentHash)) fail('INVALID_FIELD', 'contentHash must be SHA-256 hex');
      if (!Number.isInteger(b.length) || b.length < 1 || b.length > LIMITS.content) fail('INVALID_FIELD', 'evidence length is out of range');
      requireKeys(b.source, ['label', 'synthetic'], 'source');
      requireString(b.source.label, 'source.label', LIMITS.label);
      if (typeof b.source.synthetic !== 'boolean') fail('INVALID_FIELD', 'source.synthetic must be boolean');
      requireIso(b.capturedAt, 'capturedAt');
      const content = ctx.getBlob(b.contentHash);
      if (content === undefined) {
        if (!(ctx.eventuallyRedacted && ctx.eventuallyRedacted.has(b.evidenceId))) {
          fail('BLOB_MISSING', `content for evidence ${b.evidenceId} is missing`);
        }
      } else if (!isWellFormed(content)) {
        fail('INVALID_FIELD', `evidence ${b.evidenceId} contains an unpaired surrogate character`);
      } else if (content.length !== b.length) {
        fail('EVIDENCE_TAMPERED', `evidence ${b.evidenceId} content length does not match`);
      }
      s.evidence[b.evidenceId] = {
        id: b.evidenceId,
        kind: b.kind,
        contentHash: b.contentHash,
        length: b.length,
        source: { ...b.source },
        capturedAt: b.capturedAt,
        addedAt: at,
        redacted: false,
        redactedAt: null,
      };
      s.evidenceOrder.push(b.evidenceId);
      break;
    }

    case 'evidence.redacted': {
      requireRole(event, 'participant');
      requireKeys(b, ['evidenceId', 'reason'], 'body');
      requireId(b.evidenceId, 'evidenceId');
      const ev = own(s.evidence, b.evidenceId);
      if (!ev) fail('NOT_FOUND', `evidence ${b.evidenceId} does not exist`);
      if (ev.redacted) fail('ALREADY_REDACTED', `evidence ${b.evidenceId} is already redacted`);
      requireString(b.reason, 'reason', LIMITS.reason, { allowEmpty: true });
      ev.redacted = true;
      ev.redactedAt = at;
      break;
    }

    case 'claim.proposed': {
      requireRole(event, 'interpreter', 'participant');
      requireKeys(b, ['claimId', 'statement', 'citations', 'counterEvidence', 'confidence', 'topics', 'generator', 'uncertainty'], 'body');
      requireId(b.claimId, 'claimId');
      if (own(s.claims, b.claimId)) fail('DUPLICATE_ID', `claim ${b.claimId} already exists`);
      requireString(b.statement, 'statement', LIMITS.statement);

      if (!b.generator || typeof b.generator !== 'object') fail('PROVENANCE_LABEL_MISSING', 'a claim must state what generated it');
      requireKeys(b.generator, ['kind', 'name', 'version'], 'generator');
      if (!GENERATOR_KINDS.includes(b.generator.kind)) fail('PROVENANCE_LABEL_MISSING', 'generator.kind must be simulated, model or participant');
      requireString(b.generator.name, 'generator.name', LIMITS.label);
      requireString(b.generator.version, 'generator.version', LIMITS.label);
      if (event.actor.role === 'interpreter' && b.generator.kind === 'participant') {
        fail('PROVENANCE_MISLABELED', 'an interpreter cannot label its output as participant-authored');
      }
      if (event.actor.role === 'participant' && b.generator.kind !== 'participant') {
        fail('PROVENANCE_MISLABELED', 'participant-authored claims must use generator.kind "participant"');
      }

      if (!Array.isArray(b.citations) || b.citations.length === 0) {
        fail('UNSUPPORTED_CLAIM', 'a claim must cite at least one piece of evidence');
      }
      checkCitations(s, b.citations, ctx, 'citations');
      checkCitations(s, b.counterEvidence, ctx, 'counterEvidence');

      if (!b.confidence || typeof b.confidence !== 'object') fail('CONFIDENCE_MISSING', 'a claim must state its confidence');
      requireKeys(b.confidence, ['level', 'basis'], 'confidence');
      if (!CONFIDENCE_LEVELS.includes(b.confidence.level)) fail('CONFIDENCE_MISSING', 'confidence.level must be low, medium or high');
      requireString(b.confidence.basis, 'confidence.basis', LIMITS.reason);
      if (b.counterEvidence.length > 0 && b.confidence.level === 'high') {
        fail('OVERCONFIDENT_WITH_COUNTEREVIDENCE', 'a claim with contradicting evidence cannot have high confidence');
      }
      requireString(b.uncertainty, 'uncertainty', LIMITS.reason, { allowEmpty: true });
      if (b.counterEvidence.length > 0 && b.uncertainty.trim() === '') {
        fail('UNCERTAINTY_UNSTATED', 'a claim with contradicting evidence must describe the uncertainty');
      }

      if (!Array.isArray(b.topics) || b.topics.length > LIMITS.topics || !b.topics.every(isTopicId)) {
        fail('INVALID_FIELD', 'topics must be an array of topic identifiers');
      }
      checkBoundaries(s, b.statement, b.topics);

      if (event.actor.role === 'interpreter' && own(s.disputed, 'k:' + normalizeStatement(b.statement))) {
        fail('REASSERTION_OF_DISPUTED', 'the participant has already contested or corrected this statement');
      }

      const authoredByParticipant = event.actor.role === 'participant';
      s.claims[b.claimId] = {
        id: b.claimId,
        proposedBy: { ...event.actor },
        proposedAt: at,
        generator: { ...b.generator },
        topics: [...b.topics],
        confidence: { ...b.confidence },
        uncertainty: b.uncertainty,
        counterEvidence: b.counterEvidence.map((c) => ({ ...c })),
        versions: [
          {
            n: 1,
            statement: b.statement,
            author: authoredByParticipant ? 'participant' : 'interpreter',
            at,
            reason: null,
            citations: b.citations.map((c) => ({ ...c })),
          },
        ],
        status: authoredByParticipant ? 'accepted' : 'proposed',
        reviews: [],
      };
      s.claimOrder.push(b.claimId);
      break;
    }

    case 'claim.reviewed': {
      requireRole(event, 'participant');
      requireKeys(b, ['claimId', 'decision', 'reason', 'correctedStatement'], 'body');
      requireId(b.claimId, 'claimId');
      const c = own(s.claims, b.claimId);
      if (!c) fail('NOT_FOUND', `claim ${b.claimId} does not exist`);
      if (!DECISIONS.includes(b.decision)) fail('INVALID_FIELD', `unknown decision "${b.decision}"`);
      indexDisputes(s, c, -1);
      requireString(b.reason, 'reason', LIMITS.reason, { allowEmpty: b.decision === 'accept' });
      if (b.decision === 'correct') {
        requireString(b.correctedStatement, 'correctedStatement', LIMITS.statement);
        if (normalizeStatement(b.correctedStatement) === normalizeStatement(c.versions[c.versions.length - 1].statement)) {
          fail('INVALID_FIELD', 'correction must differ from the current statement');
        }
        c.versions.push({
          n: c.versions.length + 1,
          statement: b.correctedStatement,
          author: 'participant',
          at,
          reason: b.reason,
          citations: c.versions[c.versions.length - 1].citations.map((x) => ({ ...x })),
        });
        c.status = 'corrected';
      } else {
        if (b.correctedStatement !== null) fail('INVALID_FIELD', 'correctedStatement is only allowed with decision "correct"');
        c.status = b.decision === 'accept' ? 'accepted' : 'contested';
      }
      c.reviews.push({ at, decision: b.decision, reason: b.reason, version: c.versions.length });
      indexDisputes(s, c, +1);
      break;
    }

    case 'boundaries.set': {
      requireRole(event, 'participant');
      requireKeys(b, ['topics'], 'body');
      if (!Array.isArray(b.topics) || b.topics.length > LIMITS.boundaries || !b.topics.every(isTopicId)) {
        fail('INVALID_FIELD', 'topics must be an array of topic identifiers');
      }
      s.boundaries = [...new Set(b.topics)].sort();
      break;
    }

    case 'consent.granted': {
      requireRole(event, 'participant');
      requireKeys(b, ['consentId', 'recipient', 'purpose', 'scope', 'expiresAt'], 'body');
      requireId(b.consentId, 'consentId');
      if (own(s.consents, b.consentId)) fail('DUPLICATE_ID', `consent ${b.consentId} already exists`);
      requireString(b.recipient, 'recipient', LIMITS.label);
      requireString(b.purpose, 'purpose', LIMITS.label);
      requireIso(b.expiresAt, 'expiresAt');
      if (b.expiresAt <= at) fail('INVALID_FIELD', 'consent must expire in the future');
      requireKeys(b.scope, ['statuses', 'claimIds', 'includeEvidence'], 'scope');
      if (!Array.isArray(b.scope.statuses) || b.scope.statuses.length === 0) fail('INVALID_FIELD', 'scope.statuses must be a non-empty array');
      for (const st of b.scope.statuses) {
        if (!SHAREABLE_STATUSES.includes(st)) fail('CONSENT_SCOPE_INVALID', `status "${st}" cannot be shared`);
      }
      if (b.scope.claimIds !== null) {
        if (!Array.isArray(b.scope.claimIds) || b.scope.claimIds.length === 0) fail('INVALID_FIELD', 'scope.claimIds must be null or a non-empty array');
        for (const id of b.scope.claimIds) if (typeof id !== 'string' || !own(s.claims, id)) fail('NOT_FOUND', `claim ${id} does not exist`);
      }
      if (typeof b.scope.includeEvidence !== 'boolean') fail('INVALID_FIELD', 'scope.includeEvidence must be boolean');
      for (const id of s.consentOrder) {
        const other = own(s.consents, id);
        if (other.recipient === b.recipient && other.purpose === b.purpose && !other.revokedAt && at < other.expiresAt) {
          fail('CONSENT_DUPLICATE', 'an active consent already exists for this recipient and purpose; revoke it first');
        }
      }
      s.consents[b.consentId] = {
        id: b.consentId,
        recipient: b.recipient,
        purpose: b.purpose,
        scope: {
          statuses: [...b.scope.statuses],
          claimIds: b.scope.claimIds ? [...b.scope.claimIds] : null,
          includeEvidence: b.scope.includeEvidence,
        },
        grantedAt: at,
        expiresAt: b.expiresAt,
        revokedAt: null,
        revokeReason: null,
      };
      s.consentOrder.push(b.consentId);
      break;
    }

    case 'consent.revoked': {
      requireRole(event, 'participant');
      requireKeys(b, ['consentId', 'reason'], 'body');
      requireId(b.consentId, 'consentId');
      const c = own(s.consents, b.consentId);
      if (!c) fail('NOT_FOUND', `consent ${b.consentId} does not exist`);
      if (c.revokedAt) fail('ALREADY_REVOKED', `consent ${b.consentId} is already revoked`);
      requireString(b.reason, 'reason', LIMITS.reason, { allowEmpty: true });
      c.revokedAt = at;
      c.revokeReason = b.reason;
      break;
    }

    case 'disclosure.made': {
      requireRole(event, 'recipient');
      requireKeys(b, ['disclosureId', 'recipient', 'purpose', 'consentId', 'receipt', 'payloadHash'], 'body');
      requireId(b.disclosureId, 'disclosureId');
      if (s.disclosures.some((d) => d.id === b.disclosureId)) fail('DUPLICATE_ID', `disclosure ${b.disclosureId} already exists`);
      if (event.actor.id !== b.recipient) fail('ACTOR_NOT_AUTHORIZED', 'a disclosure must be requested by its recipient');
      const recomputed = computeDisclosure(s, ctx.getBlob, { recipient: b.recipient, purpose: b.purpose, at }, {
        unverifiable: (id) => Boolean(ctx.eventuallyRedacted && ctx.eventuallyRedacted.has(id)),
      });
      if (recomputed.consentId !== b.consentId || !receiptsMatch(b.receipt, recomputed.receipt)) {
        fail('DISCLOSURE_EXCEEDS_CONSENT', 'disclosed items do not match what the active consent permits');
      }
      if (recomputed.payloadHash !== null && recomputed.payloadHash !== b.payloadHash) {
        fail('DISCLOSURE_EXCEEDS_CONSENT', 'disclosed payload hash does not match the permitted payload');
      }
      s.disclosures.push({
        id: b.disclosureId,
        at,
        recipient: b.recipient,
        purpose: b.purpose,
        consentId: b.consentId,
        receipt: structuredClone(b.receipt),
        payloadHash: b.payloadHash,
      });
      break;
    }

    case 'attempt.refused': {
      requireKeys(b, ['action', 'code', 'message'], 'body');
      requireString(b.action, 'action', LIMITS.label);
      requireString(b.code, 'code', LIMITS.label);
      requireString(b.message, 'message', LIMITS.reason, { allowEmpty: true });
      s.refusals.push({ at, actor: { ...event.actor }, action: b.action, code: b.code, message: b.message });
      break;
    }

    default:
      fail('UNKNOWN_EVENT', `unknown event type "${event.type}"`);
  }

  s.seq = event.seq;
  s.head = event.hash;
  s.lastAt = at;
  return s;
}
