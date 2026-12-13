# Architecture

## Overview

```
                 ┌──────────────────────────── participant's device ────────────────────────────┐
                 │                                                                               │
  interpreter ──►│  Vault (vault.js)                                                             │
  (here: the     │   ├─ commands: addEvidence, proposeClaim, reviewClaim, setBoundaries,         │
   rule-based    │   │            grantConsent, revokeConsent, redactEvidence, requestDisclosure │
   demonstration)│   ├─ event log: append-only, SHA-256 hash-chained ───────────┐                 │
                 │   ├─ content store: evidence text by SHA-256 (erasable)       │                │
  recipient  ───►│   └─ derived state  ◄── applyEvent (policy.js) ◄─────────────┘                 │
  (simulated)    │                         └─ computeDisclosure (sharing.js)                      │
                 │                                                                               │
                 │  export ──► JSON file ──► import = verify chain + hashes + replay every event  │
                 └───────────────────────────────────────────────────────────────────────────────┘
```

The core is a small JavaScript library (`src/`, about 1,500 lines including comments, no dependencies) that runs
unchanged in Node.js and in browsers. The demo (`demo/`) and command-line tool (`bin/`) are thin
layers over it.

## Event sourcing with one gate

All state is derived from an append-only list of **events**. Each event has the form:

```json
{ "v": 1, "seq": 7, "at": "2026-01-20T10:00:00.000Z",
  "actor": { "role": "interpreter", "id": "simulated-rules" },
  "type": "claim.proposed", "body": { ... },
  "prev": "<hash of event 6>", "hash": "<SHA-256 of this event without its hash>" }
```

`policy.js` exports one function, `applyEvent(state, event, ctx)`. It validates the event against
the current state and returns the next state, or throws `PolicyError`. **The same function serves
live actions and the replay of imported records.** No separate "trusted import" path exists, so
an imported file cannot contain anything the rules would have refused when it happened. Events
are applied to the state in place, for speed. If a live action is refused, the vault rebuilds its
state by replaying the log, so a refused action leaves no trace in the state; the model check tests
this as invariant I1. Recorded events are deep copies of what the caller passed in, and they are
frozen, so the log cannot be changed afterwards through shared arrays or objects. If the rebuild
ever failed, the vault would lock itself (`VAULT_LOCKED`) rather than continue on partial state. During import a failure discards the whole import, so no rebuild is needed.

Identifiers, timestamps and text are validated strictly (`util.js`). Identifiers match
`[A-Za-z0-9][A-Za-z0-9._:-]{0,63}`, and all state lookups use own properties only, so crafted
identifiers cannot reach JavaScript object internals. Timestamps are exactly
`YYYY-MM-DDTHH:MM:SS.sssZ`, which makes plain string comparison correct. Text with unpaired
surrogates is refused, because UTF-8 encoding would silently change it and let two different
texts hash the same.

Event types:

| Type | Actor | Purpose |
|------|-------|---------|
| `record.created` | participant | first event; fixes the participant id |
| `evidence.added` | participant | registers evidence by content hash and length |
| `evidence.redacted` | participant | marks evidence erased (its text is deleted from the content store) |
| `claim.proposed` | interpreter or participant | a claim with citations, counter-evidence, confidence, topics, provenance, uncertainty |
| `claim.reviewed` | participant | accept, contest (reason required) or correct (adds a version) |
| `boundaries.set` | participant | replaces the set of bounded topics |
| `consent.granted` / `consent.revoked` | participant | consent for one recipient and one purpose: scope, expiry |
| `disclosure.made` | recipient | a receipt of what was disclosed, which replay recomputes and checks |
| `attempt.refused` | interpreter or recipient | record of a refused attempt |

## Evidence text outside the chain

Evidence text is stored in a separate content-addressed map (`hash → text`). Events refer to it
only by hash and length. Citations likewise store `{evidenceId, start, end, quoteHash}` and never
the quote itself. Because of this, **erasing evidence deletes the text without breaking the
hash chain**. The chain still proves that some evidence with that hash existed and was cited. On
import, a citation that points to text erased later in the log cannot be re-checked; the import
accepts it as unverifiable rather than as valid. This applies to citations and disclosure
receipts only.

## Disclosure

`computeDisclosure(state, getBlob, {recipient, purpose, at})` is the only function that decides
what a recipient may receive. It returns:

- `payload`: what the recipient gets (statements, status, provenance kind, confidence, the
  participant's note, and quotes if allowed);
- `receipt`: the same list with quote hashes instead of quote text, which goes into the log;
- `payloadHash`: SHA-256 of the canonical envelope, so the participant can later prove what was
  sent.

When an imported record is replayed, `disclosure.made` recomputes the receipt from the state at
that moment and rejects any mismatch (`DISCLOSURE_EXCEEDS_CONSENT`).

## Demonstration interpreter

The core does not depend on who or what proposes an interpretation. Any proposal, whether from a
person entering it through a form, a rules engine or (optionally, in future) a model, goes through
the same `proposeClaim` checks and is labelled with its origin.

`interpreter.js` is a deterministic pattern matcher, not an AI model and not a research method. It splits evidence into
sentences and matches five first-person patterns ("I prefer…", "I don't like…", "I usually…",
"I want to…", "I can't attend…"). It groups matches about the same object and attaches opposite
preferences as counter-evidence. It derives confidence from the number of supporting and
contradicting sentences, and declines sentences that touch the participant's boundaries. Every
claim it produces is labelled `generator.kind = "simulated"`, and the demo shows this on every
card.

It is deliberately simple, because the project is about how interpretations are *handled*, not how
they are produced. It lets the whole system run offline and reproducibly. It also makes concrete
the contract any other interpreter must meet: produce proposals whose citations quote the evidence
exactly. "Deterministic" here means the same evidence always yields the same proposals; it says
nothing about whether a proposal is a correct reading of the person. See
[MODEL_ADAPTERS.md](MODEL_ADAPTERS.md) for the optional, unimplemented model adapter design.

## Canonical JSON and hashing

Hashes are SHA-256 over a canonical JSON encoding: keys sorted, no whitespace, and values JSON
cannot represent faithfully (`undefined`, `NaN`, `Infinity`, `Date` objects, `bigint`) rejected
rather than silently changed. SHA-256 is implemented in pure JavaScript (`sha256.js`). This keeps
hashing synchronous and identical in Node.js and in browsers, including in non-secure contexts
such as `file://`, where WebCrypto may be unavailable. The tests compare it with the published
test vectors and with `node:crypto` for every padding length from 0 to 299 bytes.

## Demo

`demo/index.html` and `demo/app.js` load the library as ES modules. The record is kept in
`localStorage` as an export. On every page load it is re-imported, so it is fully re-validated.
The page's Content-Security-Policy is `default-src 'none'; connect-src 'none'` with only
same-origin scripts and styles, so the browser itself blocks any network request. All rendering
builds DOM nodes with `textContent`; no HTML strings are ever built from data.

`scripts/build-standalone.mjs` bundles the demo into one HTML file that runs from disk. The
inline script and style are pinned by SHA-256 hashes in its Content-Security-Policy.

## Repository layout

```
src/            core library (no dependencies); util.js holds validation and Unicode folding
examples/       synthetic participant data
demo/           accessible browser demo
bin/            command-line tool (verify, inspect, example)
bench/          Open Agency Benchmark: cases, adapters, runner
verification/   bounded exhaustive state exploration + random walks
tests/          node:test suites (unit, adversarial, interpreter, verification, static offline)
scripts/        local server, standalone build, mutation testing, audit, release evidence
docs/           design, guarantees, threat model, limitations, verification
evaluation/     generated results (benchmark, model check, mutation testing, release evidence)
```
