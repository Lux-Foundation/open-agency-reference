# Changelog

## Unreleased (documentation only; after the v0.1.0-rc.6 tag)

- **Evidence reporting reconciled with the rc.6 logs.** The README, evaluation report,
  compatibility and verification documents now separate three kinds of result:
  - checks run for rc.6: the 19-check release evidence suite on Node.js 26.14.0, including the
    depth-5 model check and the JavaScriptCore engine check, and the test suite on Node.js 20,
    22 and 24;
  - results carried forward from earlier releases: the depth-6 model check from rc.3, and the
    depth-4 model-check column for Node.js 20, 22 and 24;
  - checks never run.
- The README's "Everything above" row is replaced by an accurate description of the evidence
  suite, which runs the model check at depth 5, not depth 6.
- No code, tag or release asset changed.

## 0.1.0-rc.6

Presentation and accuracy release. The library code (`src/`) is unchanged since rc.3.

- **Positioning.** The project is now presented as *participant-controlled evidence and
  interpretation records*. Its protections apply whether interpretations are written by people,
  produced by rules or suggested by models. The documentation now states plainly that:
  - the release needs no AI model;
  - the model adapter is an optional, unimplemented design note;
  - the interpreter is a deliberately simple demonstration;
  - the repository does not implement or validate Lux Foundation's internal methodology.
- **README, restructured:**
  - a direct download link to the single-file demo, for the specific pre-release;
  - a one-minute summary table;
  - the problem and what this implementation demonstrates, scoped;
  - why it matters beyond AI;
  - what is and is not implemented;
  - the design decisions, each with its limitation;
  - what the participant controls;
  - the walkthrough;
  - evidence with commands;
  - limitations and reuse.
- **Demo:**
  - a plain-language introduction;
  - a guided seven-step walkthrough built on the existing synthetic example;
  - clearer section titles and explanations, including that a quote check does not prove a
    statement and that accepting is not validation;
  - the correction reason is labelled as travelling with a shared claim.
- **Corrections:**
  - the README reproduction command for the state exploration now matches the reported depth (6);
  - benchmark results now separate the 44 required refusals from the 25 positive controls;
  - the naive baseline is described as a negative control, and its 9 non-applicable cases are
    explained;
  - the evaluation report no longer says that the evidence logs are distributed with releases.
    They are not published.
- **Documentation:** the threat model, architecture, interpreter-adapter note and benchmark README
  are aligned with the positioning above. `package.json` has a new description.

## 0.1.0-rc.5

First public release candidate, as an experimental research reference implementation. The library
code (`src/`) is unchanged since rc.3.

- **Licensing:**
  - MIT License, copyright Lux Foundation, Inc., covering the material developed for this project
    (scope in `NOTICE.md`);
  - `LICENSE-PENDING.md` removed.
- **Community:**
  - Contributor Covenant 2.1 code of conduct;
  - contributions accepted under the MIT License;
  - vulnerabilities to be reported through GitHub private vulnerability reporting (`SECURITY.md`).
- **README:**
  - a summary at the top, a public-interest motivation section, a link to Lux Foundation;
  - a section on licence, attribution and conduct, which states that the engineering and the
    reviews were AI-assisted.
- **Metadata:** `package.json` now has repository, homepage, author and licence fields. It keeps
  `"private": true`, so nothing is published to npm.
- **Demo:** the footer text has been updated.

## 0.1.0-rc.4 (not published)

No changes to the library (`src/`).

- **Documentation:**
  - The README has been rewritten. It covers the structural problem the project addresses, the
    architectural principles it demonstrates, its relationship to Lux Foundation's mission,
    reproducible results with an explicit statement of what they do and do not show, a
    walkthrough of the offline demo, limitations, and opportunities for independent adoption.
  - New: `docs/COMPATIBILITY.md` and `docs/ACCESSIBILITY.md`.
  - The evaluation report has new sections on compatibility, accessibility, and what the evidence
    establishes.
- **Compatibility fix:** `npm test` failed on Node.js 24 (`node --test tests/`). It now runs
  `scripts/run-tests.mjs`, and has been tested on Node.js 20, 22, 24 and 26.
- **Accessibility fixes in the demo:**
  - the "show in context" toggles now meet the 24 px minimum target size;
  - placeholder text now has a contrast of at least 4.5:1.
- **New tools:**
  - `scripts/a11y-check.mjs`: automated WCAG 2.2 A/AA subset in headless Chrome; light and dark;
    1280 and 320 px;
  - `scripts/engine/check.js`: cross-engine check, also runs under JavaScriptCore.

  Both have been added to the release-evidence script.

## 0.1.0-rc.3 (not published)

Fixes for findings of a second AI-assisted adversarial review (of rc.2).

- **Integrity: shared objects.** Events stored references to the caller's arrays and objects, so
  changing them later altered the log. Combined with rc.2's rebuild-on-refusal path, this could
  switch off G7. Bodies are now deep-copied before hashing, and recorded events are frozen. If a
  state rebuild ever fails, the vault locks itself (`VAULT_LOCKED`) instead of continuing on
  partial state.
- **Consent expiry: lenient date input.** Command inputs such as `"2027-01-01 junk"` (read as June)
  or zone-less times (machine-timezone dependent) were guessed at. Only Date objects, numbers and
  ISO-8601 strings with an explicit zone and in-range fields are accepted now.
- **Benchmark:** PR-01, PR-10 and EI-06 now also check their refusal reasons.
- **Demo:** DOM ids derived from record ids now use an injective encoding.
- New regression tests R11 and R12, and new planted bugs M23 and M24 in the mutation test.

## 0.1.0-rc.2 (not published)

Fixes for findings of an AI-assisted adversarial pre-release review of rc.1 (an AI reviewer working independently of the authors; not a human security review). Each fix has a regression test
in `tests/regressions.test.js`, and most also have a benchmark case and a planted bug in the
mutation test.

- **Security: prototype pollution.** Identifiers such as `__proto__` could reach `Object.prototype`
  through the public API and through imported records. Identifiers now must match a strict
  pattern, and all state lookups use own properties only.
- **Robustness: uncoded import errors.** Malformed but correctly hashed events could raise raw
  `TypeError`s. Every import failure now has a code. Unknown top-level fields are rejected.
- **Denial of service: quadratic import.** The state was copied for every event, and every
  proposal rescanned all disputed claims. Replay now runs in place, and disputed statements are
  indexed. A 20,000-event record imports in about 1 s; import limits were lowered to 20,000
  events and 20 MB.
- **Consent expiry: timestamp comparison.** Timestamps of mixed precision compared incorrectly as
  strings, which allowed disclosure shortly after expiry. Impossible dates (30 February) were
  accepted. Timestamps are now canonical (`YYYY-MM-DDTHH:MM:SS.sssZ`) and validated as real
  calendar dates.
- **Integrity: unpaired surrogates.** Text containing them made different strings hash the same,
  which allowed silent overwriting of evidence and false quote matches. Such text is now refused
  everywhere.
- **Re-assertion and boundary evasion.** Invisible characters (zero-width space, soft hyphen) and
  styled letters (mathematical bold, full-width) bypassed G7 and G9. Text is now folded (NFKC,
  invisible characters removed, lower-cased) before comparison. Look-alike letters from other
  scripts remain a documented limitation (benchmark RH-10).
- **Demo:**
  - keyboard focus is restored after every action;
  - the Import button has a visible focus ring;
  - DOM ids derived from record ids are sanitised;
  - inactive consents have a neutral style;
  - the self-test's network check now requires an actual Content-Security-Policy violation report;
  - the footer licence text has been corrected.
- **CLI:** control and bidirectional-override characters in imported text are neutralised
  before printing.
- **Benchmark:**
  - each refusal case records its expected reason, and adapters using this project's codes are
    scored strictly on it;
  - new core cases CP-10, RH-09, EI-14 and CV-15, and a new known-limitation case RH-10.
- **Docs:** guarantees, threat model (new T13, T14), limitations, architecture, record format and
  evaluation report updated. The documentation now states that citations of evidence erased
  later in a record cannot be re-checked on import.

## 0.1.0-rc.1 (not published, superseded)

First release candidate.
