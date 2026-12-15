# Plan

## What it does

Turns agreed work into ordered steps, each with the files it touches and a check that can fail, riskiest unknown first. Small changes get a few sentences in chat; only work that has to survive a handoff gets a saved file.

See [a contact sheet app plan from setup through release](../../plugins/sidecut-solo/skills/solo-plan/references/plan-example.md).

## When to reach for it

- "write a plan for the migration with steps and checks"
- "resume the plan we saved yesterday"
- "sequence this work before we build it"

Not for choosing which approach to take: that's `solo-decide`.

## It's working if

- Every requirement has a step and every step has a check.
- The riskiest unknown comes first, and each open question carries a recommended answer.
- A plan-only request changes no code, and a saved plan lands in the folder the user names, else `plans_dir` from Solo settings, else the repo's plans folder or `docs/plans/`.
