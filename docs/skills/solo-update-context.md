# Update context

## What it does

Writes and refreshes the project notes agents read before they work: context packs for one area, and coding standards and review guidance built from your own history. It also checks your docs against the code and fixes what no longer matches.

## When to reach for it

- "create a context pack for the billing module"
- "scaffold project standards and review docs for this repo"
- "check our agents.md and readme against the code"

Not for rewriting docs so they read better: that's `solo-write`.

## It's working if

- Every rule it adds names the commit, PR or fix it came from.
- New pointers resolve, a matching task finds the docs and an unrelated one skips them.
- Stale claims, such as a planned feature that already shipped, are rewritten to what is true now.
