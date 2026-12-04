---
title: Saved task state stays in the Git folder
applies_when:
  - Changing saveTask or savedState in plugins/sidecut-solo/hooks/lib/session-context.mjs
  - Adding a field to the saved task state
tags: [hooks, state, compaction]
---

# Saved task state stays in the Git folder

The PreCompact hook writes the saved task state to `<git-dir>/solo-saved-task/<session>.json`, the checkout's own Git folder from `git rev-parse --git-dir`. That keeps it per checkout (a worktree has its own), out of the working tree and never committed.

- Never write it to the worktree, the Git common directory or a tracked path.
- Keep it small and factual: checkouts, task ids, branch, head, PR, the last reviewed head, skill names and the launcher path. No prompt text, transcript excerpts or tokens.
- Read it back only for the same session, and say it is a record to check against the checkout.

## How to check

The "saves the task state in the Git folder" test in `tests/session-context.test.ts` compares `git status --porcelain --ignored` before and after the hook, and the worktree test checks the file lands in the worktree's own Git folder.
