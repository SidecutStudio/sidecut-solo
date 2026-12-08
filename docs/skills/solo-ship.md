# Ship

## What it does

Takes reviewed work the rest of the way: pushes it, waits for the required checks on the exact reviewed commit, merges and confirms any release. It also cleans up merged branches and old worktrees, keeping anything that could be someone's only copy.

## When to reach for it

- "merge the pr and clean up"
- "ship this change now that it's reviewed"
- "delete the merged branches and old worktrees"

Not for finding out which branches are safe to delete without deleting them: that's `solo-list-work`.

## It's working if

- It merges only the reviewed commit, after every required check passed on it, and states the merge commit.
- A fix made after the review gets reviewed before it merges.
- Merge, release and deployment are reported separately, each once confirmed.
- Cleanup removes only branches proven merged and prints how to restore each.
