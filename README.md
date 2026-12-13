# Open Agency: participant-controlled AI interpretation, a reference implementation

**An experimental research reference implementation from [Lux Foundation](https://luxfoundation.org/).**
Release candidate 0.1.0-rc.5 · [MIT License](LICENSE) · not production software

**At a glance**

- **The problem:** AI interpretations about people are typically unsourced and uncontestable.
  They are shared without specific consent and locked inside the institution that made them.
  See [The problem](#the-problem).
- **Why it matters:** these interpretations increasingly shape how people are treated, so the
  person described should have standing in the record. See [Public-interest motivation](#public-interest-motivation).
- **What it demonstrates:** participant sovereignty in working code. Interpretations are tied to
  evidence, reviewed by the person, consented, bounded, portable and verifiable. See
  [What this demonstrates](#what-this-demonstrates).
- **Try it offline:** one HTML file, with no installation and no network. See
  [Try the offline demo](#try-the-offline-demo).
- **The evidence:** tests, a benchmark, bounded model checking, mutation testing and accessibility
  checks, all reproducible, together with what they do *not* show. See
  [Run the tests and evaluation](#run-the-tests-and-evaluation).
- **The limits:** read them before relying on it. See [Limitations](#limitations).
- **Reuse:** run the benchmark against your system, adopt the record format, or embed the policy
  gate. See [Opportunities for independent adoption](#opportunities-for-independent-adoption).

Open Agency is a small JavaScript library and offline browser demo with no dependencies. It
shows, in working and tested code, how a system that produces AI interpretations about a person
can leave that person in control of them. The person can:

- see the evidence behind every interpretation;
- contest or correct any interpretation;
- decide what is shared, with whom, and for how long;
- rule out topics that must not be inferred at all;
- take the whole record elsewhere and have it verified there.

Everything in this repository is **synthetic**. "P-0001" is not a real person. The included
interpreter is a **rule-based simulator, not an AI model**, and every claim it produces is labelled
`simulated`.

---

## The problem

Systems increasingly produce *interpretations* of people: statements such as "prefers small
groups", "is often late", "may be under financial stress". An AI model, an analyst or a scoring
rule infers them from material the person provided or left behind. In most systems today these
interpretations share a structural pattern:

- **They are detached from their evidence.** The inference is stored without the material it
  came from, so nobody can check whether it is supported.
- **The person cannot answer back.** There is often no way to dispute or correct an
  interpretation. When there is, a correction can be silently overwritten the next time the model
  runs.
- **Uncertainty disappears.** A guess drawn from one sentence looks the same as a well-supported
  conclusion, and contradicting evidence is dropped.
- **Sharing is decided elsewhere.** Interpretations flow to other parties under broad,
  open-ended permissions, rather than consent for a specific recipient and purpose.
- **Some inferences should never be made.** Health, religion or finances can be inferred
  indirectly even when the person would refuse to disclose them directly.
- **The record is locked to the institution.** The person cannot take their record, with its
  history of reviews and corrections, to another provider, or check that it has not been altered.

## Public-interest motivation

Interpretations made by AI systems are starting to shape access to services, support and
opportunities, often without the person described ever seeing them. Whether people can inspect,
dispute and control these interpretations is therefore not only a product feature. It is a
question of **human agency** and of the **balance of power between individuals and
institutions**. Public institutions, researchers and smaller organisations need building blocks
that are open, inspectable and independent of any vendor. With them, they can offer these
protections without first building them from scratch, and can check claims that others make
about such protections. This project offers one such building block, with its evidence and its
limitations in the open.

## Why architecture

None of these problems needs new science to address. They are mostly questions of
**architecture**: where the rules are enforced, what is recorded, and who holds the record. This
repository makes one such architecture concrete enough to run, test, attack and reuse.

## What this demonstrates

| Principle | How it is built here | Guarantee |
|---|---|---|
| **Evidence before inference.** No claim exists without exact, checkable quotations from stored evidence | Citations are stored as character ranges plus a hash of the quoted text, and checked when proposed and again on import; every claim records what produced it | G1, G2 |
| **The person is the final reviewer.** Only the participant can accept, contest or correct; earlier versions are never lost | Role-checked review events in an append-only log | G3, G6 |
| **Corrections stick.** An interpreter cannot quietly re-propose a contested or corrected statement | A normalised index of disputed statements | G7 |
| **Uncertainty is shown, not hidden.** Confidence must be stated, and contradicting evidence is attached and lowers it | Proposal validation rules | G8 |
| **Boundaries on inference, not only on sharing.** Topics the person rules out are refused when an interpretation is proposed, and withheld from disclosure | Topic tags plus a word-list backstop | G9 |
| **Consent is specific.** One recipient, one purpose, chosen claim statuses, an expiry date; revocable; nothing shared by default | Disclosure is computed from active consent only, covers reviewed claims only, and comes with a receipt | G4, G5 |
| **One rulebook, everywhere.** Every live action, and every event in an imported record, passes the same policy gate | Event sourcing with a single reducer; refused attempts are recorded | G10, G11 |
| **The record belongs to the person and can move.** A whole record exports to one JSON file and re-imports anywhere, with every action re-validated and tampering detected | SHA-256 hash chain; evidence text stored separately so it can be erased | G11, G12 |
| **No dependence on any vendor.** It runs offline, with no AI service, no network and no third-party code | No dependencies; a strict Content-Security-Policy in the demo | checked by the offline tests |

[docs/GUARANTEES.md](docs/GUARANTEES.md) states each guarantee precisely, together with the code
that enforces it, how it is tested and where it stops.

## Relationship to Lux Foundation

Lux Foundation works toward **participant sovereignty, human agency, interoperable developmental
infrastructure and institutional independence**. This repository is a public, general-purpose
illustration of how those commitments can be expressed in software:

- **Participant sovereignty.** The participant alone reviews interpretations, grants and revokes
  consent, sets inference boundaries and erases evidence.
- **Human agency.** Every interpretation can be contested or corrected. Those decisions are
  preserved and cannot be silently reversed by the system.
- **Interoperable infrastructure.** The record format, the model-adapter interface and the
  benchmark are documented so that other systems can read, produce or be measured against them.
- **Institutional independence.** A record can be verified and carried to another provider
  without trusting, or contacting, the system that created it.

This repository is **not** Lux Foundation's own methodology or platform, and it does not implement
or describe any of Lux Foundation's internal work. It was written from scratch for this
publication, using only synthetic examples and widely known techniques: event sourcing, hash
chains and policy enforcement. It is meant to be useful on its own, to anyone.

---

## Try the offline demo

The demo is a single HTML file. It needs no installation, server or internet connection:

```sh
node scripts/build-standalone.mjs    # writes dist/open-agency-demo.html (also included in releases)
open dist/open-agency-demo.html       # or double-click it; any modern browser
```

The page's security policy blocks every network connection, so nothing you do leaves the page.
"Sharing" is simulated inside it. A short walkthrough:

1. **Evidence.** Read the four synthetic notes from P-0001. One of them mentions a health matter.
2. **Run simulated interpreter.** Interpretations appear, each quoting its evidence, with a
   confidence level and any contradicting evidence. The health sentence is *declined*, because the
   default boundaries rule health out.
3. **Review.** Accept one claim, contest another with a reason, and correct a third. The history
   keeps every version. Run the interpreter again: the contested statement is not re-proposed.
4. **Sharing.** Grant a consent to a simulated recipient for one purpose, preview exactly what
   would be disclosed, then disclose. Revoke the consent: the demo tells you what that recipient
   already received and cannot be recalled.
5. **Export, then import.** Download your record, change one character of any evidence text or
   claim in the file, and import it. The import is rejected and the page says why.

Open `dist/open-agency-demo.html#selftest` to run the demo's built-in end-to-end check in your
browser. To serve the unbundled demo locally instead, run `npm run demo` and open
http://127.0.0.1:8737/demo/ (the server listens on this computer only).

## Run the tests and evaluation

Requirements: [Node.js](https://nodejs.org/) 20 or later. Nothing to install, since there are no
dependencies.

```sh
git clone https://github.com/Lux-Foundation/open-agency-reference.git
cd open-agency-reference

npm test                          # 61 tests: unit, adversarial, regression, interpreter, verification, offline
npm run bench                     # Open Agency Benchmark: this implementation and a naive baseline
node scripts/model-check.mjs 5    # bounded exhaustive state exploration
node scripts/mutation-test.mjs    # plants bugs and checks that the tests catch them
node scripts/a11y-check.mjs       # automated accessibility audit of the demo (needs Chrome)
node scripts/release-evidence.mjs ../evidence   # all of the above, with logs (macOS)
```

### Results for this release candidate

| Evaluation | Result |
|---|---|
| Automated tests | 61/61 pass on Node.js 20, 22, 24 and 26 (macOS, arm64), with network access denied by the operating system |
| [Open Agency Benchmark v0.1](bench/README.md), reference implementation | 69/69 core cases, each refused for the expected reason; fails 6/6 known-limitation cases, as documented |
| Same benchmark, naive baseline (negative control) | 12/60 applicable core cases |
| Bounded exhaustive state exploration, depth 6 (22 operations) | 63,363 distinct states, 292,644 transitions, 0 invariant violations |
| Mutation testing (deliberately planted bugs) | 23/23 non-equivalent mutants detected |
| Second JavaScript engine (JavaScriptCore, the engine in Safari) | Identical benchmark outcomes; 0 violations |
| Demo self-test in headless Chrome | 12/12; the network log shows no request originating from the page |
| Automated accessibility audit (WCAG 2.2 A/AA, checkable subset; light and dark; 1280 and 320 px) | 0 issues |

[evaluation/EVALUATION_REPORT.md](evaluation/EVALUATION_REPORT.md) describes the method, the full
results, the two AI-assisted review rounds and the threats to validity. **Read the next section
before relying on any of these numbers.**

### What these results do and do not show

- **Software verification, not human validation.** The results show that the code does what its
  documentation says, under the conditions tested. They say nothing about whether participants
  find these controls understandable or empowering. No study with people has been done.
- **Bounded, not unrestricted, proof.** The state exploration checks every sequence of up to six
  actions drawn from a fixed alphabet of 22 operations, plus seeded random walks (40 walks of 60
  steps). That is strong evidence within those bounds, not a proof for all executions. Nothing has
  been machine-proved.
- **AI-assisted review, not independent human security review.** Two adversarial review rounds
  were carried out by an AI reviewer working independently of the authors. They found and helped
  fix real defects ([CHANGELOG.md](CHANGELOG.md)). No human security professional has reviewed
  this code.
- **Synthetic, author-written benchmark.** The same authors wrote the benchmark and the
  implementation, so a perfect score shows consistency with the authors' intent, not independent
  evidence of quality.

## Limitations

The full list is in [docs/LIMITATIONS.md](docs/LIMITATIONS.md), and it is worth reading. The most
important points:

- **Revoking consent or erasing evidence cannot reach data that has already left.** A recipient
  keeps what it already received. The demo says so whenever it matters.
- **Roles are not authenticated.** The library enforces *what* each role may do, not *who* is
  acting. A real deployment needs authentication and process separation.
- **The checks are textual, not semantic.** A real quotation can be used to support a claim it does
  not entail. Paraphrases of a contested claim, and misspelled or paraphrased sensitive terms, get
  past the checks (documented benchmark cases).
- **Without a trusted head hash, history can be rewritten wholesale.** Signatures are future work.
- **The demo stores its record unencrypted** in the browser's local storage.
- **Not production-ready, not legally assessed, not evaluated with people.** No compliance with
  any law or regulation is claimed.
- **Tested platforms.** Testing covered macOS only: Node.js 20–26, headless Chrome and
  JavaScriptCore. Linux, Windows, Firefox, Safari's user interface and assistive technologies have
  not been tested ([docs/COMPATIBILITY.md](docs/COMPATIBILITY.md),
  [docs/ACCESSIBILITY.md](docs/ACCESSIBILITY.md)).

## Opportunities for independent adoption

The project is released under the [MIT License](LICENSE), and its pieces are designed to be usable on
their own:

- **Measure your own system.** Write a small adapter (about 40 lines; see
  [bench/README.md](bench/README.md)) and run the Open Agency Benchmark against your product or
  research prototype. The naive baseline shows what a system with no protections scores.
- **Reuse the record format.** [docs/RECORD_FORMAT.md](docs/RECORD_FORMAT.md) specifies a portable,
  verifiable record of evidence, interpretations, reviews and consents that any language can
  produce and check.
- **Embed the policy gate.** The core (`src/`) has no dependencies and runs in browsers and Node.js.
  It can sit between an existing model and its users.
- **Connect a real model safely.** [docs/MODEL_ADAPTERS.md](docs/MODEL_ADAPTERS.md) sketches how to
  put a local or hosted model behind the same rules, with consent required for any data sent to it.
- **Extend the work.** Good contributions would be benchmark cases written by people outside the
  project, non-English sensitive-topic handling, ports to other languages, and studies with
  participants. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Command-line tool and library

```sh
node bin/open-agency.mjs example record.json        # write a synthetic example record
node bin/open-agency.mjs inspect record.json        # list claims, consents, disclosures
node bin/open-agency.mjs verify  record.json        # re-validate every event; non-zero exit if rejected
node bin/open-agency.mjs verify  record.json --head <hash>   # also detect truncation
```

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
// envelope.items -> [{ statement: 'Prefers weekday morning sessions', status: 'corrected', ... }]

const json = vault.exportJson();                 // portable record
const copy = Vault.importRecord(json);           // re-validates every event
```

## Completed work and proposed future work

### Completed in this release candidate

| Area | Status |
|------|--------|
| Core library: evidence, claims, reviews, boundaries, consents, disclosures, erasure | Done |
| Hash-chained event log; export and import with full replay validation | Done |
| Twelve documented guarantees ([docs/GUARANTEES.md](docs/GUARANTEES.md)) | Enforced by the policy gate and covered by tests, within the documented limitations |
| Rule-based simulated interpreter with contradiction handling and boundary refusals | Done |
| Browser demo: keyboard operable, labelled, live status messages, light and dark themes, no network | Done; passes an automated WCAG 2.2 A/AA subset; not tested with assistive-technology users |
| Single-file offline demo with hash-pinned Content-Security-Policy | Done |
| Command-line verifier | Done |
| Open Agency Benchmark v0.1: 69 core and 6 known-limitation cases, adapter interface, naive baseline | Done |
| Bounded exhaustive state exploration (depth 6) and seeded random walks | Done; 0 violations |
| Mutation testing of the checks themselves | Done; 23/23 detected |
| Compatibility: Node.js 20/22/24/26 and JavaScriptCore on macOS | Done |
| Two AI-assisted adversarial review rounds; every finding fixed or documented | Done |

### Proposed future work (not done)

- An independent human security review.
- A study of whether participants understand and value these controls.
- Connecting a real AI model through an adapter, with consent for any data sent to it.
- Digital signatures, so that a rewritten record can be detected without a trusted head hash.
- Storing claim statements outside the chain, so that they can be erased too.
- Authentication and role binding, for example running interpreters in a separate process.
- Encryption at rest for the demo's browser storage.
- Semantic, not only textual, detection of re-assertion and of sensitive topics.
- A TLA+ or Alloy specification and mechanised proofs.
- Benchmark cases from outside the project, and non-English cases.
- Testing on Linux, Windows, Firefox and Safari, and with assistive-technology users.

## Documentation

- [Architecture](docs/ARCHITECTURE.md): event sourcing, the policy gate, disclosure and the demo.
- [Guarantees](docs/GUARANTEES.md): what is enforced, where, and how it is checked.
- [Threat model](docs/THREAT_MODEL.md): actors, assumptions, mitigations and residual risks.
- [Limitations](docs/LIMITATIONS.md).
- [Verification](docs/VERIFICATION.md): bounded model checking and mutation testing.
- [Compatibility](docs/COMPATIBILITY.md) and [Accessibility](docs/ACCESSIBILITY.md).
- [Record format](docs/RECORD_FORMAT.md) and [Model adapters](docs/MODEL_ADAPTERS.md).
- [Benchmark](bench/README.md) and [Evaluation report](evaluation/EVALUATION_REPORT.md).
- [Changelog](CHANGELOG.md), [Contributing](CONTRIBUTING.md) and [Security](SECURITY.md).

## Licence, attribution and conduct

- **Licence.** The code and documentation developed for this project are released under the
  [MIT License](LICENSE), copyright Lux Foundation, Inc. The licence does not cover the
  Lux Foundation name or marks. The code of conduct is the Contributor Covenant (CC BY 4.0). See
  [NOTICE.md](NOTICE.md).
- **AI-assisted engineering and review.** This project was built with substantial assistance from
  Anthropic's Claude, and AI reviewers carried out its adversarial reviews. Commits record this
  with `Co-Authored-By` trailers. No independent human security review has been done yet.
- **Security reports.** Use GitHub's private vulnerability reporting; see [SECURITY.md](SECURITY.md).
- **Conduct.** Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).
- **About Lux Foundation:** https://luxfoundation.org/
