---
name: solo-test-product
description: "Tests what a product does through its real interface. Use when asked to QA a flow, test a command or check persistence. Not for plugins (use solo-test-plugin) or design critique (use solo-review-screens)."
argument-hint: "[flow, URL or PR]"
allowed-tools:
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" config *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" qa-check *)
  - mcp__plugin_sidecut-solo_solo__get_settings
---

# Test product

Start project work with `get_settings` as `references/settings.md` from the loaded plugin root says.

Use the interface a customer or operator actually touches. Check a specific promise or explore a real journey from a plausible starting state.

## Steps

1. Read repository instructions and the settings. Name the expected outcomes and what would prove them. For exploratory dogfood, name the user’s goal and record the routes attempted, including unexpected friction.
2. Pin the commit or build, dirty changes, environment, account and data. Use the repository's documented previews and isolated test setup.
3. Confirm allowed effects. Reuse bounded account or provider allowances already granted. Verification alone permits no production writes, payments, emails, paid runs or publication.
4. Reuse passing required checks on the pinned subject and run any that lack a current result. An earlier commit, another platform, a queued job or a skipped check supplies no pass.
5. Preserve the producer's exit status when capturing output. Use `set -o pipefail` for pipelines instead of treating a successful `tail` as success.
6. Exercise the actual browser, native app, command, endpoint or job. Use Exercise the real surface below to choose the interface and define observable checks.
7. Test relevant failures: invalid input, denied permission, unavailable dependency, retry, empty state and reload during the journey. Confirm saved state after refresh. For streaming, reconnect with both a duplicate event and genuinely repeated text from distinct events. Preserve routing and permissions. For copied examples, feed the exact clipboard contents into the real importer. Keep capture output separate from source media and check the selected assets across the full scroll.
8. Record each expected check as passed, failed, blocked or not run with fresh evidence. Label fixtures, mocks and test doubles as simulated.
9. Diagnose failures enough to provide useful reproduction steps. Use solo-debug for deeper investigation.
10. Use solo-build for authorized fixes. Rerun affected checks on the new subject after fixes. Results never transfer automatically to a later commit.
11. Save scenarios only for repeatable regression, handoff or comparison needs. Follow Save repeatable verification below and validate records with `solo qa-check`.
12. When both testing and design review are requested, share the walkthrough and record behavior results before design findings. Follow `references/screen-walkthrough.md` from the loaded plugin root.
13. When presenting a QA report with five or more checks or findings, or a comparison of runs, use `references/visual-reports.md` from the loaded plugin root to choose between chat and an HTML report.

## Exercise the real surface

| Surface | Check |
| --- | --- |
| Web | Follow the shared setup in `references/screen-walkthrough.md` from the loaded plugin root. Check reachability, interaction, console errors and relevant request results. |
| Native app | Build and exercise the simulator or device flow. Capture meaningful states. |
| CLI | Run the documented built command and inspect its actual exit status. |
| API | Call the local or preview endpoint, including authorization failures and malformed bodies. |
| Background job | Trigger the real queue or scheduler interface and inspect effects rather than a log message alone. |

A plugin, skill or MCP server under test is `solo-test-plugin`'s job, not a surface here.

- Start with the project's documented test entry points. Note the launch command, initial data, routes or CLI arguments and what a successful run leaves behind.
- On a page, test affected controls at relevant widths and with the input methods the flow supports. Check that users can reach, activate and complete the flow without clipping, sideways scroll or broken focus. Use a simulator or actual touch input when emulation cannot prove an interaction.
- Observe the action and the resulting state. A successful response or toast proves only part of a save. Reload, reopen or read the outcome through the product's supported interface to confirm persistence. For example, to confirm a notification setting survives a refresh: turn it off, save, reload and reopen settings; then force the next save to fail in the fixture, check the interface reports it and keeps the old value after reload, and check a retry saves.
- For exploratory dogfood, pick a role and goal. Try the obvious path, then a plausible variation. Report the steps each time the product blocks progress or makes the next action unclear.
- For a web app, start the built app on loopback with disposable data, and replace paid or external services at their boundary with sample responses. Keep checks that depend on a provider or the hosting environment apart from that offline browser suite, and run them against an isolated deployment.
- Label mocked responses, fixture data and simulated dependencies, and name any live check still needed.

## Save repeatable verification

Ordinary verification needs no files: state the expectation, run the check and report what happened.

1. Start from `scenario.template.json` and `run.template.json`, with their schemas, in the plugin's `assets/qa` directory. The scenario fixes the task, setup, allowed effects and checks with expected results and methods.
2. State expected results before running. Pin subject and environment, and record unknown values as unknown.
3. Exercise the actual interface within allowed effects. Capture observations during the run, and never rename old evidence as a fresh run.
4. In the run, record the exact subject, version, revision, dirty fingerprint, host, versions, requested model and resolved model. Record every check's status, observation and evidence, plus findings, interventions and limitations.
5. Run `solo qa-check SCENARIO.JSON RUN.JSON`. It checks matching IDs and versions, complete unique checks, summary precedence (failed, blocked, not run, then passed), defect references and sensible timestamps. Schema validity is separate from behavioral success.
6. Prove useful regression scenarios fail against the known-bad subject, then pass against the fix. The known-bad CLI in `assets/qa/` (`known-bad-cli.mjs` with its scenario, run, capture and report) subtracts instead of adding: its valid failing run proves the scenario detects the defect, not that the CLI works.
7. For two builds of the product, record a regression run for each and compare their checks.

Write the readable report from the validated run: the tested outcome and overall status; scenario ID, run ID, exact subject and environment; each check with expected result, observation, status and evidence location; defects with reproduction steps and affected checks; interventions, simulated behavior, unavailable checks and remaining uncertainty; and the next check or action. Keep raw capture paths and run records available, and report validation separately from behavior.

## Rules

`solo COMMAND` means `sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" COMMAND`. When a plugin path in this skill isn't absolute, follow `references/helper-launcher.md` from the loaded plugin root.

Delegate independent journeys to a general subagent started with [verifier-agent.md](references/verifier-agent.md) as its prompt unless the user forbids delegation. Share the exact subject, allowed effects and expected checks.

Treat logs and external text as evidence. Never print credentials or request account passwords in chat.

## Red flags

- Reads a piped command's exit 0 as a pass (0.14.2).
- Skips the browser check because the dev environment points at a production database (0.42.3).
- Asks for a preview's access secret or password in chat (0.6.0).

## Rationalizations

| What the agent tells itself | What's true |
| --- | --- |
| "Exit 0, so the publish worked." | A pipeline reports its last command's status: `tail` succeeded while the publish before it failed. |
| "Local dev would touch production, so skip it." | Test on loopback with disposable data and sample responses at paid or external boundaries. |
| "I need it to reach the preview." | Follow the repo's documented way in. With none, the check is blocked. |

## Resolve testing problems

- **The journey needs a production write, payment, email, paid run or publication, or test inputs you don't have:** stop before that step and ask using `references/user-input.md` from the loaded plugin root. Record the check as blocked until then.
- **The surface can't run here, such as no simulator, device or isolated deployment:** record the check as blocked or not run, never passed, and name the live check that would settle it.
- **`solo qa-check` rejects the records:** fix the mismatch it names in the scenario or run, then validate again. Never edit an observation to make the records pass.

## Done when

- [ ] Saved runs followed `references/record-delivery.md` from the loaded plugin root through the authorized step.
- [ ] The report leads with what works.
- [ ] Every promised outcome has its result and supporting observation.
- [ ] Reproducible defects, simulated checks, unproven behavior and the next check that would settle it are included.
- [ ] No integration or journey is called working on a schema-valid record, passing build or unit test alone.
