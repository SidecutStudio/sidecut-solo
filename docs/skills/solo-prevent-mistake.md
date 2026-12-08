# Prevent mistake

## What it does

Stops a mistake that keeps happening, such as the same wrong command or a missed check. It finds the cause, changes the check, setting or guidance behind it, and reruns the case to show the mistake is gone.

## When to reach for it

- "the agent runs the wrong test command every session, fix the cause"
- "we keep missing the lint check before pushing"
- "agents.md and claude.md disagree and it keeps biting us"

Not for one failure nobody can explain yet: that's `solo-debug`.

## It's working if

- It shows at least two real instances before calling it a pattern.
- It names the cause and the concrete change, and the rerun shows the mistake prevented.
- Each problem gets its own fix and proof, and changes outside your repo are only recommended.
