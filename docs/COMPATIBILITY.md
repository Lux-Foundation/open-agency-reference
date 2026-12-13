# Compatibility

The library and the demo use only standard JavaScript (ES2022 modules) and standard Web APIs:
`TextEncoder`, `structuredClone`, `String.prototype.normalize` and Unicode property escapes in
regular expressions. There are no dependencies and no build step; the single-file bundler is
optional.

## Tested

All checks below were run for release candidates 0.1.0-rc.4 and 0.1.0-rc.5 on macOS 26.7 (Apple silicon, arm64).
The Node.js builds are the official ones from nodejs.org, each checked against its published
SHA-256 sum.

| Runtime | Test suite (61 tests) | Benchmark | Model check depth 4 + random walks |
|---|---|---|---|
| Node.js 20.20.2 | pass, network denied | 69/69 and 12/60, identical outcomes | 0 violations |
| Node.js 22.24.0 | pass, network denied | 69/69 and 12/60, identical outcomes | 0 violations |
| Node.js 24.24.0 | pass, network denied | 69/69 and 12/60, identical outcomes | 0 violations |
| Node.js 26.14.0 | pass, network denied | 69/69 and 12/60, identical outcomes | 0 violations |
| JavaScriptCore (the engine in Safari), macOS command-line shell | not applicable (the tests use Node's test runner) | 69/69 and 12/60, identical outcomes | 0 violations |
| Google Chrome 158 (headless) | demo self-test 12/12; accessibility audit 0 issues | — | — |

"Identical outcomes" means that the outcome of every benchmark case matches the Node.js 26 run.
The comparison uses a digest of all the outcomes. To reproduce:

```sh
npm test                          # with any Node.js version
node scripts/engine/check.js      # Node.js
jsc -m scripts/engine/check.js    # JavaScriptCore; on macOS the shell is at
                                  # /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
```

The JavaScriptCore shell lacks `TextEncoder` and `structuredClone`, which Safari itself provides.
`scripts/engine/shims.js` supplies minimal stand-ins for those two only, and only when they are
missing. Everything else, including the regular expressions, Unicode normalisation and the SHA-256
implementation, runs on the engine itself.

## Found and fixed during these checks

- On Node.js 24, `node --test tests/` treated the directory as a single file, and the run failed.
  The test command is now `node scripts/run-tests.mjs`, which lists the test files explicitly. It
  behaves the same on every Node.js version and operating system.

## Not tested

- **Linux and Windows.** No such machine was available. Nothing in the code is
  platform-specific. The evidence script uses `sandbox-exec` for the network-denied test run;
  that tool exists only on macOS, so elsewhere the step is skipped.
- **Firefox, and Safari's user interface.** The demo self-test and the accessibility audit have run
  in Chrome only. Safari can be automated once "Allow remote automation" is enabled in its
  developer settings. That has not been done.
- **Mobile browsers.** The only mobile-sized test is the 320 px viewport in the accessibility audit.
- **Node.js 20 is past its end of life** (April 2026) and no longer receives security updates. It
  is still tested because it is the oldest version the code supports.
