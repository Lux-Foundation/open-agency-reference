# Limitations

This project is a release candidate of a **reference implementation**. It is meant to make a set of
participant-protection ideas concrete, testable and reusable. It is not a finished product. The
limitations below are deliberate scope choices or known gaps, and the benchmark tests several of
them directly.

## What this project does not claim

- **No scientific validation.** The benchmark is synthetic and was written by the same authors as
  the reference implementation (see [EVALUATION_REPORT.md](../evaluation/EVALUATION_REPORT.md)). No
  user study, field deployment or independent replication has been done.
- **No regulatory compliance.** Nothing here has been assessed against GDPR, HIPAA, the EU AI Act or
  any other legal framework. Words like "consent" and "erasure" are used in their plain technical
  sense, not their legal sense.
- **Not production-ready.** No security audit by a human professional, no authentication, no
  encryption at rest, no signatures, no performance engineering, no testing with
  assistive-technology users, and testing on macOS only ([COMPATIBILITY.md](COMPATIBILITY.md)).
- **No absolute security.** See [THREAT_MODEL.md](THREAT_MODEL.md) for the assumptions and the
  residual risks.
- **No AI model.** The included interpreter is a rule-based simulator. Nothing in this repository
  evaluates or vouches for the behaviour of any real AI model.

## Erasure and revocation cannot reach data that has already left

- **Revoking consent stops future disclosures only.** A recipient that already received data keeps
  it. The library reports the earlier disclosures made under a consent when it is revoked, and the
  demo shows a warning, but it cannot recall, delete or track copies.
- **Erasing evidence removes its text from this record only.** It cannot remove the text from:
  - copies already disclosed to recipients (if evidence quotes were included);
  - earlier exported files, backups, synced copies or browser storage snapshots;
  - any system the evidence came from originally.
- **Claim statements are permanent within a record.** Erasing evidence removes the evidence text,
  but the claims that quoted it, including their wording, remain in the hash-chained history. This
  keeps the record auditable. The trade-off is that a claim statement can itself reveal what the
  evidence said. The current workaround is to start a new record. A future design could store
  statements outside the chain, the way evidence text is stored.
- **Erasure is not secure deletion.** JavaScript cannot guarantee that memory or storage pages
  holding the text are overwritten.

## Technical limitations

- **Roles are not authenticated** (threat-model assumption A1). The library enforces *what each
  role may do*, not *who is calling*.
- **Truncation and consistent rewriting of an exported file** are detectable only with a trusted
  head hash (benchmark EI-10). Signing records is future work.
- **Citation checking is syntactic.** It shows that a quote exists, not that it supports the claim
  (UI-13).
- **Re-assertion detection is textual** (CP-09). **The sensitive-topic lexicon is small, English-only
  and easy to evade** (RH-07, RH-08). Text is folded first, so invisible characters and styled
  letters do not evade either check. Look-alike letters from other scripts do (RH-10).
- **Citations of evidence that is later erased cannot be re-verified** when a record is imported,
  because the text no longer exists. See [GUARANTEES.md](GUARANTEES.md). The lexicon also produces false positives; for example,
  "clinic" in a scheduling sentence counts as a health term.
- **One active consent per recipient and purpose.** Recipients and purposes are matched as exact
  strings. There is no notion of a purpose hierarchy or of verifying recipient identity.
- **Consent expiry uses the local clock.**
- **The simulated interpreter handles only a few English sentence patterns.** Its grammar
  ("Usually walk there…") is deliberately simple. Its confidence levels (1 sentence = low,
  2 = medium, 3 or more = high, any contradiction = low) are a demonstration rule, not a
  calibrated estimate.
- **Scale.** Everything is held in memory. Imports are limited to 20,000 events and 20 MB. On the
  test machine (Apple silicon, Node.js 26), building and importing a 20,000-event record takes
  about 1 second each. A refused action triggers a rebuild of the state from the log, which costs
  time proportional to the record's size. The design suits personal records, not large datasets.
- **Browser storage.** The demo keeps its record unencrypted in `localStorage` and is meant for
  synthetic data only.
- **Tested environment.** Tests have been run on Node.js 26 (macOS) and the demo on headless
  Chrome (macOS). The code uses only standard features available since Node.js 20 and current
  browsers, but other versions, other operating systems, Firefox and Safari have not been tested
  in this release candidate.

## Verification limitations

The bounded state exploration covers every sequence of 22 operations up to depth 6 in a small
fixed world (two pieces of evidence, a few claims, one recipient, two purposes). It says nothing
about longer sequences, larger worlds, or operations outside its alphabet. The random walks
extend coverage to longer sequences but sample only a tiny fraction of them. No machine-checked
proof has been done. See [VERIFICATION.md](VERIFICATION.md).
