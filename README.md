# Open Agency: Participant-Controlled Evidence and Interpretation Records

When a system makes an interpretation about a person, that person needs a practical way to:

- see the evidence behind it;
- challenge the interpretation;
- keep their corrections;
- decide what may be shared, with whom, and for what purpose.

These needs are the same whether the interpretation is written by a member of staff, produced by
a fixed rule or suggested by an AI model.

**Open Agency is a working reference implementation of these protections, expressed as explicit,
testable software rules.** It is a small JavaScript library with no dependencies, plus an offline
browser demo. It is an experimental research reference implementation from
[Lux Foundation](https://luxfoundation.org/).

Release candidate 0.1.0-rc.6 · [MIT License](LICENSE) · no dependencies · works offline · synthetic data only · not production software

### ▶ Try it now, with no installation

**[Download the demo (`open-agency-demo.html`, one file)](https://github.com/Lux-Foundation/open-agency-reference/releases/download/v0.1.0-rc.6/open-agency-demo.html)**,
then open it in a web browser:
- it needs no Node.js, no server and no account;
- it makes no network connections (its security policy blocks them);
- every person and every sentence in it is synthetic.

Checksum and release notes: [release v0.1.0-rc.6](https://github.com/Lux-Foundation/open-agency-reference/releases/tag/v0.1.0-rc.6).
[Seven-step walkthrough below](#try-the-demo).

---

## In one minute

| Question | Answer |
|---|---|
| **What problem does this address?** | Interpretations about people are often stored apart from their evidence, are hard to dispute, lose the person's corrections, and travel to other parties under broad access. [More](#the-problem) |
| **What is actually implemented?** | A rule engine for evidence, interpretations, participant reviews, inference boundaries, consent, disclosure and portable, verifiable records. A deliberately simple rule-based interpreter supplies example interpretations to exercise those rules. [More](#what-is-implemented-and-what-is-not) |
| **What can I run right now?** | The single-file demo (above), or the library, tests, benchmark and verification scripts from source. [More](#try-the-demo) |
| **What does the participant control?** | Which interpretations stand, what context and corrections stay attached to them, which topics may not be inferred at all, who receives what and for how long, and where their record goes. [More](#what-the-participant-controls) |
| **Why does it matter beyond AI?** | The same failures happen with human-written notes and rule-based decisions. The core does not care who or what proposed an interpretation. [More](#why-this-matters-beyond-ai) |
| **What evidence supports the implementation?** | 61 automated tests, a 69-case synthetic benchmark with a negative control, bounded exhaustive state exploration, mutation testing and an automated accessibility audit, all reproducible. [More](#evidence) |
| **What are its limits?** | The checks are textual, not semantic. Roles are not authenticated. Data already shared cannot be recalled. It has not been evaluated with people. It is not production software. [More](#limitations) |
| **How can someone reuse it?** | Run the benchmark against your own system, adopt the record format, or embed the rules. [More](#reuse) |

---

## The problem

Interpretations about people are recorded every day: a tutor's note that a learner "prefers to
work alone", an eligibility rule that flags someone as "irregular attender", a caseworker's summary,
or a suggestion from an AI model. Systems that hold such interpretations frequently have some
of these properties:

- **The interpretation is stored without its evidence.** Later readers cannot see what it was
  based on, or whether it was a reasonable reading.
- **The person cannot answer back,** or their objection is kept somewhere the next reader never
  sees.
- **Corrections do not stick.** The same interpretation is re-entered or re-generated later.
- **Uncertainty and contradiction are dropped.** A guess from one remark looks the same as a
  well-supported conclusion.
- **Sharing follows broad, standing access** rather than a decision about one recipient, one
  purpose and one period.
- **The record cannot leave.** Moving to another provider means losing the history of what was
  disputed and corrected, and there is no way to check that nothing was altered on the way.

For the person, this means losing control over how they are described. For institutions, it
means decisions resting on records that nobody can audit, and dependence on whichever system
holds the data.

### What this implementation demonstrates

This repository does not settle how people should be interpreted. Questions of human
interpretation, agency and development are not settled, and software cannot settle them. What
it shows is narrower and concrete: **the handling rules around an interpretation can be made
explicit, enforced in one place, and checked**. Evidence, the interpretation and the person's
response remain separate and linked. Corrections and objections persist. Sharing is computed
from specific consent. And the whole record can move between systems with its history and its
integrity checks.

## Why this matters beyond AI

AI makes these questions more urgent, because interpretations can be produced in volume and
presented with unwarranted confidence. The underlying need is older and broader. **The core of
Open Agency does not depend on who or what proposed an interpretation.** A proposal from a person,
a rule or a model passes through exactly the same checks, and is labelled with its origin. The
same structure could apply in settings such as education, research participation and
community-serving programmes, anywhere a record about a person shapes what happens to them. These
are possible application contexts. **No deployments, partnerships, studies or integrations exist.**

---

## What is implemented, and what is not

| Component | Status |
|---|---|
| **Core rules** (`src/`): evidence, interpretations, participant review, inference boundaries, consent, disclosure, erasure, export and import | Implemented and tested |
| **Demonstration interpreter** (`src/interpreter.js`): turns a few first-person sentence patterns ("I prefer…", "I usually…", "I can't attend…", "I want to…") into proposed statements that quote their source | Implemented. Deliberately simple, because the demonstration is about *handling* interpretations, not producing them. It is not an AI model and not a research method; every proposal is labelled `simulated` |
| **Browser demo** (`demo/`): single-file offline build, keyboard operable, light and dark themes | Implemented |
| **AI model** | **Not used and not required.** The release runs entirely without one |
| **Model adapter** | **Not implemented.** An optional design possibility, described in [docs/MODEL_ADAPTERS.md](docs/MODEL_ADAPTERS.md); not the purpose of the project |
| **Lux Foundation's own research methodology** | **Not implemented, disclosed or validated here.** This is a separate, general-purpose public reference |

**On "deterministic".** The core is deterministic: given the same record and the same action,
including its timestamp, it always reaches the same decision and the same state. That makes its
behaviour reproducible and checkable. It does **not** make any interpretation true or valid. The
rules check that a quotation exists exactly in the evidence, and they keep the participant in
control of what happens next. They do not judge whether the evidence supports the conclusion.

### The design decisions, as implemented

Each decision below is enforced by the same policy gate for live actions and for imported records.
The limitation in the last column is part of the claim.

| Decision | What it gives the participant | Limitation |
|---|---|---|
| **Interpretations stay connected to cited evidence.** Every proposal must quote exact passages, stored as positions plus a hash of the quoted text. Contradicting passages are attached, and confidence must be stated ([G1, G2, G8](docs/GUARANTEES.md)) | They can see what each statement rests on, and what speaks against it | The check proves the quotation *exists*, not that it *supports* the statement |
| **Evidence, interpretation and response are kept distinct.** Original evidence, each version of a statement, and each review are separate records, each with its own author ([G3, G6](docs/GUARANTEES.md)) | Their own words are never overwritten by someone else's reading of them | — |
| **Reviews, corrections and disagreement are preserved.** Only the participant can accept, contest or correct. Every version and reason is kept, and contested or superseded statements cannot be proposed again ([G3, G6, G7](docs/GUARANTEES.md)) | Corrections stick, and their reasons travel with the record | Re-proposal is detected by *normalised textual matching*; a paraphrase is not caught. Accepting a claim records the participant's agreement; it is not a scientific or clinical validation |
| **Inference boundaries.** The participant can rule out topics (for example health). Proposals on those topics are refused, and already-accepted claims on them are withheld from sharing ([G9](docs/GUARANTEES.md)) | Some things are not inferred at all, rather than inferred and hidden | Topic detection is a short English word list; misspellings, paraphrase and look-alike letters get past it |
| **Disclosure is computed from specific consent.** Nothing is shared by default. A consent names one recipient, one purpose, which reviewed claims, whether quotes are included, and an expiry date. It can be revoked ([G4, G5](docs/GUARANTEES.md)) | Every disclosure is a decision they made, with a receipt | Revocation stops *future* sharing only; a recipient keeps what it already received |
| **The same rules apply to live actions and imported records.** Import replays every event through the policy gate; refused attempts are recorded ([G10, G11](docs/GUARANTEES.md)) | A record cannot arrive carrying actions the rules would have refused | Roles are labels supplied by the embedding application, not authenticated identities |
| **Records move between systems with their history and integrity checks.** One JSON file with a SHA-256 hash chain; evidence text is stored separately so it can be erased ([G11, G12](docs/GUARANTEES.md)) | They can take the whole record, including disputes and corrections, to another provider, and any edit to it is detected | Rewriting the *entire* history is detected only against a trusted reference (a head hash noted earlier); signatures are future work |
| **Offline, no external dependency.** No network access, no model provider, no third-party code (enforced in the demo by its Content-Security-Policy; checked by `tests/offline-static.test.js` and the evidence script) | Nothing about them is sent anywhere by the software itself | — |

## What the participant controls

In plain terms, the person a record describes can:

1. **Read** every piece of evidence held about them, and see exactly which words each
   interpretation quotes, in context.
2. **Accept, contest or correct** each interpretation, in their own words, with their reasons
   kept.
3. **Rule out topics** that must not be inferred at all.
4. **Decide what is shared:** with one recipient, for one purpose, for a limited time. They can
   preview it exactly before anything is sent.
5. **Revoke** a consent, and be told what was already shared and cannot be recalled.
6. **Erase** the text of their evidence from the record and from future exports.
7. **Take the record elsewhere** and have it verified there, without trusting or contacting the
   system that created it.

---

## Try the demo

### Option 1: the prebuilt file (no installation)

1. [Download `open-agency-demo.html`](https://github.com/Lux-Foundation/open-agency-reference/releases/download/v0.1.0-rc.6/open-agency-demo.html).
   Optionally, check it against `SHA256SUMS.txt` on the [release page](https://github.com/Lux-Foundation/open-agency-reference/releases/tag/v0.1.0-rc.6).
2. Open it in a current web browser. It has been tested in Chrome; other browsers are expected to
   work but have not been tested ([compatibility](docs/COMPATIBILITY.md)). Everything happens inside
   that page. The record is kept in your browser's local storage, and **Reset demo** restores the
   example.
3. Follow the walkthrough at the top of the page. It is summarised here.

**The example.** "P-0001" is a synthetic participant in community-centre sessions, with four
short notes. Two notes say they prefer morning sessions; a message says they don't like morning
sessions when it rains, because the bus is unreliable; a journal entry mentions a medication
change.

1. **Inspect the evidence:** the four notes, each labelled synthetic.
2. **Run the demonstration interpreter.** It proposes eight statements, each quoting its source.
   "Prefers morning sessions" cites two notes, attaches the contradicting rainy-day message, and
   is marked *low* confidence. The medication sentence is not interpreted at all, because health
   is one of the default boundaries.
3. **Correct the interpretation with context.** For example, change it to "Prefers morning
   sessions, except when it rains", giving the reason "The bus is unreliable in the rain". The
   original wording stays in the claim's history and in the event log. Contest another claim
   with a reason. Run the interpreter again: nothing you contested or corrected is proposed
   again.
4. **Share for one purpose.** Grant *Community Centre Scheduling* a consent for *Session
   scheduling*, covering accepted and corrected claims. Preview it, then play the recipient. The
   recipient receives your corrected statement together with your reason, not the interpreter's
   original. It receives nothing you have not reviewed. The research-study recipient is refused
   because it has no consent, and the refusal is logged.
5. **Revoke.** Further requests are refused. The page tells you what was already shared and
   cannot be recalled.
6. **Export and re-import.** Download the record and import it again: every event is
   re-validated. Change one character of a statement or of the evidence in the file, and the
   import is rejected with the reason.
7. **Read the history.** Every action, including refused attempts, is recorded in order and
   hash-linked.

**Why the correction matters.** When this record reaches a scheduling system, that system sees
"except when it rains", with the participant's reason attached, instead of an unqualified
"prefers mornings". Context that the person added travels with the record.

The page also runs a built-in end-to-end check if you open it with `#selftest` at the end of the
address.

### Option 2: from source

Requirements: [Node.js](https://nodejs.org/) 20 or later. There is nothing to install.

```sh
git clone https://github.com/Lux-Foundation/open-agency-reference.git
cd open-agency-reference
npm run demo                          # serves the demo at http://127.0.0.1:8737/demo/ (this computer only)
node scripts/build-standalone.mjs     # or build the single file yourself: dist/open-agency-demo.html
```

---

## Evidence

Every result below can be reproduced from source with the commands shown. Unless marked
otherwise, each was produced for rc.6 by the release evidence suite (last row), run on a clean
clone of the `v0.1.0-rc.6` tag with Node.js 26.14.0 on macOS. One result is carried forward from
an earlier release candidate. This is valid because the library code (`src/`) and the
model-checking script are byte-for-byte unchanged since rc.3; the result is labelled where it
appears.

| Check | Command | Result |
|---|---|---|
| Automated tests (unit, adversarial, regression, interpreter, verification, offline) | `npm test` | 61/61 pass |
| [Open Agency Benchmark v0.1](bench/README.md), reference implementation | `npm run bench` | 69/69 core cases pass. **44** cases require an action to be refused, each for its expected reason. **25** require a permitted action to succeed, or require history, corrections or scope to be preserved. 6 further cases describe documented limitations, and fail as stated |
| Same benchmark, naive baseline | `npm run bench` | 12/60 applicable core cases. The 9 others do not apply, because the baseline uses its own export format, keeps no history and has no interpreter. This is a deliberately unprotected **negative control**, used to show that the cases discriminate. It is not a comparison with any real system |
| Bounded exhaustive state exploration, depth 5 (run for rc.6) | `node scripts/model-check.mjs 5` (about 20 seconds) | Every sequence of up to 5 operations, drawn from 22, in a small world: 13,302 states, 57,508 transitions, 0 invariant violations. The test suite also runs seeded random walks (40 × 60 steps) |
| Bounded exhaustive state exploration, depth 6 (**carried forward from rc.3; not re-run for rc.6**) | `node scripts/model-check.mjs 6` (about 2 minutes) | 63,363 states, 292,644 transitions, 0 invariant violations ([recorded result](evaluation/model-check-depth6.json)). It applies to rc.6 because the core and the script are unchanged since rc.3 |
| Mutation testing (planted bugs) | `node scripts/mutation-test.mjs` | 23/23 non-equivalent mutants detected |
| Demo self-test in a browser | open the demo with `#selftest` | 12/12 checks, including a blocked network request |
| Automated accessibility audit (mechanical subset of WCAG 2.2 A/AA; light and dark; 1280 and 320 px wide) | `node scripts/a11y-check.mjs` (needs Chrome) | 0 issues |
| Cross-engine check | `node scripts/engine/check.js`, and the same file under JavaScriptCore (the engine in Safari) | Run for rc.6 under both engines: benchmark 69/69 and 12/60 with identical case outcomes, a depth-4 model check and random walks, all with 0 violations |
| Release evidence suite (19 checks, with logs) | `node scripts/release-evidence.mjs <dir>` (macOS; needs Chrome) | Runs, in order:<ul><li>the tests, then the tests again with the network denied, with a control probe showing that the denial works;</li><li>the benchmark, and a check that it reproduces the committed results exactly;</li><li>the **depth-5** model check;</li><li>mutation testing;</li><li>two standalone builds, checked to be identical;</li><li>three command-line checks, including tamper rejection;</li><li>the demo server's security headers;</li><li>the browser self-test, with a network log;</li><li>the accessibility audit;</li><li>the engine check under Node.js and JavaScriptCore.</li></ul>It does not run the depth-6 exploration. For rc.6: 19/19 pass |

For rc.6, the test suite was also run with the network denied on Node.js 20.20.2, 22.24.0 and
24.24.0: 61/61 each, with identical benchmark outcomes. What was run, and for which release, is
listed in [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md). The full method and results are in
[evaluation/EVALUATION_REPORT.md](evaluation/EVALUATION_REPORT.md).

### What this evidence does and does not show

- **Software verification, not human validation.** The checks show that the code behaves as
  documented under the conditions tested. They do not show that people find these controls
  understandable or useful. No study with people has been done.
- **Bounded exploration, not proof.** The exhaustive search stops at six operations in a small
  world. Nothing has been mechanically proved for all executions.
- **A synthetic benchmark written by the same authors** as the implementation. A full score shows
  consistency with the documented intent, not independent quality.
- **AI-assisted review, not human security review.** Two adversarial review rounds by an AI
  reviewer found and fixed real defects ([CHANGELOG.md](CHANGELOG.md)). No independent human
  security review has been done.

## Limitations

The full list is in [docs/LIMITATIONS.md](docs/LIMITATIONS.md). The most important points:

- **Data that has already left cannot be recalled.** Revoking consent and erasing evidence act on
  this record and on future sharing only.
- **Roles are not authenticated.** The library enforces what each role may do, not who is acting.
  A real deployment needs authentication and process separation.
- **The checks are textual.**
  - A real quotation can be attached to a statement it does not support.
  - Paraphrased re-assertion and paraphrased or misspelled sensitive topics get past the checks.
  - The topic word list is small and English-only.
- **Detecting a wholesale history rewrite needs a trusted reference,** such as a head hash recorded
  earlier. Signatures are future work.
- **Claim statements stay in the history** even after their evidence is erased, so a statement
  can itself reveal what the evidence said.
- **The demo stores its record unencrypted** in browser storage.
- **Testing covered macOS only.** The automated accessibility audit is not a substitute for testing
  with assistive-technology users, which has not been done.
- **Not production software.** It has not been legally assessed, and no regulatory compliance is
  claimed.

---

## Reuse

The project is MIT-licensed, and its parts are designed to be usable on their own.

**For developers**
- **Measure a system you build or run.** Write a small adapter (about 40 lines; see
  [bench/README.md](bench/README.md)) and run the Open Agency Benchmark. The cases test
  behaviour: who may review, what is shared and when, whether corrections survive, and whether
  tampering is caught. They do not test the quality of interpretations.
- **Adopt the record format.** [docs/RECORD_FORMAT.md](docs/RECORD_FORMAT.md) specifies a portable,
  verifiable record of evidence, interpretations, reviews and consents that any language can
  produce and check.
- **Embed the rules.** The core (`src/`) has no dependencies and runs in browsers and Node.js.
  It can sit between whatever produces interpretations and the people they describe.

```js
import { Vault, runSimulatedInterpreter } from './src/index.js';

const vault = Vault.create({ participantId: 'P-42 (synthetic)' });
vault.addEvidence({ content: 'I prefer morning sessions.', sourceLabel: 'note', synthetic: true });

const { proposed } = runSimulatedInterpreter(vault);           // labelled "simulated"
vault.reviewClaim(proposed[0], { decision: 'correct', reason: 'Only on weekdays',
                                 correctedStatement: 'Prefers weekday morning sessions' });

vault.grantConsent({ recipient: 'Scheduling desk', purpose: 'Session scheduling',
                     statuses: ['accepted', 'corrected'], expiresAt: '2027-01-01T00:00:00.000Z' });
const { envelope } = vault.requestDisclosure({ role: 'recipient', id: 'Scheduling desk' },
                                             { purpose: 'Session scheduling' });
// envelope.items -> [{ statement: 'Prefers weekday morning sessions', status: 'corrected',
//                      participantNote: 'Only on weekdays', ... }]

const copy = Vault.importRecord(vault.exportJson());           // re-validates every event
```

The command-line tool checks records without a browser:

```sh
node bin/open-agency.mjs example record.json                 # write a synthetic example record
node bin/open-agency.mjs verify  record.json --head <hash>   # re-validate every event, detect truncation
node bin/open-agency.mjs inspect record.json                 # list claims, consents, disclosures
```

**For institutions and researchers.** The design decisions above can be used as a checklist when
specifying or procuring a system that holds interpretations about people. The benchmark can be
used to test what a system actually enforces. Contributions are welcome:
- benchmark cases written outside the project;
- non-English topic handling;
- ports to other languages;
- studies with participants.

See [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Relationship to Lux Foundation

Lux Foundation's public mission emphasises **human agency, participant sovereignty, interoperable
developmental infrastructure and institutional independence**. This repository expresses those
commitments in a small piece of inspectable, reusable software:

- **Human agency:** the participant's acceptance, objection or correction is recorded as their
  own act, and the system cannot silently reverse it.
- **Participant sovereignty:** only the participant reviews interpretations, sets boundaries,
  grants and revokes consent, and erases evidence.
- **Interoperable infrastructure:** an open record format, a documented interpreter contract and a
  benchmark that other systems can use.
- **Institutional independence:** a record can be verified and moved without trusting, or
  contacting, the system that created it.

This repository is a deliberately limited, general-purpose public reference. It is **not** 
Lux Foundation's research methodology or platform, and it does not implement, describe or validate
any of Lux Foundation's internal work.

## Project status and future work

This is an experimental release candidate. The core, demo, benchmark and verification tooling are
complete for their stated scope, and the library code has been unchanged since rc.3. Proposed
future work, none of it done:
- an independent human security review;
- a study of whether participants understand and value these controls;
- testing with assistive-technology users and on Linux, Windows and other browsers;
- digital signatures;
- storing claim statements outside the hash chain, so they can be erased;
- authentication and role binding;
- encryption at rest in the demo;
- semantic, not only textual, matching;
- benchmark cases from outside the project;
- a formal specification (TLA+ or Alloy);
- an optional model adapter, following [docs/MODEL_ADAPTERS.md](docs/MODEL_ADAPTERS.md).

## Documentation

- [Architecture](docs/ARCHITECTURE.md): event sourcing, the policy gate, disclosure and the demo.
- [Guarantees](docs/GUARANTEES.md): what is enforced, where, and how it is checked.
- [Threat model](docs/THREAT_MODEL.md) and [Limitations](docs/LIMITATIONS.md).
- [Verification](docs/VERIFICATION.md), [Compatibility](docs/COMPATIBILITY.md) and
  [Accessibility](docs/ACCESSIBILITY.md).
- [Record format](docs/RECORD_FORMAT.md) and [Interpreter adapters](docs/MODEL_ADAPTERS.md).
- [Benchmark](bench/README.md) and [Evaluation report](evaluation/EVALUATION_REPORT.md).
- [Changelog](CHANGELOG.md), [Contributing](CONTRIBUTING.md) and [Security](SECURITY.md).

## Licence, attribution and conduct

- **Licence.** The material developed for this project is released under the
  [MIT License](LICENSE), copyright Lux Foundation, Inc. The licence does not cover the
  Lux Foundation name or marks. The code of conduct is the Contributor Covenant (CC BY 4.0).
  See [NOTICE.md](NOTICE.md).
- **AI-assisted engineering and review.** This project was built with substantial assistance from
  Anthropic's Claude, and AI reviewers carried out its adversarial reviews. Commits record this
  with `Co-Authored-By` trailers. This is separate from what the software does: the software
  itself uses no AI model.
- **Security reports.** Use GitHub's private vulnerability reporting; see [SECURITY.md](SECURITY.md).
- **Conduct.** Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).
