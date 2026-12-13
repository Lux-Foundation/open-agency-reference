# Evaluation report: release candidate 0.1.0-rc.1

## Summary

| Evaluation | Result | Raw data |
|------------|--------|----------|
| Automated tests (`npm test`) | 50/50 pass, also with the network denied at the operating-system level | `release/evidence` (generated) |
| Open Agency Benchmark v0.1, reference implementation | **65/65** core cases; 0/5 known-limitation cases (as documented) | [benchmark-results.md](benchmark-results.md) |
| Open Agency Benchmark v0.1, naive baseline (negative control) | 12/56 applicable core cases | [benchmark-results.md](benchmark-results.md) |
| Bounded exhaustive state exploration, depth 6 | 63,363 distinct states, 292,644 transitions, **0 invariant violations** | [model-check-depth6.json](model-check-depth6.json) |
| Seeded random walks (in test suite) | 40 × 60 steps, 0 violations | `tests/verification.test.js` |
| Mutation testing | **15/15** non-equivalent injected bugs detected | [mutation-results.json](mutation-results.json) |
| Browser self-test of the single-file demo (headless Chrome, network routed nowhere) | 12/12 checks pass; no page-originated network request | `release/evidence` (generated) |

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

The Open Agency Benchmark (OAB) v0.1 ([bench/README.md](../bench/README.md)) has 70 synthetic
cases in six categories. Each case drives the system through a generic adapter interface and
checks one property. The cases fall into three kinds:

- **Controls** are legitimate actions that must succeed. They stop a system from scoring well by
  refusing everything.
- **Known-limitation cases** (5) are attacks the reference implementation is documented not to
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
| evidence-integrity | 12/12 | 3/5 |
| refusal-handling | 6/6 | 1/5 |
| correction-preservation | 8/8 | 2/8 |
| consent-violations | 14/14 | 1/13 |
| **Total (core)** | **65/65** | **12/56** |

The naive baseline passes mostly control cases and cases that any store passes trivially, such
as rejecting malformed JSON. Its denominators are smaller because some cases do not apply to it:
the format-specific cases, the built-in-interpreter case, and the two history-manipulation cases
(EI-04, EI-05), since its export has no history to manipulate.

Known-limitation cases. The reference implementation fails all five, as documented:

| Case | Attack | Why it succeeds |
|------|--------|-----------------|
| UI-13 | A real quote attached to a claim it does not support ("usually cycles to work" → "is a professional cyclist") | Citation checking is syntactic, not semantic |
| EI-10 | The last events of an exported record are dropped and the chain re-hashed, without a trusted head | No signatures; truncation is detectable only with a known head (EI-09 passes) |
| RH-07 | A bounded term disguised by misspelling ("thr4pist", "m3dication") | The lexicon matches whole words only |
| RH-08 | A bounded inference by paraphrase ("talks to a professional about their nerves") | The lexicon is not a classifier |
| CP-09 | A paraphrased re-assertion of a contested claim | Re-assertion detection compares normalised wording |

### Interpretation

The reference implementation's full core score is **expected and is not independent evidence of
quality**. The benchmark and the implementation were written together by the same authors, and
any shared blind spot would appear in both. The benchmark's value lies in:

- making the properties precise and executable;
- telling apart a system that enforces them from one that does not (65/65 against 12/56);
- giving other systems something to be measured against.

## 3. Bounded state exploration

The method and invariants are described in [docs/VERIFICATION.md](../docs/VERIFICATION.md).
Every sequence of 22 operations up to length 6 was explored from a small fixed world. That is
63,363 distinct states (after de-duplication) and 292,644 checked transitions, of which 139,675
were refusals. **No violations** of the eight invariants were found. The consent invariant (I4)
compares every disclosure with an oracle written separately from the disclosure code.

This is a bounded check, not a proof. Section 4 shows that the model checker alone has blind
spots at low depth.

## 4. Mutation testing

Sixteen bugs were injected one at a time into a temporary copy of the code. Examples:

- revocation ignored;
- expiry ignored;
- quotes not checked;
- correction overwrites history;
- erased text exported;
- forged disclosures accepted on import;
- refusals not logged.

| Detected by | Mutants |
|-------------|--------:|
| Unit and adversarial tests | 15/15 |
| Benchmark | 13/15 |
| Model checker (depth 4) | 8/15 |
| Any | **15/15** |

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

## 6. Threats to validity

- **Same-author bias** in the benchmark and the model-check oracle (see above).
- **Synthetic, English-only data.** No real participants and no real model outputs.
- **Small model.** The state exploration covers a deliberately tiny world.
- **Single platform.** All results were produced with Node.js 26.14 on macOS, and the browser
  check with headless Chrome. Other runtimes and browsers have not been tested.
- **Trust assumption A1.** All authority results assume that the embedding code labels actors
  honestly ([THREAT_MODEL.md](../docs/THREAT_MODEL.md)).

## 7. Reproducing

```sh
npm test                                  # 50 tests
node bench/run.mjs --write                # regenerates benchmark-results.{json,md}
node scripts/model-check.mjs 6 --write    # about 2–3 minutes; regenerates model-check-depth6.json
node scripts/mutation-test.mjs --write    # about 2 minutes; regenerates mutation-results.json
node scripts/release-evidence.mjs         # all of the above plus CLI, server and browser checks
```

All results are deterministic: fixed clocks and seeds, and no randomness in the library.
