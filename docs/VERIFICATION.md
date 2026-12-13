# Verification

The brief asked for an investigation of formal verification "where practical". This document
records what was done, what it shows, and what it does not show.

## 1. Bounded exhaustive state exploration (`verification/model-check.js`)

**Method.** It starts from a small fixed world: one participant, two pieces of evidence (one
contradicting the other), one named recipient, two purposes and a fixed clock. From there it
applies **every** sequence of operations from a 22-operation alphabet, breadth-first, up to a
given depth. The alphabet covers:

- valid proposals, plus a proposal that mislabels a health topic;
- forged-quote and uncited proposals, and a re-assertion with cosmetic changes;
- an interpreter accepting its own claim, and a recipient contesting a claim;
- participant accept, contest and correct;
- two consent shapes, revocation, a health boundary, and evidence erasure;
- three disclosure requests, one of them from a recipient with no consent;
- the interpreter granting consent;
- a two-day clock jump past one consent's expiry.

States that are identical up to identifiers and hashes are de-duplicated.

After **every** transition, eight invariants are checked:

| Invariant | Statement |
|-----------|-----------|
| I0 | The event history before the transition is an unchanged prefix of the history after it |
| I1 | Operations that must always be refused are refused. A refused operation changes nothing except the refusal log |
| I2 | Every review, consent, boundary or evidence event is performed by the participant |
| I3 | No interpreter proposal matches a statement that is disputed at that moment |
| I4 | Every disclosure contains **exactly** the claims an independently written oracle allows. The oracle re-implements the consent rules without calling `computeDisclosure` or `applyEvent`. No disclosed item is unreviewed or superseded, no evidence is disclosed without consent, and no erased evidence is disclosed |
| I5 | Claim versions and reviews only grow; evidence records never disappear |
| I6 | Every citation of evidence that has not been erased matches its text |
| I7 | Erased evidence text is absent from the export |
| I8 | Export followed by import (with the expected head) reproduces the identical derived state |

**Results** (regenerate with `node scripts/model-check.mjs <depth> --write`). Depths 4 and 5 were
run again for rc.6 (depth 4 by the engine check under Node.js and JavaScriptCore, depth 5 by the
release evidence suite) with identical figures. The depth-6 row was recorded for rc.3 and was not
re-run for rc.6; the library and this script are unchanged since rc.3.

| Depth | Distinct states | Transitions checked | Refused transitions | Violations |
|------:|----------------:|--------------------:|--------------------:|-----------:|
| 4 | 2,614 | 10,296 | 5,089 | 0 |
| 5 | 13,302 | 57,508 | 27,751 | 0 |
| 6 | 63,363 | 292,644 | 139,675 | 0 |

**Seeded random walks** (`randomWalks`) apply the same invariants to longer sequences. The test
suite runs 40 walks of 60 steps each; seeds are fixed, so results are reproducible.

## 2. Mutation testing (`scripts/mutation-test.mjs`)

A check that never fails proves nothing. To show that the checks are not vacuous, 24 deliberate
bugs ("mutants") are injected one at a time into a temporary copy of the code, for example
"revocation ignored", "correction overwrites history" or "quotes not checked". For each mutant
the test suite, the benchmark and the model checker (depth 4) are run.

Result: **all 23 non-equivalent mutants are detected**. One mutant is *equivalent*: it removes
a check that is redundant with another check (defence in depth), so no observable behaviour
changes and it is expected to survive. Per-mutant results, including which of the three checks
caught each one, are in `evaluation/mutation-results.json`. Several mutants are caught only by
the unit tests, which is why all three layers are kept.

## 3. What this is not

- **Not a proof.** Bounded exploration covers a finite model. A bug that needs more than six
  steps, more objects, or an operation outside the alphabet would not be found. At depth 4, for
  example, the model checker alone misses the "boundaries ignored when sharing" mutant, which
  needs five steps; the tests and the benchmark catch it.
- **The oracle is independent of the implementation but not of the author.** A shared
  misunderstanding of the rules would appear in both.
- **The guarantees are only as strong as the trust assumptions** in [THREAT_MODEL.md](THREAT_MODEL.md).

## 4. Possible next steps toward formal verification

These were considered but not done in this release candidate:

1. **TLA+ or Alloy specification** of the consent and review state machine, model-checked with
   TLC or Alloy independently of the JavaScript code. The invariants above would translate
   directly. This would separate "is the design right" from "is the code right".
2. **Refinement link.** Generate traces from the TLA+ model and replay them against the library
   (or the reverse) to check that the code conforms to the specification.
3. **Mechanised proofs** (for example in Lean or Coq) of the disclosure function's core property:
   for every state, the output is a subset of the claims covered by an active consent. This
   property is small, pure and total, so it is a realistic target.
4. **Property-based fuzzing of import** with a grammar-aware generator, run for much longer.
