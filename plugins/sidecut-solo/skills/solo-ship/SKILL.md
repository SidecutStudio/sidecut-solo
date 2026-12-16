---
name: solo-ship
description: "Delivers authorized work through project checks, merge and cleanup. Use when asked to merge a PR, ship a change, resume delivery, or clean up or delete merged branches and old worktrees. Not for a review verdict (use solo-review-code)."
argument-hint: "[PR number or branch]"
allowed-tools:
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" config *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" docs-check *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" authorization *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" merged *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" checks *)
  - mcp__plugin_sidecut-solo_solo__get_settings
  - mcp__plugin_sidecut-solo_solo__list_merged_branches
  - mcp__plugin_sidecut-solo_solo__get_pr_checks
  - mcp__plugin_sidecut-solo_solo__get_work_state
  - mcp__plugin_sidecut-solo_solo__get_user_facing_changes
---

# Ship

Start project work with `get_settings` as `references/settings.md` from the loaded plugin root says.

Bring the requested work to a verified end state while preserving everything the task does not own. When the request is only to clean up merged branches or old worktrees, go straight to [cleanup.md](references/cleanup.md).

A plain merge of a reviewed PR needs only these steps and [delivery.md](references/delivery.md). Open the other references when their case comes up: a task record or an uncertain action, a failed check, a merge label or auto-merge, a stack of PRs, and cleanup.

## Steps

1. Read repository instructions and the settings' base branch, checks, merge policy and release process. Explain overlapping work before changing it.
2. Fetch current remote state. Use `solo remote-state`, adding `--version-path MANIFEST` for each versioned output. Check version collisions with the base and with other open PRs before delivery.
3. If remote access fails, report remote state as unverified. Do not claim the branch is current or ready.
4. Call `get_work_state`. Inspect every worktree, dirty file, untracked file, local-only commit and provider PR. Separate task-owned, user-owned, unique and unknown work.
5. Resume existing task records and reconcile uncertain actions against Git and the provider. Follow [recover-work.md](references/recover-work.md). Never repeat an uncertain commit or merge blindly.
6. Establish remaining work and its acceptance checks. Use solo-debug, solo-plan or solo-build as needed within existing authorization.
7. Resolve conflicts while preserving unrelated edits. Rerun checks after resolutions. Ask before including unknown ownership or overlapping changes.
8. Confirm review and test results cover the current head. Fill missing coverage with `solo-review-code` at the suggested level and `solo-test-product` for runtime behavior.
9. Run `solo docs-check` on the head. Fix the problems this change caused, such as a doc it edited or a path or script it renamed or removed, and report the rest without blocking.
   In a plugin repo that follows the Agentskills house style, list the tree each plugin ships (`git ls-files plugins/<id>`), check it against the house style's Plugin layout and report every file outside it. A file outside the layout passes only when the CHANGELOG names that exact path as kept; any other one blocks delivery until it is removed or named. Of the checker's own findings, only blocking ones block delivery.
   Call `get_user_facing_changes` and use solo-review-screens when needed. Record unavailable design coverage and its reason. Open Critical design findings block delivery.
10. After fixes, review the new head as solo-review-code's after-fixes rules say. Name only workers that actually reviewed it. A same-agent reread remains same-agent, including heads that only merge main.
11. Push through `solo push` and confirm that the PR head matches. Check the PR title follows `commit_style`. Save the review of that head with `solo review`, stating its level, then call `get_pr_checks` with `reviewedHead` for that exact commit.
12. Require every configured check to pass. Missing, queued, skipped, cancelled, pending or failed checks block merge. Continue independent work while blocked. When a required check fails, repair it as [repair-check.md](references/repair-check.md) describes: at most two rounds, and one rerun of a flaky job.
13. Inspect automatic release, deployment and publication effects. Resolve existing merge, publication and host permission using `solo authorization`. Follow [delivery.md](references/delivery.md).
14. Merge through `solo merge`, which reads the saved review and refuses commits made after it. For stacked PRs, follow the order in [stacked-prs.md](references/stacked-prs.md). When a label or GitHub auto-merge does the merge, hand it over with `solo automerge PR` instead, as [automerge.md](references/automerge.md) says. It checks the same review and permission, then waits; go on to step 15 when it returns, and run `solo wait-merge PR` after a timeout. The turn guard won't let the turn end on a handoff nothing waits on.
15. Confirm the provider reports merged and verify the merged head. When merging publishes, run `solo wait-runs MERGE_COMMIT` for the runs it started; the turn guard holds the turn until it does. Check every requested tag, release, asset, package, deployment and installed update separately. Keep waiting on each until it is confirmed or fails; don't end the turn on a background wait.
16. Before cleanup or handoff, check requested plans and specs separately from the code PR using Check plan and spec delivery in `references/tools.md` from the loaded plugin root.
17. Clean only task-owned resources as [cleanup.md](references/cleanup.md) describes, including the session's own host worktree once the merge is proven. Preserve every unique commit and file. Never force cleanup or delete another task's work.

## Rules

`solo COMMAND` means `sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" COMMAND`. When a plugin path in this skill isn't absolute, follow `references/helper-launcher.md` from the loaded plugin root.

Push only with `solo push`, never `git push`. Where your shell can't reach the remote, as in Cowork's sandbox, call the `push_branch` tool instead: it runs `solo push` on the user's computer. Give the clone a remote with the repository's own URL first (`git remote add github URL`) and pass `remote`. Merge only with `solo merge` or `solo automerge`, never `gh pr merge`, a GitHub API call or the web merge button: they skip the reviewed-head and required-check proof.

Delete branches only with `solo delete-merged` or `solo delete-remote-merged`; never `git branch -d`, `-D` or `git update-ref -d`.

Reuse permission already given. Ask only when delivery or publication permission remains missing, after preparing the concrete result. In a hands-off task under `merge = "ask"`, the merge answer recorded at its start (`references/hands-off.md`) is the merge permission. Follow `references/user-input.md` from the loaded plugin root.

Never skip a required check or a Git hook (`--no-verify`, a changed `core.hooksPath`), whatever permission is given. A failing hook is a failing check. Never overwrite a branch on GitHub or rewrite shared history without explicit permission covering the effect and possible loss.

Putting a runner, setting or ruleset back to the exact state the user approved earlier in this task needs no new OK, once you have checked the drift yourself (another session's word is not enough) and nothing is running on it; say that you did it. A different state, or an approval from another task, needs a fresh one.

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
- **An action's outcome is uncertain:** a timeout stays uncertain until Git, the provider or output shows its effect. Check whether a commit, push or merge already happened before retrying it, as [recover-work.md](references/recover-work.md) says.
- **A required check fails:** repair it within the limits in [repair-check.md](references/repair-check.md).
- **Cleanup is refused or unproven:** keep the worktree or branch and name it in the report. Never force it.
- **A hook or push fails on a host the session's network blocks:** allow that host in the session's network settings, as `solo push`'s `next` says. Never skip the hook.

## Done when

- [ ] The provider confirms each requested delivery output, or the reviewable result has a specific remaining permission or blocker.
- [ ] The report gives changes, checks, decisions, skipped work and the next action, and the verified merge commit when merged.
- [ ] Local checks are described as local checks, and a merge alone is never reported as a release or deployment.

## References

| Read | When |
| --- | --- |
| [delivery.md](references/delivery.md) | Every merge: push, checks, permission, the review record and confirming outputs. |
| [recover-work.md](references/recover-work.md) | A task record exists, an action's outcome is uncertain, or a merge refusal asks for resume and reconcile. |
| [repair-check.md](references/repair-check.md) | A required check fails, or automerge returns `check-failed`. |
| [automerge.md](references/automerge.md) | A merge label or GitHub auto-merge does the merge, or another session takes over the wait. |
| [stacked-prs.md](references/stacked-prs.md) | The PR's base is another open PR's branch. |
| [cleanup.md](references/cleanup.md) | Removing worktrees or deleting branches, after a merge or as the whole request. |
| [host-worktree.md](references/host-worktree.md) | Remove the worktree the host created for this session. |
