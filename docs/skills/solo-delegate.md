# Delegate

## What it does

Gives another agent part of a spec to build, with a prompt it can act on cold, then runs the loop: its questions and its own choices go back into the spec, and each finished slice is checked against the spec's acceptance examples plus a few it never saw.

See [the worker recovery handoff](../../plugins/sidecut-solo/skills/solo-delegate/references/hand-off-example.md).

## When to reach for it

- "hand off the owner list spec to another agent to build"
- "delegate this spec to a subagent and check what it delivers"
- "the builder sent questions, answer them and keep it going"

Not for writing the spec (`solo-design-spec`) or a hands-off run that takes a change all the way to merged (`solo`).

## It's working if

- The builder's first reply names the spec's commit and the requirement it's starting with.
- Answers live in the spec, never only in a message, and every choice the builder made on its own is kept or reversed there.
- Each handed-off example has a result by ID, held-out ones included, before the branch goes to review.
