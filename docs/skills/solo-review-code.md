# Review code

## What it does

Reads a diff or PR for real defects and tells you whether it's safe to merge. Findings come worst first, each with the file, the evidence and a fix, and the review is sized to the change.

## When to reach for it

- "review the code in pr 51"
- "is this branch safe to merge?"
- "here's a diff, check it for problems before merge"

Not for critiquing how a rendered screen looks: that's `solo-review-screens`.

## It's working if

- It says ready, needs fixes or blocked, with the scope it covered.
- Ordinary changes get an independent reviewer, and the record names who reviewed and on which model.
- A change people will see gets a design review too, or the report opens with why it didn't.
- It changes nothing, and a clean review is never taken as permission to merge.
