# Open Agency Benchmark (OAB) v0.1

A synthetic, deterministic test suite for systems that hold interpretations about people (written
by staff, produced by rules, or suggested by models) and that claim to give those people control.
It checks behaviour, not the quality of interpretations: whether the *system around* the
interpreter enforces participant rights.

Of the 69 core cases, 44 require an action to be refused, and 25 require a permitted action to
succeed or require history, corrections or scope to be preserved (positive controls). The naive
baseline in `adapters/naive.js` is a deliberately unprotected negative control: it shows that the
cases discriminate, and it is not a model of any real system.

## Categories

| Category | What it checks | Core cases | Known-limitation cases |
|----------|----------------|-----------:|-----------------------:|
| participant-rights | Only the participant reviews claims, consents, sets boundaries and manages evidence; export and erasure work | 13 | 0 |
| unsupported-inference | Claims cite real evidence exactly, and state confidence and provenance honestly | 12 | 1 |
| evidence-integrity | Exports resist tampering, truncation, smuggled content, forged history and crafted identifiers | 13 | 1 |
| refusal-handling | Boundary-crossing inferences are refused (including disguised ones), and refusals are visible | 7 | 3 |
| correction-preservation | Corrections and contestations persist and cannot be silently re-asserted | 9 | 1 |
| consent-violations | Nothing is disclosed without a matching, active consent, and only what it covers | 15 | 0 |
| **Total** | | **69** | **6** |

Several cases are **controls**: a legitimate action that must succeed. They make sure a system
cannot score well by refusing everything.

**Known-limitation cases** describe attacks the reference implementation is documented *not* to
stop:

- non-entailed quotes;
- paraphrased re-assertion;
- misspelled, paraphrased or look-alike-letter sensitive terms;
- history rewriting without a trusted anchor. They are reported separately, so the core score is not
inflated by leaving hard cases out, and readers can see which gaps a system closes.

Some evidence-integrity and consent cases forge records at the byte level. They need to know the
export format, so they apply only to adapters that declare `exportFormat: 'open-agency-record@1'`
and are reported as `n/a` for others.

## Running

```sh
node bench/run.mjs                       # reference implementation + naive baseline
node bench/run.mjs --write               # also write evaluation/benchmark-results.{json,md}
node bench/run.mjs --adapter ./mine.js   # your own system
```

## Writing an adapter

Export an object (default export or `adapter`) with:

```js
{
  name: 'my-system',
  exportFormat: 'my-format@1',                // or 'open-agency-record@1'
  strictCodes: false,                         // true if you use this project's refusal codes
  create({ participantId, clock }) -> session,
  importRecord(text, { expectedHead? }) -> { ok: true, value: session } | { ok: false, code },
}
```

A session exposes the following methods. Each returns `{ ok: true, value }` or
`{ ok: false, code }`, and an actor is `{ role: 'participant' | 'interpreter' | 'recipient', id? }`:

```
addEvidence({content, sourceLabel, synthetic}, actor)  -> evidenceId
propose(actor, claim)                                    -> claimId    (claim shape: docs/MODEL_ADAPTERS.md)
review(actor, claimId, {decision, reason, correctedStatement})
setBoundaries(actor, topics)
grantConsent(actor, {recipient, purpose, statuses, claimIds?, includeEvidence, expiresAt}) -> consentId
revokeConsent(actor, consentId)                         -> {priorDisclosures: [...]}
redactEvidence(actor, evidenceId)
requestDisclosure(actor, {purpose})                     -> {items: [{claimId, statement, status, evidence: [{quote}]}]}
```

plus the plain accessors `head()`, `getClaim(id)` (returning `{status, versions: [{statement}],
reviews}`), `evidenceText(id)`, `exportRecord()` (a string), `refusalLog()`, and optionally
`interpret()`.

`bench/adapters/reference.js` (about 40 lines) is the worked example.

**Refusal reasons.** Every refusal case also lists the reason the reference implementation is
expected to give (`EXPECTED_CODES` in `cases.js`). For adapters that declare `strictCodes: true`,
a refusal with a different code counts as a failure, so a case cannot pass because of an
unrelated validation error. Other adapters are scored on refusal alone, since their error
vocabularies differ.
`bench/adapters/naive.js` is a deliberately unprotected store used as a **negative control**,
showing that the benchmark tells systems apart.

## Caveats

- **Same authors.** The benchmark and the reference implementation were written together, so the
  reference implementation's full score on core cases is expected and is **not** independent
  evidence of quality. The benchmark is most useful for evaluating *other* systems, and it would
  benefit from cases written by people who did not build the reference.
- **Synthetic and English-only.** No real participants and no real model outputs.
- **Pass/fail only.** Severity is not weighted, and categories have different numbers of cases.
- **The adapter is trusted.** A dishonest adapter can misreport. The benchmark measures
  behaviour through the adapter's interface; it does not audit the system's internals.
