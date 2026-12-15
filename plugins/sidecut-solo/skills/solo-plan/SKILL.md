---
name: solo-plan
description: "Turns a settled change into ordered steps with checks. Use when the user requests a plan, wants to resume one, or authorized work needs sequencing. Not for choosing an approach (use solo-decide)."
argument-hint: "[change or existing plan]"
allowed-tools:
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" config *)
  - mcp__plugin_sidecut-solo_solo__get_settings
---

# Plan

Start project work with `get_settings` as `references/settings.md` from the loaded plugin root says.

Make the next action clear without making the user manage a process. Keep plans proportional to the decisions and risks they must carry.

## Steps

1. Recover the goal, settled decisions, permissions and existing work from the conversation, repository and current settings. Check old notes against code and Git history.
2. Read `.solo/config.toml` and `.solo/config.local.toml` when present, including `plans_dir`. Use `get_settings` when available.
3. Choose direct, brief or saved form as Choose the plan size below says. A small change needs a few sentences, not a document.
4. Define done through observable behavior and important failure cases. Inspect files and interfaces before naming them in steps. When a change crosses a boundary or affects shared behavior, follow Map the affected context below. If the project has context packs or standards pointers, follow `references/project-guidance.md` from the loaded plugin root, and cite each rule that shapes a requirement, decision or risk as `(pack: <id>, <path>)` on that line of the plan. When the change adds or renames a domain concept, route, table or top-level folder, send it through `solo-shape-domain` first, and name the glossary terms the plan uses.
5. Put the riskiest unknown first. Slice the work as below to deliver independently checkable outcomes rather than separate technical layers.
6. Give each step its changed files, dependencies and a check that can fail. When the work has a spec from `solo-design-spec`, name the requirement IDs each step covers and use its acceptance examples as checks. Mark parallel steps only when their results and files are independent.
7. Ask about unresolved decisions that change the plan now. Attach later decisions to the steps they block, with a recommendation. Follow `references/user-input.md` from the loaded plugin root.
8. Check requirement coverage, consistent interfaces and specific failure cases. Remove details an implementer can safely determine without the user.
9. For resumed work, follow Resume a plan below. Preserve completed work and constraints instead of replacing a still-useful plan.
10. Show the plan and first action. When the user's request asks to add or build a feature (not "plan only"), continue straight into `solo-build` in the same run unless the user asked to approve the plan first, an unresolved decision blocks the first slice, or the host is in Plan mode. If approval is required, use the user-input guidance and any native plan approval flow.

## Choose the plan size

Use the lightest form that lets the implementer begin without guessing. A file is not the default.

| Form | Use when | Contents | Location |
| --- | --- | --- | --- |
| Direct | One pass with no unresolved decision or material risk | Change, location and check | A few sentences in chat |
| Brief | Bounded work with at most one real decision | Ordered steps, files, checks and decision | Chat |
| Saved | The user requests a file or work must survive interruption or handoff | Goal, decisions, checked steps, risks and open questions | The plans folder below |

Large changes involving authentication, money, migrations or public contracts usually need a saved plan. A small risky change can remain brief with its risk stated. Save a plan in the first of these that applies, and say where it went:

1. The folder the user's request names.
2. `plans_dir` from Solo settings. A relative path is read from the checkout. A folder outside the repo, such as one that holds plans spanning several repos, comes only from `.solo/config.local.toml` or `~/.config/solo/preferences.toml`.
3. The repository's existing plans folder.
4. `docs/plans/`.

Do not keep duplicate plans in task lists.

Open a saved plan for the user as well. When the host can publish a document artifact, publish the plan's text as one and put its link on the plan's second line as `Page: <link>`. On a later run, update that page instead of publishing a new one. The file stays the source; the page is the copy the user reads. If the host has no such tool, give the file's path in the reply.

A saved plan defines the goal and observable completion checks; records settled choices, rejected alternatives and reasons; lists changes, locations, dependencies and checks for each step; names material risks and how the plan contains them; and lists only decisions requiring the user, with the step each blocks.

For example, "Plan only: change Buy now to Get started" stays in chat: inspect the hero component and its rendered label, change the confirmed label, inspect the rendered page and run any affected check. No saved plan or new test is needed.

## Map the affected context

Keep a short, read-only map in the existing plan or task record, so another session can pick the work up from it.

1. Start with the nearest repository instructions and the relevant acceptance criteria. Find the normal entry point and one comparable implementation.
2. Trace direct callers and downstream consumers. Check public exports, shared types, schemas, routes, migrations or settings where they form part of the contract.
3. Name the tests or user journeys that cover these paths. Mark unverified consumers and missing coverage, then put risky unknowns early in the plan.
4. Record paths and why they matter. Open additional files when a consumer, failure or requirement calls for them. Keep full logs and unrelated source out of the plan.

A changed public route can affect inbound links, an authentication redirect and the cold-start journey. Trace those paths before deciding what to edit.

## Slice the work

1. Put the riskiest unknown first so a failure changes the plan early.
2. Order remaining outcomes by dependency. Keep the product working after each step.
3. Deliver a thin path across the necessary layers, such as joining a waitlist through its form, endpoint and storage.
4. Split a step that combines unrelated areas or cannot describe its check briefly. Fold uncheckable scaffolding into the outcome that needs it.
5. Name any temporary breakage and the step that repairs it.

A check names the command and expected result, or an observable behavior. For a bug, reproduce failure before the fix. For example, submit the same email twice and confirm one stored row plus an already-registered message. Avoid vague checks such as works correctly.

Split work for parallel steps only when they share neither files nor required results. Define any shared interface before splitting its independent consumers. Leave function bodies to implementation. Name exact signatures only when requirements or inspected interfaces actually constrain them.

For example, a waitlist on the existing Postgres database: confirm the database and admin guard, then plan visitor signup first, owner access second and export third. Each outcome names its files and check: duplicate signup stores one row, invalid input fails and signed-out users cannot see the owner list.

## Resume a plan

1. Locate the named plan, task record or plans folder (`plans_dir` when set).
2. Confirm claimed progress using code, Git history and focused checks. A checked box is evidence to verify, not proof.
3. Preserve the goal, settled decisions and constraints. Start from the current diff and active failure. Keep the relevant spec, affected paths and last useful check result. Drop superseded attempts and verbose logs.
4. Explain steps that became unnecessary instead of silently dropping them. Give the next step and its check. Keep a sound plan rather than rewriting it.
5. If the task uses a saved plan or Solo record, preserve the next action, outstanding decisions, checkout and head, changed paths, and check results there. Tie verification to the state it exercised and rerun it when that state changes.
6. Edit in place only for the same task.

For example, a handoff says the first two waitlist steps are complete. Code and tests show signup works but the owner page lacks its admin guard. Continue with the guard and its signed-in and signed-out checks, keep Postgres and the no-email decision, keep the export step and correct the stale completion claim.

## Rules

`solo COMMAND` means `sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" COMMAND`. When a plugin path in this skill isn't absolute, follow `references/helper-launcher.md` from the loaded plugin root.

A plan-only request changes no code or configuration. Edit a saved plan only within the requested planning scope.

Do not reopen a settled choice without evidence that it cannot work. Do not overwrite another task's unfinished plan.

## Red flags

- Asks where a plan goes when the repo has no plans folder, instead of using `docs/plans/` (0.5.0).
- Leaves a plan saved before its repo existed outside that repo once the repo exists, when no `plans_dir` keeps it there (0.2.1).
- Saves a plan in the repo when the user or `plans_dir` named another folder (0.50.0).
- Leaves an open question with no recommended answer or no step it blocks (0.9.0).
- Saves a plan only to disk when the host could publish it, so the user opens each plan by hand (0.65.3).

## Rationalizations

| What the agent tells itself | What's true |
| --- | --- |
| "There's no plans folder." | Use `plans_dir` when set, else `docs/plans/`, and say so. A plan saved before its repo existed moves in once it does, unless `plans_dir` keeps plans in a shared folder. |
| "Build can decide." | Build then decided quietly. Attach each open question, with a recommendation, to the step it blocks. |

## Resolve planning problems

- **Several plausible plans match "continue the plan":** ask which one, naming each with its location and last change.
- **A handoff claims steps that the code doesn't show:** plan from what the code and checks prove, and say which claim was stale.
- **The target repository doesn't exist yet:** keep the plan in the task record's next step or ask for a temporary location. Move it into the new repository when a natural location exists, and remove the original only when this task owns it and no other repository tracks it.
- **Another task's unfinished plan sits where this one would go:** leave it unchanged and save this plan beside it.

## Done when

- [ ] Every requirement has a step.
- [ ] Every step has a check.
- [ ] The plan names its riskiest unknown and remaining decisions.
- [ ] It names its saved location when it has one.
- [ ] A saved plan is open as a page, or the reply says the host has no way to publish one.
