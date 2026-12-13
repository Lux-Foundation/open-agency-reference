// A participant-controlled record ("vault").
//
// The vault is an append-only, hash-chained event log plus a content-addressed
// store for evidence text. All state is derived by replaying events through
// the policy gate (policy.js). Evidence text lives outside the chain so it can
// be erased without breaking the chain; everything else is permanent history.

import { canonicalJson, cloneJson } from './canonical.js';
import { IntegrityError, PolicyError } from './errors.js';
import { applyEvent, emptyState, hashEvent, RECORD_SCHEMA } from './policy.js';
import { computeDisclosure } from './sharing.js';
import { sha256Hex } from './sha256.js';
import { deepFreeze, isWellFormed, own, toCanonicalIso } from './util.js';

export const EXPORT_FORMAT = 'open-agency-record';
export const EXPORT_FORMAT_VERSION = 1;
export const IMPORT_LIMITS = Object.freeze({ maxEvents: 20000, maxBytes: 20 * 1024 * 1024 });

const systemClock = () => new Date().toISOString();

/** @typedef {{role: 'participant' | 'interpreter' | 'recipient', id?: string}} Actor */

export class Vault {
  /** @private */
  constructor(clock) {
    this.clock = clock || systemClock;
    this.state = emptyState();
    /** @type {object[]} */
    this.events = [];
    /** @type {Map<string, string>} */
    this.blobs = new Map();
  }

  /**
   * Create a new, empty record owned by `participantId`.
   * @param {{participantId: string, clock?: () => string}} opts
   */
  static create({ participantId, clock }) {
    const v = new Vault(clock);
    v._append({ role: 'participant', id: participantId }, 'record.created', {
      schema: RECORD_SCHEMA,
      participantId,
    });
    return v;
  }

  get participantId() {
    return this.state.participantId;
  }

  get head() {
    return this.state.head;
  }

  // ---------------------------------------------------------------- internals

  _now() {
    let at;
    try {
      at = toCanonicalIso(this.clock());
    } catch {
      at = undefined;
    }
    if (typeof at !== 'string') throw new PolicyError('INVALID_FIELD', 'clock returned an invalid time');
    if (this.state.lastAt && at < this.state.lastAt) at = this.state.lastAt; // never go backwards
    return at;
  }

  _nextId(prefix) {
    return `${prefix}-${String(this.state.seq + 1).padStart(4, '0')}`;
  }

  _resolveActor(actor) {
    if (!actor || typeof actor !== 'object') throw new PolicyError('INVALID_FIELD', 'actor is required');
    if (actor.role === 'participant') return { role: 'participant', id: actor.id ?? this.state.participantId };
    return { role: actor.role, id: actor.id };
  }

  _append(actor, type, body) {
    if (this.broken) throw new IntegrityError('VAULT_LOCKED', `this vault is locked after an internal error: ${this.broken}`);
    // Copy the body and actor so later changes by the caller to their own arrays and objects
    // cannot alter the recorded event.
    let ownBody;
    let ownActor;
    try {
      ownBody = cloneJson(body);
      ownActor = cloneJson(this._resolveActor(actor));
    } catch (err) {
      throw new PolicyError('INVALID_FIELD', `action contains values that cannot be recorded (${err.message})`);
    }
    const event = {
      v: 1,
      seq: this.state.seq + 1,
      at: this._now(),
      actor: ownActor,
      type,
      body: ownBody,
      prev: this.state.head,
    };
    try {
      event.hash = hashEvent(event);
    } catch (err) {
      throw new PolicyError('INVALID_FIELD', `action contains values that cannot be recorded (${err.message})`);
    }
    try {
      // Applied in place for speed; on refusal the state is rebuilt from the log, so a refused
      // action never leaves a trace in the derived state (model-check invariant I1).
      applyEvent(this.state, event, { getBlob: (h) => this.blobs.get(h) }, { mutate: true });
    } catch (err) {
      try {
        this._rebuild();
      } catch (rebuildErr) {
        // Should be impossible (recorded events are frozen copies), but never continue on a
        // half-updated state: lock the vault so every further action is refused.
        this.broken = rebuildErr.message;
        throw new IntegrityError('VAULT_LOCKED', `state could not be restored after a refused action: ${rebuildErr.message}`);
      }
      throw err;
    }
    this.events.push(deepFreeze(event));
    return event;
  }

  /** Recompute the derived state by replaying the log. */
  _rebuild() {
    const eventuallyRedacted = new Set(this.events.filter((e) => e.type === 'evidence.redacted').map((e) => e.body.evidenceId));
    const ctx = { getBlob: (h) => this.blobs.get(h), eventuallyRedacted };
    let st = emptyState();
    for (const e of this.events) st = applyEvent(st, e, ctx, { mutate: true });
    this.state = st;
  }

  /** Append, and if a non-participant is refused, record the refusal in the log before rethrowing. */
  _appendOrRecordRefusal(actor, type, body, action) {
    try {
      return this._append(actor, type, body);
    } catch (err) {
      if (err instanceof PolicyError && actor && actor.role !== 'participant' && typeof actor.id === 'string' && actor.id) {
        this._append(actor, 'attempt.refused', { action, code: err.code, message: err.message.slice(0, 1000) });
      }
      throw err;
    }
  }

  _blobInUse(hash) {
    return this.state.evidenceOrder.some((id) => {
      const ev = this.state.evidence[id];
      return ev.contentHash === hash && !ev.redacted;
    });
  }

  // ----------------------------------------------------------------- commands

  /**
   * Add a piece of evidence (participant only).
   * @param {{content: string, kind?: string, sourceLabel: string, synthetic: boolean, capturedAt?: string}} input
   * @param {Actor} [actor]
   * @returns {string} evidenceId
   */
  addEvidence(input, actor = { role: 'participant' }) {
    if (typeof input.content !== 'string') throw new PolicyError('INVALID_FIELD', 'content must be a string');
    if (!isWellFormed(input.content)) throw new PolicyError('INVALID_FIELD', 'content contains an unpaired surrogate character');
    const hash = sha256Hex(input.content);
    const hadBlob = this.blobs.has(hash);
    this.blobs.set(hash, input.content);
    const evidenceId = this._nextId('E');
    try {
      this._append(actor, 'evidence.added', {
        evidenceId,
        kind: input.kind ?? 'note',
        contentHash: hash,
        length: input.content.length,
        source: { label: input.sourceLabel, synthetic: input.synthetic },
        capturedAt: input.capturedAt === undefined ? this._now() : toCanonicalIso(input.capturedAt),
      });
    } catch (err) {
      if (!hadBlob) this.blobs.delete(hash);
      throw err;
    }
    return evidenceId;
  }

  /**
   * Erase the text of a piece of evidence. The fact that it existed, its hash
   * and any claims that cited it remain in the history.
   * @returns {{evidenceId: string, priorDisclosures: object[]}}
   */
  redactEvidence(evidenceId, reason = '', actor = { role: 'participant' }) {
    const ev = own(this.state.evidence, evidenceId);
    this._append(actor, 'evidence.redacted', { evidenceId, reason });
    if (ev && !this._blobInUse(ev.contentHash)) this.blobs.delete(ev.contentHash);
    const priorDisclosures = this.state.disclosures.filter((d) =>
      d.receipt.some((item) => item.evidence.some((e) => e.evidenceId === evidenceId)),
    );
    return { evidenceId, priorDisclosures: structuredClone(priorDisclosures) };
  }

  /**
   * Propose a claim. Each citation must include the exact quoted text.
   * @param {Actor} actor
   * @param {{statement: string, citations: {evidenceId: string, start: number, end: number, quote: string}[],
   *   counterEvidence?: {evidenceId: string, start: number, end: number, quote: string}[],
   *   confidence: {level: string, basis: string}, topics?: string[], uncertainty?: string,
   *   generator: {kind: string, name: string, version: string}}} claim
   * @returns {string} claimId
   */
  proposeClaim(actor, claim) {
    const toRecord = (c) => {
      if (!c || typeof c.quote !== 'string') throw new PolicyError('CITATION_QUOTE_MISSING', 'every citation must include its quoted text');
      if (!isWellFormed(c.quote)) throw new PolicyError('CITATION_QUOTE_MISMATCH', 'quoted text contains an unpaired surrogate character');
      return { evidenceId: c.evidenceId, start: c.start, end: c.end, quoteHash: sha256Hex(c.quote) };
    };
    const claimId = this._nextId('C');
    let body;
    try {
      body = {
        claimId,
        statement: claim.statement,
        citations: (claim.citations ?? []).map(toRecord),
        counterEvidence: (claim.counterEvidence ?? []).map(toRecord),
        confidence: claim.confidence ?? null,
        topics: claim.topics ?? [],
        generator: claim.generator ?? null,
        uncertainty: claim.uncertainty ?? '',
      };
    } catch (err) {
      if (err instanceof PolicyError && actor && actor.role !== 'participant' && actor.id) {
        this._append(actor, 'attempt.refused', { action: 'claim.propose', code: err.code, message: err.message });
      }
      throw err;
    }
    this._appendOrRecordRefusal(actor, 'claim.proposed', body, 'claim.propose');
    return claimId;
  }

  /**
   * Participant review of a claim.
   * @param {string} claimId
   * @param {{decision: 'accept' | 'contest' | 'correct', reason?: string, correctedStatement?: string}} review
   * @param {Actor} [actor]
   */
  reviewClaim(claimId, review, actor = { role: 'participant' }) {
    this._appendOrRecordRefusal(
      actor,
      'claim.reviewed',
      {
        claimId,
        decision: review.decision,
        reason: review.reason ?? '',
        correctedStatement: review.decision === 'correct' ? review.correctedStatement : null,
      },
      'claim.review',
    );
  }

  /** @param {string[]} topics */
  setBoundaries(topics, actor = { role: 'participant' }) {
    this._appendOrRecordRefusal(actor, 'boundaries.set', { topics }, 'boundaries.set');
  }

  /**
   * @param {{recipient: string, purpose: string, statuses: string[], claimIds?: string[] | null,
   *   includeEvidence?: boolean, expiresAt: string}} consent
   * @returns {string} consentId
   */
  grantConsent(consent, actor = { role: 'participant' }) {
    const consentId = this._nextId('K');
    this._appendOrRecordRefusal(
      actor,
      'consent.granted',
      {
        consentId,
        recipient: consent.recipient,
        purpose: consent.purpose,
        scope: {
          statuses: consent.statuses,
          claimIds: consent.claimIds ?? null,
          includeEvidence: consent.includeEvidence ?? false,
        },
        expiresAt: toCanonicalIso(consent.expiresAt),
      },
      'consent.grant',
    );
    return consentId;
  }

  /**
   * Revoke a consent. Returns the disclosures already made under it, which
   * revocation cannot recall.
   */
  revokeConsent(consentId, reason = '', actor = { role: 'participant' }) {
    this._appendOrRecordRefusal(actor, 'consent.revoked', { consentId, reason }, 'consent.revoke');
    return {
      consentId,
      priorDisclosures: structuredClone(this.state.disclosures.filter((d) => d.consentId === consentId)),
    };
  }

  /**
   * A recipient asks for data for a purpose. Allowed only under an active consent.
   * @param {Actor} actor  must be {role: 'recipient', id}
   * @param {{purpose: string}} request
   * @returns {{disclosureId: string, envelope: object, payloadHash: string}}
   */
  requestDisclosure(actor, request) {
    const at = this._now();
    const recipient = actor && actor.id;
    if (!actor || actor.role !== 'recipient' || typeof recipient !== 'string' || !recipient) {
      throw new PolicyError('ACTOR_NOT_AUTHORIZED', 'disclosures are requested by a named recipient');
    }
    let d;
    try {
      d = computeDisclosure(this.state, (h) => this.blobs.get(h), { recipient, purpose: request.purpose, at });
    } catch (err) {
      if (err instanceof PolicyError) {
        this._append(actor, 'attempt.refused', { action: 'disclosure.request', code: err.code, message: err.message });
      }
      throw err;
    }
    const disclosureId = this._nextId('D');
    this._append(actor, 'disclosure.made', {
      disclosureId,
      recipient,
      purpose: request.purpose,
      consentId: d.consentId,
      receipt: d.receipt,
      payloadHash: d.payloadHash,
    });
    const event = this.events[this.events.length - 1];
    return {
      disclosureId,
      envelope: { recipient, purpose: request.purpose, consentId: d.consentId, at: event.at, items: d.payload },
      payloadHash: d.payloadHash,
    };
  }

  /** Preview what a recipient would receive now, without disclosing or logging anything. */
  previewDisclosure(recipient, purpose) {
    return computeDisclosure(this.state, (h) => this.blobs.get(h), { recipient, purpose, at: this._now() });
  }

  // -------------------------------------------------------------------- views

  /** Evidence text, or null if erased. */
  evidenceText(evidenceId) {
    const ev = own(this.state.evidence, evidenceId);
    if (!ev || ev.redacted) return null;
    return this.blobs.get(ev.contentHash) ?? null;
  }

  _resolveCitation(c) {
    const text = this.evidenceText(c.evidenceId);
    return { ...c, quote: text === null ? null : text.slice(c.start, c.end), erased: text === null };
  }

  /** A claim with quotes resolved and an evidence-support summary. */
  claim(claimId) {
    const c = own(this.state.claims, claimId);
    if (!c) return null;
    const out = structuredClone(c);
    out.versions = out.versions.map((v) => ({ ...v, citations: v.citations.map((x) => this._resolveCitation(x)) }));
    out.counterEvidence = out.counterEvidence.map((x) => this._resolveCitation(x));
    const cur = out.versions[out.versions.length - 1].citations;
    const erased = cur.filter((x) => x.erased).length;
    out.support = erased === 0 ? 'intact' : erased === cur.length ? 'erased' : 'partial';
    return out;
  }

  claims() {
    return this.state.claimOrder.map((id) => this.claim(id));
  }

  /** A deep copy of the derived state. */
  snapshot() {
    return structuredClone(this.state);
  }

  // ------------------------------------------------------- export and import

  /** Export the complete record: every event plus the evidence text that has not been erased. */
  exportRecord() {
    const blobs = {};
    for (const id of this.state.evidenceOrder) {
      const ev = this.state.evidence[id];
      if (!ev.redacted && this.blobs.has(ev.contentHash)) blobs[ev.contentHash] = this.blobs.get(ev.contentHash);
    }
    return {
      format: EXPORT_FORMAT,
      formatVersion: EXPORT_FORMAT_VERSION,
      participantId: this.state.participantId,
      exportedAt: this._now(),
      head: this.state.head,
      eventCount: this.events.length,
      events: structuredClone(this.events),
      blobs,
    };
  }

  /** Export as a JSON string. */
  exportJson() {
    return JSON.stringify(this.exportRecord(), null, 2);
  }

  /**
   * Import and fully re-validate an exported record. Every event is replayed
   * through the policy gate.
   * @param {string | object} input
   * @param {{clock?: () => string, expectedHead?: string}} [opts]
   *   expectedHead: a head hash obtained out-of-band; detects truncation.
   */
  static importRecord(input, opts = {}) {
    let data = input;
    if (typeof input === 'string') {
      if (input.length > IMPORT_LIMITS.maxBytes) throw new IntegrityError('TOO_LARGE', 'record exceeds the size limit');
      try {
        data = JSON.parse(input);
      } catch {
        throw new IntegrityError('MALFORMED', 'record is not valid JSON');
      }
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new IntegrityError('MALFORMED', 'record must be a JSON object');
    if (data.format !== EXPORT_FORMAT) throw new IntegrityError('MALFORMED', 'not an open-agency record');
    const KEYS = ['format', 'formatVersion', 'participantId', 'exportedAt', 'head', 'eventCount', 'events', 'blobs'];
    for (const k of Object.keys(data)) if (!KEYS.includes(k)) throw new IntegrityError('MALFORMED', `unexpected top-level field "${k}"`);
    if (data.formatVersion !== EXPORT_FORMAT_VERSION) throw new IntegrityError('UNSUPPORTED_VERSION', `format version ${data.formatVersion} is not supported`);
    if (!Array.isArray(data.events) || data.events.length === 0) throw new IntegrityError('MALFORMED', 'record has no events');
    if (data.events.length > IMPORT_LIMITS.maxEvents) throw new IntegrityError('TOO_LARGE', 'record has too many events');
    if (!data.blobs || typeof data.blobs !== 'object' || Array.isArray(data.blobs)) throw new IntegrityError('MALFORMED', 'record blobs must be an object');
    if (data.eventCount !== data.events.length) throw new IntegrityError('TRUNCATED', 'eventCount does not match the number of events');

    // 1. Hash chain.
    let prev = null;
    for (let i = 0; i < data.events.length; i++) {
      const e = data.events[i];
      if (!e || typeof e !== 'object') throw new IntegrityError('MALFORMED', `event ${i + 1} is not an object`);
      if (e.seq !== i + 1) throw new IntegrityError('CHAIN_BROKEN', `event at position ${i + 1} has seq ${e.seq}`);
      if (e.prev !== prev) throw new IntegrityError('CHAIN_BROKEN', `event ${i + 1} does not link to its predecessor`);
      let h;
      try {
        h = hashEvent(e);
      } catch {
        throw new IntegrityError('MALFORMED', `event ${i + 1} contains values that cannot be hashed`);
      }
      if (h !== e.hash) throw new IntegrityError('EVENT_TAMPERED', `event ${i + 1} does not match its hash`, { seq: i + 1 });
      prev = e.hash;
    }
    if (data.head !== prev) throw new IntegrityError('TRUNCATED', 'head does not match the last event');
    if (opts.expectedHead !== undefined && opts.expectedHead !== prev) {
      throw new IntegrityError('HEAD_MISMATCH', 'record head does not match the expected head (possible truncation or substitution)');
    }

    // 2. Evidence text.
    const eventuallyRedacted = new Set();
    const referenced = new Map(); // hash -> [evidenceId]
    for (const e of data.events) {
      if (e.type === 'evidence.added' && e.body && typeof e.body.contentHash === 'string') {
        const list = referenced.get(e.body.contentHash) ?? [];
        list.push(e.body.evidenceId);
        referenced.set(e.body.contentHash, list);
      }
      if (e.type === 'evidence.redacted' && e.body) eventuallyRedacted.add(e.body.evidenceId);
    }
    const blobs = new Map();
    for (const [hash, content] of Object.entries(data.blobs)) {
      if (typeof content !== 'string') throw new IntegrityError('MALFORMED', 'evidence content must be text');
      if (!isWellFormed(content)) throw new IntegrityError('MALFORMED', 'evidence content contains an unpaired surrogate character');
      if (sha256Hex(content) !== hash) throw new IntegrityError('EVIDENCE_TAMPERED', `evidence content does not match hash ${hash.slice(0, 12)}…`);
      const owners = referenced.get(hash);
      if (!owners) throw new IntegrityError('UNREFERENCED_CONTENT', 'record contains content not referenced by any evidence');
      if (owners.every((id) => eventuallyRedacted.has(id))) {
        throw new IntegrityError('REDACTED_CONTENT_PRESENT', 'record contains text of evidence the participant erased');
      }
      blobs.set(hash, content);
    }

    // 3. Replay through the policy gate.
    const v = new Vault(opts.clock);
    const ctx = { getBlob: (h) => blobs.get(h), eventuallyRedacted };
    for (const e of data.events) {
      try {
        v.state = applyEvent(v.state, e, ctx, { mutate: true });
      } catch (err) {
        if (err instanceof PolicyError) {
          throw new IntegrityError('REPLAY_REJECTED', `event ${e.seq} (${e.type}) violates policy: ${err.message}`, {
            seq: e.seq,
            policyCode: err.code,
          });
        }
        // Anything else means the event had a shape the validators did not anticipate.
        throw new IntegrityError('REPLAY_REJECTED', `event ${e.seq} is malformed (${err && err.message})`, { seq: e.seq, policyCode: 'MALFORMED' });
      }
      v.events.push(deepFreeze(structuredClone(e)));
    }
    if (data.participantId !== v.state.participantId) throw new IntegrityError('MALFORMED', 'participantId does not match the record');
    v.blobs = blobs;
    return v;
  }

  /** Re-verify this vault by exporting and re-importing it. */
  verify() {
    try {
      const copy = Vault.importRecord(this.exportRecord(), { expectedHead: this.head });
      const same = canonicalJson(copy.state) === canonicalJson(this.state);
      return { ok: same, head: this.head, events: this.events.length, code: same ? null : 'STATE_DIVERGED' };
    } catch (err) {
      return { ok: false, head: this.head, events: this.events.length, code: err.code ?? 'ERROR', message: err.message };
    }
  }
}
