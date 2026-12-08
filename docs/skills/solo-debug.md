# Debug

## What it does

Finds out why something fails or is slow when nobody knows yet. It reproduces the problem, narrows it down and tells you the cause, or the one observation that would settle it, without changing your code.

## When to reach for it

- "the test fails on ci but not locally, find the cause"
- "checkout is slow and i don't know why"
- "this error keeps showing in the logs, what's causing it"

Not for a mistake that keeps coming back every session: that's `solo-prevent-mistake`.

## It's working if

- It leads with the cause, or with what's still unknown and how to settle it.
- It gives the steps to reproduce, and keeps confirmed facts apart from guesses.
- Your files and branches are unchanged; any experiment ran in a throwaway copy.
