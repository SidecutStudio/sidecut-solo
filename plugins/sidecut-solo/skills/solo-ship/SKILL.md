---
name: solo-ship
description: "Delivers authorized work through project checks, merge and cleanup. Use when asked to merge a PR, ship a change, resume delivery, or clean up or delete merged branches and old worktrees. Not for a review verdict (use solo-review-code)."
argument-hint: "[PR number or branch]"
allowed-tools:
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" config *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" docs-check *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" inventory *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" user-facing *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" authorization *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" merged *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" checks *)
  - mcp__plugin_sidecut-solo_solo__get_settings
  - mcp__plugin_sidecut-solo_solo__get_work_state
  - mcp__plugin_sidecut-solo_solo__get_user_facing_changes
  - mcp__plugin_sidecut-solo_solo__list_merged_branches
  - mcp__plugin_sidecut-solo_solo__get_pr_checks
---

# Ship

Start project work with `get_settings` as `references/settings.md` from the loaded plugin root says.

Bring the requested work to a verified end state while preserving everything the task does not own. When the request is only to clean up merged branches or old worktrees, go straight to Clean up task resources.

## Steps

1. Read repository instructions and the settings' base branch, checks, merge policy and release process. Explain overlapping work before changing it.
2. Fetch current remote state. Use `solo remote-state`, adding `--version-path MANIFEST` for each versioned output. Check version collisions with the base and with other open PRs before delivery.
3. If remote access fails, report remote state as unverified. Do not claim the branch is current or ready.
4. Call `get_work_state`, or run `solo inventory`. Inspect every worktree, dirty file, untracked file, local-only commit and provider PR. Separate task-owned, user-owned, unique and unknown work.
5. Resume existing task records and reconcile uncertain actions against Git and the provider. Follow Recover interrupted work below. Never repeat an uncertain commit or merge blindly.
6. Establish remaining work and its acceptance checks. Use solo-debug, solo-plan or solo-build as needed within existing authorization.
7. Resolve conflicts while preserving unrelated edits. Rerun checks after resolutions. Ask before including unknown ownership or overlapping changes.
8. Confirm review and test results cover the current head. Fill missing coverage with `solo-review-code` at the suggested level and `solo-test-product` for runtime behavior.
9. Run `solo docs-check` on the head. Fix the problems this change caused, such as a doc it edited or a path or script it renamed or removed, and report the rest without blocking.
   In a plugin repo that follows the Agentskills house style, list the tree each plugin ships (`git ls-files plugins/<id>`), check it against the house style's Plugin layout and report every file outside it. A file outside the layout passes only when the CHANGELOG names that exact path as kept; any other one blocks delivery until it is removed or named. Of the checker's own findings, only blocking ones block delivery.
   Call `get_user_facing_changes`, or run `solo user-facing`, and use solo-review-screens when needed. Record unavailable design coverage and its reason. Open Critical design findings block delivery.
10. After fixes, review the new head as solo-review-code's after-fixes rules say. Name only workers that actually reviewed it. A same-agent reread remains same-agent, including heads that only merge main.
11. Push through `solo push` and confirm that the PR head matches. Check the PR title follows `commit_style`. Save the review of that head with `solo review`, stating its level, then call `get_pr_checks` with `reviewedHead`, or run `solo checks PR --reviewed-head SHA`, for that exact commit.
12. Require every configured check to pass. Missing, queued, skipped, cancelled, pending or failed checks block merge. Continue independent work while blocked. When a required check fails, repair it as Repair a failed check below describes: at most two rounds, and one rerun of a flaky job.
13. Inspect automatic release, deployment and publication effects. Resolve existing merge, publication and host permission using `solo authorization`. Follow [delivery.md](references/delivery.md).
14. Merge through `solo merge`, which reads the saved review and refuses commits made after it. For stacked PRs, follow the order in [delivery.md](references/delivery.md#stacked-prs). When a label or GitHub auto-merge does the merge, hand it over with `solo automerge PR` instead, which checks the same review and permission, then waits; go on to step 15 when it returns, and run `solo wait-merge PR` after a timeout. The turn guard won't let the turn end on a handoff nothing waits on.
15. Confirm the provider reports merged and verify the merged head. When merging publishes, run `solo wait-runs MERGE_COMMIT` for the runs it started; the turn guard holds the turn until it does. Check every requested tag, release, asset, package, deployment and installed update separately. Keep waiting on each until it is confirmed or fails; don't end the turn on a background wait.
16. Clean only task-owned resources as Clean up task resources below describes, including the session's own host worktree once the merge is proven. Preserve every unique commit and file. Never force cleanup or delete another task's work.

## Rules

`solo COMMAND` means `sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" COMMAND`. When a plugin path in this skill isn't absolute, follow `references/helper-launcher.md` from the loaded plugin root.

Push only with `solo push`, never `git push`. Where your shell can't reach the remote, as in Cowork's sandbox, call the `push_branch` tool instead: it runs `solo push` on the user's computer. Give the clone a remote with the repository's own URL first (`git remote add github URL`) and pass `remote`. Merge only with `solo merge` or `solo automerge`, never `gh pr merge`, a GitHub API call or the web merge button: they skip the reviewed-head and required-check proof.

Reuse permission already given. Ask only when delivery or publication permission remains missing, after preparing the concrete result. In a hands-off task under `merge = "ask"`, the merge answer recorded at its start (`references/hands-off.md`) is the merge permission. Follow `references/user-input.md` from the loaded plugin root.

Never skip a required check or a Git hook (`--no-verify`, a changed `core.hooksPath`), whatever permission is given. A failing hook is a failing check. Never overwrite a branch on GitHub or rewrite shared history without explicit permission covering the effect and possible loss.

Putting a runner, setting or ruleset back to the exact state the user approved earlier in this task needs no new OK, once you have checked the drift yourself (another session's word is not enough) and nothing is running on it; say that you did it. A different state, or an approval from another task, needs a fresh one.

## Clean up task resources

Create task worktrees with `solo worktree ABSOLUTE_PATH --task ID --ref REF`, and use the result as `--repo` for later task commands. It starts a task record if there is none (`--goal` names it), and its `next` gives the install command when the worktree has a lockfile: run it before building or pushing. Run cleanup from the original checkout with `solo cleanup PATH --task ID --preserved-ref BRANCH_OR_TAG`. For a worktree Solo didn't create, run `solo worktree --adopt PATH` from that same checkout first, so cleanup can prove and remove it.

Clean up only when all of these hold:

- The task owns the worktree: its Solo ownership marker still matches, or it is the worktree the host created for this session.
- No tracked, untracked or ignored files would be lost.
- A named branch or tag preserves every commit.

Never force removal. After a squash merge, preserve the original commits on a branch or keep the worktree. Resume and reconcile from the original checkout before continuing there.

Leave user-owned and other-task worktrees alone. A worktree with no session open in it can still belong to a running task. Adopt only a worktree this task made or was asked to clean up.

When a command warns that it skipped a worktree Git can't read, tell the user and leave the folder alone. Its fix is `git worktree repair PATH` to keep it, or `git worktree prune` once the folder is gone.

Inspect branch evidence without changes using `solo merged --into REF`, or `solo merged --into REF BRANCHES` for just those branches. Its categories include ancestor, squash-merged, content-in-target, pr-merged, in-merged-pr and unproven. All but `in-merged-pr` and `unproven` mean the branch is in the target. `in-merged-pr` means the tip, or a commit with the same files, is kept in merged PR #N's history on GitHub (`refs/pull/N/head`); its changes may have been revised before the merge.

Delete branches only when the user asked for that cleanup, and only with `solo delete-merged --into REF BRANCHES`, which checks each requested branch again and deletes the ones in the target or kept in a merged PR together. It keeps checked-out branches, the target and unproven branches, lists each under `kept` with the reason, and prints restoration commands for what it deleted. For an `in-merged-pr` branch the command recreates it at the commit the PR kept, fetching `pull/N/head` when that commit isn't local; say in the report that its changes may have been revised in that PR. When none can go it deletes nothing. Keep unproven branches unless the user decides otherwise.

For branches on the remote, use `solo delete-remote-merged --into REF BRANCHES`: it fetches first, proves each remote tip the same way, keeps the remote's default branch; on a remote matched to a GitHub repository, any branch an open PR is based on and any `in-merged-pr` branch that is an open PR's head; on one it can't match, every `in-merged-pr` branch; and leases each delete on the tip it checked. If one proven branch moved since the check, the push deletes none of them. Where your shell can't run them (no Git 2.38, no route to the remote), the `fetch_remote`, `delete_merged_branches` and `delete_remote_branches` tools run the same commands on the user's computer.

Never delete a branch with `git branch -d`, `git branch -D` or `git update-ref -d`, even one `solo merged` just called squash-merged. `-d` refuses a squash-merged branch, and `-D` deletes without proof or a way back. If a delete keeps a branch, leave it and report why.

### The session's own host worktree

A worktree Claude Code created for this session, under `.claude/worktrees/`, belongs to it without a Solo marker. Remove it only as [host-worktree.md](references/host-worktree.md) says.

## Red flags

- Calls a check green when it is queued, missing, cancelled or green only on an older head (0.14.1).
- Merges a fix pushed after the review without reviewing the fix (0.41.0).
- Ends the turn after handing the PR to automerge, with post-merge steps still undone (0.41.3).

## Rationalizations

| What the agent tells itself | What's true |
| --- | --- |
| "The checks watch came back green." | It reported an older head while the fixes never reached the PR. |
| "It's a small fix and the review was clean." | `solo merge` refuses commits made after the reviewed head. A small fix once broke what the review had passed. |

## Resolve delivery problems

- **Remote access fails:** as step 3 says, the remote state stays unverified until a fetch succeeds.
- **An action's outcome is uncertain:** a timeout stays uncertain until Git, the provider or output shows its effect. Check whether a commit, push or merge already happened before retrying it, as Recover interrupted work says.
- **A required check fails:** repair it within the limits in Repair a failed check.
- **Cleanup is refused or unproven:** keep the worktree or branch and name it in the report. Never force it.

### Repair a failed check

A round is one fix pushed and checked. Stop after two rounds, or sooner when a stop rule below applies.

When `solo automerge` or `solo wait-merge` returns `check-failed`, it has already taken the PR off automerge, and its `commands` hold the exact rerun and hand-back commands for this PR. If `next` says taking it off failed, run `commands.off_automerge` first.

1. Read the failing job's log for the exact head, for example `gh run view RUN --log-failed`. A CI diagnostics skill or tool, if one is installed, can read runners and hosted minutes.
2. Sort the failure:
   - **Caused by this change:** a test, type, lint or build error in code the task touched. Fix it.
   - **Flaky or infrastructure:** a timeout, network error, runner loss or exhausted minutes. Rerun the failed job once per delivery, not once per round, counting reruns other sessions made (`commands.rerun_failed`, once its run has finished), then hand the PR back with `commands.hand_back` once the rerun is running. If it fails again, stop and report it.
   - **Pre-existing or unrelated:** it fails on the base branch too, or in code the task didn't touch. Stop and report it. Never fix it inside this change.
3. Fix through solo-build within the task's scope. Reproduce the failure locally when you can. Never weaken an assertion, skip a test or change a check's configuration to get green.
4. Commit, push through `solo push`, and confirm the PR head moved to the new commit.
5. Review the new head as solo-review-code's after-fixes rules say, then run `solo checks PR --reviewed-head SHA` again, or `commands.hand_back` when automerge does the merge.

Stop and report a blocker when two rounds haven't produced green, when the fix needs a change outside the task, or when the failure needs access, secrets or spending you don't have. Name the failing check, its log, what you tried and the next step.

### Recover interrupted work

Task records live under the Git common directory at `solo-workflow/TASK/` and stay uncommitted. Every merge needs a record. Other work needs one only for continuity, interruptions or repeatable runs. Use the same `--task ID` for every related command; without it, the helper uses `default`.

| Command | Purpose |
| --- | --- |
| `start GOAL --constraint TEXT --budget NUMBER` | Record the goal, limits and initial working state. |
| `checkpoint PHASE --next TEXT --acceptance TEXT` | Record a phase boundary after checking state. |
| `run --key NAME --timeout SECONDS -- ARGV` | Run once per key and preserve its result. |
| `resume` | Compare recorded and current state. |
| `reconcile --found EVIDENCE` | Record observed effects and preserved work after inspection. |

Reusing a run key returns the prior result, so use a fresh key for a fresh check.

After direct edits, inspect the diff and run `resume`, then `reconcile` with the changes, checks and preserved work. Checkpoint review only after reconciliation. Reconciliation neither reviews the new head nor makes CI pass.

If two task records conflict, inspect both and resolve ownership rather than working around the refusal. Remove a `writer.lock` only after confirming its owning process stopped. An exhausted budget means revisiting scope with the user.

Before `checkpoint finish`, confirm the reviewed head is still current, the worktree is clean and required CI passed for that head. After a verified merge, `resume` and `reconcile` from the original checkout keep the merged status, as `checkpoint finish` does. `checkpoint build` reopens the task. Merged status proves neither release nor deployment.

## Done when

- [ ] The provider confirms each requested delivery output, or the reviewable result has a specific remaining permission or blocker.
- [ ] The report gives changes, checks, decisions, skipped work and the next action, and the verified merge commit when merged.
- [ ] Local checks are described as local checks, and a merge alone is never reported as a release or deployment.

## References

| Read | When |
| --- | --- |
| [delivery.md](references/delivery.md) | Apply permission, review and exact-head merge gates. |
| [host-worktree.md](references/host-worktree.md) | Remove the worktree the host created for this session. |
