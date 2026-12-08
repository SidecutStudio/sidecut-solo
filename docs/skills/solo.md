# Sidecut Solo

## What it does

You say the outcome you want, such as a bug fixed and merged. It runs the Solo skills that get there in order: finding the cause, building, testing, reviewing and shipping. Say "hands off" and it takes its recommended option at each decision; publishing, spending and scope changes still wait for you.

## When to reach for it

- "fix signup and get it merged, hands off"
- "lfg, take the waitlist bug all the way to a merged pr"
- "run this change end to end and tell me what's left"

Not for a job you can already name: ask that skill directly, such as `solo-review-code` for a review or `solo-ship` to merge.

## It's working if

- It names the skills it chains, and each one's own steps run, not only the router's.
- It stops only at a decision that is yours, and ends with what changed, what was checked and what remains.
- Merges, releases and deployments are reported separately, each only after it was checked.
