# Changelog

## [0.68.5] - 2026-12-28

Clarify how review tiers and host model pins work, and document the production repository map.

## [0.68.4] - 2026-12-16

Solo now gives fresh reviewers a pinned range instead of a long conversation. Reviewers report gaps that affect the decision and leave unrelated checks out.

## [0.68.3] - 2026-12-16

At the deep review limit, Solo shows the last finding count and the size of the fix. An extra full review needs a recorded reason alongside owner approval.

## [0.68.2] - 2026-12-16

Linked worktrees now reuse the main checkout’s reviewer model and effort choices unless overridden locally.

## [0.68.1] - 2026-12-16

Bring production Solo up to parity with the Bun lab (`0.68.1`–`0.68.6`): worktree-adoption cleanup, separate plan/spec delivery checks, pre-dispatch review readiness, Bun-flag script checks, QA run delivery, and comparable-example decision checks.

### Added

- `solo review-ready` (`src/helper/review/readiness.ts`) and `checkReviewPlan` verify a clean tested head, passing targeted checks, and research with checks for declared risks before dispatching a delivery review, and stop at the `deep_review_rounds` limit.
- `solo inventory --source --base --document` (`documentStatus` in `src/helper/git/git.ts`) compares committed plans and specs across separate histories, including squash merges.
- `specCoverage` returns `manualMapping` guidance with unknown completion when a specification format has no recognized requirement IDs.
- `plugins/sidecut-solo/references/record-delivery.md`, `plugins/sidecut-solo/references/review-readiness.md`, and `plugins/sidecut-solo/skills/solo-review-code/references/readiness.md` guide QA record delivery, risky-operation research, and pre-dispatch readiness.

### Changed

- Worktree-adoption tasks (`adoption_only`) automatically finish when the last adopted worktree is removed or superseded while keeping ongoing tasks open.
- `solo docs-check` parses script names after Bun runtime flags (`--bun`, `-b`, `--silent`), and settings references explain `move_needed` migration directly.
- `solo-decide`, `solo-design-spec`, `solo-shape-domain`, `solo-research`, `solo-build`, and `solo-test-product` test comparable working examples before settling interactions and route disputed controls to focused research.

## [0.68.0] - 2026-12-15

Check the running plugin after updates, trace requirements into plans, find gaps in QA runs, inspect delivery through publication and find browser drivers before a walkthrough.

## [0.67.3] - 2026-12-15

Follow a contact sheet app from specification through planning, delegation, screen review and release checks. A separate concert checkout example covers a late payment that arrives twice.

## [0.67.2] - 2026-12-15

Design specs now trace full-stack requests through services, data and recovery. Backend-only work can skip screenshots.

Screen reviews and product tests can use agent-browser or Playwright CLI for the same walkthrough, from the first interaction through screenshot inspection and a reload.

## [0.67.1] - 2026-12-14

Rebuilt the MCP server bundle and third-party license notices for `@modelcontextprotocol/server` 2.5.0 alongside minor devDependency bumps (`@types/node` 26.6.12, `knip` 6.55.0, `lefthook` 2.3.2).

## [0.67.0] - 2026-12-14

Solo can write a spec another agent builds from, and delegate the build: `solo-design-spec` and `solo-delegate`.

### Added

- `solo-design-spec` writes one maintained spec per area: scope lines for server and data and for appearance from the user's answer, numbered requirements that each give the starting state, action, result, edge cases and persistence with an observed, inferred, decided or open status, Coverage of screens and routes, acceptance examples, screenshots with measured values, numbered open questions and decisions, and revisions that never renumber. Ships a template and a worked waitlist example.
- `specs_dir` setting (template version 4) lets a repo, local override or personal preferences file choose where `solo-design-spec` saves specs, with the same repo-boundary rules as `plans_dir`.
- Bundled `plugins/sidecut-solo/scripts/capture-styles.cjs` from Sidecut engines (`design-capture` and `design-capture-collector` at `v0.4.0`) captures a screen PNG and its `.styles.json` measured computed styles for `solo-design-spec`.
- `solo-delegate` packages part of a spec for another agent: a self-contained builder prompt, held-out acceptance examples kept from the builder, and `PROGRESS.md` and `QUESTIONS.md` report files in a hand-off folder under the Git common directory. Questions and the builder's own decisions go back into the spec each round, and each slice is checked with `solo-test-product` against the spec's and the held-out examples. Ships a prompt template and a worked round.

### Changed

- The `solo` router, `solo-plan` (steps cite requirement IDs and use acceptance examples as checks) and the orchestration guide point at the new skills.

## [0.66.39] - 2026-12-14

`solo-review-screens` triggers on rendered-screen, layout, label, and accessibility review requests even before a URL or screenshot is attached.

### Fixed

- Updated `solo-review-screens` description so agents load the skill and run its missing-preview handoff instead of refusing early.

## [0.66.38] - 2026-12-14

Ships the optional read-only standalone CLI (`solo`) staged on Node 24 for terminal reads and disconnected MCP.

### Added

- `src/cli.ts`, `src/summary.ts`, and `scripts/stage-cli.ts` (`npm run stage:cli`) stage a standalone `solo` executable (`status`, `inventory`, `config`, `doctor`, `checks PR`, `help`, `version`) restricted to read-only helper commands (`SOLO_CLI_LOCAL=1`).
- `plugins/sidecut-solo/references/cli.md` documents the optional standalone CLI, linked from `references/tools.md` and `skills/solo-list-work/SKILL.md`.

## [0.66.37] - 2026-12-14

`solo-write` rewrites an existing README using only the facts already in it when a repository has no source code yet.

### Fixed

- Added guidance in `solo-write` to tighten an existing README from its own facts rather than refusing to edit when no source code exists yet.

## [0.66.36] - 2026-12-14

`solo-write` and `solo-review-screens` now guide and verify visual READMEs with custom color-coded SVGs and mobile-safe layouts.

### Added

- `solo-write` documents visual README SVG sizing (`<=880px`), 2×2/vertical mobile-safe layouts, symmetrical pill padding, wrapped lists over wide tables, and browser verification.
- `solo-review-screens` checks visual READMEs and SVGs for cramped pill padding, overlapping boxes, wide horizontal diagram shrinking, and mobile table clipping across light and dark themes.

## [0.66.35] - 2026-12-14

`solo docs-check` skips package-script checks on lines that name another repository (`other-repo's \`npm run ...\``), matching its existing path rule.

### Fixed

- `solo docs-check` no longer reports a missing `package.json` script when the line explicitly names another repository.

## [0.66.34] - 2026-12-12

Reviews fit the change: small edits get a light pass, mixed changes are reviewed area by area, and Solo's own guards always get a deep one. Delivery works better in cloud sessions, and five new MCP tools read reviewer models, task state, permission, QA runs and sub-agent briefs.

### Added

- Five MCP read tools, each standing in for one read-only helper command: `get_review_models` (`solo models`), `get_task_state` (`solo resume --peek`), `get_task_authorization` (`solo authorization`), `get_qa_run_problems` (`solo qa-check --json`) and `get_subagent_brief` (`solo brief`). `references/tools.md` lists them.
- `solo resume --peek` compares a task record with Git without a lock, a folder or a save, so reading a task never marks it for reconciliation. `solo qa-check --json` prints `{ consistent, problems, notes }`.
- `solo user-facing` lists review areas: each changed file under the level it alone calls for, with the reason. The change's level stays the highest area's, so nothing gets a weaker review. `solo-review-code` briefs the deep tier on the deep areas only and gives standard and light areas their own pass, and `solo review` refuses a deep review whose notes don't say a deep area was covered at deep.
- `solo gate`, `solo merge` and `solo automerge` take `--requires-tag OWNER/REPO@TAG`, repeatable, for a merge that waits on another repository's release. Each tag is read over REST, and a missing or unreadable one refuses with the wait as the next step.
- `solo authorization` reports `publication_inference`: the workflows in `.github/workflows/` that run after a merge into the base branch and tag, release, publish or deploy. It is evidence, never the answer, and says `unknown` rather than `none` when it finds nothing, since it can't see reusable workflows, scripts or a host's own Git deploys.
- A neutral `.plugin/plugin.json` and a `.cursor-plugin/plugin.json` sit beside the host manifests. Cursor gets the skills only; its hooks and MCP handling aren't checked.

### Changed

- Review levels fit small changes. Prose, docs, lockfiles and images are light, and so is a change of 10 lines or fewer in one or two files. Instruction files (AGENTS.md, CLAUDE.md, GEMINI.md), a pack's rules, plugin commands, skills, agent prompts, the references skills read, specifications, SECURITY.md and a `package.json` edit without a lockfile stay standard at any size, and a binary file is never a small change.
- A `.solo/config.toml` change is judged by parsing the file before and after with smol-toml, the parser Solo reads it with. Moving only a pack `ref`, an integration or a writing setting is no longer deep; any guard key, a multi-line string or moved header that hides one, or a side that doesn't parse still is.
- Solo's own guard code is deep by path: `src/helper/review/`, `src/helper/delivery/`, `src/helper/settings/`, `src/helper/git/`, the task record (`src/helper/task/state.ts`), the reviewer-model table (`src/helper/project/models.ts`), `src/helper/solo.ts`, the MCP server (`src/server/index.ts`), hooks, the review-change workflow, the launcher, the bundles, and a tracked `.solo/config.local.toml`.
- `solo user-facing` no longer asks for a design review of Markdown nothing renders, such as agent instructions, pack rules, READMEs and docs. DESIGN.md and Markdown in pages, public, content, email, template, blog and locale folders still count.
- The turn guard reads a branch's PR over REST instead of `gh pr view`, so it sees auto-merge set outside Solo where GraphQL is refused, as in Claude Code on the web. It finds a fork's PR by the upstream remote's owner; when the remote names no owner, it matches a recent PR by head branch only when that PR's head is the branch's pushed tip. It asks only for the PR fields it reads, so a long list of recent PRs still fits in one read.
- The session-start notice names unanswered new settings once per repository instead of at every session start.
- `solo-ship` is shorter for a plain merge. Recovering interrupted work, repairing a failed check, automerge, stacked PRs and cleanup each moved into a reference the skill opens when that case comes up.

### Fixed

- A refused `solo push` whose output shows the session's network proxy refusing a host ends with a `next` naming the hosts: allow them in the session's network settings, never skip the hook.
- After a compaction, the session context takes a `scripts/solo` launcher only when Solo's bundled helper sits beside it, so another program called `solo` isn't taken for Solo's.
- On Windows, the MCP server and the launcher set `NoDefaultCurrentDirectoryInExePath`, so Git and the host CLIs run from PATH, never a same-named program in the project being read.

## [0.66.33] - 2026-12-11

### Added

- A Windows workflow, started by hand, runs `npm run check` on GitHub-hosted Windows, free while the repo is public.

### Fixed

- Solo works on native Windows with Git for Windows. The helper names its own path with forward slashes, so the command a skill or brief prints runs the same in sh, PowerShell and Git Bash.
- After a compaction, the session context finds the helper when a skill ran it from a Windows path (`sh "C:/…/scripts/solo"`, either slash), and counts a `bin/solo` only when Solo's bundled helper sits beside it.
- A timed-out `solo run` stops the command's whole process tree on Windows too, while the command still runs.
- `solo run` starts npm, npx and other `.cmd` commands on Windows, passing each argument whole, and finds a command path from the repo it runs in. It used to fail to start them and leave the task needing reconciliation. cmd.exe can't pass `%` or a line break unchanged, so `solo run` refuses those arguments for a `.cmd` command, and a `.cmd` file whose own path holds `%`, before anything runs.
- Worktrees Solo creates or adopts on Windows are recorded with the drive letter and folder names in their real case, as Git prints them, so a worktree made from `c:/…` still matches.
- `remote-state --version-path` refuses a path that leaves the repository through a Windows `..\`.
- Paths Git prints (`C:/…`) are compared in the platform's own form, so task records, handoffs and worktree checks match on Windows.
- `solo docs-check` and `solo packs` name repository paths with forward slashes on Windows, and docs-check lists files in Git's order in a folder that isn't a checkout.
- The turn guard sees a skill loaded through a Windows path or PowerShell's `Get-Content`.
- The missing-record error names the task, not the record's file path.

## [0.66.32] - 2026-12-11

### Fixed

- A damaged `solo-branch-pr.json` no longer switches the turn guard off: entries that aren't the shape it writes are set aside, and the handoff check runs as usual.
- The turn guard writes that file only when its contents change, so a branch with no handed-off PR leaves none behind.

## [0.66.31] - 2026-12-11

### Fixed

- The merge guard reads a command with the shell's quotes and backslashes taken out, so `\gh pr merge`, `g''h`, `mer''ge`, `"merge"` or `$'merge'` no longer slip past it, and it counts `pr` flags before `merge` (`gh pr -ROwner/Repo merge 5`, `gh pr -b 'a b' merge 5`). A merge in another repository still passes only as plain `gh` on its own.
- A command a host sends as an argument list keeps each argument whole, so text inside one (`--body "x -R other/x"`) can't read as a flag.
- The Git hooks guard catches a flag split by quotes, such as `--no-'verify'`. A search for one of these flags now goes in a file too.

## [0.66.30] - 2026-12-11

### Fixed

- The turn guard drops a publish record a day old, or one with no readable time, before anything else, so a record it had already refused twice no longer lingers.
- `solo wait-runs` refuses a publish record whose repository isn't a plain GitHub `owner/name`, instead of passing it to gh.

## [0.66.29] - 2026-12-11

### Changed

- A merge wait now makes about half the GitHub requests per read: it reads the PR once, keeps the required check names it found for the whole wait, and takes the auto-merge and label state from the same REST read instead of a separate `gh pr view`. Its default gap between reads is 60 seconds, up from 30.
- The Stop hook asks GitHub about a PR it already holds a handoff record for once a minute per branch and head, not once a turn. Any other answer is asked again at once.

### Fixed

- `solo wait-merge` and `solo automerge` no longer exit on GitHub's "API rate limit exceeded" or secondary rate limit. They say "GitHub is limiting requests; waiting Ns" on one line, wait as long as GitHub's `retry-after` or `x-ratelimit-reset` header says (else 60 seconds, then 120 and 240 on repeats), poll half as often from then on and keep waiting until their timeout. A wait the limit outlasts ends as a `timeout` that says to run it again.

## [0.66.28] - 2026-12-11

### Fixed

- The merge guard lets a merge in another repository through only when that merge is the whole command, run as plain `gh`, with no backslash or carriage return anywhere. A backslash-newline, a function or PATH change earlier in the command, or `./gh` could make the shell merge this repository while the guard read another. Turning auto-merge off passes the same way, on its own as plain `gh`, and zsh's `^` glob or a leading `=` refuses. An ssh alias remote with a one-letter host now counts as this repository too.

## [0.66.27] - 2026-12-11

### Added

- A Git hooks guard: in a repo with Solo settings, Claude Code, Codex and Antigravity refuse a shell command that would skip Git hooks (`--no-verify` or a prefix git accepts, `git commit -n`, a hook manager's off switch or skip list such as `LEFTHOOK=0`, `HUSKY=0` or `SKIP=`, `lefthook uninstall` or `husky uninstall`, or setting or unsetting `core.hooksPath`), so a failing hook gets fixed rather than skipped. Reading `core.hooksPath`, or searching for it, still works. Like the merge guard it checks words, so a message that only mentions one of these goes in a file.

## [0.66.26] - 2026-12-11

### Fixed

- solo-test-plugin's paired runs now spell out "the same tools": both arms can load skills the host's way, neither has connector tools unless the task needs them (then the same ones), and the two tool lists are compared before running.

## [0.66.25] - 2026-12-11

### Fixed

- The merge guard no longer refuses a merge in another repository. A command passes when each merge in it is a plain `gh pr merge` with its own `-R` or `--repo`, or a `gh api` merge of `repos/O/N/pulls/N/merge`, read the way gh reads its flags, and every repository it acts on is one that none of the checkout's remotes point at. A merge in this repository, one that names no repository, or one in a checkout whose GitHub remotes can't be read is refused as before.

## [0.66.23] - 2026-12-11

### Fixed

- The `--blocking-findings` help on `solo review` and `solo merge` says it takes a whole number, 0 when none, instead of only naming the findings.

## [0.66.21] - 2026-12-10

### Changed

- One table, `references/tools.md`, now pairs each need with its Solo tool and the helper command to run where the host has no Solo tools. Skills call the tool and point to the table instead of repeating the command beside it.

## [0.66.20] - 2026-12-10

### Fixed

- `solo packs --diff` no longer lets a ref that starts with a dash reach Git as an option. A value such as `--output=FILE`, on either side of `..`, made `git diff` write that file. It now refuses such a ref before any Git call, and every `git diff` it runs puts `--end-of-options` before the refs. The `list_pack_rules` tool already refused such refs.

## [0.66.19] - 2026-12-10

### Fixed

- After a merge that publishes, a turn no longer ends while nothing waits on the release or tag the merge commit starts. `solo merge`, `solo automerge` and `solo wait-merge` record such a merge (publication effect `automatic`) for the turn guard, and their `next` names the new `solo wait-runs MERGE_COMMIT`. It waits for every workflow run on that commit to finish with none new for a while (a release that runs after the checks starts only once they finish), names each run that didn't pass, and clears the record. The turn guard holds the turn on that record, as it does on a handoff, until a live `wait-runs` watches it. `wait-runs --stop-waiting REASON` gives up for a run that waits on the user, and the guard drops a record a day old.

## [0.66.18] - 2026-12-10

### Fixed

- `solo remote-state --version-path` now also refuses a version that another open pull request into the default branch already sets in the same file, naming that PR. The PRs are read from the remote's own GitHub repo; push first, since its own PR is known by its head commit or branch. Two PRs that bump to the same version both passed the base-branch check, and the second to merge published nothing new. Its own PR doesn't count. When the remote isn't on GitHub, or GitHub or those PRs can't be read, it says their versions went unchecked and adds `open_prs: "unchecked"`.

## [0.66.17] - 2026-12-10

### Fixed

- `solo review` now holds each record to the level its diff calls for: the same suggestion `solo user-facing` makes, with the `review` setting applied.
  - A whole review is measured from the merge target.
  - A fix diff is measured from the change's last review by someone other than the agent, so same-agent fix-diff passes add up. It is measured against the last reviewed commit replayed onto the change's current base, so a merge of the base branch adds none of the base's own files, and it never calls for more than the whole change.
  - It refuses a stated level below that, and a same-agent review where the diff calls for standard or deep.
  - When Git can't read the diff, as in a shallow clone, it refuses until the history is fetched.
  - `solo merge` and `solo automerge` apply the same rule to the saved record they rely on, older records included, and `solo merge` also applies it to inline reviews.
  - The owner's recorded approval (`--owner-approved`) still lifts each refusal.
  - Four records showed same-agent reviews passing the gate on changes that needed an independent reviewer.

## [0.66.16] - 2026-12-10

### Fixed

- When `solo merge` refuses a checkout with uncommitted files, or one whose HEAD isn't the PR head and no other worktree has it, the refusal now names the way out: make a clean worktree of the head with `solo worktree <new folder> --task <id> --ref <head>` and run the merge there. Before, they named no route, and recorded sessions stalled there.

## [0.66.15] - 2026-12-10

### Added

- Three more read tools stand in for the helper commands agents run most that had none: `get_docs_problems` (`solo docs-check`), `list_pack_rules` (`solo packs`, with `files` or `diffBase`/`diffHead`; it reads packs from other repositories from Solo's cache only and never fetches, since a pack's source comes from repository content) and `list_retired_names` (`solo retired-names`). The docs and packs tools return the report when it finds problems, rather than an error. The server instructions name all three.

## [0.66.13] - 2026-12-10

### Changed

- `get_settings`, `get_work_state` and `get_pr_checks` load at session start instead of waiting behind the host's tool search. Claude Code reads each tool's `anthropic/alwaysLoad` mark, and Antigravity reads the `eager` list in the plugin's `mcp_config.json`. A deferred tool cost the agent a search before its first call, while the helper took none, and agents almost never searched. Codex offers plugins no such switch, so there they stay behind tool search.

## [0.66.11] - 2026-12-10

### Fixed

- Agents now reach for Solo's MCP read tools before the helper's read commands. On every host, a plugin's tools load only after a search or a file read, and the shell doesn't, so the old wording, which named the helper first, won.
  - Every skill opens with `get_settings`. The settings guide maps each read to its tool (`get_work_state`, `get_pr_checks`, `list_merged_branches`, `get_user_facing_changes`) and says to load a deferred tool by name through the host's tool search. The helper stays the fallback, and for every change.
  - The server instructions say, within their first 512 characters and under 1,000 bytes, to call these tools rather than the helper's config, inventory, checks, merged or user-facing commands.
  - Each read tool's description opens with when to use it and names the helper command whose data it returns.
  - The session-start line names `get_settings` for a stale model pin.

## [0.66.10] - 2026-12-10

### Fixed

- solo-setup no longer offers a `docs` check in the committed `.solo/config.toml`, where its command would carry this machine's helper path; it offers one only in the ignored `.solo/config.local.toml`.

## [0.66.9] - 2026-12-10

### Added

- `solo config --explain` lists every setting with the value in use, where it came from (the repo, a local or personal file, or the default), its default, what it does, and any value a higher layer hides, such as a repo `review_tier` over a personal one. solo-setup reads it first and builds its comparison table from it.

## [0.66.8] - 2026-12-10

### Fixed

- `solo automerge` and `solo merge` on a draft PR say it's a draft and name the step that readies it, `gh pr ready PR`, instead of reporting an unclear merge state. `solo automerge` refuses a draft at once, without waiting for checks its workflows may never start.

## [0.66.7] - 2026-12-10

### Fixed

- solo-setup stops at its comparison table until the user answers it: `--write`, hand edits to settings or a pack ref, instruction edits and commits all wait for that yes. A request to set up or refresh the settings no longer counts as the yes.
- `solo config --init`, `--migrate` and `--refresh` say in `next` that nothing is written yet and that `--write` waits for the user's yes to the diff shown; `--answer` says the user's reply to the setting's question is that yes. Hands-off runs stop at the table too.

## [0.66.6] - 2026-12-10

### Fixed

- `solo merge` on a stacked PR that GitHub already merged into the branch below it now refuses and says the change isn't on the base branch yet, instead of recording it as delivered.
- A merge seen by `solo wait-merge` or `solo automerge` finishes a task record only when `solo automerge` handed off that reviewed head, and without `--task` only in the worktree that handed it off; a record awaiting reconciliation keeps that state.

## [0.66.5] - 2026-12-10

### Fixed

- `solo wait-merge` and `solo automerge` no longer say "checks pending" at a timeout when every required check passed: they name the checks still running, or say GitHub hasn't merged the PR yet and where to look.
- `solo merge` on a PR GitHub already merged at the reviewed head records the merge instead of refusing with "PR is not open"; merged at any other head, it says to find out what merged and reconcile.
- A merge `solo wait-merge` or `solo automerge` sees at the reviewed head now finishes the task record, so an auto-merged task no longer holds up the next merge in another worktree.

## [0.66.4] - 2026-12-10

### Fixed

- `brief` tells a subagent that its launcher path is where the plugin is installed now, and that if the path is gone, it should ask its parent for a fresh brief rather than search for another copy. A test pins `brief` to stdout only.

## [0.66.3] - 2026-12-10

### Fixed

- The `solo` skill names `hands-off.md` by its full path in the plugin root, so agents no longer look for it in the skill's own folder.
- A new section or screen inside an existing product now goes to `solo-decide` for design directions from every entry point. It gets a lighter pass: no outside research, and each direction built from the product's own design system or current screens.

## [0.66.2] - 2026-12-10

### Fixed

- `cleanup` no longer refuses a worktree because of ignored package installs, build output or caches (`node_modules`, `dist`, `.output`, `.next`, `.venv` and the like). Local settings and databases among them (`.env*`, `*.sqlite`, `*.db`) still count, except inside installed packages. When only other ignored files remain, the refusal names `git clean -fdX`.
- `cleanup` without `--task` uses the task that holds the worktree. Under a task with no record of it, the refusal names the task that holds it and the exact command. `worktree` reports the task it recorded under.

## [0.66.1] - 2026-12-10

### Fixed

- `worktree` checks `--ref` before it starts anything. A ref that isn't a commit gets an error naming origin's default branch to pass instead.
- `worktree` takes `--goal`, and without it the task's goal names the ref it started from.
- `worktree` returns the install command to run next when the new checkout has a lockfile (npm, pnpm, yarn, bun, uv, poetry or bundler), so hooks that need packages don't fail the first push.

## [0.66.0] - 2026-12-10

### Added

- A `publication_effect` setting (`unknown` or `automatic`) says a repo's merges may publish, so `authorization`, `merge` and `automerge` no longer report it as unknown there. There is no standing `none`: a PR can add publishing, so that answer is still given merge by merge. It is the newest settings key (template version 3), so `solo config` asks existing repos about it once.
- `start --task NAME` keeps the user's merge permission answers (`--authorized`, `--publication-authorized`, `--publication-effect automatic`) for 12 hours, and every `authorization`, `gate`, `merge` and `automerge` under that task uses them. A hands-off run over several PRs gives its answers once instead of failing a first try on each PR. `answered_by` names the task, when the answers were given and for which goal; `start` refuses `--host-scope` (each command gives it) and `--publication-effect none` (each PR answers it); and a worktree's default record keeps none of them.

## [0.65.13] - 2026-12-10

### Added

- `solo handoff <pr> --to <session>` passes the wait on a PR handed to automerge to another session. The turn guard here then lets the turn end, so two sessions don't both run `wait-merge` on one PR; with `--worktree <path>`, the guard in that session's worktree holds it instead. Before, a session that gave its PR to another was held at every stop until it waited on the merge itself.

## [0.65.12] - 2026-12-10

### Fixed

- `merge` no longer refuses a task record that is behind only the branch's own commits. With the same branch, a clean tree and the record's head an ancestor of HEAD, it moves the record up and notes it; before, it said "resume and reconcile" and then `reconcile` refused without `--found`.
- When `merge` does refuse a changed or uncertain record, it names the exact `resume` and `reconcile --found` calls, and `reconcile` says what `--found` should hold.
- A failed merge call now reads the PR once before giving up. Merged at the checked head counts as the merge; an empty reply from GitHub with the PR still open is retried once; otherwise the refusal says whether the PR is still open (retry after reconciling) or merged elsewhere. Before, it said only "Merge did not confirm success" and left the next step to the agent.

## [0.65.11] - 2026-12-10

### Fixed

- `review` refuses placeholder notes such as `x` or `ok`: notes need enough words to say what was read and found (six letters at least, with each Chinese, Japanese or Korean character counting twice). Before, a placeholder was saved as the record.
- `review` now prints `status: "saved"` and, as `next`, what the saved record leaves: merge once checks pass, a fix-diff review, or the whole change again. A fix-diff review with blocker or major findings says straight away that the whole change needs review again, at the change's strongest level; before, that only came out when the next `review` was refused.
- An independent `review` lists, as `covers`, the commits its reviewer has to have read, and says to save it for the head the reviewer's report names. Before, an independent review could be saved for a follow-up commit its reviewer never saw, with nothing to catch it.
- `start`, `checkpoint` and `reconcile` print `status` and the task ID (`task`), so a later `--task` can find a record `start` made without one.

## [0.65.10] - 2026-12-10

### Fixed

- An unknown command now names the word it didn't know, prints the usage on stderr and exits 2.
- `qa-check` takes `--scenario <file> --run <file>` as well as two positional files, and says what it expects when one is missing.
- `qa-check` blames a summary `status` that disagrees with the checks on `status` itself, and a missing `finished_at` names that field. A check with an unknown status gets the schema's own error, not a guessed summary.

## [0.65.9] - 2026-12-10

### Fixed

- `user-facing` with no `--base` now compares against `origin/<base_branch>` when it exists, so a checkout with a stale or missing local base branch no longer counts files from pull requests that already merged.
- `user-facing` treats hook files (plugin and marketplace `hooks/`, `.husky`, `.githooks`, `.claude/hooks`, `.codex/hooks`, a root `hooks/`) as delivery guards, and no longer reads `session` in a hook's file name as sign-in.

## [0.65.8] - 2026-12-10

### Fixed

- The QA session run template now carries an example `tools` entry (name, version, what it helped with and what was skipped), so an agent filling it in sees the shape `qa-check` expects.

## [0.65.7] - 2026-12-10

### Fixed

- `solo packs --files` takes several paths after it (`--files a.ts b.ts`), as solo-build and solo-debug ask; a path given without `--files` is refused with the call to make.
- `solo packs --files` and `--diff` list only the rules a change touches. A line of `applies_when` that names a path or glob now matches only when a changed file is one of them, a line naming none matches when at least half its words appear in the change, and tags no longer match on their own. `--files` matches the paths, not what the files already hold, and `--diff` skips lines over 1,000 characters, which come from bundles. Before, every rule matched almost every change.

## [0.65.6] - 2026-12-10

### Fixed

- `remote-state` now checks every `--version-path` it is given. Before, a repeated `--version-path` kept only the last one, silently, so a collision in any other manifest went unnoticed. A collision names each path that collides, and the result lists every path under `versions`; one path still also gets the flat `version_path`, `local_version` and `remote_version` fields.

## [0.65.5] - 2026-12-10

### Fixed

- `automerge` now exits 0 when it returns `ready-to-merge`. That status means every required check already passed and GitHub reports the PR clean, so the next step is `solo merge`; nothing failed. Before, it exited 1, and scripts and hooks read it as a failure.

## [0.65.4] - 2026-12-10

### Fixed

- `user-facing` (and `get_user_facing_changes`) now suggests a deep review for a change to what a secret scan skips: a scanner's exclude or allow file, such as `.github/trufflehog-exclude.txt`, `.gitleaks.toml` or `.secrets.baseline`, or a changed `exclude-paths`, `exclude-globs` or `exclude-detectors` line beside a scanner such as TruffleHog or gitleaks. Before, a five-line edit to a TruffleHog exclude file got light from its size, though narrowing or widening that list decides which leaks go unreported. The reason reads "what a secret scan skips".

## [0.65.3] - 2026-12-09

### Changed

- `solo-plan` opens a saved plan as a page when the host can publish a document artifact. It keeps the link on the plan's second line (`Page: <link>`) and updates that page on later runs, so the file stays the source and nobody has to open saved plans by hand.

## [0.65.2] - 2026-12-09

### Fixed

- `merged`, `delete-merged` and `delete-remote-merged` (and the `list_merged_branches`, `delete_merged_branches` and `delete_remote_branches` tools) no longer fail with `spawnSync git ENOBUFS` on a branch whose base is far behind a busy target. The patches compared for a squash merge now go from Git to `git patch-id` through a temporary file, so only the patch IDs pass through Solo; before, every patch since the branch's base did, which in two busy repos passed the 32 MB buffer.

## [0.65.1] - 2026-12-08

### Changed

- Refresh the README with first-use examples, a task-oriented skill guide, theme-aware cover art, and current settings and privacy guidance.
- Isolate the work-view test from the developer’s personal Solo settings.
- Sync Agentskills 3.0.0 shared templates and verify the local usage hook records only its six allowed fields, including version and invocation method.

### Fixed

- Distinguish superseded GitHub Actions check suites on the same pull request and exact head; preserve failures, pending or missing replacements, and unrelated duplicate checks.

## [0.65.0] - 2026-12-08

### Added

- `server.mjs --serve` answers read-only JSON for Sidecut Desk on `http://127.0.0.1:8780` (`SOLO_PAGE_PORT`): `GET /api/work?repo=<checkout>` gives one checkout's unfinished task records from the last two weeks, work that could be lost (unpushed commits, branches with no upstream or a gone one, worktrees with unsaved files), each branch's newest saved review and whether the branch moved since, retired Solo names in its instructions, settings setup, and the branches and clean worktrees `merged` proves are in `origin/<base_branch>`, with the `delete-merged` command and `solo-ship` beside them. It reads local Git and Solo's own records only, with no fetch or GitHub call, and each section says why when its read fails. Only checkouts inside `SIDECUT_DEVELOPER_DIR` (default: `Developer` in the home folder) are read; another host, a browser origin or any method but GET is refused. The MCP server over stdio is unchanged.

### Changed

- The domain model names task records where they actually live, `<git common dir>/solo-workflow/<id>/task.json`.

## [0.64.0] - 2026-12-08

### Changed

- **Breaking:** skill names say their job in the words a user would use, instead of always the prefix and one word. A skill keeps one word when that word says the job in Solo, and gets a verb and its object when one word leaves "of what?" or sits next to a sibling that does something close. `solo retired-names` reports each old name with its new one, and `solo-setup`'s refresh runs it:

  | Was | Now |
  | --- | --- |
  | `solo-review` | `solo-review-code` |
  | `solo-design` | `solo-review-screens` |
  | `solo-qa` | `solo-test-product` |
  | `solo-dogfood` | `solo-test-plugin` |
  | `solo-model` | `solo-shape-domain` |
  | `solo-context` | `solo-update-context` |
  | `solo-retro` | `solo-prevent-mistake` |
  | `solo-status` | `solo-list-work` |

  `solo`, `solo-build`, `solo-debug`, `solo-decide`, `solo-plan`, `solo-research`, `solo-setup`, `solo-ship` and `solo-write` keep their names. Older names that pointed at the one-word names (such as `solo-maintain-context` or `solo-verify`) now point at the current ones, and the verb-object names that are current again (`solo-review-code`, `solo-list-work`, `solo-prevent-mistake`) are no longer reported as retired.
- **Testing is split by what's under test, not by method.** `solo-test-product` tests and dogfoods a product through its real interface. `solo-test-plugin` tests a plugin or skill in real host sessions (whether the right skill starts, on its own or by name, and whether it does the job) and keeps everything `solo-dogfood` did: session records, version comparisons and with-and-without-plugin pairs. It can now start when asked like any other skill; a controlled comparison or a run that spends still waits for the user's yes.
- Names of Sidecut Agentskills' and Sidecut Home's renamed skills are current everywhere Solo mentions them: `agentskills-write-skill`, `agentskills-show-usage`, `agentskills-build-server`, `agentskills-add-automation` and `home-set-voice`.
- The user-only handling from 0.63.3 stays for any skill that sets `disable-model-invocation: true`; its tests use a fixture skill, since no shipped Solo skill is user-only now.

## [0.63.3] - 2026-12-08

### Fixed

- The Stop hook and the after-summary context no longer tell the agent to load a skill only the user can start (`disable-model-invocation: true`, such as `solo-dogfood`) when its slash command came inside a longer message. They tell the agent to ask the user to send the command as a message of its own, since the skill tool refuses it. The hooks read this from each skill's frontmatter.

## [0.63.2] - 2026-12-07

### Fixed

- Report every missing required option and list valid options on unknown options in `solo`, include a list-option repeat hint on unexpected positionals, include sample dirty/ignored paths and remote-tracking ref hints in `solo cleanup` refusals, and mention `key=""` in `solo config --answer` TOML errors.
- Clarified in `helper-launcher.md` and `solo` that `solo` is never on `$PATH` and `solo brief` is for subagents running Solo delivery rather than read-only reviewers.

## [0.63.1] - 2026-12-06

### Changed

- Moved helper modules out of `src/helper/lib/` into domain folders (`src/helper/git/`, `src/helper/settings/`, `src/helper/review/`, `src/helper/delivery/`) and rebuilt the helper bundle cleanly.

## [0.63.0] - 2026-12-04

### Changed

- Design directions for a new page are reviewed before the user sees them: `solo-decide`'s directions method now runs `solo-design` on every direction at phone and desktop widths and in each theme, cold look included, fixes what it finds in all of them, and takes the recommendation from that review. Before, it only checked widths, so a draft went out leaning toward the direction its author made first.
- `solo` and `solo-decide` name the slips that led here as red flags: building directions with another tool's design flow without loading `solo-decide`, and showing directions before the review.

## [0.62.0] - 2026-12-04

### Added

- A session-start hook on Claude Code, Codex and Antigravity. In a checkout with Solo settings it adds one line when there's something to act on: settings nobody has answered (`new_settings`), a pinned reviewer model its host no longer lists (`stale_settings`), settings still in the old file, or an unfinished Solo task here, with its branch and PR. Otherwise it stays silent. It never blocks or fails a session.
- A PreCompact hook on Claude Code and Codex saves the session's Solo task state before the conversation is summarized: each checkout it worked in with its task, branch, PR and last reviewed head, the skills it loaded (and, apart, those a prompt only named), and the helper launcher it ran. Checkouts and the launcher come from the commands that ran the helper, in Claude Code's and Codex's transcripts. It goes to `<git-dir>/solo-saved-task/<session>.json` in the checkout's own Git folder, so it's per checkout and never committed. After the summary, the session-start hook hands it back and tells the agent to reload each skill with the host's skill tool, not by reading its files. Antigravity has no summary events, so it gets the session-start line alone.
- A `hooks` context pack: hooks never block a session they don't mean to, and the saved task state stays in the Git folder.

### Changed

- The prompt hook also notes skills a prompt names as `sidecut-solo:solo-x` in prose or code, for the saved task state only; the Stop reminder still counts slash commands alone.
- The hooks drop every `GIT_*` variable before running Git or `gh`, so a hook run under a Git hook reads the session's checkout.
- `solo docs-check` accepts the plans folder (`plans_dir`, else `docs/plans/`) before the first plan creates it, and `solo retired-names` leaves a `solo-workflow*.toml` glob alone, since it only checks the old files are gone. Solo's own docs name `solo-workflow.toml` as the settings file before 0.49.0.

## [0.61.0] - 2026-12-04

### Added

- Settings name a reviewer model tier instead of a model: `review_tier` (default `standard`) for standard reviews and `deep_review_tier` (default `deep`) for deep ones, each `fast`, `standard` or `deep`. One tier table in the helper maps each tier to each host: Claude Code's `haiku`, `sonnet` and `opus` aliases, and for Codex and Antigravity a model family that the helper matches against the host's live list (`codex debug models`, `agy models`), taking the newest listed model. If a list can't be read, it uses the table's last known name, marked unverified.
- `solo models [--host claude|codex|agy] [--tier fast|standard|deep]` prints the reviewer model and effort for each host. solo-review, the deep review and every host's subagent call now pass what it returns, and no skill names a model any more. The Claude deep-review workflow takes `strong_model` beside `first_pass_model`.
- `agy_review_model` pins an Antigravity reviewer model, beside `review_model` and `codex_review_model`. A pin is used only while its host lists it; otherwise `solo models` warns and uses the tier, and `solo config` lists it under `stale_settings` with a one-line fix. `""` means no pin.
- `solo review --model "<host> <model> <effort>"` records the model a review ran on.
- Every settings key records the template version and release it arrived in, and the template is now version 2. `solo config` lists `new_settings`: keys newer than a file's version line (none counts as 1) that nobody answered, for `.solo/config.toml` and `~/.config/solo/preferences.toml`, each with its default and choices. The next skill that would use one asks once, and `solo config --answer key=<value> [--personal] --write` saves the answer, a kept default included, and raises the version line once every new key is answered.

### Changed

- Deep reviews run on the `deep_review_tier` model instead of the parent's. With no pin, `review_tier` picks the standard reviewer; `review_model` no longer defaults to `sonnet`.
- A settings rebuild (`--refresh`, `--migrate`) keeps the file's template version until its new keys are answered, so a refresh never skips the questions. An answered key keeps the template's note beside it.
- Solo's own settings set `plans_dir = "docs/plans"` and `commit_style = "conventional"`, and answer the new review keys.

## [0.60.0] - 2026-12-04

### Added

- `solo review --owner-approved "<the owner's words>"` records a review the owner chose that the helper would refuse: a fix-diff review after a deep or fix-diff review with blocker or major findings, a lighter or fix-diff review after any deep review with them, a whole review below the change's strongest level after a fix-diff review with them, a lower level or narrower scope over the record saved for the same head, or one full deep round past `deep_review_rounds`. The words must be the owner's own reply to that decision, quoted exactly; a sub-agent reports to its parent instead. The record keeps `owner_approval` (words, time and the decision), a stronger re-save of that head keeps earlier ones in `earlier_approvals`, and the output says what was overridden. Each extra round needs its own approval: the same words for the same decision on another head of the change are refused, however they're cased, spaced or punctuated, while a new decision may get the same reply. Empty words are refused too, and nothing else is lowered: approval never lowers a head's findings, and unresolved findings still block the merge. solo-review lists raising `deep_review_rounds` to get past the cap, and invented or reused approval words, as red flags.

### Changed

- `solo review --scope fix-diff` now matches solo-review's after-fixes rules: a fix-diff review is accepted after a light or standard review of the whole change, even one with blocker or major findings. It's still refused after a deep or fix-diff review that left them, and after an older record with no level, and the refusal names the rule that applies.
- After any deep review, whole or fix-diff, that left blocker or major findings and that no later deep review cleared, the next review must be a deep review of the whole change, so relabelling it standard or merging in a side branch with its own light review can't open the fix-diff path. After a fix-diff review that left them, the next whole review is at least the strongest level used on the change.
- Re-saving a head's review can't weaken its record: a lower level or a fix diff over a whole review is refused, fewer findings are refused even with the owner's approval, and the stronger record stays.
- `solo merge` with an inline review or `--review <file>` is held to the same rules against the change's saved records, taking a level or scope it leaves out from the record saved for its head, so a normal deep flow merges inline. A merge never replaces a record already saved for its head.
- A change's earlier reviews are the records of commits below its head that haven't landed on the merge target (`base_branch`, else the remote's default branch, else `main` or `master`, as `origin/<name>` where it exists) and were saved on the checked-out branch. Moving the local base branch no longer resets the deep-round count or the deep rule. A squash-merged lower branch's records stop counting once their tree is on the target. A new branch cut from the target never inherits a merged change's records, even under a reused name. Records are ordered by ancestry, so re-saving an older head can't hide a newer review. With no merge target, no earlier records count and the result says to set `base_branch`. As before, an amend, squash or rebase leaves the earlier records behind. A PR stacked on another keeps its own deep rounds and deep rule, even after the PR below is squash-merged, main merged in and the lower branch deleted. Records from 0.52.0 still read.
- `solo merge` never writes a review file's `owner_approval` into the saved record: only `solo review --owner-approved` records one.
- When the deep-round cap is reached, the owner gets four choices: rethink the design, accept the remaining minor findings, a review of just the fixes, or one more full round.

## [0.59.0] - 2026-12-03

### Fixed

- `solo push` on a branch made from the base branch, as `git worktree add -b NAME PATH origin/main` or `git switch -c NAME origin/main` leaves it, no longer refuses with "Refusing to push main". Git sets such a branch's upstream to the base branch; Solo now pushes it to a remote branch of its own name, makes that its upstream and says so in `note`. Pushing the base branch itself is still refused.
- When GitHub starts no `pull_request` workflow run for a new head, `solo automerge` no longer waits and then reports every required check as missing. When every required check is missing and GitHub lists no workflow run for the head 3 minutes after the latest of its push, the PR's opening and the wait's first look (`--runs-due` sets the time), an authorized automerge closes and reopens the PR once to start the runs, says so in `note` and keeps waiting. If no run starts within the same time again, it refuses with the close-and-reopen commands; if its `--timeout` runs out first, it says to run it again to keep waiting. A rerun starts the clock afresh. `solo checks` (as `next`) and `solo merge` give the same commands, with the PR's number, when a required check is missing and no run exists for the head.

## [0.58.0] - 2026-12-03

### Added

- `solo worktree --adopt PATH` records a linked worktree Solo didn't create, such as a host's, in the current task and writes its ownership marker, so `solo cleanup` can remove it with all its proofs. It refuses the main checkout, the checkout it runs from, symlinks, locked worktrees (naming the lock), worktrees Git can't read, worktrees another task records or another marker claims, and worktrees another task is still working in, with a command to run for each. Adopt and cleanup compare against the top of the checkout they run from, so neither removes it from a subfolder. Re-adopting a replaced worktree retires its stale record. Sessions in an adopted worktree keep their own default record. Cleanup's refusals name it.
- A worktree Git can't read is named in a warning, with `git worktree repair PATH` to keep it or `git worktree prune` once it's gone. `inventory` lists it under `warnings`; `inventory`, `start`, `worktree`, `delete-merged` and `cleanup` print it.

### Changed

- `solo worktree` starts a task record when there is none, as `solo merge` does, and refuses while another record has uncertain work. Until work runs under it, that record doesn't hold up a later `solo merge`, and `solo start` takes it over with the real goal.
- A missing task record names the command that needed it instead of saying merge needs it.
- solo-ship's steps for removing the session's own host worktree moved to its `host-worktree.md` reference.

## [0.56.0] - 2026-12-03

### Added

- A new status, `in-merged-pr`: the tip, or a commit with the same files, is kept in merged PR #N's history on GitHub (`refs/pull/N/head`), because a PR from a branch of the same name was merged into the target and its head descends from the tip or one of its commits has the tip's files. Its changes may have been revised before the merge, so unlike the other statuses it doesn't say the branch is in the target. This covers a branch left behind when its PR got review fixes and was squash-merged. Solo checks locally when it has the PR head, and asks GitHub otherwise.
- Deletes accept `in-merged-pr` branches. The restore command recreates one at the commit the PR kept (`pr_commit` when that isn't the tip) and fetches `pull/N/head` only when that commit isn't local, from the remote that points at the PR's repository, so it works in a fork. `solo delete-remote-merged` keeps an `in-merged-pr` branch that is an open PR's head, since the delete would close that PR, and keeps every `in-merged-pr` branch when it can't tell which GitHub repository the remote is.
- A remote counts as GitHub with a user name or SSH port in its URL, or through an `insteadOf` rewrite. An SSH host alias counts when GitHub CLI resolves the checkout to the repository the alias URL names, and a restore fetches through that remote by name. Restore commands quote each branch name, so pasting one runs nothing else.

### Changed

- `solo delete-merged` and `solo delete-remote-merged` delete the named branches that are in the target or kept in a merged PR's history, and keep the rest, listing each under `kept` with the reason. They still delete the proven ones together, in one ref transaction or one atomic push, and delete nothing when none can go. The `delete_merged_branches` and `delete_remote_branches` tools say the same.
- `solo merged --into REF BRANCH...` checks only the named branches and names any that don't exist. `list_merged_branches` takes the same list.

## [0.55.0] - 2026-12-03

### Fixed

- `solo packs` no longer loses a GitHub pack to SSH trouble. When a GitHub source over SSH can't be fetched (say, no github.com host key in `known_hosts`), it tries once more over `https://github.com/OWNER/REPO.git` with the GitHub CLI sign-in as the only credential helper. Nothing prompts, and the token is never printed or stored. Both ways share one cache folder, keyed by the source as declared.
- Every git call `solo packs` makes now sets `GIT_ASKPASS` empty, so an editor's password helper never opens, and SSH gives up after 15 seconds (`ConnectTimeout=15`). After the first clone, a fetch into the cache reads only tags and pinned commits, so neither a branch renamed upstream into a folder (`feature` to `feature/x`) nor a remote `HEAD` naming a missing branch blocks it. The upstream tag check runs from the cache's own repo, so a credential helper in the project's `.git/config` never runs. A lock left by a killed run is taken over as soon as its process is gone (checked again just before it is removed, so a fresh lock is almost never taken); any lock counts as stale after 20 minutes, a killed run's index lock in the cache no longer blocks the checkout, and a run that gives up waiting names the lock folder to delete. A pack cache that can't be written is a skip naming the folder, not a wait. Only a refused sign-in on the HTTPS try (read from all of git's error output) gets the `known_hosts` and `gh auth login` next step; a missing repo or ref gets the plain one.
- A pack `solo packs` can't read is now listed in a top-level `skipped` list, with its id, source, reason and next step, in plain, `--files` and `--diff` runs alike, and the note tells reviewers to name it rather than read an empty match list as no rules applying. The warning stays. `references/project-guidance.md` and `solo-review` name skipped packs in the report.

## [0.54.0] - 2026-12-03

### Fixed

- Agents on Claude Code can find the helper again. Claude Code fills in `${CLAUDE_PLUGIN_ROOT}` only in a skill's own text and never sets it in Bash, so the old guide's "use `${CLAUDE_PLUGIN_ROOT}`" left agents without a path. Every skill that runs the helper now shows the launcher as `sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo"`, which Claude Code turns into the absolute path when it loads the skill, and `solo-write` does the same for its copy scan.
- `references/helper-launcher.md` says where each host gets the path: Claude Code from the loaded skill's text or two folders above its base directory, Codex and Gemini/Antigravity two folders above the loaded skill's folder, and a subagent from the `solo brief` paragraph, which the `solo` router now names as a worker's one source for it.
- `solo` gains a red flag, and `references/hands-off.md` a rule, for skills read from disk with `cat` or Read after a compaction instead of loaded with the host's skill tool, which kept them out of the skill log.
- A package check fails when a skill runs the helper without the launcher path in its body, or a guide sends Claude Code to the variable in a shell.

## [0.53.0] - 2026-12-03

### Changed

- When `solo automerge` or `solo wait-merge` sees a required check fail, it takes the PR off automerge (auto-merge off, or the merge label removed) so a passing rerun or a pushed fix can't merge before the agent hands it back. The `check-failed` result now carries `commands` for this PR: `off_automerge` (only needed if taking it off failed), `rerun_failed` with `gh run rerun RUN --failed` for each failed GitHub Actions run, and `hand_back`, `solo automerge PR` with the first handoff's label or merge method. `next` says a rerun is only for a flaky or infrastructure failure, once per delivery, and a real failure needs a fix pushed, reviewed and handed back.

## [0.52.0] - 2026-12-03

### Added

- **`detail`**, how much of a report shows at first: `short` (default) or `full`. Every report opens with the outcome in one plain sentence, then what needs the user, then the details (tool names, paths, commands, PR numbers, review notes, checks). `short` folds the details; `full` shows them open. Gaps, failed checks and unconfirmed facts always stay visible. `references/settings.md` gives the order, and the hands-off report follows it.
- **`commit_style`**, how commit subjects and PR titles read: `match` (default) follows the repo's last 20 subjects, `conventional` writes `type(scope): summary` with the version in parentheses on a release PR. `solo-build` commits and titles PRs in that style, `solo-ship` checks the PR title before a squash merge, and `solo brief` tells workers which style to use.
- Both are read by `solo config`, listed in the settings template and allowed in personal preferences.

## [0.51.0] - 2026-12-03

### Changed

- `solo cleanup --preserved-ref <ref>` now accepts clean worktrees whose commits were squash-merged into `<ref>` (matching `solo delete-merged`'s patch-id and target-tree proof), while continuing to refuse unmerged, reverted, or dirty worktrees.

## [0.50.2] - 2026-12-03

### Changed

- Refreshed `README.md` (and `plugins/sidecut-solo/README.md`) to lead with a clear, human two-paragraph overview before installation, added `docs/domain.md` glossary and lifecycles, and added the repo-owned `docs/context-packs/solo-helper/` context pack.

## [0.50.1] - 2026-12-03

### Fixed

- `solo packs` sets `GIT_SSH_COMMAND` to `ssh -o BatchMode=yes` by default so remote SSH pack fetches fail fast instead of hanging on interactive host-key prompts in non-interactive shells.
- `worktrees()` marks a non-current sibling worktree with a broken `.git` link as `broken: true, files: null` instead of aborting `solo worktree`, `solo start`, `solo status` and `solo delete-merged`.
- `solo-model` explicitly forbids generic catch-all folders (`utils/`, `helpers/`, `common/`, `shared/`, `lib/`) in restructure proposals; `solo-plan` and `solo-build` continue straight into `solo-build` and `solo-ship` when building or merging is already requested.

## [0.50.0] - 2026-12-02

### Added

- **`plans_dir`**, the folder `solo-plan` saves plans in. The order is: the folder the user's request names, then `plans_dir`, then the repo's plans folder, then `docs/plans/`. A relative path is read from the checkout. A folder outside the repo, such as one folder for plans that span several repos, goes in `.solo/config.local.toml` or `~/.config/solo/preferences.toml`; the team's `.solo/config.toml` refuses it. The team's file also refuses `..` past the repo root and Windows drive or UNC paths. An empty `plans_dir = ""` counts as unset. `solo config` reads it, the settings template lists it, and `references/settings.md` explains it.

### Changed

- The shipped-tree check in hands-off runs and `solo-ship` reports every file outside the house style's Plugin layout. A file outside it passes only when the CHANGELOG names that exact path as kept. Any other one blocks delivery until it is removed or named, so no transition file ships by default.

### Removed

- **Solo no longer reads `solo-workflow.toml` or `solo-workflow.local.toml`**, as 0.49.0 announced. Every Sidecut repo is on `.solo/`. In a repo that still has the old file and no `.solo/config.toml`, `solo config` says it found the old file and that settings now live in `.solo/config.toml`: it reports `move_needed`, lists the file in `stale_files` and under `problems`, and its hint offers `solo-setup`, which moves it with `solo config --migrate`. Until then the commands that enforce settings refuse, `solo brief` included, so a `merge = "never"` in the old file is never silently dropped. `solo packs` counts the unmoved file as an error and exits 1 rather than reporting no packs. `legacy_settings` is gone. The merge and turn guards still treat an unmoved `solo-workflow.toml` as a Solo repo, and `solo retired-names` still leaves the old names alone until the move.

## [0.49.1] - 2026-12-02

### Removed

- The plugin no longer ships a `server/` folder. The one-line pointers 0.49.0 left at the old `server/data/<name>.md` guide paths and the forwarding `server/data/helper/solo` are gone a release early: every skill, hook and the server already use `references/`, `assets/` and `scripts/`, so the plugin holds only `skills/`, `references/`, `assets/`, `scripts/`, `hooks/`, its manifests, README, LICENSE and CHANGELOG. `solo retired-names` still reports `server/data/helper/solo`, with `scripts/solo` to use now.

## [0.49.0] - 2026-12-02

### Added

- **Settings in `.solo/`.** A repo's settings are `.solo/config.toml`, committed, and `.solo/config.local.toml`, gitignored (`.solo/*.local.toml`); `~/.config/solo/preferences.toml` stays the personal default, and the order is unchanged: preferences, then config, then local.
  - `assets/settings/config.template.toml` lists every key, grouped (Delivery, Checks, Review, Writing, then the `[checks]` and `[integrations]` tables), commented out with its default and choices. Its first line is `# solo-template-version: 1`.
  - `solo config --init --set <key>=<value> ...` writes it with the answers uncommented in place, and `solo-setup`'s first run uses it.
  - `solo config --migrate` moves `solo-workflow.toml` and `solo-workflow.local.toml` into `.solo/` with `git mv`, rebuilds the shared file on the template keeping every set value, every comment and every commented key line someone wrote, and updates `.gitignore` and the AGENTS.md Solo block; it refuses when `.solo/config.local.toml` already exists beside the old local file. `solo config --refresh` rebuilds a `.solo/config.toml` on an older template, or with no version, in place, replacing only lines that are exactly the template's own text. A known table or `packs` given inline (`checks = { ... }`) is written as its block, and a key Solo doesn't read is kept as written under a note and reported. Each proves no value or comment was lost, shows its diff, and writes only with `--write`; a file on a newer template than the helper's is refused, and `--init` takes no `packs` (declare them as `[[packs]]` after setup).
  - **For one release, Solo still reads `solo-workflow.toml`** when there is no `.solo/config.toml`, with `solo-workflow.local.toml` or `.solo/config.local.toml` over it, and `solo config` reports `legacy_settings` so every skill says once that a move is due; in a repo that pins `sidecut-agentskills` below 2.28.0 it says to wait, since that checker needs `solo-workflow.toml`. A lone local file never hides the team's file. With `.solo/config.toml` present, it wins and the old files are listed in `stale_files`. 0.50.0 drops the old read.
  - `solo retired-names` reports `solo-workflow.toml` and `solo-workflow.local.toml` with their `.solo/` names once a repo has moved, and leaves them alone while the settings are still there and on lines about the move itself (naming 0.49.0 or 0.50.0); the AGENTS.md marker stays `solo-workflow:start`, and the block says "Follow `.solo/config.toml`". The merge guard and turn guard treat a repo with either `.solo/config.toml` or `solo-workflow.toml` as a Solo repo, as `solo config` does.
  - This repo's own settings stay in `solo-workflow.toml` until the house-style checker reads `.solo/`.
- **Packs, declared, checked and cited.** A rule in a context pack starts with frontmatter: `title`, `applies_when` (a list of the cases where it applies) and optional `tags`; a pack's `README.md` stays its description and index.
  - `[[packs]]` in `.solo/config.toml` (or `solo-workflow.toml` during the dual read) declares them: `source` is a folder in the repo, a git source, or a `~/` path in a local or personal file only; a git source needs `ref`, a tag or full commit sha, and may name a `path` inside it; `pack` picks one id or a list from a folder that holds several. A folder source takes no `ref` or `path`. The local file and personal preferences add packs and never remove the team's: `docs/context-packs/` is still read unless the team's own settings declare packs. A duplicate id is an error naming both entries. The template gains a commented Packs group.
  - `solo packs` resolves every declared pack, or `docs/context-packs/` when none is declared, fetches git sources into `.git/solo-packs/` (or `~/.cache/solo/packs/` outside a repo: a bare copy per source and one tree per commit, so a pinned ref reads offline once fetched), and prints each rule with its `applies_when`. `--files <path>` (repeated) or `--diff <base>` lists the rules a change touches by their words, for the skill to judge; `--diff <base>..<head>` reads the settings and packs as they are at base, names the repo's own rules as `<base>:<path>` for `git show`, and matches base against head (a three-dot range is refused); `--offline` reads the cache only. A damaged cache index reads as empty and the source is fetched again. Folders are resolved through symlinks and must stay inside the repo, the home folder or the fetched tree. A private git source needs SSH, since global Git config and credential helpers are off; a per-source lock keeps two runs from fetching at once. An unfetchable source is one warning and the run goes on; a bad entry is an error naming it (exit 1); a tag that moved upstream is reported while the pinned commit is still read. Nothing in a pack runs: no hooks, no filters, no checkout in its repo.
  - `references/project-guidance.md` reads packs through `solo packs`. `solo-plan` cites each rule that shapes a requirement, decision or risk as `(pack: <id>, <path>)`; `solo-build` and `solo-debug` run `solo packs --files` before the first write; `solo-review` runs `solo packs --diff <base>..<head> --offline` at every level, files a violation as a finding with its citation and names the packs it checked; `solo-setup` reports packs health.
  - `solo config --refresh` and `--migrate` keep `[[packs]]` entries and the comments beside them.

### Changed

- **The plugin layout** (Agentskills 2.27.0). The plugin ships only `skills/`, `references/`, `assets/`, `scripts/`, `hooks/`, its manifests, README, LICENSE and CHANGELOG:
  - `references/`: the guides several skills read (`settings.md`, `user-input.md`, `hands-off.md`, `helper-launcher.md`, `project-guidance.md`, `modeling.md`, `screen-walkthrough.md`, `visual-reports.md`). Skills name them as `references/<name>.md` from the loaded plugin root.
  - `assets/visual-report/`: the report kit and its build guide. `assets/qa/`: the QA schemas and templates, and the known-bad CLI `solo-qa` points at, now `known-bad-cli.mjs` with its scenario, run, capture and report. `assets/settings/config.template.toml`: the settings template below.
  - `scripts/`: the helper's launcher `solo` and bundle `solo.mjs`, the MCP server `server.mjs`, their licence notices, and `workflows/review-change.js`. The three MCP manifests start `scripts/server.mjs`, and skills' `allowed-tools` rules name `scripts/solo`.
  - The helper's TypeScript source moves to `src/helper/` and the server's to `src/server/` at the repo root; `specification.md` moves to `docs/`, beside the code it describes.
- `solo retired-names` reports `server/data/helper/solo` as a retired helper path, with `scripts/solo` to use now.
- `solo user-facing` and the deep-review workflow count a plugin's `assets/` generator templates for code, settings or Markdown, and its schemas and data files, as not seen by people, as they were in `server/data/`; markup templates, plain Markdown and the settings a plugin writes into people's repos (`assets/settings/`) still count.
- In a repo on the Agentskills house style, hands-off runs and `solo-ship`'s delivery check list the tree each plugin ships (`git ls-files plugins/<id>`) and report anything outside the house style's Plugin layout before reporting done; only the checker's blocking findings block delivery, and files kept for one release are expected.
- Context-pack rules carry frontmatter, and `solo-context` writes it on new rules; its refresh adds it to existing rules from their `# Title` and `## When it applies` text or the README's Applies when column, previewed first. Rules without it are still read from those headings, so today's `docs/context-packs/` keeps working; a rule with frontmatter but no `title` or `applies_when` is skipped with one warning naming it.
- Pins Agentskills 2.27.0.
- The old paths keep working for this release: each moved guide's `server/data/<name>.md` is a one-line pointer to its new home, and `server/data/helper/solo` forwards to `scripts/solo`. 0.49.1 removes them.

## [0.48.1] - 2026-12-01

### Changed

- The reviewer, refuter, investigator and verifier prompts live beside the skills that use them: `reviewer-agent.md` and `refuter-agent.md` in `solo-review`'s references, `investigator-agent.md` in `solo-debug`'s and `verifier-agent.md` in `solo-qa`'s. Each host starts a general subagent with the prompt file's text: Claude Code's `general-purpose` agent, a Codex worker from `spawn_agent`, and Gemini/Antigravity's `invoke_subagent` or `self`. The text of each prompt is unchanged; the tool limits the agent frontmatter held are now a line at the top of each prompt, as instructions.
- The deep-review workflow starts every reviewer and refuter as a general-purpose agent with its prompt file's text, so it no longer depends on Solo's agents being loaded. A test keeps the copy in `review-change.js` equal to the files.
- `solo-setup` no longer offers Codex profiles. It says when a project still has the `solo-*.toml` profiles an earlier Solo copied into `.codex/agents/`, and deletes them only when asked.
- The Codex review subagent should be checked by hand once: a standard review in Codex, to see the worker takes the prompt file's text and returns findings.

### Removed

- The `sidecut-solo:reviewer`, `refuter`, `investigator` and `verifier` agent types, the plugin's `agents/` folder and the generated Codex profiles in `codex/agents/` and `.codex/agents/`.
- The helper's `solo codex-agents` command and `scripts/codex-agents.ts`, with their step in `npm run build`, `npm run check` and the pre-push hook, and the profiles' `protected_paths` entries in `solo-workflow.toml`. The repo's `.gitignore` takes the template's `.codex/agents/` line again.

## [0.48.0] - 2026-12-01

### Added

- `solo-model` shapes an app's domain model before code spreads a second name or a pile of flags: one glossary term per concept, each lifecycle as one union, rules in the model, routes and resources named with the glossary's nouns, and folders by feature. For a restructure it proposes the layout, each moved rule's home and a safe order of moves, and changes nothing until the user picks. `server/data/modeling.md` holds the rules; `docs/domain.md` and `docs/decisions/` are created when first needed.
- A page per skill in `docs/skills/`, linked from the README's skill table.
- `tests/size.test.ts` fails a skill whose SKILL.md plus the `server/data/` guides it names passes 4,000 words, and proves itself on a padded guide.

### Changed

- Every skill follows the skeleton from Agentskills 2.26.0: Red flags from real incidents with the release that fixed each, a Rationalizations table, the Resolve section and a Done when checklist.
- `solo-plan` sends a change that adds or renames a concept, route, table or top-level folder through `solo-model`; `solo-build` follows the modeling guide before its first write and updates `docs/domain.md` in the same commit; `solo-review` reports modeling defects, and one that will spread is major; `solo-design` checks UI copy against the glossary; `solo-context` can seed `docs/domain.md` from the schema, types and routes.
- `solo-dogfood` starts only when the user types its name; the router and `solo-qa` suggest it instead of starting it.
- `tests/routing.test.ts` takes Agentskills' shape (requests with an optional `top_k`, negatives owned by a neighbouring skill) and a 95% floor at rank 1. Three descriptions now carry the words their requests use: the router's hands-off run, `solo-debug`'s "fails in one place but not another" and `solo-decide`'s "which of two libraries".
- `solo-review` keeps changed-head re-review and the merge-gate record in a reference it opens when they apply.
- The QA skill's title is `# QA`.
- Sidecut Agentskills is pinned at v2.26.0; the bundled server is minified, as its template now builds it. Evals synced from sidecut-evals, with `solo-model`'s trigger cases and `solo-dogfood` as a near miss.

## [0.47.1] - 2026-12-01

### Changed

- Solo states every idea it took from elsewhere in its own words and names or links no outside source. `solo-write`'s homepage and listing templates carry their own sample copy for each shape (thesis, category, three-step, story, numbered problems), and the sources list is gone. `solo-setup`, `solo-context`, `solo-retro`, `solo-plan`, `solo-qa` and `solo-write`'s editing checks drop their reading links; `solo-build` keeps its shadcn/ui and Expo Router checks and links only those frameworks' docs.
- Solo names `agentskills-usage`, Agentskills' usage skill since 2.25.0, in the router, the README and the `solo-show-usage` and `solo-workflow-show-usage` aliases.
- Sidecut Agentskills is pinned at v2.25.1, whose `LINK_OUTSIDE` rule now checks Solo's links. `package.json` allows the shadcn/ui and Expo docs and the WCAG spec under `sidecut.links`.

## [0.47.0] - 2026-12-01

### Added

- `tests/routing.test.ts`, a free offline routing check: three real requests and a near miss per skill in `tests/fixtures/routing.json`, ranked by TF-IDF over each skill's name and description. It fails when the right skill is first for fewer than 90% of requests (45 of 48 now) or a near miss reaches the skill it must not, and it proves itself by failing when two descriptions are swapped.
- The alias table refuses an old name that equals a current one, since several retired aliases (`solo-build`, `solo-plan`, `solo-review` and others) are names again.

### Changed

- **Breaking:** every skill but the router has a new name: the `solo-` prefix and one plain word. A request to an old name no longer loads a skill, so update anything that names one. `solo retired-names` reports each old name a project's instruction files, hooks and Codex marketplace file still use, with its new name, and `solo-setup`'s refresh runs it.

| Was | Now |
| --- | --- |
| `solo-plan-change` | `solo-plan` |
| `solo-build-change` | `solo-build` |
| `solo-diagnose-problem` | `solo-debug` |
| `solo-research-topic` | `solo-research` |
| `solo-choose-approach` | `solo-decide` |
| `solo-test-behavior` | `solo-qa` |
| `solo-review-code` | `solo-review` |
| `solo-review-design` | `solo-design` |
| `solo-write-copy` | `solo-write` |
| `solo-deliver-change` | `solo-ship` |
| `solo-list-work` | `solo-status` |
| `solo-configure-project` | `solo-setup` |
| `solo-maintain-context` | `solo-context` |
| `solo-prevent-mistake` | `solo-retro` |
| `solo-compare-plugin` | `solo-dogfood` |

- The shared guides from Sidecut Agentskills 2.24.0: `user-input.md` is shorter with the same rules, and `visual-reports.md` holds only the format choice, with building in the new `visual-report-build.md`. The words a skill run loads fall from a mean of 3,071 to 2,420, and the skill list from 3,913 to 3,637 characters.
- Each skill opens with one line pointing at `server/data/settings.md` for `solo config` and first-run setup, in place of three repeated sentences.
- The README has a Skills section: when to reach for each skill and how you can tell it's working.
- `solo-ship`'s description says it deletes merged branches, so "delete the merged branches" reaches it rather than `solo-status`.

## [0.46.1] - 2026-12-01

### Fixed

- A refusal from a tool now carries the lines the helper printed after it, so a refused `push_branch` says why in Git's or GitHub's own words, such as "This repository was archived so it is read-only", instead of only "Push refused (exit 128):".

## [0.46.0] - 2026-12-01

### Added

- Four MCP tools that change Git, each running one helper command that keeps its own checks: `push_branch` (`solo push`), `fetch_remote` (new `solo fetch`), `delete_merged_branches` (`solo delete-merged`) and `delete_remote_branches` (new `solo delete-remote-merged`). The server runs on the user's computer, so an agent whose shell can't reach the remote or lacks Git 2.38, as in Cowork's sandbox, can push and clean up merged branches without another push server. No skill pre-approves them, so the host asks first.
- `solo delete-remote-merged --into REF [--remote NAME] BRANCHES` deletes branches on a remote, all or none, once each remote tip is proven to be in the target. It fetches first, asks the remote for its default branch and never deletes it or the target, leases each delete on the tip it checked and prints a restore command for each. On a GitHub remote it refuses while an open PR is based on a branch it would delete, since GitHub would close that PR.
- `solo fetch [--remote NAME]` fetches every branch of a remote, drops the remote-tracking branches it no longer has, and says which branches were added, removed or moved.

## [0.45.4] - 2026-11-30

### Fixed

- `solo delete-merged` no longer lists "no such section" under `cleanup_errors` for a deleted branch that had no Git config of its own. Newer Git exits 128 there instead of 5, so every successful deletion looked like a failed cleanup.
- `solo merged` and `delete-merged` now say when Git couldn't write its temporary objects, as in a sandbox that refuses them, instead of blaming the Git version. A Git without `merge-tree --write-tree` is told it needs 2.38 or newer.

## [0.45.3] - 2026-11-30

### Changed

- Moved to Agentskills 2.21.0.

### Fixed

- Skill descriptions now name the jobs their skills handle: `solo-configure-project` says it sets up Solo, `solo-plan-change` that it resumes a plan, and `solo-build-change` that it builds from a mockup. `solo-build-change`, `solo-diagnose-problem` and `solo-configure-project` name the skill to use for what they exclude.
- `solo-deliver-change` now says to push only with `solo push` and merge only with `solo merge` or `solo automerge`, never `git push`, `gh pr merge`, a GitHub API call or the web merge button, and `solo-build-change` says to push with `solo push`. Until now only the merge-guard hook stopped a raw merge, and hooks don't run where an agent loads just the skills.

## [0.45.2] - 2026-11-30

### Fixed

- `solo-deliver-change` now says to delete branches only with `solo delete-merged`, never `git branch -d` or `-D`. In an agy test run, an agent used `solo merged` to find a squash-merged branch, then force-deleted it with `git branch -D`, skipping the second check and the restore command `delete-merged` gives.

## [0.45.1] - 2026-11-30

### Fixed

- `solo-deliver-change` now says it handles a request to clean up merged branches or old worktrees, and goes straight to its cleanup steps for one. `solo-list-work` no longer says it isn't for cleanup. In agy test runs, an agent asked to clean up merged branches opened neither skill and missed a squash-merged branch that `solo merged` detects.

## [0.45.0] - 2026-11-30

### Removed

- `solo-show-usage`, the `solo usage` helper command, the `get_usage` MCP tool, the usage dashboard and the optional usage receiver (`scripts/usage.ts`). To see which skills ran, use Sidecut Agentskills' `agentskills-show-usage`, which reads the same skill log for every Sidecut plugin. Solo's own report of helper refusals, costs and tokens is gone, and the helper no longer writes refusals to `helper.jsonl`.
- `solo retired-names` now points a project that still names `solo-show-usage` to `agentskills-show-usage`.

## [0.44.0] - 2026-11-30

### Changed

- Every skill except `solo` now ends with a "Resolve ... problems" section that says what to do when a step fails, in place of failure notes spread through its steps and rules.
- `solo-test-behavior`, `solo-diagnose-problem`, `solo-show-usage` and `solo-maintain-context` now choose between a chat answer and an HTML report with `visual-reports.md`, as the review skills already did.
- Short reference and example files that only one skill read are now part of that skill's SKILL.md, so a skill needs fewer reads. The four that tests read directly stay as files.
- Moved to Agentskills 2.20.0. The README now puts Install first, AGENTS.md gains Read this when and Decisions sections, and the `docs/specification.md` pointer is gone in favour of the packaged specification.

## [0.43.4] - 2026-11-28

### Changed

- `solo-write-copy` now reads the repo's voice file and any named reference pages before writing (asking once on new page or product copy if none exist), creates `VOICE.md` on the user's first verdict when the repo has none, ships fill-in templates for homepage and listing copy, points READMEs and technical docs to write directly from the code using a plain runnable shape, delivers rewrites as plain text in a before-and-after table alongside the rendered result, and uses "prompt" rather than "brief" for agent instructions (`solo-review-code` uses "prompt" for the reviewer agent too).
- `scan-copy.mjs` now flags machinery words in the first screen (`worktree`, `MCP`, `manifest`, `CI`, `trace`, `harness`, `orchestration`, `pipeline`, `workflow`, `lifecycle`), sentences stacking three or more clauses, counts of tests, PRs, skills or tools, and `brief` when written or sent as an agent or writer prompt.

## [0.43.3] - 2026-11-28

### Fixed

- `solo automerge` no longer refuses a required check that GitHub hasn't created yet, such as a `gate` job waiting on other jobs: while a workflow run on that commit is still going, it waits for the check to appear and then hands the pull request off, or goes straight on to merging if GitHub auto-merge has nothing left to wait for. You don't have to say merge again.
- Required checks set by a repository ruleset now count, not only classic branch protection, so GitHub auto-merge can be handed off while those checks are still running.

## [0.43.2] - 2026-11-28

### Changed

- Browser testing and design review now walk the states where layout breaks (open menus, long text, empty and error states, hover-only controls at touch widths, right-to-left) and measure overlap and clipped text between neighbouring elements.

## [0.43.1] - 2026-11-28

### Changed

- Moved to Agentskills 2.17.0. The visual report guide now says when a result belongs in an HTML report instead of chat: five or more findings, a comparison of three or more options, a before-and-after table, a diagram, more than ten rows of data, or a design comparison.

## [0.43.0] - 2026-11-27

### Added

- On its first project task, Solo offers one setup for your branch and checks, merge policy, reviews, worktrees, writing voice and integrations. Save your choices or continue with neutral defaults. Writing guidance follows your chosen guide, and optional services only appear when your project uses them.

## [0.42.3] - 2026-11-27

### Changed

- `solo-test-behavior` now says to test a web app on loopback with disposable data and sample responses at paid or external boundaries, and to keep provider and hosting checks apart from that offline suite. This was Sidecut Cookbook's app-testing recipe, which moved here when Cookbook joined Sidecut Home.

## [0.42.2] - 2026-11-27

### Fixed

- The turn guard reads inline code in one pass over a line's backtick runs. A pasted line of about a megabyte with many different run lengths took over three seconds against the prompt hook's five-second limit; it now takes a few milliseconds, and what counts as code is unchanged.

## [0.42.1] - 2026-11-27

### Fixed

- The turn guard now holds a session only to Solo skills the user asks for with an exact `/sidecut-solo:solo-x` slash command, and names each one that never loaded once, at the end of a turn, so the session can load it or say in one line why it didn't apply. Prose names no longer count, and neither do slash commands in quoted lines, code, another session's message, an agent message, a side-session event, a task notification, a CI event, pasted text or a prompt the host made itself. A slash command that opens a Claude Code prompt, or a `$` mention in Codex, is loaded by the host and counts as loaded. An orchestrating session was told it hadn't loaded `solo-test-behavior` because a peer's report quoted it, and a session was raised about a skill its brief kept for a later step.

## [0.42.0] - 2026-11-27

### Added

- `solo automerge PR` hands a PR to GitHub auto-merge, or to a merge label with `--label automerge`, and then waits for the merge. It refuses until the PR head has a clean saved review and the merge is allowed. It also refuses while any required check has failed or never reported, while the PR is stacked on another open PR, and when GitHub would merge at once, or hasn't yet worked out whether it would, or when a check Solo requires but branch protection doesn't hasn't passed yet, (then `solo merge` is the way). It also records the handoff, so the turn guard knows exactly what this worktree is waiting on. If a commit lands on the PR after the handoff, the wait takes the PR off automerge instead of letting the unreviewed head merge. If it merged before the wait saw the push, the wait says so and names the commits to review.
- A hard cap on deep review rounds. `solo review` now takes `--level light|standard|deep`, and `--scope fix-diff` for a review of only the fix. It counts the deep reviews of the whole change saved on the PR's branch and refuses one past `deep_review_rounds` (default 3, set it in `solo-workflow.toml`). The session then stops and gives the owner two choices: rethink the design, or accept the remaining minor findings. A fix-diff review is refused unless the review before it left no blocker or major findings.
- Antigravity now runs the merge guard and the turn guard's Stop hook, the same as Claude Code and Codex.

### Changed

- The guards no longer try to read shell commands. The turn guard decides from the `solo automerge` record and from GitHub's view of the branch's PR. A merge label or auto-merge set by hand, with no record, still holds the turn and sends the session to `solo automerge`. A PR that merged, closed or left automerge clears its record. The merge guard is now a word check: any shell command that names a gh merge is refused and sent to `solo merge` or `solo automerge`. A commit message that mentions one goes in a file instead. Turning auto-merge off is still allowed.
- A running `solo wait-merge` counts as the watcher until shortly after the end of the wait it announced. A loop that runs it again right away stays covered, and a waiter that died stops counting. The process-table scan from 0.41.4 is gone.
- The hooks are about 690 lines shorter, and their tests 270. Each review of #22, #24 and #28 had found another shell form the parser missed, so the fixes never converged.

## [0.41.4] - 2026-11-27

### Fixed

- The turn guard no longer re-prompts a session that is already waiting on its automerged PR. A watcher now counts while any of your processes runs `solo wait-merge` for that PR in the repo, including a background shell that sleeps or loops around it, so the gaps before and between runs no longer look like nobody is waiting. A waiter left behind by a dead `wait-merge`, even one whose process ID the system has handed to something else, no longer silences the hold, and neither does a watcher for another PR or repo, or an agent whose prompt only mentions `solo wait-merge`. A Builder session running `sleep 60; for ...; do solo wait-merge 469; done` in the background was told to start `solo wait-merge 469` on every turn and had to answer "already running" each time.

## [0.41.3] - 2026-11-26

### Fixed

- A session that hands its PR to automerge (a merge label or GitHub auto-merge) can no longer end its turn and sit idle when the PR merges. In Claude Code and Codex, a new turn-guard hook refuses to end the turn until `solo wait-merge` is waiting on the PR. `solo wait-merge` returns when the PR merges, closes, loses its label and auto-merge, or fails a required check, and says what comes next. Opening the PR with the label, `gh issue edit` and commands run through `bash -lc`, `timeout` or `env` count as handoffs too. A Builder session had waited on the desktop app's CI watcher, which speaks up only on failures, and its production checks, staging journey and release sat undone for about two and a half hours.
- Solo skills a brief names are now held to: the turn guard notes them and, when one never loaded, raises it once at the end of a turn. Orchestration says each named skill runs at its step. The same session loaded only the first of the three it was given.

## [0.41.2] - 2026-11-26

### Fixed

- `solo merge --reviewed-head SHA` with no other review flags uses the review `solo review` saved for that commit, instead of asking for all four review fields again.

## [0.41.1] - 2026-11-26

### Changed

- After a deep review that found only minor issues, the fixes get a review of the fix diff alone, at the level the helper suggests for it, instead of another full deep pass. Blocker or major findings still send the whole change back to deep review. One change gets at most three full deep rounds; a fourth needs the user's OK, and minors left after that go in the report as known gaps or follow-ups. A merge-guard rewrite had gone through six full deep reviews, the last one only for small fixes to minor edge cases.

## [0.41.0] - 2026-11-26

### Changed

- The merge guard now refuses any merge run outside the helper in a Solo repo, not only an admin merge, unless it is `gh pr merge --match-head-commit SHA` at a head with a clean saved review. It also follows a `cd` earlier in the same command. Agents and sub-agents had merged with plain `gh pr merge` and left no review behind.
- `solo review` saves the review of one commit. `solo merge` reads it for the head, so the review no longer has to be retyped, and every merge leaves one behind.
- `solo merge` refuses commits made after the reviewed head and names them, such as a fix pushed after the review.
- `solo merge` refuses a PR stacked on another open PR until that one merges, and after a merge lists the PRs stacked on it with the command to retarget each. `solo-deliver-change` gives the order for merging a stack.
- `solo brief` prints the paragraph a parent pastes into a sub-agent's brief so its delivery goes through the helper.
- `solo-deliver-change` keeps waiting on a merge or release until it is confirmed, reruns a flaky job once per delivery rather than once per round, never skips Git hooks, and says when putting back a state the user approved earlier needs a fresh OK.
- Orchestration briefs say whether follow-ups are in scope, and a research or read-only task that turns into build work is offered as its own session.

## [0.40.5] - 2026-11-26

### Fixed

- A session record can list the plugin's helper commands, MCP tools or hooks that ran without one of its skills under `tools`, so a session that only ran `solo qa-check` or a hook no longer has to pass them off as skills. A session record still needs at least one skill or tool.

## [0.40.4] - 2026-11-26

### Fixed

- The `reviewer` and `refuter` agents can use WebFetch and WebSearch, so a finding that turns on a library, API or service's behavior is checked against its current docs and cited, or marked unverified. Before, they could only read the repository.

## [0.40.3] - 2026-11-26

### Changed

- Moved onto sidecut-agentskills v2.7.0. Its checker now flags a skill that names one of its own plugin's read-only tools without listing it in `allowed-tools`, and Solo already passes it.
- The usage-log hook now reads skill files through symlinks, so Antigravity on a Mac is logged when it opens a skill by a linked path.
- `npm run eval` now trusts the staged copy of this plugin, so a background or CI run no longer stops at the trust prompt.

## [0.40.2] - 2026-11-26

### Changed

- `solo-maintain-context` scaffolded standards and review docs at `docs/coding-standards.md` and `docs/review.md` in a repo whose checks limit its top-level files, such as a plugin repo checked by `sidecut-check`, and its drift check pointed to the helper launcher.
- `solo-show-usage` listed `get_usage` in `allowed-tools`, since it reads it.

### Fixed

- `solo docs-check` reported a backticked path to a file or folder that a commit deleted from a top-level folder no longer in the repo. It had skipped any path whose first folder wasn't in the repo, so docs pointing into a removed folder passed. A same-named path that was never here, and a line that tells the history (removed, moved, renamed and the like), stay unreported.

## [0.40.1] - 2026-11-25

### Fixed

- Clarified in `server/data/user-input.md` and `solo-choose-approach` that Gemini/Antigravity runs `ask_question` before rendering the turn's message, so new options, comparisons, drafts, reports, and end-of-turn follow-ups must be shown in a completed chat turn before invoking `ask_question`.

## [0.40.0] - 2026-11-25

### Changed

- Renamed Verify Change to Test Behavior, Review Change to Review Code, and Finish Change to Deliver Change. Usage summaries and `solo retired-names` recognize the previous names.
- Gave functional QA, rendered design review and plugin dogfooding clearer entry points. A shared walkthrough covers screen setup and reporting, with examples for persistence, mobile layout and combined reviews.

## [0.39.2] - 2026-11-25

### Fixed

- Added Gemini/Antigravity subagent notes to steps 7–8 of `solo-review-change`.
- Extracted `hostCost` in `server/src/helper/lib/usage.ts` and used it in `server/src/helper/dashboard/summary.ts` so non-Claude hosts without cost events report `no cost sent` instead of `$0.00`.

## [0.39.1] - 2026-11-25

### Changed

- Synced `sidecut-agentskills` to `v2.6.2` (`VOICE.md` and `package.json`).
- Aligned `README.md` with the Install source layout and added `agy plugin install ./plugins/sidecut-solo` for Antigravity.
- Added Antigravity parity in `server/data/visual-reports.md`, `server/data/user-input.md`, `server/data/helper-launcher.md`, `solo-diagnose-problem`, `solo-verify-change`, `solo-show-usage`, `solo-review-change/references/deep-review.md`, and `server/src/helper/lib/usage.ts` (`antigravity` host display name and `solo-maintain-context` in `SOLO_SKILLS`).
- Added an explicit `tools` allowlist to `agents/verifier.md`, standardized `## Rules` across specialist skills, moved repeated launcher text into `server/data/helper-launcher.md`, and integrated `visual-reports.md` steps in `solo-review-change` and `solo-compare-plugin`.
- Set `SIDECUT_SKILL_LOG=0` in `tests/setup.ts` and added tests enforcing `SOLO_SKILLS`, `antigravity` host naming, and explicit agent `tools` allowlists.

## [0.39.0] - 2026-11-24

### Added

- Hands-off runs. Say "lfg", "hands off" or "run it end to end" and Solo asks one start question, then takes its recommended option at each decision and lists what it chose in the final report. With `merge = "ask"` it also asks once whether to merge on green or stop at a ready PR. The answers last for that task only. They never change `solo-workflow.toml`, and publishing, spending, scope changes and host gates still stop for you. See `server/data/hands-off.md`.
- solo-finish-change repairs a failed required check for up to two rounds (`references/ci-repair.md`): it fixes failures this change caused, reruns flaky jobs once, and reports anything pre-existing or out of scope.
- solo-build-change simplifies its own diff before the full checks and review (`references/simplify.md`).
- solo-diagnose-problem offers to save one lesson when the cause would probably trap the next reader.
- `tests/description-overlap.test.ts` fails when two skill descriptions score 0.4 or more on TF-IDF similarity, so they could compete for one request, and when a skill has no trigger eval. Five new evals cover a pasted diff, three near misses (list-work, prevent-mistake and review-change) and the hands-off trigger.

## [0.38.0] - 2026-11-24

### Changed

- Two skills have clearer names. `solo-check-status` is now `solo-list-work`, because elsewhere in the marketplace `*-check-status` means "is the MCP server running". `solo-improve-workflow` is now `solo-prevent-mistake`, matching its router row. The skill log and `solo retired-names` both still recognize the old names.
- Solo follows Sidecut Agentskills 2.6.1. The question guide is now `server/data/user-input.md` and adds Offer follow-ups. The plugin ships Antigravity's `.antigravity-plugin/plugin.json`, `mcp_config.json` and `hooks.json`. The skill-log hook also counts Antigravity skill reads.
- How to read context packs and standards before planning, building or reviewing now lives in `server/data/project-guidance.md`, and plan-change, build-change and review-change point to it. `solo-maintain-context` is back to one Steps list and has a Done when.
- `solo-write-copy` has a Done when and a shorter description. `solo-review-change` now also fires on a diff pasted inline or a "safe to merge?" question. `solo-compare-plugin`'s description now leads with the verb in its name: "Compares plugin sessions and controlled runs from recorded evidence."

## [0.37.3] - 2026-11-24

### Changed

- Refreshed `README.md`, `AGENTS.md`, `SECURITY.md`, `lefthook.yml`, and `server/data/specification.md` to match current behavior (Node.js/npm hooks in `lefthook.yml`, on-by-default skill log, `solo.mjs` launcher wording, skill-log hook in `SECURITY.md`, and Gemini/Antigravity support).

## [0.37.2] - 2026-11-24

### Changed

- `solo`, `solo-review-change`, and `solo-finish-change` references document Gemini/Antigravity compatibility: resolving the plugin root from symlinked `skills/`, delegating via `invoke_subagent` (`TypeName`, `Model`), and worktree cleanup behavior.

## [0.37.1] - 2026-11-23

### Changed

- Sidecut Solo is public. Its source moved to a fresh repository at the same address, starting from this version; the changelog below keeps the full history.

## [0.37.0] - 2026-11-23

### Added

- `tests/portability.test.ts` fails the build when a shipped or contributor file names a private Sidecut repo or product, Sidecut's CI runners, a personal path, a real email address or the maintainer, and checks that the helper's setup commands print none of them in a stranger's repo.
- A contributing guide, issue and pull request templates.

### Changed

- The README is written for someone finding Solo for the first time: what it does, how to install it in Claude Code or Codex, how to make the settings yours, and exactly what it records on your machine.
- The plugin's one-line description says what you get from it.
- Visual reports and the usage dashboard describe their own design instead of pointing at Sidecut's private design files.

### Fixed

- The merge guard's refusal points to the Solo helper's merge command instead of the retired `solo.ts merge`.
- The README's Claude Code telemetry example puts its variables under `env`, where Claude Code's settings read them.

## [0.36.1] - 2026-11-23

### Changed

- `solo-write-copy` edits a repo's agent docs after `solo-maintain-context` checks their facts: it cuts dated notes and rules repeated in other words. Its scan takes `--docs`, which stops flagging lists of three and menu paths like "Settings → People".

## [0.36.0] - 2026-11-23

### Added

- `solo docs-check` checks a project's instructions and docs against the repository. It reports backticked paths that don't exist, relative links and `#anchors` that don't resolve, `run <script>` commands missing from `package.json` and retired Solo names, as JSON with file and line, and exits 1 when it finds any. `--one-sentence-per-line` also reports prose lines with more than one sentence.
- `solo-maintain-context` has a match reality mode. It runs `docs-check`, then checks what a script can't: status claims, lists that claim to be complete, facts copied from the repo that owns them and facts repeated in two places. It points to Claude Code's `/doctor prompt-audit` for instruction files.

### Changed

- Project setup offers `docs-check` as a `[checks]` entry, and finishing a change runs it and fixes the problems the change caused.

## [0.35.4] - 2026-11-23

### Added

- `solo retired-names` finds project instructions, the Codex marketplace file, hooks and Solo setup scripts that still name a retired Solo plugin, repository, helper path or skill, and gives the current name for each. Project setup runs it and replaces what it finds.

## [0.35.3] - 2026-11-23

### Added

- Scaffold reusable project context packs and draft or refresh coding standards and review guidance with repository evidence. Plan, build and review load the guidance that applies to the task.

### Changed

- Plans map affected consumers and checks when work crosses a boundary. Resumed work keeps the current diff, next action and verification evidence in the existing record.
- Project setup checks the checkout and capabilities before edits. Build guidance covers local shadcn/ui composition and Expo Router navigation checks when those frameworks apply.

## [0.35.2] - 2026-11-21

### Changed

- Skills and references describe the merge and clean-up safety rules in plain words instead of quoting the unsafe commands they forbid.

## [0.35.1] - 2026-11-20

### Changed

- Solo installs from its own marketplace: `/plugin marketplace add SidecutStudio/sidecut-solo`, and the same repo in Codex.
- Skills, the specification and the merge guard say "the user" where they said "the owner", and `solo-write-copy` writes so copy sounds like its author.
- Examples and the review workflow no longer name private Sidecut projects.

### Removed

- The notes for Sidecut's own task queue, which applied to no one else.

## [0.35.0] - 2026-11-19

### Changed

- `solo-write-copy` is about a tenth of its old length: eight steps, three rules and one `lessons.md` of your past corrections. The generic writing catalogue is linked upstream to read live instead of copied, and the scan table it duplicated from `scan-copy.mjs` is gone. In eval runs on three writing tasks, the short version matched the old one (7 of 9 passed each) at lower cost.

### Removed

- `solo-write-copy`'s `craft.md` and `tells.md` references.

## [0.34.1] - 2026-11-19

### Removed

- `solo-choose-approach` no longer estimates effort or separates agent time from waiting time. Those guesses were nearly always wrong and padded answers with hedging. It still says what each option asks of you.

## [0.34.0] - 2026-11-19

### Changed

- Reviews set the reviewer's model and effort in both hosts. `review_model` stays the Claude Code model, the new `codex_review_model` names the Codex one (unset keeps the parent's), and `review_effort` (low, medium or high; default medium) applies to both. Standard reviews pass them; deep reviews keep the parent's model and effort, and the review record says which ran.
- Usage covers Codex. The receiver marks each record with its host and keeps only allowlisted Codex fields, never email, account IDs, tool arguments or output. The report and dashboard show Codex sessions, skill runs, MCP tools, tokens by model and per-host totals; cost stays Claude Code only. Hook-log runs count only for a host the export doesn't cover.

## [0.33.4] - 2026-11-18

- Finishing a change in a Claude Code worktree session removes that worktree once the merge is proven and keeps its branch. Other hosts name the worktree in the final report.

## [0.33.3] - 2026-11-18

- Use host-native questions for material owner choices in planning, review and delivery. Keep permission gates separate and continue safe work when a reply is pending.

## [0.33.2] - 2026-11-18

### Changed

- Publish through the shared Sidecut plugin release workflow.

## [0.33.1] - 2026-11-18

### Changed

- Describe Solo by its engineering workflows rather than its audience. Simplify usage guidance.

## [0.33.0] - 2026-11-18

### Changed

- Move behavioural evals out of the installed plugin and run them explicitly from the development repository.
- Simplify the Sidecut Solo project instruction.

## [0.32.0] - 2026-11-18

- Migrated development and the installed helper to Node.js and npm.
- Simplified skill authoring and verification guidance.

## [0.31.1] - 2026-11-18

### Fixed

- `qa-check` and `qa-compare` run without Bun. When the launcher finds no Bun 1.4 or newer, it runs them on Node.js 22.18 or newer through its type stripping, so a sandbox with Node.js and no Bun, such as Cowork's, validates session records the supported way. With neither, it says in one line what it looked for and what it found. Every other helper command still needs Bun.
- The session run template carries one example finding with every required field (`id`, `kind`, `severity`, `check_id`, `summary`, `evidence`, `reproduce`), so the shape shows before `qa-check` does.

Why: in an 18 Nov dogfood session in Cowork, the helper couldn't start without Bun, so the record was checked with a different validator, and the first `run.json` named a finding's `kind` as `type`.

## [0.31.0] - 2026-11-17

### Changed

- `solo-review-design` starts from what is already known about the surface: earlier review findings, open issues, roadmap or plan items and user reports, including notes kept outside the repository. The report gives each one's status (fixed, still open or not reached) instead of dropping it.
- It opens cards, accordions and menus beside closed neighbors and checks the space around them, not only what's inside.
- Before the challenge, a read-only verifier takes a cold second look: it walks the same surfaces, widths and themes with only the URL and the known-items list, never the reviewer's findings. What it finds stands until disproved. Without delegation, a separate same-agent pass in a different order stands in, labelled as such.
- The report and handoff record the known-items list and the cold look, and mark each finding with who found it.

Why: on 17 Nov a library page review skipped this skill's method. Its verifier, handed the reviewer's findings to confirm, also missed a card-grid gap that the user's screenshots had already flagged on 30 Oct.

## [0.30.0] - 2026-11-17

### Changed

- The standard skill hook is on by default, from Sidecut Agentskills 0.12.0. It still records only `time`, `plugin`, `skill` and `host` locally and sends nothing. `SIDECUT_SKILL_LOG=0`, `DO_NOT_TRACK=1` or a CI environment turns it off.
- `solo usage`, `solo-show-usage` and the README say the same, and `tests/skill-log.test.ts` proves the new default and every off switch.

## [0.29.0] - 2026-11-17

### Added

- `solo usage` reads the plugin's own skill log (`SIDECUT_SKILL_LOG=1`) when there is no receiver export: runs per skill and host, and the skills that never started. Skill counts no longer need the source repository's receiver.
- `solo usage --share` prints one line, the version and runs per skill over the period, for the user to paste wherever they choose. It holds no repositories, costs, timestamps or hosts, and sends nothing. `solo-show-usage` offers it when the user wants to share how they use Solo.
- `tests/skill-log.test.ts` proves the skill hook stores only `time`, `plugin`, `skill` and `host`, never arguments, output or paths; stays off by default, with `DO_NOT_TRACK` and in CI; ignores other plugins' skills; and never fails the session.

## [0.28.0] - 2026-11-17

### Changed

- `solo-write-copy` no longer stops for your approval of a brief or a first item. It writes the brief for itself and delivers the whole result at once, then takes your notes in one round.
- For a page, `solo-write-copy` decides the page before the sentences: it can restructure, merge or cut sections, and it says what it changed.
- `solo-write-copy` starts each item's pitch from what you have said is impressive, ahead of what is easiest to cite in code.
- A project's style rules guide `solo-write-copy` rather than bind it. When one fights how the page reads, it makes the call and names it.
- Hard limits still bind: privacy, secrets, legal and employer rules, required notices and never inventing. Your own words still win.
- Technical facts on a product page can sit one tap away in a clearly named disclosure, not only in plain view.
- When each round fixes the last note and breaks something else, `solo-write-copy` rereads every note and redoes the page as one whole.

## [0.27.0] - 2026-11-16

### Changed

- `solo-write-copy` starts with a brief: each reader the words must win and what each should leave with. For every item it names why someone would want it and the part they'd show a friend, read from the repo that owns the item.
- Activity counts and safety checks back a claim in `solo-write-copy`; they are never the pitch.
- For a new page, or when you say the copy doesn't sell, `solo-write-copy` can show you the brief before any copy.
- For products, projects or roles shown side by side, `solo-write-copy` can get your yes on one item before writing the rest.
- A new side-by-side step reads items of one kind together and rewrites them until they no longer read as one template. Changelog entries, buttons and labels keep their set pattern.
- The `solo-write-copy` craft guide covers several items of one kind and pages with a general and a technical reader.

## [0.26.5] - 2026-11-16

Still open in the `solo-write-copy` scan:
- A sentence that starts with a link's or button's text followed by a comma, bracket or dash and at most 40 more characters isn't checked for `repeat`, such as "Trip Planner, the travel app" beside a "Trip Planner" link.
- Two links or buttons with nothing between them are read as two labels, even when one sentence runs across them.
- On a page with more than 5,888 tags holding alt, title, aria-label or meta text, the tags past that count take the section of the last one before them, so their alt text can be compared with the wrong section.

### Fixed

- An HTML heading without a closing tag no longer swallows the text after it. It ends at the next block-level tag, a new heading included, or at a blank line, whichever comes first, in HTML and in Markdown alike. A heading with its closing tag still runs to that tag.
- A private-use character written as an entity, such as an icon font's `&#xE100;` or `&#xE000;`, reads as an unknown character, so it can't move alt text into another section or pose as a heading.
- Section names collapse runs of spaces, so `<h3>01<br>Discovery</h3>` is named "01 Discovery", and drop a heading's closing hashes, so `## Title ##` is named "Title".

## [0.26.4] - 2026-11-16

Still open in the `solo-write-copy` scan: a sentence that starts with a link's or button's text followed by a comma, bracket or dash and at most 40 more characters, such as "Trip Planner, the travel app" beside a "Trip Planner" link, isn't checked for `repeat`; and two links or buttons with nothing between them are read as two labels, even when one sentence runs across them.

### Fixed

- The `solo-write-copy` scan decides what is a heading in one place, so placing alt text and building sections can't disagree. Each of these now starts exactly one section, in HTML and in Markdown:
  - a heading split by a line break or blocks inside it, such as a README's logo, `<br>` and name, or `<h3>01<br>Discovery</h3>`;
  - a numbered heading, such as `<h3>1. Discovery</h3>` or `## 1. Discovery`;
  - an HTML heading that is only a link address;
  - each HTML heading on a Markdown line that holds several.
- `#` and Setext headings are read only in Markdown and plain text, so a paragraph starting with `# ` on a built page stays a paragraph.
- A private-use character in the input, such as an icon-font glyph, is read as an unknown character and never as one of the scan's own marks.
- An alt flag on a long Markdown line names the heading it falls under, as it does on a built page.

## [0.26.3] - 2026-11-16

### Fixed

- The `solo-write-copy` scan compares only alt text with its section for `repeat`, so a `title`, `aria-label` or page description that restates the text beside it, such as an `og:title` matching the page title, isn't flagged.
- In HTML, a heading that starts with a short number, such as `<h3>1. Discovery</h3>`, starts a section for alt text too, and HTML headings sharing one line of a Markdown file each start their own.
- A placeholder such as `<area code>` stays in the text instead of being read as a tag.

## [0.26.2] - 2026-11-16

### Fixed

- The `solo-write-copy` scan reads alt text apart from the page's text again, so a picture no longer splits a sentence or turns a heading that starts with an icon into body text, and a long alt no longer counts toward rhythm, triads or fragments.
- Alt text is decoded once, so `&amp;mdash;` stays as written, and alt on `input type="image"` and `area` is scanned again.
- Alt text still joins the section it sits in for `repeat`, and a label followed by a screen-reader note, or two lowercase labels side by side, isn't counted as a repeat.

## [0.26.1] - 2026-11-16

### Fixed

- The `solo-write-copy` scan decodes numeric entities such as React's `&#x27;`, so a built page's contractions are checked and `repeat` no longer reports pieces like `x27 s`.
- A heading built from elements side by side, such as a number or icon beside its title, stays one heading, and a Setext heading starts a new section.
- Inline elements side by side, such as a link followed by a screen-reader note, stay in one sentence; only labels are read apart.
- Alt text is read where the picture sits, so it's compared with its section for repeats, and alt and title flags on a long built line name their heading.
- The same link or button label on every card isn't flagged as a repeat.

## [0.26.0] - 2026-11-16

### Added

- The `solo-write-copy` scan reads alt text, `title` and `aria-label` attributes, the page description and social titles, so a built page is scanned in full.
- The scan flags a phrase said twice in one section (`repeat`), and its editing pass asks whether another field of the same item already makes the claim.

### Changed

- On a built page whose text sits on a few long lines, each flag names the heading it falls under, and labels in neighbouring elements are read apart instead of run together.
- `solo-write-copy` says a clean scan proves little, gets a cold read for reports and recommendations as well as published words, gives the reader the lines you already approved, and saves verdicts on a report in the voice guide of the project it's about.

## [0.25.0] - 2026-11-16

### Added

- `solo-write-copy` writes and rewrites words people read, such as pages, READMEs, release notes, PR descriptions, emails and posts. It starts from the reader and the real specifics, edits in one-question passes, scans for AI-writing tells with its own script and saves your picked and rejected lines in the project's voice guide.

### Changed

- The `solo` router sends writing and rewriting words people read to `solo-write-copy`.
- `solo-choose-approach` writes a new page's words with `solo-write-copy`, and `solo-review-design` hands rewriting a screen's words to it.

### Fixed

- The `solo` router's trigger eval looked for the router's old `solo-workflow` name, so it failed on every run; it now checks for `solo`.

## [0.24.0] - 2026-11-16

### Added

- `solo-show-usage` shows which skills, tools and agents ran, what they cost and whether usage is still being recorded. It opens the dashboard in the host's own browser view and keeps usage off hosted pages.
- `solo usage` and `get_usage` now open with when usage was last recorded, and warn after a day without events, so a stopped receiver no longer looks like a quiet week.
- `solo-choose-approach` gained a visual directions guide: research real sites, write the words for the actual reader, then show two or three rendered directions before anything is built.

### Changed

- The `solo` router sends a new page, site or visual identity to `solo-choose-approach`, and `solo-build-change` sends it there when no direction has been picked.
- Visual reports open where the user already is: an Artifact or the built-in browser in Claude Code, the in-app browser in Codex. They are no longer handed over as files to download.

## [0.23.1] - 2026-11-16

### Fixed

- `solo user-facing` and the deep-review workflow no longer asked for a design review for code generators' templates of code, settings or Markdown, such as a plugin scaffold's `SKILL.md.tmpl` or `.gitignore.tmpl`. Templates in folders people see (`emails/`, `public/`, `content/`, `locales/` and the like), markup templates (`page.html.tmpl`) and files under `templates/` without a `.tmpl` suffix still count.
- A `solo merge` refused before it began left its task record open, and that record then blocked every later merge in the checkout through its stale snapshot. A merge record that never started now gives way to the next merge, which notes it as superseded; a record with any recorded work still blocks.

## [0.23.0] - 2026-11-15

### Added

- Added shared HTML report guidance and an adaptable layout using Sidecut's design tokens and editorial voice.

### Changed

- Design comparisons, blind bakeoffs and design reviews defaulted to visual reports. Research and other explanations used them when useful.

## [0.22.2] - 2026-11-14

### Changed

- Delivery and status guidance names the repository in every provider command, and counts a release or tag only when its repository, version and commit all match the merged head.

## [0.22.1] - 2026-11-14

### Changed

- The GitHub repository and both host manifests now use `SidecutStudio/sidecut-solo`. Repository checks use the matching name directly. Existing Solo settings filenames and saved state remain compatible.

## [0.22.0] - 2026-11-14

### Changed

- Breaking: renamed the plugin to Sidecut Solo (`sidecut-solo`), the router to `solo`, and action skills from `solo-workflow-*` to `solo-*`. Reinstall it from its marketplace and use the new skill names. MCP connections and Codex role profiles now use `solo`; existing settings, task records and usage history remain readable.

## [0.21.1] - 2026-11-13

### Changed

- Releases use the release workflow and script every Sidecut plugin repo shares, from sidecut-agentskills 0.5.0. The release ZIP is now named `sidecut-solo-workflow-<version>.zip`.

## [0.21.0] - 2026-11-13

### Added

- `review` setting in `solo-workflow.toml`: `auto` (default), `deep` (every change deep, as before) or `light` (keep standard changes same-agent; deep areas stay deep). `review_model` picks the model for standard reviews.

### Changed

- Review is sized to the change. `solo user-facing` suggests a level from the changed files and line count. Light (prose docs, dependency bumps, images, or up to 10 lines in one source file) is a careful same-agent pass with no extra agent. Standard (ordinary work) is one independent reviewer on a cheaper model, `sonnet` by default. Deep (sign-in, secrets, payments, stored data, CI and release machinery, hooks, host settings, or a large change) uses your own model, plus the refuter for surprising findings. Skills, references and specifications are never light.
- After a light or standard review, the re-review covers the fix diff alone, at the level that diff calls for. After a deep review, the next one is deep again.
- Reviewer briefs ask for blocker and major findings with evidence, not a general opinion.

## [0.20.0] - 2026-11-13

### Added

- Added fresh-session trigger evaluations for every skill.
- Added the standard opt-in local skill hook while retaining requested usage logging, refusal reports and dashboard support.

### Changed

- Breaking: the plugin installs as `sidecut-solo-workflow` and every skill has a new name (for example `solo-status` is now `solo-workflow-check-status`). Reinstall it from its marketplace; the `solo-workflow` skill keeps its name.
- Migrated the install ID and package path to `sidecut-solo-workflow` while preserving the Solo Workflow product name and helper data identifiers.
- Rewrote the skills with the `solo-workflow` prefix, focused procedures and local supporting references.
- Moved installed helper source, QA data, examples and the deep-review workflow into `server/` while preserving their responsibilities.
- Aligned Codex role profiles, host hook registration, manifests and copied package documentation with the current layout.

### Fixed

- The merge guard also catches the admin merge flag when it's written with shell backslashes.
- Kept current-head review, required-check gates, delivery permission, recovery and task ownership explicit throughout the rebuilt guidance.
- Kept version-pair regression comparisons separate from with-plugin and without-plugin attribution records.

## [0.19.1] - 2026-11-13

### Changed

- A new icon: a white branch-merge mark on a near-black tile with an orange full stop. Codex shows it for the plugin and each of its skills.
- The brand colour is orange, `#FF6B00`.

## [0.19.0] - 2026-11-13

### Changed

- Solo now has a read-only MCP server for Claude Code and Codex with six tools: `get_settings`, `get_work_state`, `get_pr_checks`, `list_merged_branches`, `get_user_facing_changes` and `get_usage`. Each one calls a read-only helper command, so agents can check where things stand without asking you to approve shell commands. Nothing on it merges, pushes or deletes. It needs Node.js 20 or newer.
- `get_usage` shows the usage dashboard right in the chat in hosts that draw MCP Apps, such as the Codex desktop app. Claude Code and the Codex CLI get the same report as text.
- Each skill that pre-approves a read-only helper command now also pre-approves the matching tool.
- `solo.ts usage --json` prints the report and the dashboard's numbers as JSON.
- The dashboard shows costs from $1,000 to $9,999 as whole dollars instead of with three decimals.

## [0.18.0] - 2026-11-13

### Changed

- Every skill's name now starts with `solo-`: `solo-build`, `solo-finish`, `solo-review` and so on. The router keeps `solo-workflow`. Installed plugins share one list of skill names, so a bare `build` or `review` could clash with another plugin's, and Codex's `$name` has no plugin prefix. Start one by name with `/solo-workflow:solo-review` in Claude Code or `$solo-review` in Codex. The old names don't work any more, and the `explore` and `investigate` aliases are gone.
- The merge guard now runs in Codex too, from one `hooks/hooks.json` both hosts read. Codex runs it only after you trust it in `/hooks` (or Review hooks in the desktop app). To make that work, the Codex manifest moved to `.codex-plugin/plugin.json`: Codex doesn't load hooks from a plugin with the newer root `plugin.json` yet (openai/codex#47925).
- Each skill has Codex metadata (`agents/openai.yaml`): a display name, a short description, a starter prompt and Solo's colour. Dogfood only starts in Codex when asked for.
- In Claude Code, each skill pre-approves the read-only helper commands it uses (such as `inventory`, `checks` and `config`), so those no longer ask for permission. Commands that change something, such as `push`, `merge`, `run` and `cleanup`, still ask every time.
- `remote-state` refuses a `--remote` that starts with `-`, which git would otherwise read as one of its own options.

## [0.17.1] - 2026-11-13

### Changed

- Setup's Solo section in `AGENTS.md` is now a two-line pointer: load the Solo skill that fits, or the `solo-workflow` skill when it's unclear which. The skill list it used to carry went stale in every repo whenever a skill was added or renamed; the skills' own descriptions and the `solo-workflow` router already carry that map, and a test keeps the router listing every skill. Run Setup again to replace the old list.

## [0.17.0] - 2026-11-12

### Changed

- Skills that did two jobs are split into one skill per job. `explore` becomes `decide` (choosing between options, ranking drafts blind) and `research` (looking things up from docs and other sources, with links). `investigate` becomes `troubleshoot` (why something is broken or slow) and `status` (where the work stands and what's safe to remove).
- `explore` and `investigate` still work: each is a short skill that passes the request to the one that fits, so old prompts and the AGENTS.md section written by 0.16.0's Setup keep working. Run Setup again to refresh that section with the new names.
- All 16 descriptions together are shorter than 0.16.0's 12 (3,401 characters, down from 3,645), and a test keeps them under that limit.

## [0.16.1] - 2026-11-12

### Changed

- A task record whose merge already went through no longer blocks the next `solo.ts merge` in the same checkout. Before, merging a second PR there refused with "Working state changed", and after a `resume` with "still has uncertain work", until the old record was reconciled by hand. An unconfirmed merge, push or other uncertain action still blocks, and `resume` still asks for `reconcile` before more steps under the old record.

## [0.16.0] - 2026-11-12

### Changed

- Skill descriptions are about half as long (about 3,500 characters in all, down from 7,100) and lead with the job in plain words. Claude Code drops the descriptions of rarely used skills when the skill list runs out of room, and short descriptions keep Solo's skills findable.
- Setup adds a short Solo section to the project's `AGENTS.md` (and `@AGENTS.md` to `CLAUDE.md`) naming which skill fits which job. Claude Code and Codex both read it every session, so the agent picks Solo's skills without the user typing their names. Run Setup again in existing projects to add it.
- The README is rewritten for people who don't write code: what it does, a "Words you'll see" list, and example requests for each skill. Repo-only details (CI platform, usage receiver, release mechanics) moved out.
- Plain-words manifest description and Codex starter prompts.
- LICENSE names Sidecut Studio only.

## [0.15.0] - 2026-11-12

### Changed

- The merge guard hook no longer asks before `gh pr merge` or a `gh api` merge. Its "ask" stopped work even in Bypass permissions mode, matched merges inside long chained commands, and was approved every time it was answered (58 of 58). It now refuses only an admin merge, the kind that skips GitHub's required checks, and tells Claude why instead of prompting.
- Finish accepts `gh pr merge --match-head-commit <reviewed head>` (with `--auto` while checks run) where GitHub itself requires the checks, alongside `solo.ts merge`; never an admin merge.
- `solo.ts merge --blocking-findings none` counts as zero instead of refusing; agents wrote `none` 17 times across recent sessions and had to rerun each time.

## [0.14.2] - 2026-11-12

### Changed

- A refused `solo.ts merge` names every unmet requirement in one message (the review's count of blocking findings, a dirty worktree, publication permission, checks, the review's head) and points to Finish, instead of one refusal per run.
- When the local HEAD isn't the PR head, `merge` says which worktree has the PR head checked out and to rerun with `--repo` there, instead of three reasons about the wrong commit.
- Any merge goes through Finish: the router, Build and Review now say to load it before `solo.ts merge`, and Finish's description covers "review the fixes then merge".
- Design Review says to read its report template before writing, makes "consequential" concrete (a review that feeds a merge, a Build request or a fix decision, or a Critical finding) and says what to do when the host has no agents to challenge findings.
- Verify and Design Review on one walk of an app write one report: Verify's results first, the design findings by topic, and what wasn't tried kept apart.
- Verify says a pipe's exit 0 isn't a pass: `cmd | tail` reports `tail`'s status.

## [0.14.1] - 2026-11-10

### Changed

- Finish gives the helper's run line, `sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo"`, with the path to use in Codex or from a plain file read, and its first steps say what to find out, with the helper as the shortcut.
- `checks <pr> --reviewed-head <sha>` fails when the PR head is no longer the commit you reviewed. Finish runs it right before adding a merge label and again after the repo's workflow merges.
- Without `--task`, each worktree gets its own default task record, so a `default` record another worktree left behind no longer blocks `merge` everywhere else. A `--task` you name that belongs to another worktree is still refused.

## [0.14.0] - 2026-11-10

### Changed

- Design Review is its own skill (`/solo-workflow:design-review`) for critiquing a screen, page, mockup or redesign. Its method moved out of Review unchanged.
- Review runs both a code review and a design review when a change touches what people see (components, styles, markup, copy, images, fonts, design rules, or a PR described as a design change), or opens with `Design not reviewed: <why>`. A visual PR no longer gets a code-only review in silence.
- `solo.ts user-facing` lists the changed files people would see and says whether the change needs a design review. Review, Build and Finish use it; the deep-review workflow flags visual files as not covered by its code review.
- The router, Build, Finish and the `reviewer` agent (Claude Code and Codex) send visual changes to Design Review; an open Critical design finding blocks a merge.

## [0.13.1] - 2026-11-10

### Changed

- A worktree Git says is "already used by worktree at …" belongs to another session: don't write, merge or push there; report it or work from a new branch.
- When the merged head isn't the one Finish reviewed, Finish compares it with the heads the task itself pushed and, if it isn't one of them, says another session or tool pushed it, instead of naming an author that every commit shares.

## [0.13.0] - 2026-11-10

### Changed

- Review critiques a screen, page or mockup's design: a wide look by topic (usability, layout, consistency, words, accessibility, what works) with severity labels and priority fixes in plain words, every point checked on the live page or in the code first, and a folded handoff for the agent making the fixes.
- Build can start from a design (a screenshot, mockup, Claude Design or artifact page, Builder look or Figma frame): map it onto the product's own components and design values, then compare the result with the design.
- Verify's page checks cover widths, light and dark, overflow, contrast (placeholders included), tap targets and before/after screenshots, using `agent-browser` when it's installed and the host's browser otherwise.
- Explore's bake-off ranking asks for a reply in chat, since a sent page may show as a still copy where its button can't run.

## [0.12.4] - 2026-11-10

### Changed

- When to ask now says how to ask: an offer the user can say yes to (what you'd do, what it changes, costs and how it's undone), then do it yourself with the session's tools instead of handing over commands or dashboard steps. A risky step gets an independent review before the offer.
- Overwriting a branch on GitHub, rewriting history or deleting unique commits is no longer handed to the user to run: explain what it would lose, recommend, and do it only after their explicit yes. Skipping a required check stays off limits.

## [0.12.3] - 2026-11-10

### Changed

- Finish says a review record names only the agents that actually ran on that head; a reread of a head that only merges main is a same-agent check, whatever format the repo's own record uses.
- Finish checks that the merged head is the one you reviewed after every merge, not only when the repo merges for you, and if it isn't, says who pushed it.
- Improve Workflow takes several named problems one after another, each with its own cause, proof and PR.
- Investigate's environment comparison includes which machine actually ran the job: the runner or host name, checked against the runner list, not a nickname.

## [0.12.2] - 2026-11-08

### Changed

- The merge guard also asks before `bash -c "gh pr merge …"`, `sh -c '…'` and `bash -lc '…'`, which it let through.
- With `SOLO_HELPER_LOG=off`, `solo.ts usage` no longer reads a file named `off`; it says the refusal log is off.
- The README, the `usage` output and Explore, Improve Workflow and Dogfood now say that skill-run data needs the usage receiver from the source repository, which the plugin doesn't install; without it, `usage` shows only the helper's refusals.
- Setup has an argument hint, the verifier says why it has no tool allowlist, and the Codex manifest and marketplace list the plugin under Developer Tools.

## [0.12.1] - 2026-11-05

### Changed

- The launcher skips a Bun older than 1.4 and keeps looking, so a stale one on PATH no longer wins over a current one in `~/.bun/bin` or Homebrew; when only old ones exist it names them and says how to upgrade.
- `--help` shows the launcher command, `sh scripts/solo`, instead of `bun solo.ts`.

## [0.12.0] - 2026-11-05

### Changed

- A usage dashboard: `solo.ts usage --html <file>` saves a self-contained page with the totals (sessions, cost, skill runs, active time, pull requests, commits), a daily chart for whichever you pick, and ranked lists of skills, run times, cost by skill and model, MCP tools with failures, subagents and helper refusals. It works offline, follows light or dark mode and fits a phone. The repo's usage receiver serves the same page live at `http://127.0.0.1:4318/`, and now only answers requests addressed to `127.0.0.1` or `localhost` with a real JSON type, so a web page can't read the dashboard or add records.
- The helper runs through a small launcher, `scripts/solo`, that finds Bun in `$BUN_INSTALL/bin`, `~/.bun/bin`, `/opt/homebrew/bin` or `/usr/local/bin` when the session's PATH leaves it out, as background workers and sandboxes often do, and says plainly when Bun isn't installed.

## [0.11.0] - 2026-11-05

### Changed

- `solo.ts usage` shows which Solo skills ran and how they started, which never did, sessions where only the router ran, and the helper's own refusals. It reads Claude Code's local usage export when you keep one, and a new local log of helper refusals (fixed wording only, with names, paths and values replaced; `SOLO_HELPER_LOG=off` turns it off). Skill run times now stop at a 30-minute idle gap instead of counting days.
- Every helper command takes `--help`, and an unknown option says where to look.
- `merge` starts a task record when there is none, takes its review inline (`--reviewed-head`, `--reviewer`, `--review-notes`), ignores the agent host's own untracked files (`.claude/worktrees/`, `settings.local.json`, `launch.json`), refuses while another task record has uncertain work, and says which worktree owns a task record started elsewhere.
- Dogfood no longer reads `claude-proactive` as automatic in the desktop app, which logs typed slash commands that way. Build, Finish and the router say to load Verify, Review and the routed skill.

## [0.10.0] - 2026-11-01

### Changed

- Explore can run a blind bake-off. You rank unlabelled drafts of one brief (a wordmark, a page, copy, one prompt across models) in a gallery page before seeing who made which or reading a sealed second opinion. Then the reveal shows each entry's time, cost and failures.

## [0.9.1] - 2026-11-01

### Changed

- When nobody may be watching (a background agent, a side session, a scheduled run), an agent sends its question to whoever started it or ends with it, instead of waiting on a prompt nobody sees.
- A single read-only helper gets its brief in the prompt; the shared brief file is for two or more workers.
- Explore points wide digging at the splitting guide, so it can run helper agents in parallel.

## [0.9.0] - 2026-11-01

### Changed

- Agents ask at the moments that matter, before acting: doing more or less than asked, an unsettled design or naming choice, going off an approved plan or skipping a check, new spend or access, and anything irreversible or public. They use the question tool, recommendation first. They stop asking about upkeep the settings cover, such as merging when `merge = "when-green"`, which had become one of the most common questions. Final reports now say what was decided without asking and what was skipped.
- Plan records each open question with a recommended answer and the step it blocks, so Build asks it before that step instead of deciding quietly.
- New guidance for splitting independent work across agents: one shared brief file, each writing agent in its own worktree with its own task record, the main agent on a separate piece, every agent's claimed PR, merge and main-branch run checked on GitHub before reporting, and the reviewer agent before risky merges.
- `solo.ts` accepts `--repo` and `--task` after the command name too (`start "goal" --task x`). Arguments after `--` in `run` are never read as these options.

## [0.8.3] - 2026-10-30

### Changed

- Explore gives effort as agent time (minutes or sessions) and your own time (reviews, approvals, waiting on CI) separately, never as developer-days, and names its basis: a measured run of similar work, or "a guess". Its estimates were out by about 50 to 100 times on 30 Oct: "half a day" for work that took under five minutes in one session.

## [0.8.2] - 2026-10-30

### Changed

- When a push is refused, `solo.ts push` now shows the last lines of Git's output, including what a failing pre-push hook printed, with tokens and private paths redacted. Before, it kept only Git's own "failed to push some refs" line.
- Build, Setup and the helpers reference say `protected_paths` are never edited by hand, but the repo's own generator may rewrite them when its instructions say to.

## [0.8.1] - 2026-10-30

### Changed

- Dogfood no longer points installed users at a usage receiver that only exists in Solo's source repo; it uses a Claude Code usage export only when there is one.
- The Codex setup reference no longer says every agent profile is read-only.
- Build links to Setup for a new repo's settings and to Finish for the task record and verified merge instead of restating their rules. Setup now holds the new-repo settings rule.
- The Codex agent profiles' closing note fits every role: any limit on what the agent may change is an instruction, not a sandbox.

## [0.8.0] - 2026-10-30

### Changed

- Claude Code gets a merge guard hook. In a repo with `solo-workflow.toml`, it asks you before Claude runs `gh pr merge` or a `gh api` merge call directly, since that skips the helper's reviewed-head, CI and merge-policy checks. It does nothing in other repos, needs only `sh`, and is declared only in the Claude Code manifest.
- Each skill except Setup shows an argument hint in Claude Code's `/` menu, such as `/solo-workflow:review [PR number, branch or base..head]`.
- The README lists every component with its Claude Code command, the deep-review workflow and the hook.
- Verify no longer claims "is this ready to ship?", which belongs to Review. The router's description lists its steps in the order it runs them.

## [0.7.3] - 2026-10-29

### Changed

- Dogfood can use the local Claude Code usage file, when it exists, to confirm which skills loaded in a session and whether each was started by name, picked automatically or loaded by another skill. The transcript stays the main source.

## [0.7.2] - 2026-10-27

### Changed

- The README now says the source repository runs CI on Linux x64, after the move off the retired ARM64 runner pool.

## [0.7.1] - 2026-10-27

### Changed

- Refresh the packaged README to match settings precedence, profile installation and host fallbacks. Clarify that source merges, GitHub Releases and installed cache updates are separate outcomes; describe helper networking and worker permissions without claiming host isolation or unverified platform coverage.

## [0.7.0] - 2026-10-27

### Changed

- Deep review costs what the change needs. The `review-change` workflow groups changed files into areas (runtime, prompts and rules, UI, config and CI, high-risk code) with one reviewer each, instead of one per file; tests go with their code, and docs-only files are skipped and listed. Area reviewers run on Sonnet; shell scripts, auth, money, deletion and migrations get Opus. Every reviewer traces what its files produce into the existing features that consume it, and one Opus reviewer reads across areas for where they meet. Each blocker or major finding gets its own Opus refuter, while minor findings share one refuter. The run stays under the host's agent guideline (9 by default), merging areas instead of dropping files, and the report ends with a Cost section: agents by model, output tokens when available, and what was merged or skipped. Two PRs in another repo had taken 46 Opus agents and 4.9M tokens.

## [0.6.1] - 2026-10-27

### Changed

- Deep review's `review-change` workflow works where the plugin's agents aren't loaded, such as a cloud session that cloned the plugin. `agent()` threw "not found" for `solo-workflow:reviewer`, and every file came back unreviewed. A missing role now runs as a general-purpose agent with that role's own instructions (the body of `agents/reviewer.md` or `agents/refuter.md`, kept equal by a test), and the run says so once.

## [0.6.0] - 2026-10-26

### Changed

- Finish delivers through the repo's own merge workflow when the repo's instructions name one (a label a workflow merges on, a merge queue), in place of `solo.ts merge`, keeping the same review, checks and permission, and confirms the merged head is the one it reviewed. One repo merges by an `automerge` label, and Finish had no way to know.
- Verify follows the repo's instructions for reaching previews behind host sign-in and for its test account, and counts an allowance for paid runs that the repo states. It never asks for a preview access secret or password in chat; with no documented way in, the check is blocked.

## [0.5.0] - 2026-10-23

### Changed

- `solo.ts push`: pushes HEAD to the branch's upstream by that branch's name, never forces, refuses the base branch, and says pushed only once the remote tip reads back as HEAD. A worktree can't check out a branch another checkout holds, so its branch is named differently from the remote one and a bare `git push` is refused there; one such refusal was lost in hook output and a PR was merged without its review fixes. Build and Finish now push with the helper and merge only through `solo.ts merge`, which refuses a PR whose head isn't the local HEAD.
- Plan: a repo with no plans folder gets `docs/plans/` instead of a question.

## [0.4.1] - 2026-10-23

### Changed

- The helper reads PRs, checks and merged PRs, and merges, through GitHub's REST API instead of `gh pr`, which needs GraphQL. `checks`, `gate`, `merge` and `delete-merged` now work in Claude Code on the web, where GraphQL is refused. Merges still go only at the checked head.

## [0.4.0] - 2026-10-23

### Changed

- Reads only `solo-workflow.toml` and `solo-workflow.local.toml`, and task records only under `solo-workflow/`. Sidecut Workflows and Ship Properly are retired and every repo has moved over, so their settings names, task records and migration notes are gone.

## [0.3.0] - 2026-10-23

### Changed

- Dogfood: a new skill for logging how a plugin did in real work. It records a finished session (which skills ran, whether each was named or picked automatically, what helped, what was skipped) as a single-arm record that `qa-check` marks attribution-inconclusive. It also covers setting up a with/without-plugin comparison. Verify now covers only whether things work.
- Run records gain a `session` kind, a per-skill `skills` list with versions, and a `mixed` invocation. `qa-check` requires the run's invocation to match its skills.

## [0.2.1] - 2026-10-22

### Changed

- Review: re-reviews after fixes check the fix commits and that each finding is closed, instead of redoing the whole review, when the branch wasn't rebased or merged with main since the review. Otherwise, and after a deep review, the whole change is reviewed again.
- Plan: a plan saved before its repo existed moves into that repo once it does.
- Build: a task that creates a repo writes its `solo-workflow.toml` in the first PR.

## [0.2.0] - 2026-10-22

### Changed

- Rebuilt to replace Sidecut Workflows: a router plus nine task skills (Explore, Plan, Build, Investigate, Review, Verify, Finish, Setup, Improve Workflow), specialist agents, and Bun helpers for settings, Git state, task recovery, CI checks, merging and cleanup. Reads existing `sidecut-workflows.toml` and `ship-properly.toml` settings.
