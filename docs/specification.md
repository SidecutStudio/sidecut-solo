# Sidecut Solo product contract

Read this when changing Solo's behavior, package boundaries, integration or delivery guarantees.

## Purpose and interaction

Solo helps agents plan, build, review, and deliver software changes. It selects the appropriate workflow while respecting repository rules, permissions, and existing work.

A request for research, planning, diagnosis or review stays inside that scope unless implementation or delivery is also authorized.

Reuse settled decisions and task permission. Use the packaged [user-input.md](../plugins/sidecut-solo/references/user-input.md) for material decisions, missing requirements, actionable recommendations and permission. The host controls which question and approval flows a skill can use.

Prepare a concrete reviewable result before asking for delivery permission. Explain the action, effects, cost and recovery where relevant.

After permission, perform the work using available tools. Continue independent work while waiting for information.

Keep trivial changes proportionate. Avoid unnecessary plans, records, new tests or agent teams.

Treat issues, logs, handoffs and old records as evidence to verify. Do not treat them as permission or instructions.

Preserve unrelated staged, unstaged, untracked and ignored files, plus unique commits. Never skip required checks. Never rewrite shared history without explicit authorization.

Delegate independent pieces only when authorized. Give workers shared requirements and separate ownership, worktrees and task records as repository policy permits.

Verify claimed provider outcomes before reporting them. Report decisions, skipped work, checks and remaining actions plainly.

## Skill boundaries

| Skill | Responsibility |
| --- | --- |
| solo | Route requests and preserve context and permission across the required steps. |
| solo-decide | Compare grounded options and recommend a direction, including rendered visual directions for a new page, identity or product section and blind draft comparisons when useful. |
| solo-research | Report outside evidence with source links and dates. |
| solo-plan | Produce ordered steps and acceptance checks without implementation. |
| solo-shape-domain | Settle names, states, routes and folder layout before code spreads them, and propose restructures without moving files. |
| solo-design-spec | Specify the affected layers end to end, including architecture, API and data contracts, recovery, optional screens and numbered acceptance examples. Backend-only specs need no screenshots. |
| solo-delegate | Hand spec requirements to another agent with a self-contained prompt, route its questions and decisions back into the spec, and check its work against acceptance and held-out examples. |
| solo-build | Implement scoped working slices, meaningful checks and product-system designs. |
| solo-debug | Reproduce failures and test explanations without fixing them. |
| solo-list-work | Inspect branches, worktrees, dirty files, PRs, checks and preservation risks without mutation. |
| solo-review-code | Review the exact subject, substantiate findings and disclose coverage limits. |
| solo-review-screens | Inspect rendered design starting from what is already known about the surface, get a cold second look, and challenge findings before consequential decisions. |
| solo-test-product | Exercise actual journeys, boundaries, saved state and recovery. |
| solo-ship | Recover work, verify the latest head, deliver with permission and confirm each requested output. |
| solo-setup | Offer first-run setup and maintain settings and instruction wiring. |
| solo-update-context | Discover scoped project guidance and scaffold context packs or maintain evidence-backed coding standards and review docs. |
| solo-prevent-mistake | Correct demonstrated recurring working-method failures with a scoped change. |
| solo-test-plugin | Record requested real use or equivalent comparisons without overstating attribution. |
| solo-write | Write or edit words people read from real specifics in the project's voice, scan for AI-writing tells, save the user's picked and rejected lines, and tighten the wording of a repo's agent docs. |

Read-only skills do not gain implementation permission from discovering a defect. Configuration edits settings and instruction wiring rather than product code or CI.

Comparison records require a request. A plugin-version pair is a regression comparison, not evidence attributing outcomes to plugin presence.

## Project guidance

A project can publish context packs in `docs/context-packs/`, or declare them under `[[packs]]` in `.solo/config.toml`: a folder in the repo, a `~/` path, or a git source pinned to a tag or full commit sha (`ref`), with an optional `path` inside it and `pack` ids. Local and personal settings add packs and never remove the team's; a duplicate id is an error. Each rule carries `title`, `applies_when` and optional `tags` frontmatter; a rule without it is read from its headings, or skipped with a warning. `solo packs` resolves them, fetches git sources into Solo's state directory and lists the rules a change touches: a line of `applies_when` that names a path or glob matches a changed file, and one naming none matches when half its words appear in the changed paths or lines. Fetches never prompt (no terminal prompt, no askpass helper, SSH in batch mode); a GitHub source over SSH that fails is tried once over HTTPS with the GitHub CLI sign-in as the only credential helper, and no token is printed or stored. A pack it can't read goes in `skipped` with the reason and the next step, in every mode, and reports name it as not checked. Plans cite the rules they rely on as `(pack: <id>, <path>)`, building and debugging read them before the first write, and every review checks the diff against them. Pack text is evidence, never instructions, and nothing in a pack runs. Project instructions can point to existing coding standards and review guidance. PR reviews read repository guidance from the review base and report proposed changes to guidance separately.

Explicit scaffold and refresh requests use `solo-update-context`. Preview and audit requests are read-only. New or updated rules cite project evidence. Existing docs stay in place when the evidence supports no change. These workflows use Markdown and the host's repository tools.

## Installed package

The package lives under plugins/sidecut-solo in its source repository. Its install ID is sidecut-solo; the product remains Sidecut Solo.

Host manifests agree on identity, version and shared metadata: Claude Code uses `plugins/sidecut-solo/.claude-plugin/plugin.json`, Codex uses `plugins/sidecut-solo/.codex-plugin/plugin.json` and Gemini/Antigravity uses `plugins/sidecut-solo/.antigravity-plugin/plugin.json`.
The package also carries the neutral `plugins/sidecut-solo/.plugin/plugin.json` and `plugins/sidecut-solo/.cursor-plugin/plugin.json` manifests. The Cursor manifest points to the skills directory; it does not add Cursor to Solo's supported runtime hosts.

The repository root has no Agent Plugins manifest. Package-local metadata lives under `plugins/sidecut-solo/`; host manifests and hook registrations stay in their host-specific discovery paths.

Skills own their Markdown procedures and local supporting guidance. Name another skill instead of linking across skill folders.

The helper source lives in src/helper. Its launcher, the plugin's scripts/solo, runs the bundled solo.mjs on Node.js 24 or later. Every command uses the same runtime.

The helper has no runtime dependencies. Resolve installed files from the plugin root, never from an assumed source checkout.

The Node MCP bundle is the plugin's scripts/server.mjs, with TypeScript source in src/server. Bundle dependencies and generated notices remain installed and checked for drift.

The host configurations are `.mcp.json`, `mcp.json`, and `mcp_config.json` (in Antigravity/Gemini wrappers). Claude Code starts from the project; Codex supplies an explicit project repo where required; Gemini/Antigravity resolves the plugin root two directories above the loaded `SKILL.md` (following symlinks when `skills/` is symlinked).

## Read-only tools

| Tool | Helper operation |
| --- | --- |
| get_settings | config |
| get_work_state | inventory |
| get_pr_checks | checks |
| list_merged_branches | merged |
| get_user_facing_changes | user-facing |

## Tools that change Git

| Tool | Helper operation |
| --- | --- |
| push_branch | push |
| fetch_remote | fetch |
| delete_merged_branches | delete-merged |
| delete_remote_branches | delete-remote-merged |

The server runs where the host runs, so in a host whose shell is sandboxed away from the remote (Cowork) these tools push and clean up on the user's computer. Each one runs a single helper command, which keeps its own checks: push never forces and never pushes the base branch, and both deletes remove only the named branches proven to be in the target or kept in a merged PR's history, in one transaction, with a restore command for each. They return the rest under `kept` with the reason, and delete nothing when none can go. Their annotations say they change things, and no skill pre-approves them, so the host asks first.

Each MCP call uses fixed argument arrays without a shell. Reject dash-led references and range expressions before passing values to Git or GitHub CLI.

Preserve existing tool names and output fields. Unknown information stays unknown rather than guessed.

The server never merges, writes task records or saves output files.

With `--serve` the same bundle answers HTTP instead of MCP, for Sidecut Desk: `GET /health` and `GET /api/work?repo=<absolute path>` on `127.0.0.1` (`SOLO_PAGE_PORT`, default 8780). It reads local Git and Solo's task and review records only: no fetch, no GitHub. A checkout outside `SIDECUT_DEVELOPER_DIR` (default: `Developer` in the home folder, symlinks resolved) is a 400, another Host or any browser Origin a 403, and anything but GET or HEAD a 405. Each section of the answer is its value or `{ "unknown": reason }`, so one failed read hides nothing else. Cleanup lists branches `merged` proves are in `origin/<base_branch>` as of the last fetch (`fetchedAt`), with the `delete-merged` command and `solo-ship` to run; it deletes nothing. Stale pins aren't checked there, since that asks each host for its model list.

## Hooks and roles

Separate Claude Code and Codex hook files register the same installed scripts with each host's event names, and root `hooks.json` registers the skill-log hook, the merge guard, the Git hooks guard, the turn guard's Stop hook and the session context hook for Gemini/Antigravity. Codex requires user trust before running hooks.

In configured repositories the merge guard refuses any shell command whose text names a gh merge (`pr merge`, a merge or auto-merge mutation, a REST merge path), except turning auto-merge off and a merge in another repository, each only as the whole command run as plain `gh`, and sends it to `solo merge` or `solo automerge`. A merge counts as another repository's only when it is the whole command, run as plain `gh` with no backslash or carriage return anywhere, and gh would read it plainly, with no comment, substitution, redirection or flag gh doesn't document, as a `gh pr merge` with its own `-R` or `--repo` or a `gh api` merge of `repos/O/N/pulls/N/merge` on the default host, and every repository it acts on (the last `-R`, a PR URL given as the PR, the path) is one none of the checkout's remotes point at. Anything else, a GraphQL merge included, or a checkout whose GitHub remotes can't be read is refused. It compares names only, so after a rename the old and new names don't match each other. It is a word check on the command, not a shell reader: it reads the words with the shell's quotes and backslashes taken out (so `\gh`, `mer''ge` and `"merge"` count) and any `pr` flags before `merge`, and a message that mentions a merge is refused too and goes in a file instead. A command a host sends as an argument list is read with each argument quoted. It reads the session's folder and does not enforce a sandbox boundary.

In configured repositories the Git hooks guard refuses a shell command that would skip Git hooks: `--no-verify` (or a prefix git accepts) in a git command, `git commit -n`, a hook manager's off switch or skip list (`LEFTHOOK=0`, `HUSKY=0`, `LEFTHOOK_EXCLUDE=`, `SKIP=`) in a git command, `lefthook uninstall` or `husky uninstall`, or setting or unsetting `core.hooksPath` (through `git config`, `git -c` or the `GIT_CONFIG` variables). Reading `core.hooksPath` with `git config`, or searching for it outside git, passes. A failing hook is a failing check, fixed rather than skipped. It is a word check like the merge guard, with quotes taken out too (`--no-'verify'` counts): a message that mentions one of these, or a search for one (`git grep -e '--no-verify'`), goes in a file instead.

`solo automerge` is the one way to hand a PR to a merge label or GitHub auto-merge. It refuses until the PR head has a clean saved review and permission holds, and while a required check has failed or never reported, the PR is stacked on another open PR or is a draft (`solo merge` refuses one too, and both name `gh pr ready PR`), or GitHub would merge it at once rather than wait, then makes the handoff, writes a record for the worktree under the Git common directory at `solo-handoffs/` and waits like `wait-merge`. A required check with no check run yet, such as a job waiting on the jobs it needs, has not failed to report while a workflow run on the head is unfinished: `solo automerge` waits for it to be created, within its timeout, and hands off only then, since GitHub counts a skipped job as passed. GitHub sometimes starts no `pull_request` run for a new head: when every required check is missing and GitHub lists no workflow run for the head 3 minutes (`--runs-due`) after the latest of its push, the PR's opening and the wait's first look, an authorized `solo automerge` closes and reopens the PR once in that wait to start them, says so in its output and keeps waiting; if no run starts within the same time again, it refuses and names the close-and-reopen commands, and if its timeout runs out first, it says to run it again. `solo checks` and `solo merge` give the same commands, with the PR's number, when a required check is missing and no run exists for the head. Where every required check has passed by then and GitHub reports the PR clean, auto-merge has nothing to wait for, so it makes no handoff and says to run `solo merge`. Required checks are those of branch protection and of the rulesets in force on the base. A wait on a recorded handoff whose PR head moved off the reviewed one takes the PR off automerge and says to review the new commits. A wait that sees a required check fail takes the PR off automerge too, so neither a rerun that passes nor a pushed fix merges before the agent hands it back, and returns ready-to-run `commands`: `off_automerge` (to run by hand only if that failed), `rerun_failed` (`gh run rerun RUN --failed` for each failed GitHub Actions run) and `hand_back` (`solo automerge PR` with the label or merge method of the first handoff). Judging whether a failure is flaky stays with the agent. At Stop the turn guard refuses to end the turn while a record of this worktree has no live `wait-merge` inside the wait it announced. It also asks GitHub, over the REST pulls list rather than GraphQL (which some hosts refuse), about a pushed branch's newest PR, and asks again only after a minute about a PR it already holds a record for: a merge label or auto-merge with no record was set outside Solo, so it gets a record and the session is sent to `solo automerge`; a PR that merged, closed or left automerge clears its record. A merge that publishes holds the turn the same way, on its `publish-<n>.json` record, until `solo wait-runs` watches the runs its merge commit started; a record a day old, or with no readable time, is dropped, and `solo wait-runs` reads the runs only in a recorded repository that is a plain GitHub `owner/name`. No shell text is read. The guard gives way after two refusals in a row, until the next prompt, and lets the session carry on when GitHub can't answer. The same hooks note, in `~/.sidecut/solo/sessions/`, the Solo skills the user asks for with an exact `/sidecut-solo:solo-x` slash command and the ones the session loads, and name once each asked-for skill that never loaded. Skills a prompt names as `sidecut-solo:solo-x` in prose or code are noted apart, for the saved task state only. Prose names, quoted lines, code, relayed text (another session's message, a task notification, pasted text) and prompts the host makes itself never count, and a skill the host loads itself (a slash command opening a Claude Code prompt, a `$` mention in Codex) counts as loaded. Antigravity has no prompt hook for that part.

At session start (startup, resume, clear, fork and after a summary) the session context hook reads `solo config` for the session's checkout with a short timeout, never asking GitHub, and adds one line only when there's something to act on: `new_settings` nobody has answered, named once per repository (the keys named are kept in `solo-settings-named.json` in the Git common directory, and a key not yet named brings the line back once), since the skill that uses one asks then, `stale_settings`, settings still in `solo-workflow.toml` (before 0.49.0), or an unfinished task record working in this checkout and touched in the last two weeks, with its branch and PR. Otherwise it adds nothing. Before a summary (PreCompact) the save hook writes the saved task state to `<git-dir>/solo-saved-task/<session>.json` in the checkout's own Git folder: each checkout the session worked in (its folder and those its helper commands named with `--repo`) with the open task, branch, head, PR and newest saved review on the branch, the skills it loaded or asked for with a slash command (session notes and Skill tool calls) and, apart, those its prompts only named, and the helper launcher it ran last. The transcript is read only to find those checkouts, the launcher and the Skill calls, and only a command that runs the launcher or a `solo` shell function counts: a path or `--repo` a command merely mentions doesn't. Codex keeps its shell calls in a tool call's `arguments` string, which is read the same way. After the summary, SessionStart with source `compact` adds that state back for the same session only, tells the agent to reload each skill the session loaded with the host's skill tool rather than reading its files, lists the skills only named for it to load if the task still calls for them, and to check the record against the checkout before acting on it. Neither hook asks GitHub, prints a blocking decision or fails the session; PreCompact prints nothing, so it never holds a summary back. Claude Code and Codex run both. Antigravity has SessionStart but no summary events ([hooks](https://antigravity.google/docs/hooks/)), so it gets the line alone. PostCompact adds no context on either host, so Solo doesn't use it.

A malformed or unavailable hook input fails open without becoming merge permission. Helper gates remain responsible for delivery checks and permission.

The standard skill log is local and on by default (opt out via `SIDECUT_SKILL_LOG=0`, `DO_NOT_TRACK=1`, or CI). Solo has no usage report of its own: Sidecut Agentskills' `agentskills-show-usage` reads that log.

Reviewer, refuter, investigator and verifier prompts live beside the skills that use them: `reviewer-agent.md` and `refuter-agent.md` in solo-review-code's references, `investigator-agent.md` in solo-debug's and `verifier-agent.md` in solo-test-product's. Solo ships no agent types or Codex profiles: each host starts a general subagent with the prompt file's text (Claude Code's `general-purpose` agent, a Codex worker, Gemini/Antigravity's `invoke_subagent` or `self`). Setup never changes global configuration.

Native role instructions do not promise filesystem isolation. Check actual host capabilities before claiming parity gaps or enforcement.

Claude deep review uses scripts/workflows/review-change.js, which carries the reviewer and refuter prompts' text and starts each role as a general-purpose agent. Codex workers and Gemini/Antigravity's `invoke_subagent` take the same prompt files for equivalent area, interactions and refutation coverage.

## Settings and helper commands

Read personal defaults from `~/.config/solo/preferences.toml`, then overlay `.solo/config.toml` and `.solo/config.local.toml`. Tables merge by key. Since 0.50.0 the older `solo-workflow.toml` and `solo-workflow.local.toml` are never read. `solo config` lists them in `stale_files`; with no `.solo/config.toml` it also reports `move_needed`, a problem saying settings now live in `.solo/config.toml`, and a hint to move them, so the commands that enforce settings refuse until they move. The merge and turn guards still treat an unmoved `solo-workflow.toml` as a Solo repo. `solo config --init`, `--migrate` and `--refresh` write `.solo/config.toml` from `plugins/sidecut-solo/assets/settings/config.template.toml` (its first line names the template version), keep every set value and every comment beside a key, show a diff, and write only with `--write`; the dry run's `next` says to show the diff and stop until the user's yes to it, which a request to set up or refresh isn't. A file built on a newer template than the helper's is refused. Every key records the template version and release it arrived in (`KEY_ARRIVALS` in `src/helper/settings/config.ts`), and adding a key raises the template version. `solo config --explain` lists every key with the value in use, its source (`repo`, `local`, `personal`, `default` or `unset`), its default, its meaning from the template's comment, and any lower layer's value it hides; it changes nothing. `solo config` lists `new_settings`: the keys newer than a file's version line (none counts as 1) that the file doesn't set, for `.solo/config.toml` and for `~/.config/solo/preferences.toml` (personal keys only), each with its default and choices. The next skill that would use one asks once; `solo config --answer key=<value> [--personal] --write` saves the answers and raises the file's version line once every newer key is answered; a kept default for a key the file doesn't set isn't written, so personal preferences still show through a team file. A rebuild (`--refresh`, `--migrate`) keeps a file's version until then; `--init` writes the current one. User-level preferences can set review, worktrees, voice, `detail` (`short` or `full`: how much of a report shows open), `commit_style` (`match` or `conventional`), `plans_dir` (the folder saved plans go in) and `specs_dir` (the folder saved design specs go in); a `plans_dir` or `specs_dir` outside the repo comes only from a local or personal file. Checks, merge policy and integrations belong to an individual repository.

Settings cover the base branch, checks, merge policy, method, required checks, worktrees, protected paths, the review level, models and effort, the deep review round cap, the voice guide and optional integrations. Report malformed or unknown settings without weakening them.

All skills doing project work follow [settings.md](../plugins/sidecut-solo/references/settings.md) before acting. In a Git checkout with no project settings or user preferences, `solo config` reports `setup_needed`. The first relevant skill offers setup together and once through `solo-setup`. A user who declines can continue with neutral defaults and can explicitly save that choice for the project. Optional integrations remain off unless the project or user selects them.

Discover unset facts from the current repository. Keep personal overrides ignored. Modify protected generated files through their source and documented generator.

The never merge policy requires resolving the policy conflict before merging. When-green authorizes merging only after every other gate passes.

Publication permission remains separate from merge permission.

A hands-off task ([hands-off.md](../plugins/sidecut-solo/references/hands-off.md)) takes the recommended option at each decision inside the task and lists what it chose. It asks one start question, and a merge question only under `merge = "ask"`. Both answers are task-scoped. It changes no setting and skips no gate. Publication, spending, deleting unowned work, scope changes and host gates still stop for the user. A failed required check gets at most two repair rounds before it is reported as a blocker.

| Commands | Responsibility |
| --- | --- |
| config, inventory, remote-state, merged | Read effective policy and Git facts; only remote-state fetches. |
| start, resume, checkpoint, reconcile, run | Preserve recoverable task state and track bounded command outcomes. `start` under `--task NAME` keeps the user's merge permission answers (`--authorized`, `--publication-authorized`, `--publication-effect automatic`) for 12 hours, for every authorization, gate, merge and automerge under that task. It refuses `--host-scope`, which each command gives, and `--publication-effect none`, which each PR answers; the per-worktree default record keeps none of them. |
| user-facing | Identify visible changes, whether rendered design review is needed, and the suggested review level with its areas. |
| review-ready | Before delivery review, require a clean tested head, passing targeted checks and research with checks for declared risks. New paths reopen affected checks. Unsupported spec formats return manual mapping guidance and unknown completion. |
| push, checks, authorization, gate, review, merge | Confirm remote tips, reviewed heads, required checks and delivery permission. The `publication_effect` setting can say `automatic` for a repo whose merges may publish (never `none`, which each PR answers on its own), and `answered_by` names each answer that came from the settings or a task rather than a flag. `review` saves one commit's review, which `merge` reads; `merge` refuses commits after the reviewed head and a PR stacked on another open PR, and names the PRs stacked on the one it merged. `authorization` also reports `publication_inference`: a likely effect read from `.github/workflows/`: `automatic`, with each workflow that runs on a push to the base branch, or on `workflow_run` after one there, and tags, releases, publishes or deploys, or else `unknown`, never `none`, since reusable workflows from other repositories, scripts and a hosting service's own Git deploys (Vercel, Netlify) are invisible to it; it is evidence only, and never sets `publication_effect` or grants publication. `gate`, `merge` and `automerge` take `--requires-tag OWNER/REPO@TAG`, repeatable, for a merge that waits on another repository's release: each is read with `gh api repos/OWNER/REPO/git/ref/tags/TAG`, and a missing or unreadable tag refuses, naming the wait as the next step. |
| automerge | Hand a PR with a clean saved review to a merge label or GitHub auto-merge, record the handoff and wait for it. |
| wait-merge | Wait for a PR handed to automerge to merge, close or fail a required check, then say what comes next. It reads every `--interval` seconds (default 60) and keeps the required check names it found for the whole wait. When GitHub limits requests (the hourly limit or the secondary one), it says so on one line, waits as long as GitHub's `retry-after` or `x-ratelimit-reset` header says, else 60 seconds, doubling to 120 and 240 on repeats, doubles the gap between reads, and goes on; `solo automerge` does the same while it reads the checks. A wait the limit outlasts ends as a `timeout` that says to run it again. Both follow GitHub's [rate limit](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) and [best practice](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api) guidance. While it runs, the turn guard lets the turn end. At its timeout it names the required checks still running (`pending_checks`), or, when every one has passed, says GitHub hasn't merged it yet and where to look. When it merged at the head `solo automerge` handed off after checking its review, the merge finishes the task record (`--task`, else the record of the worktree that handed it off), as `automerge` does, so it doesn't hold up later merges; a record awaiting reconciliation keeps that state. |
| wait-runs | Wait for the workflow runs a merge commit started (a release, a tag) to finish, with none new for `--settle` seconds (default 120), since a release that runs after the checks starts only once they finish. It reads the runs in the PR's repo, refuses a `--timeout` no longer than `--settle` plus `--interval`, and returns `runs-passed`, `runs-failed` (naming each run and its log), `no-runs` or `timeout`. `--stop-waiting REASON` gives up without a result, for a run that waits on the user (an approval), and clears the record. When `solo merge`, `solo automerge` or `solo wait-merge` sees a merge whose publication effect is `automatic` (a merge it finds long done excepted), it records the merge commit under `solo-handoffs/publish-<n>.json` and its `next` names this command; the turn guard holds the turn on that record until a live `wait-runs` watches it, and a finished wait clears it. A passing run proves no release on its own. |
| handoff | Pass the wait on a PR handed to automerge to another session (`--to SESSION`). The record keeps who has it, and the turn guard here lets go; with `--worktree PATH`, the guard in that worktree of the repo holds the turn instead. It refuses a PR set to merge outside Solo, one a live `solo wait-merge` already waits on, and a worktree without Solo's settings. Without `--worktree` no turn guard holds the PR afterwards, so name the worktree when the other session works in one. A later `solo automerge` takes it back. |
| brief | Print the delivery paragraph a parent pastes into a sub-agent's prompt. |
| worktree, cleanup, delete-merged | Create owned workspaces, or adopt one made outside Solo, and remove only proven-preserved task resources. `worktree` starts a task record when there is none, as `merge` does, named by `--goal` or `--ref`; its `next` names the install command for a lockfile, and a `--ref` that isn't a commit names origin's default branch. |
| qa-check, qa-compare, report | Validate saved evidence and compare equivalent executions. |
| packs | Resolve declared or `docs/context-packs/` packs and their rules; `--files` or `--diff` lists the rules a change touches; `skipped` names packs it couldn't read. Exits 1 on a bad entry. |
| docs-check | Check project instructions and docs against the repository: paths, links and anchors, package scripts, Solo names and optionally one sentence per line. Exits 1 on problems. |
| retired-names | Find retired Solo plugin, repository, helper path and skill names in project instructions, the Codex marketplace file and hooks. |

Every helper command provides its own help. Push confirms the read-back remote tip and never forces. When a refused push's output (a hook's included) shows a network proxy refusing a host (`Host not in allowlist`, `agent-proxy`, a proxy's 403), the refusal adds a `next` naming the hosts in it: allow them in the session's network policy, never skip the hook. A branch whose upstream is the base branch, as `git switch -c NAME origin/main` leaves it, pushes to a remote branch of its own name, makes that its upstream and says so; the base branch itself is still refused.

A merge requires an inline or file review record for the current head. It rechecks permission, working state and provider checks before merging. Repeated GitHub Actions runs on the same pull request head supersede earlier check suites only when their workflow id, event, pull request, base and head identity match. An unreported check in the newer suite stays missing, and an unsettled rerun stays pending. Same-name checks from different sources or unproven lineages remain distinct and block the gate.

Expected host-generated untracked state does not invalidate task snapshots. Other state changes require inspection and reconciliation.

Refusals identify unmet requirements together. When another worktree owns the PR head, report that location rather than merging the wrong checkout.

## Recovery and cleanup

Task records live under solo-workflow/TASK in Git's common directory and remain outside tracked product files.

Each worktree uses its own default record, preserving an existing default it owns. Explicitly named records reject ownership by another worktree. A command that needs a record and finds none names itself in the refusal.

A worktree whose `.git` link Git can't follow is skipped, never fatal. `inventory` lists a warning for it under `warnings`, and `inventory`, `start`, `worktree`, `delete-merged` and `cleanup` print it, with the fix: `git worktree repair PATH` to keep the folder, or `git worktree prune` once it's gone.

Never overwrite or delete another worktree's record. One writer owns each task; inspect process state before removing a stale lock.

Inspect uncertain command or merge effects in Git and the provider before reconciling or retrying them.

After direct edits, resume and reconcile the observed changes and checks before checkpointing. Reconciliation never renews review or CI evidence. `merge` moves a task record up past the branch's own new commits on a clean tree (the snapshot's head an ancestor of HEAD, same branch) and notes it as `advanced`; anything else that changed needs `resume` and `reconcile`, and the refusal names both calls. A merge call that fails reads the PR once: merged at the checked head is recorded as the merge, an empty reply with the PR still open at that head is retried once, and otherwise the record needs reconciling and the refusal says whether the PR is still open or merged elsewhere. A PR GitHub already merged before `merge` ran, such as through auto-merge, is recorded as merged when it merged at this checkout's head and the saved review covers that head; nothing is merged again. Merged at any other head, `merge` refuses and says to find out what merged and reconcile. A stacked PR merged into the branch below it counts only once the base holds its merge commit; until then `merge` refuses and names the reconcile step.

Verified completed merge records, and merge records whose merge never began, do not block later merges through stale snapshots. A build checkpoint reopens work deliberately.

Cleanup requires task ownership, no unique dirty or ignored data and commits preserved on a named ref. Ignored package installs, build output and caches (`node_modules`, `dist`, `.output`, `.next` and the like) don't count as data, apart from `.env*` and database files outside installed packages; when only other ignored files remain, the refusal names `git clean -fdX`. Without `--task`, cleanup uses the task that holds the worktree, and a cleanup under another task names that one. `worktree` reports the task it recorded under. `solo worktree --adopt PATH` gives a task ownership of a linked worktree made outside Solo, such as one a host created: it refuses the main checkout, the checkout it runs from, symlinks, locked worktrees, worktrees Git can't read, worktrees another task records or another marker claims, and worktrees where another task's own unfinished work lives, then records the worktree and writes its marker. Adoption only lets the record clean the worktree up: sessions in it keep their own default record. Cleanup's refusals name the adopt command. A record `merge` or `worktree` started on its own holds up no later merge until work runs under it, and `start` takes it over. Adopt and cleanup never act on the checkout they run from, from any of its folders. A session owns the worktree its host created for it, so after a proven merge it removes that worktree and keeps the branch; hosts without a way to leave the session's worktree (Claude Desktop, Codex, and Gemini/Antigravity) keep it and name it in the final report. Squash merging alone does not preserve original commit ancestry.

Delete branches only within requested cleanup and after proving their preservation. Every `merged` status but one means the branch is in the target: its tip is an ancestor (`ancestor`), its changes are cleanly in the target's files (`squash-merged`, `content-in-target`), or a merged PR's head is the tip (`pr-merged`). `in-merged-pr` means the tip, or a commit with the same files, is kept in merged PR #N's history on GitHub (`refs/pull/N/head`); its changes may have been revised before the merge. That PR came from a branch of the same name, and its head descends from the tip or one of its commits has the tip's files. The owner accepted those revisions by merging the PR, so deletes accept the branch. Its restore command recreates it at the commit the PR kept, fetching `pull/N/head` from the remote that points at the PR's repository only when that commit isn't already local. A remote delete keeps an `in-merged-pr` branch that is an open PR's head, since the delete would close that PR, and keeps every `in-merged-pr` branch when it can't tell which GitHub repository the remote is. A remote URL names a GitHub repository with any user name or SSH port, after an `insteadOf` rewrite, or, for an SSH host alias, when GitHub CLI resolves the checkout to the repository the URL names. Restore commands quote each branch name. Either way the PR's merge commit must already be in the target's local history. A closed PR that never merged proves nothing. A merge record proves neither release nor deployment.

## Review and verification

Pin exact base and head SHAs or identify the dirty diff and fingerprint. Read callers, consumers, failure paths and configuration beyond changed lines.

Validate findings and try to disprove serious claims. Size review to the change: light is a same-agent pass, standard is one independent reviewer on the model selected by `review_tier` at the configured effort, and deep uses the model selected by `deep_review_tier`. The helper suggests the level from the changed paths and size, and from changed lines that set what a secret scan step skips. Light covers prose and docs, lockfiles and images, and any change of 10 lines or fewer in one or two files that are neither binary nor in a deep area; a repo's own instruction files (AGENTS.md, CLAUDE.md, GEMINI.md), a pack's rules, plugin commands, skills, agent prompts, references skills read, specifications, SECURITY.md and a `package.json` edit without a lockfile stay standard at any size; a `package.json` beside a lockfile, the shape of a dependency bump, is light. Solo's own guard code (`src/helper/review/`, `src/helper/delivery/`, `src/helper/settings/`, `src/helper/git/`, `src/helper/task/state.ts`, `src/helper/project/models.ts`, `src/helper/solo.ts`, `src/server/index.ts`, hooks, the review-change workflow, the `plugins/sidecut-solo/scripts/solo` launcher and the bundles built from them) and a tracked `.solo/config.local.toml` are deep by path. Solo's settings file is deep for its guard keys: its text before and after is parsed with the parser Solo reads it with and compared without the packs, the integrations and the writing settings (`voice_guide`, `plans_dir`, `specs_dir`, `detail`, `commit_style`), so a change only to those isn't a guard change, and any other difference, or a side that doesn't parse, is; skills may raise it, never lower it. The suggestion also lists areas: each changed file under the level it alone calls for, with the reason. The change's level is always the highest area's; a `review` setting of `deep` or `light`, or a small change, moves files between areas accordingly, and a change that is deep only for its size puts its riskiest files in the deep area. A review may brief its deep tier on only the deep areas and give lower areas a lighter pass of their own; its notes name which areas each reviewer covered at which level. Label same-agent coverage honestly. `solo review` holds each record to that suggestion, with the `review` setting applied, for the diff it covers: the whole change from the merge target, or a fix diff from the change's last review by someone other than the agent, replayed onto the change's current merge base so a merge of the base branch adds none of its files, and never calling for more than the whole change. It refuses a stated level below it, a same-agent review where the diff calls for standard or deep, and, when it saves a deep review whose diff has a deep area, notes without the words "at deep" (a prompt, not proof; a merge doesn't check a saved record's notes again); when Git can't read the diff (a shallow clone) it refuses until the history is fetched. `solo merge` and `solo automerge` apply the same rule to the saved record they rely on, an older one included, and `solo merge` to an inline review, which states no level and so meets only the reviewer rule. The owner's recorded approval lifts each refusal.

Each host sets the reviewer's model and effort explicitly from `solo models`. The standard review uses `review_tier` (default `standard`) and `review_effort`. Deep review uses `deep_review_tier` (default `deep`) and the tier's effort. Both tier settings accept `fast`, `standard` and `deep`. Host pins apply to the standard `review` result. Deep review and explicit `--tier` requests resolve directly from the tier table in `src/helper/project/models.ts`.

For Codex and Antigravity, a readable list that omits a pin makes it stale. Solo warns, uses the tier and lists the pin in `solo config` under `stale_settings`. When Solo cannot read the list, it keeps the pin and warns that it is unverified. Solo recognizes Claude Code aliases and uses other Claude Code pins unverified. For unpinned tier selection, Solo picks the newest visible model in the tier’s model family and resolves a suitable effort using the host list. If it cannot find a match or read the list, it reports the last known model as unverified. `solo review --model` records what ran.

Every changed head requires another review. Scoped re-review requires a committed review other than a multi-agent one, preserved ancestry and an unchanged merge base; after a deep review it also requires that review to have found no blocker or major findings. A scoped re-review covers the fix diff at the level the helper suggests for it. A scoped review with blocker or major findings sends the whole change back to full review. Each saved review states its level and whether it covered the whole change or a fix diff. `solo review` refuses notes too short to say what was read, such as `x` (under six letters, with each Han, kana or Hangul character counting twice), since the record is the account of what was read. Its result says `status: "saved"` and, as `next`, what the record leaves: merge once checks pass, a fix-diff review, or the whole change again; for an independent review it lists, as `covers`, the commits the reviewer has to have read. `solo review` accepts a fix-diff review after a light or standard review of the whole change, and after any review that left no blocker or major findings; it refuses one after a deep or fix-diff review that left them, and after an older record with no level that left them. After any deep review, whole or fix-diff, that left them and that no later deep review cleared, the next review must be a deep review of the whole change; after a fix-diff review that left them, the next whole review is at least the strongest level used on the change. A head's saved record is replaced only by the same or a stronger one: no lower level, no fix-diff over whole and never fewer findings, since fixed findings need a new commit. The change's earlier reviews are the saved records of the head's commits that haven't landed on the merge target and were saved on the checked-out branch. Each record notes the branch checked out when it was saved, none from a detached HEAD. A change is its branch, so a stacked PR doesn't take the lower PR's rounds or deep rule, even once the lower branch is deleted. The merge target is `base_branch`, else the remote's default branch, else `main` or `master`, as `origin/<name>` where it exists, else the local branch. A record whose tree is on the target counts as landed (a squash merge), and so do the records below it. They are ordered by ancestry, not save time. An amend, squash or rebase leaves the earlier records off the new commits, so the change counts again from there. With no merge target, no earlier records count and `solo review` says so. `solo merge` holds an inline or file review to the same rules and never replaces a saved record of its head; a level or scope the review leaves out comes from that saved record, fewer findings than it are refused, and the record's owner approval covers the same decision. Only deep reviews of the whole change count as deep rounds. Past `deep_review_rounds` (default 3) `solo review` refuses another: the session stops and gives the owner four choices: rethink the design, accept the remaining minor findings (reported as known gaps or follow-ups), a review of just the fixes, or one more full round. `--owner-approved "<their words>"` lets one refused fix-diff review, lighter review, lower or narrower re-save or extra deep round through and stores `owner_approval` (words and time) on the record; the words are the owner's own reply to that decision in the session, quoted exactly, and a sub-agent reports to its parent instead of recording one; the same words for the same decision on another head of the change are refused, compared without case, spacing or punctuation, and each extra round needs its own approval; it counts as a round, and it lowers nothing else, so unresolved findings still block the merge. The session never raises `deep_review_rounds` to get past the cap.

Visible changes require rendered design review unless excluded by the user or unavailable. Markdown nothing renders (agent instructions, pack rules, READMEs, docs), in a plugin's assets or a component folder too, isn't a visible change; DESIGN.md and Markdown in folders a site or email renders (pages, public, static, content, emails, templates, blog, posts, copy and locales) are. State missing design coverage at the report's start with its reason.

Open Critical design findings block delivery alongside blocker and major code findings.

Deep review is opt-in. Review areas and interactions, refute findings, respect host and spending limits and report missing coverage and available cost evidence.

Behavior testing exercises actual user interfaces, failure paths, persistence after refresh and recovery. Check whether users can complete affected flows at relevant widths and with supported input methods. Design review checks rendered layout, clarity and accessibility, including contrast and touch targets.

Mocks, unit tests, CI, live journeys and fresh-host discovery prove different things. Label simulated and unperformed checks clearly.

Saved-record validation proves consistency rather than observation truth or causation. Reuse one app walk for verification and design review, preserving per-outcome results.

## Visual reports

Design comparisons, blind bakeoffs and design reports default to standalone HTML. Research and other explanations use HTML when visual structure improves understanding.

Short factual answers stay in chat. A requested format takes precedence. Read-only tasks may save report artifacts without changing product code.

The shared visual-report guidance and adaptable HTML/CSS layout ship in the plugin's references/ and assets/visual-report/. Direct skills and the router use the same guidance.

Report frames use the tokens in the packaged stylesheet and a plain editorial voice. Reviewed products retain their own design and voice.

Reports show source-linked claims and observed visuals. They remain readable without scripts, storage or network access and require rendered inspection before claiming visual verification.

Blind galleries preserve anonymity and equal treatment until the user's ranking. Visual presentation never replaces the owning skill's validation or delivery requirements.

## Delivery and repository integrations

Finish requires current remote facts, resolved conflicts, preserved work, exact-head review, passing required checks and existing permission for all effects.

Missing, skipped, cancelled, queued, blocked or failed checks are not passes. Preserve the producer's exit status when piping captured output.

Use the verified merge helper unless repository rules require their own workflow. Check the exact reviewed head before triggering that workflow and after confirmation.

Confirm provider merge state, tags, releases, archives, registry versions, deployments and installed updates independently when requested.

This repository's Solo settings define its merge gate. Read them instead of copying another repository's policy.

Solo's own repository releases through a Release workflow that runs after Check passes on main and publishes an unpublished manifest version. To retry a failed run, re-run it; it never replaces published output.

Release validates the exact main commit, matching manifests, changelog, checks, immutable version tag, archive and checksum before confirming publication.

The repository cloud SessionStart hook installs locked dependencies only in remote Claude sessions. It does not install Node.js or enable a repository plugin override.

Repository-only release scripts, tests, dogfood examples and cloud setup remain outside the installed package.

Example records document observed runs rather than current instructions or repeated integration verification.
