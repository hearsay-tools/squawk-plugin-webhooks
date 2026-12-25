# AGENTS.md

This repository holds the Webhooks plugin of [Squawk](https://github.com/hearsay-tools/squawk). It is public: write no
token, host name, local path or personal detail into a file, a commit, a pull request or a test log. Use `example.com`
names.

## Commands

| Command | Does |
| --- | --- |
| `npm ci` | Installs the development dependencies, Squawk included |
| `npm run typecheck` | Checks the types of the source and the tests |
| `npm run build` | Writes `dist/`: one module for each server file, `components.mjs` and `components.css` |
| `npm test` | Builds, then runs the tests on `dist/` |
| `npm run check:package` | Checks the package rules below. Build first |
| `npm run check` | Runs the types, the tests and the package rules |
| `npm run test:browser` | Builds, then drives the installed plugin in a published Squawk with Chromium |
| `npm run test:modules` | Runs the server and screen tests on the files in `dist/` and does not build them |
| `npm run test:built` | Runs all tests on the files in `dist/` and does not build them |
| `npm run test:compat -- --squawk <version> [--plugin <package>]` | Runs all tests with another Squawk, and with a packed plugin |

The build, the package rules and the test cockpit come from Squawk
([its docs](https://github.com/hearsay-tools/squawk/blob/main/docs/plugins.md#build-check-and-test-a-plugin-package)).

## Layout

- `src/`: the server code. `src/index.ts` registers every part.
- `src/screen/`: the settings field and the hand-off dialog, for the browser.
- `test/`: the tests. They import the built modules as `plugin/<module>.js`.
- `test/browser/`: the browser test. It starts its own cockpit, with an empty home and a free port.
- `.github/workflows/`: `ci.yml` for pull requests, `daily.yml` for the newest Squawk, `release.yml` for a tag.

## Rules

- **Stable Squawk entries only.** Import `@hearsay-tools/squawk/…` entries that Squawk marks as stable
  ([list](https://github.com/hearsay-tools/squawk/blob/main/docs/plugins.md#stable-and-unstable-entries)). Never import
  a file of its `dist/`.
- **No runtime dependency.** Squawk runs no `npm install` for a plugin. `@hearsay-tools/squawk` stays in
  `devDependencies`.
- **Saved data stays readable.** Do not change these names: the option `webhooks`, the command `webhook`, the event types
  `handoff` and `webhook.*`, and the project keys `webhooks` and `webhook`. Saved tasks, threads and settings use them.
- **Payloads are a public interface.** `test/deliveries.fixture.json` holds recorded deliveries. A change to it changes
  what every receiver gets.
- **A token never leaves the server.** No answer to the browser, log line, thread line or error holds one.
- **Keep the names `CI`, `release.yml` and `npm`.** The rule of `main` requires the check `CI`. npm trusts the workflow
  file `release.yml` with the environment `npm`.
- Pin each GitHub Action to a full commit SHA, with the version in a comment.
- Use Conventional Commits. Write full references, such as `hearsay-tools/squawk#5748`.
