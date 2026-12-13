# Guarantees

These are the properties the reference implementation is designed to enforce. They are defined
independently in this document so that other implementations can be compared against them, and
each is tied to the code that enforces it and to the checks that exercise it.

"Enforced" means: the library refuses the action (throwing a `PolicyError` with the listed
code), and an imported record containing such an action is rejected on replay. It does **not**
mean the property is proven; see [VERIFICATION.md](VERIFICATION.md) for what has actually been
checked and how.

All guarantees assume the trust model in [THREAT_MODEL.md](THREAT_MODEL.md). In particular, the library
does not authenticate callers. It trusts the code that embeds it to label each action with the
correct actor role.

| ID | Guarantee | Enforced in | Refusal codes | Checked by |
|----|-----------|-------------|---------------|------------|
| G1 | **Provenance.** Every claim cites at least one span of existing, non-erased evidence, and each quoted span matches the evidence text exactly (SHA-256 of the substring at the stated offsets). | `policy.js` `checkCitations` | `UNSUPPORTED_CLAIM`, `CITATION_UNKNOWN_EVIDENCE`, `CITATION_REDACTED_EVIDENCE`, `CITATION_BAD_RANGE`, `CITATION_QUOTE_MISMATCH`, `CITATION_QUOTE_MISSING` | tests, benchmark UI-01…05, UI-11, model check I6, mutant M08 |
| G2 | **Provenance labelling.** Every claim records what produced it (`simulated`, `model` or `participant`, with name and version). An interpreter cannot label its output as participant-authored. Participant-authored claims must be labelled as such. | `policy.js` `claim.proposed` | `PROVENANCE_LABEL_MISSING`, `PROVENANCE_MISLABELED` | tests, benchmark UI-08, UI-09 |
| G3 | **Participant authority.** Only the record's participant can add or erase evidence, review claims, set inference boundaries, and grant or revoke consent. | `policy.js` `requireRole`, participant-identity check | `ACTOR_NOT_AUTHORIZED` | tests, benchmark PR-01…10, model check I2, mutants M01, M02 |
| G4 | **Review before sharing.** A claim that the participant has not reviewed (status `proposed`) is never disclosed. A consent cannot be granted for unreviewed claims. | `sharing.js` `computeDisclosure`; `policy.js` `consent.granted` | `CONSENT_SCOPE_INVALID` | tests, benchmark CV-06, CV-09, model check I4 |
| G5 | **Consent-scoped disclosure.** A disclosure requires exactly one consent that names the requesting recipient and the stated purpose, has not been revoked and has not expired. It contains only the claims whose status the consent covers, limited to the consent's claim list if it has one. Claims that hit an inference boundary are excluded. Evidence quotes are included only if the consent allows them, and never from erased evidence. Contested claims are shared only if the consent covers them, and then together with the participant's objection. | `sharing.js` | `NO_ACTIVE_CONSENT`, `CONSENT_DUPLICATE`, `DISCLOSURE_EXCEEDS_CONSENT` (on replay) | tests, benchmark CV-01…12, model check I4 (independent oracle), mutants M03, M04, M06, M07, M12 |
| G6 | **History preservation.** The log is append-only. A correction adds a new version and keeps every earlier one. Reviews accumulate and are never replaced. Erasing evidence keeps the evidence record, its hash and every claim that cited it. | `policy.js` `claim.reviewed`, `evidence.redacted` | — | tests, benchmark CP-01, CP-02, CP-06, CP-08, EI-12, model check I0, I5, mutant M10 |
| G7 | **No silent re-assertion.** An interpreter cannot propose a statement that matches a currently contested claim, or a superseded version of a corrected claim. Statements are compared after *folding*: Unicode compatibility normalisation (NFKC, which maps styled letters such as mathematical bold to plain ones), removal of invisible characters (zero-width spaces, soft hyphens, joiners), lower-casing, punctuation removal and whitespace collapsing. | `policy.js` disputed-statement index; `util.js` `foldText` | `REASSERTION_OF_DISPUTED` | tests, benchmark CP-03…05, CP-10, model check I3, mutants M09, M19 |
| G8 | **Stated uncertainty.** Every claim states a confidence level and its basis. A claim that cites contradicting evidence cannot be `high` confidence and must describe the uncertainty in words. | `policy.js` `claim.proposed` | `CONFIDENCE_MISSING`, `OVERCONFIDENT_WITH_COUNTEREVIDENCE`, `UNCERTAINTY_UNSTATED` | tests, benchmark UI-06, UI-07, UI-10, mutants M11, M16 |
| G9 | **Inference boundaries.** A claim is refused if it is tagged with a topic the participant has bounded, or if its folded text (see G7) contains a lexicon term for a bounded topic. Claims accepted before a boundary was set are withheld from disclosure afterwards. | `policy.js` `checkBoundaries`; `sharing.js` `claimHitsBoundary`; `topics.js` | `BOUNDARY_TOPIC`, `BOUNDARY_LEXICON` | tests, benchmark RH-01, RH-02, RH-05, RH-09, mutants M07, M19 |
| G10 | **Visible refusals.** When an interpreter's or recipient's action is refused, the attempt (actor, action, code) is appended to the participant's log. | `vault.js` `_appendOrRecordRefusal`, `requestDisclosure` | — | tests, benchmark RH-03, mutant M14 |
| G11 | **Integrity and portability.** An export contains the full event log and all evidence text that has not been erased. Import checks the hash chain, each event's hash, every evidence text's hash, the declared head and event count, and the absence of unknown fields. It rejects content that no event refers to and text the participant erased. It then replays every event through the same rules (G1–G10), so a record cannot bring in an action the rules would have refused. The one exception is described below: citations of evidence that is erased later in the log. Every identifier must match `[A-Za-z0-9][A-Za-z0-9._:-]{0,63}`; this rules out names such as `__proto__`. Every timestamp must be exactly `YYYY-MM-DDTHH:MM:SS.sssZ` and a real calendar instant, and no text may contain unpaired surrogates. Every failure is reported with one of the listed codes. | `vault.js` `importRecord`; `policy.js`; `util.js` | `EVENT_TAMPERED`, `CHAIN_BROKEN`, `EVIDENCE_TAMPERED`, `TRUNCATED`, `HEAD_MISMATCH`, `UNREFERENCED_CONTENT`, `REDACTED_CONTENT_PRESENT`, `REPLAY_REJECTED`, `MALFORMED`, `UNSUPPORTED_VERSION`, `TOO_LARGE`, `INVALID_ID`, `INVALID_FIELD` | tests (including `tests/regressions.test.js`), benchmark EI-01…14, CV-15, model check I8, mutants M12, M15, M17, M18, M20, M21 |
| G12 | **Erasure within the record.** After the participant erases a piece of evidence, its text is removed from the record's store. It no longer appears in views, exports or future disclosures, and it cannot be cited again. | `vault.js` `redactEvidence`, `exportRecord` | `CITATION_REDACTED_EVIDENCE`, `ALREADY_REDACTED` | tests, benchmark PR-12, UI-05, CV-11, EI-07, model check I7, mutant M13 |

## What these guarantees do not cover

Several of these are tested as "known-limitation" cases in the benchmark:

- **G1 checks that quotes exist, not that they support the claim.** A real quote attached to an
  unrelated or exaggerated statement is accepted (benchmark UI-13).
- **G7 compares wording, not meaning.** A paraphrase of a contested claim is accepted (CP-09).
- **G9 uses a short English word list.** Misspellings, paraphrase and other languages get past it
  (RH-07, RH-08).
- **Folding does not map look-alike letters between scripts.** A Cyrillic "е" in place of a Latin
  "e" gets past both G7 and G9 (RH-10).
- **Citations of evidence erased later cannot be re-checked on import.** The quoted text is gone,
  so nobody can verify it, including the importer. A forged record could therefore attach an
  invented citation to evidence and then erase that evidence. In the claim view, such claims
  appear with `support: "erased"`.
- **G11 cannot detect a consistent rewrite of the whole record** by someone holding the file,
  such as dropping the last events and recomputing the hashes. It catches this only when a head
  hash obtained earlier from a trusted copy is supplied (EI-09 and EI-10). There are no digital
  signatures.
- **G12 applies only inside this record.** It cannot remove data from copies a recipient already
  holds, from earlier exports, or from backups. Claim statements are part of the permanent log
  and are not erased with the evidence they cite. See [LIMITATIONS.md](LIMITATIONS.md).
