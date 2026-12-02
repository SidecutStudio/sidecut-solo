# Build

## What it does

Makes a settled change in your project: a feature, a bug fix, a small edit or a screen from a mockup. It follows the project's own patterns, runs its checks and leaves work it didn't create alone.

## When to reach for it

- "implement the agreed fix for the duplicate signup bug"
- "add a dark mode toggle to the settings page"
- "build this screen from the mockup"

Not for finding out why something fails: that's `solo-debug`.

## It's working if

- A bug gets a check that fails on the old behavior before the fix goes in.
- The report gives the branch, commit, which checks passed or failed, and what it skipped.
- Your uncommitted changes and other branches are untouched.
