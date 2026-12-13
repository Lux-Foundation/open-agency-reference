# Threat model

This is a reference implementation for studying and demonstrating participant control over
evidence and interpretation records, whether the interpretations come from people, rules or
models. It is **not** a hardened product. This document states what it tries to protect,
against whom, under which assumptions, and what it explicitly does not address.

## Assets

1. **Evidence**: the participant's own words and records.
2. **Interpretations**: claims made about the participant, with their review status and history.
3. **Participant decisions**: reviews, corrections, boundaries, consents and revocations.
4. **Disclosure history**: what was shared, with whom, for what purpose, and when.

## Actors

| Actor | Assumed behaviour | Main concerns |
|-------|-------------------|---------------|
| Participant | Owns the record and runs the software on their own device | Must stay in control; must be told honestly what control cannot achieve |
| Interpreter (rule-based simulator, or a model behind an adapter) | **Untrusted output.** May be wrong, overconfident, fabricate quotes, mislabel topics, re-assert rejected claims, or try actions outside its role | Unsupported inference, boundary violations, overriding the participant |
| Recipient | **Honest but overreaching.** Will ask for more than it should, for other purposes, after revocation or expiry | Disclosure beyond consent |
| Holder of an exported file (the participant, a backup service, an attacker with file access) | May edit the file | Tampering with evidence, history, consents or disclosure receipts; resurrecting erased text |
| Source of an imported record | May be malicious | Bringing in forged history, smuggled content, or malformed input that crashes the software |

## Trust assumptions

- **A1: Roles are asserted by the embedding code.** The library records who did what (`actor.role`)
  but does **not authenticate** callers. If the code that embeds the library lets an interpreter
  call `reviewClaim` with `{role: 'participant'}`, the library cannot tell. A real deployment
  must run interpreters and recipients behind an interface that binds their role. Examples are a
  separate process or a capability handle that can only call `proposeClaim` or
  `requestDisclosure`. In the demo, only the participant's buttons issue participant actions.
- **A2: The device and the runtime are trusted.** The browser, Node.js, the operating system and
  any browser extensions are assumed not to be compromised.
- **A3: Clocks are roughly honest.** Consent expiry depends on the local clock. The log refuses
  timestamps that go backwards, but a clock set far into the past would extend consents.
- **A4: SHA-256 is collision-resistant.**

## Threats and mitigations

| # | Threat | Mitigation | Residual risk |
|---|--------|-----------|---------------|
| T1 | Interpreter invents a quote or cites missing evidence | G1: exact span hash check against stored evidence | A *real* quote used to support an unrelated claim is accepted (UI-13). In a forged *imported* record, a citation of evidence that is erased later in the same record cannot be re-checked, because the text is gone. Such claims show `support: "erased"` |
| T2 | Interpreter overstates certainty or hides contradictions | G8: confidence required; no `high` with counter-evidence; uncertainty text required | The interpreter decides what counts as counter-evidence. An interpreter that omits it is not detected |
| T3 | Interpreter infers sensitive topics the participant ruled out | G9: topic tags plus a lexicon backstop, applied at proposal time and again at disclosure | Paraphrase, misspelling and non-English text get past the lexicon (RH-07, RH-08) |
| T4 | Interpreter keeps re-asserting a rejected claim | G7: normalised wording comparison | A paraphrase gets past it (CP-09) |
| T5 | Interpreter or recipient performs a participant action | G3: role and participant-identity checks; refusals logged (G10) | Depends on A1 |
| T6 | Recipient obtains data without, beyond, or after consent | G4, G5: default deny; exactly one active consent per recipient and purpose; scope, expiry and revocation checks; boundary filter; erased evidence excluded | Nothing can be done about data a recipient **already received** |
| T7 | Exported file edited (evidence, statements, statuses, consents, receipts) | G11: per-event hashes, hash chain, content hashes, then full replay of every event | A consistent rewrite (truncation, or an alternative history that obeys the rules) by someone with the file is detected **only** when a trusted head hash is supplied. There are no signatures |
| T8 | Erased text resurrected via an import | G11 rejects content belonging only to erased evidence, and content no event refers to | Earlier exports made before erasure still contain the text |
| T9 | Malicious import crashes or hangs the software | Structural validation; unknown fields rejected; unexpected shapes reported as coded `REPLAY_REJECTED`/`MALFORMED` errors; size limits (20 MB, 20,000 events, field lengths); in-place replay so validation time grows roughly linearly (about 1 s for 20,000 events on the test machine) | Not fuzzed at scale. Responsiveness on slower devices has not been measured |
| T13 | Crafted identifiers (`__proto__`, `constructor`, …) used to reach JavaScript object internals ("prototype pollution") | Strict identifier pattern; all state lookups use own properties only; regression tests R1 and benchmark EI-14 | — |
| T14 | Unicode tricks: invisible characters, styled letters, unpaired surrogates (which would make two different texts hash the same) | Text is folded before comparison (G7, G9); unpaired surrogates are refused everywhere | Look-alike letters from other scripts are not folded (RH-10) |
| T10 | Demo page leaks data over the network | Content-Security-Policy `connect-src 'none'`, `default-src 'none'`; no third-party code; static test for network APIs; headless-browser check | A compromised browser or extension (A2) |
| T11 | Script injection through evidence text or claim statements in the demo | All rendering via `textContent` and DOM nodes; a static test forbids `innerHTML`, `eval` and similar; CSP forbids inline script in the served demo | — |
| T12 | Data at rest in the browser | None. `localStorage` is not encrypted | Anyone with access to the browser profile can read the record. The demo tells users to enter only synthetic text |

## Out of scope

- Authentication, multi-user access control, key management and digital signatures.
- Encryption at rest or in transit (nothing is transmitted).
- What a recipient does with data after receiving it, including onward sharing, retention,
  re-identification and model training.
- Coercion of the participant ("consent" given under pressure).
- Side channels, denial of service beyond basic size limits, supply-chain attacks on the
  JavaScript runtime.
- Whether any interpretation is correct, whoever or whatever produced it. The rules govern how
  interpretations are handled, not whether they are true.
