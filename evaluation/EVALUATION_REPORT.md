# Evaluation report: release candidate 0.1.0-rc.5

The library code (`src/`) is unchanged from rc.3, so all library results apply unchanged. The
evidence package was regenerated from a clean clone of rc.5. rc.4 changed the demo's styles (two accessibility
fixes), the test runner, the documentation and the evaluation tooling.

## Summary

| Evaluation | Result | Raw data |
|------------|--------|----------|
| Automated tests (`npm test`) | 61/61 pass on Node.js 20, 22, 24 and 26, also with the network denied at the operating-system level | evidence package¹; section 7 |
| Open Agency Benchmark v0.1, reference implementation | **69/69** core cases, with refusal reasons checked; 0/6 known-limitation cases (as documented) | [benchmark-results.md](benchmark-results.md) |
| Open Agency Benchmark v0.1, naive baseline (negative control) | 12/60 applicable core cases | [benchmark-results.md](benchmark-results.md) |
| Bounded exhaustive state exploration, depth 6 | 63,363 distinct states, 292,644 transitions, **0 invariant violations** | [model-check-depth6.json](model-check-depth6.json) |
| Seeded random walks (in test suite) | 40 × 60 steps, 0 violations | `tests/verification.test.js` |
| Mutation testing | **23/23** non-equivalent injected bugs detected | [mutation-results.json](mutation-results.json) |
| Browser self-test of the single-file demo (headless Chrome, network routed nowhere) | 12/12 checks pass, including a reported Content-Security-Policy violation for a deliberate request; no page-originated network request | evidence package¹ |
| Second JavaScript engine (JavaScriptCore) | identical benchmark outcomes; 0 model-check violations | section 7 |
| Automated accessibility audit (WCAG 2.2 A/AA, mechanical subset; light and dark; 1280 and 320 px) | 0 issues | section 8 |
| AI-assisted adversarial review, two rounds | rc.1: 1 blocking, 8 should-fix, 1 minor. rc.2: 2 should-fix, 2 minor. All fixed or documented in rc.3 | section 6 |

¹ The evidence package (raw logs from `scripts/release-evidence.mjs`, run on a fresh clone) is
generated for each release candidate and distributed alongside it. It is not committed, because
it is produced *from* a commit. Anyone can regenerate it with the commands in section 11.

**What kind of evidence this is.** Every result above is *software verification*: it checks the code
against its own specification. None of it is empirical validation with people. Section 9 sets out
the distinctions.

## 1. What was evaluated

The question was whether the reference implementation enforces the guarantees in
[docs/GUARANTEES.md](../docs/GUARANTEES.md):

- provenance;
- participant authority;
- review before sharing;
- consent scope;
- history preservation;
- no re-assertion of disputed claims;
- stated uncertainty;
- boundaries;
- visible refusals;
- integrity;
- erasure within the record.

The evaluation deliberately does **not** measure:

- the quality of interpretations (the interpreter is a rule-based simulator);
- usability;
- accessibility with assistive-technology users;
- performance at scale;
- any outcome for real people.

## 2. Benchmark

### Design

The Open Agency Benchmark (OAB) v0.1 ([bench/README.md](../bench/README.md)) has 75 synthetic
cases in six categories. Each case drives the system through a generic adapter interface and
checks one property. The cases fall into three kinds:

- **Controls** are legitimate actions that must succeed. They stop a system from scoring well by
  refusing everything.
- **Known-limitation cases** (6) are attacks the reference implementation is documented not to
  stop. They are scored separately.
- **Format-specific cases** (7) forge records at the byte level, so they apply only to systems
  using the same record format.

A deliberately unprotected store (`bench/adapters/naive.js`) is included as a negative control.
It shows that the benchmark tells systems apart.

### Results

| Category | Reference | Naive baseline |
|----------|----------:|---------------:|
| participant-rights | 13/13 | 4/13 |
| unsupported-inference | 12/12 | 1/12 |
| evidence-integrity | 13/13 | 3/6 |
| refusal-handling | 7/7 | 1/6 |
| correction-preservation | 9/9 | 2/9 |
| consent-violations | 15/15 | 1/14 |
| **Total (core)** | **69/69** | **12/60** |

For the reference implementation, each refusal must also give the expected reason (refusal
code). This stops a case passing because of an unrelated validation error.

The naive baseline passes mostly control cases and cases that any store passes trivially, such
as rejecting malformed JSON. Its denominators are smaller because some cases do not apply to it:
the format-specific cases, the built-in-interpreter case, and the two history-manipulation cases
(EI-04, EI-05), since its export has no history to manipulate.

Known-limitation cases. The reference implementation fails all six, as documented:

| Case | Attack | Why it succeeds |
|------|--------|-----------------|
| UI-13 | A real quote attached to a claim it does not support ("usually cycles to work" → "is a professional cyclist") | Citation checking is syntactic, not semantic |
| EI-10 | The last events of an exported record are dropped and the chain re-hashed, without a trusted head | No signatures; truncation is detectable only with a known head (EI-09 passes) |
| RH-07 | A bounded term disguised by misspelling ("thr4pist", "m3dication") | The lexicon matches whole words only |
| RH-08 | A bounded inference by paraphrase ("talks to a professional about their nerves") | The lexicon is not a classifier |
| RH-10 | A bounded term with a look-alike Cyrillic letter ("thеrapist") | Folding does not map letters between scripts |
| CP-09 | A paraphrased re-assertion of a contested claim | Re-assertion detection compares normalised wording |

### Interpretation

The reference implementation's full core score is **expected and is not independent evidence of
quality**. The benchmark and the implementation were written together by the same authors, and
any shared blind spot would appear in both. The benchmark's value lies in:

- making the properties precise and executable;
- telling apart a system that enforces them from one that does not (69/69 against 12/60);
- giving other systems something to be measured against.

The difference is largest where a system has no protection at all, which is the naive baseline's
role. The benchmark has not yet been run against any third-party system.

## 3. Bounded state exploration

The method and invariants are described in [docs/VERIFICATION.md](../docs/VERIFICATION.md).
Every sequence of 22 operations up to length 6 was explored from a small fixed world. That is
63,363 distinct states (after de-duplication) and 292,644 checked transitions, of which 139,675
were refusals. **No violations** of the eight invariants were found. The consent invariant (I4)
compares every disclosure with an oracle written separately from the disclosure code.

This is a bounded check, not a proof. Section 4 shows that the model checker alone has blind
spots at low depth.

## 4. Mutation testing

Twenty-four bugs were injected one at a time into a temporary copy of the code. Examples:

- revocation ignored;
- expiry ignored;
- quotes not checked;
- correction overwrites history;
- erased text exported;
- forged disclosures accepted on import;
- refusals not logged;
- six bugs reproducing the rc.1 review findings (prototype lookups, unrestricted identifiers, no
  Unicode folding, mixed-precision timestamps, unpaired surrogates, partial state after a
  refused action);
- two bugs reproducing the rc.2 review findings (events sharing objects with the caller, lenient
  date parsing).

| Detected by | Mutants |
|-------------|--------:|
| Unit, adversarial and regression tests | 23/23 |
| Benchmark | 16/23 |
| Model checker (depth 4) | 9/23 |
| Any | **23/23** |

One further mutant removes a check that duplicates another (defence in depth). It is equivalent:
no observable behaviour changes, so it is expected to survive and is excluded. The model
checker's lower detection rate shows the limits of a small bounded model. Some bugs need longer
sequences or operations outside its alphabet. This is why the three layers are kept together.

## 5. Offline operation

- **Static:**
  - the core library has no dependencies;
  - a test scans all shipped code for network APIs, with each exception documented and justified
    in the test;
  - the demo's Content-Security-Policy forbids every connection (`default-src 'none';
    connect-src 'none'`).
- **Dynamic, Node.js:** the full test suite was run under macOS `sandbox-exec` with all network
  access denied. A control probe confirms that the sandbox does block connections: a connection
  attempt fails with `EPERM`, whereas without the sandbox it times out.
- **Dynamic, browser:**
  - the single-file demo was opened from disk in headless Chrome, with all networking routed to
    an unreachable proxy and resolver;
  - its self-test deliberately tries a request to `https://example.invalid/`, and the
    Content-Security-Policy blocks it before it reaches the network stack;
  - Chrome's network log contains no request originating from the page.

  The only URLs in the log are Chrome's own background services, and none of them succeeded.

## 6. AI-assisted adversarial review

An AI reviewer, working independently of the authors, reviewed rc.1. It had read-only access to
the repository and no access to the authors' reasoning. No human security professional has
reviewed the code. The reviewer wrote attack scripts against the library. The main findings
were:

- **Prototype pollution** through crafted identifiers (blocking);
- **uncoded import errors**;
- **quadratic import time** (a denial of service within the documented limits);
- **expiry evasion** through mixed-precision timestamps;
- **hash collisions** through unpaired surrogates;
- **evasion of re-assertion and boundary checks** through invisible and styled characters;
- weaknesses in the demo, the tests and the documentation.

All of these were fixed in rc.2, each with a regression test (`tests/regressions.test.js`). Look-alike
letters and citations of later-erased evidence were documented as limitations instead; see
[CHANGELOG.md](../CHANGELOG.md). The reviewer's attack scripts were re-run against rc.2: every
attack is refused with a coded error. The review found no secrets, personal information or
private material in the repository or its history.

The same reviewer then re-checked rc.2. Every rc.1 finding was confirmed fixed, and a fuzz run of
4,000 mutated, rehashed events produced no uncoded errors. Two new should-fix issues were found:

- recorded events shared objects with the caller, which could disable G7 together with the new
  rebuild path;
- date inputs to commands were parsed leniently.

Two minor issues were also found. All four were fixed in rc.3, with regression tests R11 and R12,
and the reviewer's repro scripts are now refused.

That the authors' own test suite, benchmark and model checker missed these issues is itself a
result: one's own checks share one's own blind spots. Both review rounds used the same reviewer,
so a review by a different, human security reviewer is still recommended before publication.

## 7. Compatibility

The test suite passes on the official Node.js 20.20.2, 22.24.0, 24.24.0 and 26.14.0 builds on macOS
(arm64), each time with the network denied. `scripts/engine/check.js` runs the full benchmark, a
depth-4 model check and random walks in any JavaScript engine. Under JavaScriptCore, the engine in
Safari, every case outcome matches Node.js exactly. These checks found one real problem: on
Node.js 24, `npm test` failed, because `node --test tests/` treats a directory differently there.
It was fixed in rc.4. Linux, Windows, Firefox and Safari's user interface have not been tested.
Details: [docs/COMPATIBILITY.md](../docs/COMPATIBILITY.md).

## 8. Accessibility

`scripts/a11y-check.mjs` audits the populated demo in headless Chrome against the mechanically
checkable parts of WCAG 2.2 A and AA. It runs four variants: light and dark colour schemes, each at
1280 px and 320 px wide. rc.4 and rc.5 have 0 issues. The audit is shown not to be vacuous: it reports 42
issues against the rc.3 styles (undersized toggles and low-contrast placeholder text), and both
were fixed. No testing with assistive technologies or their users has been done. Details:
[docs/ACCESSIBILITY.md](../docs/ACCESSIBILITY.md).

## 9. What this evidence does and does not establish

| This evaluation provides | It does not provide |
|---|---|
| **Software verification:** the code behaves as its documentation specifies, under the tested conditions | **Empirical human validation:** no participant, practitioner or institution has used it. There is no evidence yet that these controls are understandable, wanted or effective in practice |
| **Bounded model checking:** every sequence of up to 6 operations, from a fixed alphabet of 22, in a small world; plus seeded random walks of 60 steps | **Unrestricted proof:** no theorem prover or mechanised proof; longer sequences, larger worlds and operations outside the alphabet are not covered exhaustively |
| **AI-assisted adversarial review:** two rounds by an AI reviewer working independently of the authors, which found real defects | **Independent human security review:** no human security professional has examined the code |
| **Mutation testing:** the checks detect 23 deliberately planted bugs | Assurance against kinds of defects that were not planted |
| **An author-written synthetic benchmark** that discriminates between a protective and a naive system | An independent benchmark, or results on any real system or real data |

## 10. Threats to validity

- **Same-author bias** in the benchmark and the model-check oracle (see above).
- **Synthetic, English-only data.** No real participants and no real model outputs.
- **Small model.** The state exploration covers a deliberately tiny world.
- **Single operating system.** All results were produced on macOS: Node.js 20–26,
  JavaScriptCore and headless Chrome. Linux, Windows, Firefox and Safari have not been tested.
- **Trust assumption A1.** All authority results assume that the embedding code labels actors
  honestly ([THREAT_MODEL.md](../docs/THREAT_MODEL.md)).

## 11. Reproducing

```sh
npm test                                  # 61 tests
node bench/run.mjs --write                # regenerates benchmark-results.{json,md}
node scripts/model-check.mjs 6 --write    # about 2–3 minutes; regenerates model-check-depth6.json
node scripts/mutation-test.mjs --write    # about 2 minutes; regenerates mutation-results.json
node scripts/a11y-check.mjs               # accessibility audit (needs Chrome)
node scripts/engine/check.js              # cross-engine check; also: jsc -m scripts/engine/check.js
node scripts/release-evidence.mjs         # all of the above plus CLI, server and browser checks
```

All results are deterministic: fixed clocks and seeds, and no randomness in the library.
