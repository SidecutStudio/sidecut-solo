# The session's own host worktree

Read this before removing a worktree the host created for this session.

A worktree Claude Code created for this session, under `.claude/worktrees/`, belongs to it without a Solo marker. Claude Code keeps it while its branch has commits missing from the remote, the usual state after a squash merge deletes that branch. Remove it after the provider confirms the merge and `solo merged` proves the branch. Keep the branch:

1. Run `git status --porcelain --ignored` in the worktree. Keep the worktree if any ignored file outside dependencies and build output, such as `.env.local`, differs from the original checkout's copy or is missing there. Git removes ignored files without asking.
2. Call `ExitWorktree` with `keep`. Its `remove` action also deletes the branch.
3. From the original checkout, run `git worktree remove PATH`, with no option that discards changes. `solo worktree --adopt PATH` then `solo cleanup PATH --preserved-ref BRANCH` also proves the branch holds every commit, but it refuses ignored files other than package installs, build output and caches, so it fits only a worktree with no other ignored files.

If `ExitWorktree` is unavailable or refuses, or git refuses for any reason, keep the worktree and name it in the final report as left for the user to remove. Do the same in hosts with no way to leave the session's worktree, such as Claude Desktop, Codex and Gemini/Antigravity.
