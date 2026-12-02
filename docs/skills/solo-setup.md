# Setup

## What it does

Sets Solo up in a project, or changes its settings later: base branch, required checks, merge rule, review level and worktrees. It reads your real CI and branch protection, so the settings match what the project actually runs.

## When to reach for it

- "set up solo for this repo"
- "configure the required checks and merge policy"
- "change the worktrees setting for this project"

Not for fixing the CI workflow or installing dependencies: that's `solo-build`.

## It's working if

- `solo-workflow.toml` matches the repo's real check names, and uncertain values are left unset with a reason.
- You see one table of saved values, observed values and changes before anything is written.
- Each configured check runs once, and a failure is reported, never hidden by a weaker setting.
