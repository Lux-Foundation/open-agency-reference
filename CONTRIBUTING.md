# Contributing

This is an experimental research reference implementation. Contributions are welcome, especially
benchmark cases written by people outside the project, reports of limitations, and evaluations.

- **Licence of contributions.** Contributions are accepted under the repository's
  [MIT License](LICENSE) (inbound = outbound). There is no contributor licence agreement.
- **Conduct.** All participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).
- **Security issues.** Report them privately; see [SECURITY.md](SECURITY.md). Do not open a
  public issue.
- **Synthetic data only.** Never include real personal data in issues, tests or examples.

## Principles

1. **No dependencies** in `src/`, `demo/`, `bench/` or `verification/`. The project's value
   depends on being easy to run offline and easy to audit. Proposals for an optional,
   clearly separated integration (for example, a model adapter) are welcome as separate packages.
2. **No network access** in shipped code. `tests/offline-static.test.js` enforces this.
3. **Synthetic data only.** Never add real personal data, real conversations or real
   model outputs about real people to the repository, its tests or its issues.
4. **Every guarantee has a check.** A change to the rules in `src/policy.js` or `src/sharing.js`
   should come with:
   - a unit or adversarial test;
   - an update to [docs/GUARANTEES.md](docs/GUARANTEES.md);
   - where relevant, a benchmark case and a model-check invariant.
5. **Honest claims.** Documentation must not claim security, compliance, validation or
   production-readiness without evidence. If you close a known limitation, move its benchmark
   case out of `knownLimitation` and update [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## Before opening a pull request

```sh
npm test                               # must pass
node bench/run.mjs                     # reference must pass every core case
node scripts/model-check.mjs 5         # must report 0 violations
node scripts/mutation-test.mjs         # all non-equivalent mutants must be detected
node scripts/build-standalone.mjs      # demo bundle must build
node scripts/a11y-check.mjs            # for demo changes: 0 accessibility issues (needs Chrome)
```

## Benchmark contributions

New benchmark cases are especially welcome from people who did not write the reference
implementation. A good case:

- tests one property;
- uses only synthetic data;
- works through the adapter interface ([bench/README.md](bench/README.md));
- includes a control where useful, so that refusing everything does not score well.

If the reference implementation fails your case, that is a useful result. Mark it as a known
limitation or fix the implementation.

## Style

Plain modern JavaScript (ES2022 modules), two-space indentation, JSDoc for public functions,
small pure functions where possible. Error codes are stable API: add new ones, but do not
rename existing ones.
