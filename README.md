# Webhooks for Squawk

A plugin for [Squawk](https://github.com/hearsay-tools/squawk), the local cockpit for AI agent tasks. It does two
things:

- It sends the status changes of a task to your webhook, for example to a chat bot.
- It lets agents send reports to webhooks that you open to them.

> **1.0.0 is not released yet.** The install command below works when 1.0.0 is on npm. Until then, use the Webhooks
> that Squawk has built in. Progress: [hearsay-tools/squawk#5748](https://github.com/hearsay-tools/squawk/issues/5748).

## Install

```bash
hsq plugins install @hearsay-tools/squawk-plugin-webhooks
```

Squawk shows the package and asks you to trust it. A plugin runs with all permissions of Squawk. Then restart
`hsq serve`.

`engines.squawk` in [package.json](package.json) names the Squawk versions that the plugin works with. A Squawk
version that still has Webhooks built in uses its own copy, and lists this plugin as skipped in `hsq plugins`.

Webhooks that you saved with the built-in Webhooks work with no change.

## Settings

Open **Settings → General → Webhooks** in a project. A project holds at most 16 webhooks. Each webhook has:

| Field | Use |
| --- | --- |
| Name, Description | Agents read them to decide when to use the webhook |
| URL | An `http` or `https` address with no user name or password |
| Token | Optional. Squawk sends it as `Authorization: Bearer <token>` and never shows it again |
| Task notifications | Sends the status of the tasks that you turn deliveries on for. You select the states |
| Let agents send reports | Opens the webhook to the agents of the project. Agents see the name and the description, never the URL or the token |

**Send test** sends one delivery now.

## Turn deliveries on for a task

- **A new task:** turn on **Notify webhook**, or run `hsq task start --option webhooks`.
- **A task that exists:** select **Hand off to webhook…** in the task menu. You can add a note. The note goes to the
  webhook only, not to the agent. **Stop notifying** turns the deliveries off.

## Commands

```bash
hsq webhook list                                    # the webhooks that are open to agents
hsq webhook send <name|id> --message <text>         # send one report (Markdown)
hsq webhook on <task> [--message <text>]            # turn deliveries on for a task, with an optional note
hsq webhook off <task>                              # turn them off
```

- `send` also takes `--title <text>` and `--data '<json object>'`.
- `send` and `on` take `--message-file <path>` in place of `--message`.
- `--url <origin>` or `--repo <dir>` selects a cockpit.
- `on` and `off` are for you. Squawk refuses them inside a task.

Each command prints one JSON object. The exit code is 0 for success, 1 for a report that was not delivered, 2 for a
refusal or no cockpit, and 64 for wrong usage.

## Deliveries

Each delivery is a `POST` with a JSON body.

| `event` | Sent when |
| --- | --- |
| `task.subscribed` | Deliveries start for a task, or you send a note |
| `task.status` | The task enters a state that the webhook selects |
| `task.question` | The task asks you a question |
| `agent.report` | An agent sends a report |
| `task.test` | You select **Send test** |

```json
{
  "event": "task.status",
  "deliveryId": "0b9f6a52-6c0e-4a55-9d3e-2f1c7f3f6f10",
  "seq": 3,
  "projectId": "shop",
  "runId": "2b7e1c9a-5d4f-4a3b-8c2d-1e0f9a8b7c6d",
  "url": "http://127.0.0.1:4321/p/shop/tasks/2b7e1c9a-5d4f-4a3b-8c2d-1e0f9a8b7c6d",
  "status": "done",
  "previousStatus": "running",
  "state": "done",
  "occurredAt": "2026-01-01T12:00:00.000Z",
  "webhook": { "id": "a1b2c3d4", "name": "Team bot" },
  "task": { "id": "2b7e1c9a-5d4f-4a3b-8c2d-1e0f9a8b7c6d", "title": "Ship it", "status": "done", "notify": true }
}
```

- `state` is the state that the task entered: `needs-you`, `failed`, `done`, `cancelled`, `running`,
  `waiting-workers`, `waiting-ci`, `waiting-timer` or `waiting-other`. It is `null` for `task.subscribed`. A new
  webhook selects the first four.
- `seq` counts the deliveries of one task to one webhook.
- `message` is there when you add a note.
- `task` is the output of `hsq task status`, with `notify`. The example shows a part of it. For `task.question` it
  also has `question` and, when the agent gives it, `questionContext`.
- `agent.report` has `message` and, when they are given, `title` and `data`. It has `runId`, `url` and `task` when a
  task sends it. It has no `seq`, `status` or `state`.
- `task.test` has only `event`, `deliveryId`, `projectId`, `webhook` and `occurredAt`.

Each task and webhook has its own queue, so the order is correct and a slow webhook does not delay another one. An
attempt ends after 10 seconds. After a timeout, a network error, a 408, a 429 or a 5xx answer, Squawk tries again
after 1 second and after 4 seconds. `deliveryId` is the same for each attempt. A delivery that fails shows as a line in
the task thread and does not change the task. Deliveries that wait in memory are lost when Squawk stops.

**Send test** makes one attempt, shows the result in the settings, and writes nothing to a task thread.

With `HSQ_DRY_RUN=1`, Squawk sends nothing. A task delivery is written to the task thread instead.

## Development

You need Node.js 24.21 or later.

```bash
npm ci
npm run check    # types, build, tests and package rules
```

The tests run the built files in `dist/`, the files that a user installs. Read [AGENTS.md](AGENTS.md) before you
change code.

The browser test starts a published Squawk in a temporary folder, installs the plugin there and uses it in Chromium:

```bash
npx playwright install chromium
npm run test:browser
```

To run the server, screen and browser tests with another Squawk version, and with a packed plugin in place of the local
build:

```bash
npm run test:compat -- --squawk <version> [--plugin <package>]
```

`--squawk` takes a version or a tag on npm, such as `nightly`. `--plugin` takes an npm package, such as
`@hearsay-tools/squawk-plugin-webhooks@1.0.0`, or the path of a `.tgz` file. The command replaces Squawk in
`node_modules`. Run `npm ci` to go back.

## Release

1. Merge a pull request that sets the new version in `package.json` and in `package-lock.json`.
2. The owner pushes the tag `v<version>` on that commit of `main`.
3. The release workflow builds, tests and packs the plugin. The owner approves the environment `npm`. Then the workflow
   publishes that exact file with npm trusted publishing. There is no npm token.

## License

[MIT](LICENSE)
