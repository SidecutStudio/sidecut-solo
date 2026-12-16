# Clean up task resources

Read this before removing a worktree or deleting a branch, after a merge or when the request is only to clean up.

Create task worktrees with `solo worktree ABSOLUTE_PATH --task ID --ref REF`, and use the result as `--repo` for later task commands. It starts a task record if there is none (`--goal` names it), and its `next` gives the install command when the worktree has a lockfile: run it before building or pushing. Run cleanup from the original checkout with `solo cleanup PATH --task ID --preserved-ref BRANCH_OR_TAG`. For a worktree Solo didn't create, run `solo worktree --adopt PATH --task ID` from that same checkout first, so cleanup can prove and remove it.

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

## The session's own host worktree

A worktree Claude Code created for this session, under `.claude/worktrees/`, belongs to it without a Solo marker. Remove it only as [host-worktree.md](host-worktree.md) says.
