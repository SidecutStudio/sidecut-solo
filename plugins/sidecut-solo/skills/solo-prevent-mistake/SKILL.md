---
name: solo-prevent-mistake
description: "Removes the cause of a recurring project mistake. Use when the same wrong command, missed check or instruction conflict keeps happening. Not for a single unexplained failure (use solo-diagnose-problem)."
argument-hint: "[recurring problem]"
allowed-tools:
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/server/data/helper/solo" config *)
  - mcp__plugin_sidecut-solo_solo__get_settings
---

# Prevent mistake

Before project work, run `solo config` for the target checkout. If `setup_needed` is true, pause and invoke `solo-configure-project` for first-run setup. Follow `server/data/settings.md` from the loaded plugin root.

Fix one repeated problem at its cause and demonstrate the result. Prefer a check or setting that makes the correct action easy.

## Steps

1. Find at least two real instances in the conversation, Git history, task records or relevant usage evidence. Do not turn one mistake into an invented pattern.
2. Read the affected guidance, scripts and settings. Separate a bad rule, conflicting instructions, missing information and a check that is difficult to run.
3. Prefer removing harmful guidance, then an enforcing script or check, then a project setting. Use `solo-configure-project` for settings.
4. Add a short scoped rule only when structure cannot prevent repetition. Follow Keep a lesson below before saving one.
5. Implement through `solo-build-change` within this task. Remove contradictory material within scope instead of appending another warning.
6. Repeat the triggering task on safe fixtures and show that the mistake is prevented. Run the affected repository checks.
7. Handle additional recurring problems separately. Keep each cause, change and proof distinct; use separate PRs when the repository workflow requires them.

## Keep a lesson

Save a lesson only when someone reading the resulting code, tests and documentation would probably repeat the mistake or investigation. Effort spent does not justify another document. Use accepted review fixes, corrective commits and existing solution notes to confirm a lesson. Count repeated comments on one PR as one incident. Check whether the same cause could recur before promoting guidance ([Compound Engineering project guidance](https://github.com/EveryInc/compound-engineering-plugin/blob/main/skills/ce-setup/references/project-docs.md)).

1. Prefer an enforcing test, script, lint rule, type or setting.
2. Otherwise explain the trap beside its code or in the existing folder documentation.
3. Use one short line in existing repository guidance only when the earlier locations cannot solve it.
4. Replace incorrect guidance and remove obsolete instructions within scope. Do not stack caveats on stale rules.

## Rules

Do not mine unrelated conversations, file tickets or create a backlog without authorization. Shared skills, global guidance and other repositories require scope the user actually granted.

Reuse permission already given for this task. Report changes outside that scope as recommendations until authorized.

## Resolve prevention problems

- **Only one instance turns up:** report it as a single incident and hand it to `solo-diagnose-problem` instead of adding guidance.
- **The cause sits in global instructions, a shared skill or another repository:** recommend the change and leave it unmade until the user grants that scope.
- **The rerun on fixtures still shows the mistake:** the change missed the cause. Go back to step 2 before adding another rule.

## Done when

The report names the repeated behavior, cause, concrete change and rerun evidence. It distinguishes suggested changes from changes actually made.
