---
name: solo-prevent-mistake
description: "Removes the cause of a recurring project mistake. Use when the same wrong command, missed check or instruction conflict keeps happening. Not for a single unexplained failure (use solo-debug)."
argument-hint: "[recurring problem]"
allowed-tools:
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" config *)
  - mcp__plugin_sidecut-solo_solo__get_settings
---

# Prevent mistake

Start project work with `get_settings` as `references/settings.md` from the loaded plugin root says.

Fix one repeated problem at its cause and demonstrate the result. Prefer a check or setting that makes the correct action easy.

## Steps

1. Find at least two real instances in the conversation, Git history, task records or relevant usage evidence. Do not turn one mistake into an invented pattern.
2. Read the affected guidance, scripts and settings. Separate a bad rule, conflicting instructions, missing information and a check that is difficult to run.
3. Prefer removing harmful guidance, then an enforcing script or check, then a project setting. Use `solo-setup` for settings.
4. Add a short scoped rule only when structure cannot prevent repetition. Follow Keep a lesson below before saving one.
5. Implement through `solo-build` within this task. Remove contradictory material within scope instead of appending another warning.
6. Repeat the triggering task on safe fixtures and show that the mistake is prevented. Run the affected repository checks.
7. Handle additional recurring problems separately. Keep each cause, change and proof distinct; use separate PRs when the repository workflow requires them.

## Keep a lesson

Save a lesson only when someone reading the resulting code, tests and documentation would probably repeat the mistake or investigation. Effort spent does not justify another document. Use accepted review fixes, corrective commits and existing solution notes to confirm a lesson. Count repeated comments on one PR as one incident. Check whether the same cause could recur before promoting guidance.

1. Prefer an enforcing test, script, lint rule, type or setting.
2. Otherwise explain the trap beside its code or in the existing folder documentation.
3. Use one short line in existing repository guidance only when the earlier locations cannot solve it.
4. Replace incorrect guidance and remove obsolete instructions within scope. Do not stack caveats on stale rules.

## Rules

`solo COMMAND` means `sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" COMMAND`. When a plugin path in this skill isn't absolute, follow `references/helper-launcher.md` from the loaded plugin root.

Do not mine unrelated conversations, file tickets or create a backlog without authorization. Shared skills, global guidance and other repositories require scope the user actually granted.

Reuse permission already given for this task. Report changes outside that scope as recommendations until authorized.

## Red flags

- Fixes two named problems in one run and one PR (0.12.3).
- Adds a guard that asks for approval where the user approves every time (0.15.0).
- Forbids a command agents keep reaching for without naming the checked command that replaces it (0.15.0).
- Patches a heuristic again after each review finds a new gap, instead of redesigning around recorded state (0.42.0).

## Rationalizations

| What the agent tells itself | What's true |
| --- | --- |
| "The user asked for both." | The proven fix waited on the unproven one. Each problem needs its own cause, proof and PR. |
| "An extra prompt is safer." | The merge guard's ask stopped work even in Bypass mode and was approved 58 of 58 times, adding nothing where GitHub already required the checks. |
| "Forbid it outright." | Agents kept running the forbidden merge command until the rule named the checked command, `solo merge`, that does the job instead. |

## Resolve prevention problems

- **Only one instance turns up:** report it as a single incident and hand it to `solo-debug` instead of adding guidance.
- **The cause sits in global instructions, a shared skill or another repository:** recommend the change and leave it unmade until the user grants that scope.
- **The rerun on fixtures still shows the mistake:** the change missed the cause. Go back to step 2 before adding another rule.

## Done when

- [ ] The report names the repeated behavior and its cause.
- [ ] It names the concrete change and the rerun evidence.
- [ ] It keeps suggested changes apart from changes actually made.
