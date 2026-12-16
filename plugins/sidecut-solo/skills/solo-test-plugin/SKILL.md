---
name: solo-test-plugin
description: "Tries a plugin or skill in real host sessions and compares recorded runs. Use when asked to try or dogfood a plugin, check its skills start and do their job, or compare plugin versions or runs without it. Not for a product's interface (use solo-test-product)."
argument-hint: "[session or comparison]"
allowed-tools:
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" config *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" qa-check *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" qa-compare *)
  - mcp__plugin_sidecut-solo_solo__get_settings
---

# Test plugin

Start project work with `get_settings` as `references/settings.md` from the loaded plugin root says.

Record what a plugin actually contributed and limit conclusions to observed evidence. Keep version comparisons distinct from comparisons with no plugin.

A quick check of one skill goes straight to [Try it in a fresh session](#try-it-in-a-fresh-session). A controlled comparison or any run that spends starts only when the user asks for it by name or says yes.

## Try it in a fresh session

1. Load the plugin for one session in each host it ships to (`claude --plugin-dir`, an isolated Codex profile), never in the user's own configuration.
2. Send an ordinary request a user would type, without the skill's name. Record whether the right skill started on its own, a sibling started instead, or nothing did; then try the explicit slash command.
3. Check the result does the job the skill promises, through what it actually changed or returned, and note friction, skipped steps and user interventions.
4. Report each host's result separately and name a host you couldn't try as not run.

## Record and compare runs

1. Establish whether the request concerns one session, two plugin versions or plugin presence. Freeze outcome checks before controlled runs.
2. Record skill activations from the transcript: name, installed version and explicit, automatic or unknown invocation. Include other plugins that materially contributed. List helper commands, MCP tools or hooks that ran without a skill under `tools`, never as skills.
3. Treat optional usage exports as supporting evidence. A desktop slash command can appear proactive; the transcript decides how it started.
4. Record each check's status, observation and evidence. Note helpful steps, unused guidance, user interventions, friction and all limitations.
5. Use the installed templates under `assets/qa`. Save one scenario and run record per tested plugin in the record location set by the user or project.
6. Use `kind: "session"` for retrospective observations. Validate with the helper's `solo qa-check`; schema validity does not establish success or attribution.
7. For plugin-presence comparisons, freeze the same subject, prompt, host, model, tools and starting files. Run fresh with-plugin and without-plugin sessions. The same tools means both arms can load skills the host's way (in Claude Code, the Skill tool) and neither has connector tools unless the task needs them, then the same ones; compare the two tool lists before running.
8. Confirm the plugin is absent from the without-plugin session. Record `kind: "dogfood"`, matching pair identifiers and the actual comparison arms.
9. Run `solo qa-compare` only for that supported with-plugin and without-plugin contract. Report sample counts and observed differences, not universal causal claims.
10. For version comparisons, run each populated plugin version separately with matching scenario, host, model and starting tree. Label both versions accurately.
11. Record version runs as `kind: "regression"` without a comparison block. Validate each through `qa-check` and compare their checks in an external paired report.
12. Preserve authorized logging and redact secrets from saved evidence. Keep run logs, exact versions, command results, failures and cost or session counts.
13. Use `references/visual-reports.md` from the loaded plugin root when a paired report benefits from visible comparisons, keeping saved-record validation and attribution limits intact.

## Rules

`solo COMMAND` means `sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" COMMAND`. When a plugin path in this skill isn't absolute, follow `references/helper-launcher.md` from the loaded plugin root.

Never label a baseline plugin version without-plugin.

One retrospective session cannot establish what the plugin caused. Log useful observations while stating that attribution remains inconclusive.

Obtain a bounded allowance before new paid runs, and reuse the user's existing allowance.

Use throwaway fixtures for repeated runs. Do not replay production writes, payments, DNS changes or releases to create a pair.

## Red flags

- Reads `claude-proactive` in a usage log as an automatic pick, when the desktop app logs typed slash commands that way (0.11.0).
- Writes `run.json` from memory and checks it with a different validator instead of `solo qa-check` (0.31.1).
- Runs a pair whose arms had different tools: one arm couldn't load skills, or kept every connector and cost about ten times as much (0.66.26).

## Rationalizations

| What the agent tells itself | What's true |
| --- | --- |
| "The log says it was picked automatically." | The transcript decides how a skill started. A usage log is supporting evidence. |
| "qa-check can't run here." | It runs on Node.js without Bun. A record checked another way named a finding's `kind` as `type`. |

## Resolve comparison problems

- **The plugin shows up in the without-plugin session:** the pair doesn't hold. Record nothing as without-plugin and run a fresh session with the plugin absent.
- **`solo qa-check` refuses a record:** fix what it names and validate again before comparing. A record that passes still proves neither success nor attribution.
- **The user wants two plugin versions compared with `qa-compare`:** it doesn't compare versions. Record each as `kind: "regression"` and compare them in a paired report, as steps 10 and 11 say.
- **A paid run would go past the allowance:** stop before it and ask for more.

## Done when

- [ ] Saved runs followed `references/record-delivery.md` from the loaded plugin root through the authorized step.
- [ ] Validated records and retained logs show which skills ran, what helped and what was skipped.
- [ ] The report identifies sample counts, controls, costs and limits accurately.
