---
title: Tolerate broken sibling worktrees
applies_when:
  - Editing worktree inventory in src/helper/lib/git.ts
  - Changing worktree cleanup or branch deletion checks
tags: [git, worktrees, helper]
---

# Tolerate broken sibling worktrees

When `worktrees()` inspects every Git worktree in a repository, a broken `.git` link in a non-current sibling worktree must never abort inventory for the rest of the repository.

- Catch `git status` failures on non-current worktrees and mark the entry `broken: true, files: null` instead of throwing.
- Keep throwing when the current checkout itself fails.
- Never treat `files: null` as clean for deletion.
- Name each skipped worktree with `worktreeWarnings()`: `inventory` lists them under `warnings`, and the commands that read worktrees print them. Advise only `git worktree repair` or `git worktree prune`, never a forced removal.

## How to check

Run `npx vitest run tests/helpers/git.test.ts` and verify `"a broken sibling worktree does not abort inventory"` passes.

## Evidence

Commit `d46d6d4` (`SidecutStudio/sidecut-solo#67`) fixed a broken leftover sibling worktree `.git` file blocking `solo worktree`, `solo start`, `solo status`, and `solo delete-merged`.
