# List work

## What it does

Shows what's unfinished in your project and what could be lost: branches, worktrees, uncommitted files and open PRs. It tells you who each piece belongs to and whether it's safe to delete, without changing anything.

## When to reach for it

- "what's unfinished here and what could be lost?"
- "show my open prs, branches and project copies"
- "is the feature branch safe to delete?"

Not for deleting the branches: that's `solo-ship`.

## It's working if

- A table gives each branch or worktree its owner and the evidence that it's safe to delete, or not.
- Squash-merged branches are found, not reported as unmerged.
- Nothing is committed, checked out, stashed or deleted.
