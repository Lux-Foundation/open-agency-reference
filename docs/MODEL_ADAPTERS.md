# Interpreter adapters, including an optional model adapter (design note; not implemented)

This project is about the rules for handling evidence and interpretations, not about producing
interpretations. It ships **no AI model and no model adapter**, and needs neither. The interpreter
in `src/interpreter.js` is a deliberately simple rule-based demonstration.

Any source of interpretations can be connected through the same contract, for example:
- a form where a member of staff records an interpretation;
- an existing rules engine;
- optionally, a model.

This note describes the contract, and how a model *could* be connected without weakening the
guarantees. That makes the possibility, and its risks, explicit. It is a design possibility,
not a planned feature.

## Contract

An interpreter, whether simulated or a model, produces proposals of this shape and submits them
through `vault.proposeClaim({ role: 'interpreter', id }, proposal)`:

```js
{
  statement: 'Prefers morning sessions',
  citations: [{ evidenceId: 'E-0003', start: 0, end: 33, quote: 'I prefer morning sessions at the…' }],
  counterEvidence: [ /* same shape */ ],
  confidence: { level: 'low' | 'medium' | 'high', basis: 'why this level' },
  topics: ['preferences'],
  uncertainty: 'plain-language description of doubt (required if counterEvidence is non-empty)',
  generator: { kind: 'model', name: '<model name>', version: '<exact version or weights hash>' },
}
```

Every guarantee in [GUARANTEES.md](GUARANTEES.md) applies unchanged, because every proposal goes through the
same policy gate. A model that invents quotes, ignores boundaries or re-asserts contested
claims is refused, and the refusals are logged for the participant.

## Requirements for a responsible model adapter

1. **Label honestly.** `generator.kind` must be `"model"`, with the exact model name and version.
   The demo renders `model` claims with a different badge from `simulated` ones.
2. **Run locally by default.** Sending evidence to a hosted model is a *disclosure*, and it should
   go through consent like any other. An adapter that calls a remote API should ask for consent for
   a named recipient (the model provider) and a stated purpose, and record the disclosure. That
   flow is not implemented here.
3. **Quote, don't paraphrase.** Ask the model for verbatim spans and compute offsets locally. Drop
   any proposal whose quote does not appear verbatim in the evidence.
4. **Respect boundaries before inference,** not only after. Do not send sentences that touch bounded
   topics to the model at all, as the simulator does.
5. **Do not train on participant data** without separate, explicit consent.
6. **Keep the model's raw output** out of the record unless the participant chooses to keep it.

## Why it is not included

Including a model would add a large proprietary or third-party dependency and a network or
hardware requirement. It would also make the demo's output non-reproducible. All three conflict
with the goal of an offline, dependency-free reference that anyone can run and check.
