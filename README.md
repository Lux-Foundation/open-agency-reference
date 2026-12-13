# Open Agency — reference implementation

**Status: release candidate 0.1.0-rc.3. Not published. Licence not yet decided (see [LICENSE-PENDING.md](LICENSE-PENDING.md)).**

A small, dependency-free JavaScript library and browser demo showing how a system that makes
AI interpretations about a person can keep that person in control. It does this by:

- **linking every claim to evidence**: each claim must quote, exactly, the material it rests on;
- **letting the person review**: accept, contest with a reason, or correct, with every earlier
  version kept;
- **being honest about uncertainty**: confidence must be stated, and contradicting evidence is
  shown and caps confidence;
- **sharing only with consent**: nothing is disclosed by default, and every consent is for one
  recipient, one purpose and a limited scope, with an expiry date;
- **respecting boundaries**: topics the person rules out cannot be interpreted or shared;
- **making records portable and checkable**: the whole record exports to one JSON file and
  re-imports anywhere, with every action re-validated;
- **working offline**: no network access, no AI service, no third-party code.

Everything in this repository is **synthetic**. "P-0001" is not a real person. The included
interpreter is a **rule-based simulator, not an AI model**, and every claim it makes is labelled
that way.

---

## Quick start

Requirements: [Node.js](https://nodejs.org/) 20 or later. Tested on Node.js 26.14 on macOS.
There is nothing to install: the project has no dependencies.

```sh
git clone <repository-url> open-agency-reference   # URL to be decided at publication
cd open-agency-reference

npm test                 # 61 tests: unit, adversarial, regression, interpreter, verification, offline checks
npm run bench            # the Open Agency Benchmark against this implementation and a naive baseline
npm run demo             # serves the demo at http://127.0.0.1:8737/demo/  (local only)
```

To get the demo as a single file that opens directly from disk with no server:

```sh
node scripts/build-standalone.mjs      # writes dist/open-agency-demo.html
open dist/open-agency-demo.html         # or double-click it
```

Open `dist/open-agency-demo.html#selftest` to run the demo's built-in end-to-end check in the
browser.

### Command-line tool

```sh
node bin/open-agency.mjs example record.json        # write a synthetic example record
node bin/open-agency.mjs inspect record.json        # list claims, consents, disclosures
node bin/open-agency.mjs verify  record.json        # re-validate every event; non-zero exit if rejected
node bin/open-agency.mjs verify  record.json --head <hash>   # also detect truncation
```

### Library

```js
import { Vault, runSimulatedInterpreter } from './src/index.js';

const vault = Vault.create({ participantId: 'P-42 (synthetic)' });
const e = vault.addEvidence({ content: 'I prefer morning sessions.', sourceLabel: 'note', synthetic: true });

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

---

## What is done, and what is not

### Completed in this release candidate

| Area | Status |
|------|--------|
| Core library: evidence, claims, reviews, boundaries, consents, disclosures, erasure | Done |
| Hash-chained event log; export and import with full replay validation | Done |
| Twelve documented guarantees ([docs/GUARANTEES.md](docs/GUARANTEES.md)) | Enforced by the policy gate and covered by tests, within the documented limitations |
| Rule-based simulated interpreter with contradiction handling and boundary refusals | Done |
| Accessible browser demo (keyboard operable, labelled forms, live status, light and dark themes, no network) | Done; not audited by assistive-technology users |
| Single-file offline demo build with hash-pinned Content-Security-Policy | Done |
| Command-line verifier | Done |
| Open Agency Benchmark v0.1: 69 core cases plus 6 known-limitation cases, adapter interface, naive baseline | Done |
| Bounded exhaustive state exploration (depth 6) and seeded random walks | Done; 0 violations |
| Mutation testing of the checks themselves | Done; 23/23 non-equivalent mutants detected |
| Two rounds of independent pre-release review (rc.1, rc.2); all findings fixed or documented ([CHANGELOG.md](CHANGELOG.md)) | Done |

### Not done: proposed future work

- Connecting a real AI model through an adapter, with consent for any data sent to it
  ([design note](docs/MODEL_ADAPTERS.md))
- Digital signatures, so a rewritten record can be detected without a trusted head hash
- Storing claim statements outside the chain so they can be erased too
- Authentication and role binding (for example, interpreters in a separate process)
- Encryption at rest for the demo's browser storage
- Semantic (not only textual) detection of re-assertion and of sensitive topics
- A TLA+ or Alloy specification and mechanised proofs ([docs/VERIFICATION.md](docs/VERIFICATION.md))
- Benchmark cases contributed by people outside this project; non-English cases
- Testing on more Node.js versions, Windows and Linux, Firefox and Safari, and with
  assistive-technology users

## Documentation

- [Architecture](docs/ARCHITECTURE.md): event sourcing, the policy gate, disclosure, the demo
- [Guarantees](docs/GUARANTEES.md): what is enforced, where, and how it is checked
- [Threat model](docs/THREAT_MODEL.md): actors, assumptions, mitigations, residual risks
- [Limitations](docs/LIMITATIONS.md): **read this**. It includes why erasure and revocation cannot
  reach data that has already been shared
- [Verification](docs/VERIFICATION.md): bounded model checking and mutation testing
- [Record format](docs/RECORD_FORMAT.md): the export format and import rules
- [Benchmark](bench/README.md): how to evaluate another system
- [Evaluation report](evaluation/EVALUATION_REPORT.md): results and how to reproduce them
- [Changelog](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md)

## Important caveats

This is a **reference implementation for study and reuse**, not a product. It has not been
security-audited, has not been assessed against any law or regulation, and has not been
evaluated with real participants. The benchmark was written by the same authors as the
implementation, so its results are not independent evidence. See
[docs/LIMITATIONS.md](docs/LIMITATIONS.md).
