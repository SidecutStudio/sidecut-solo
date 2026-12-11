# Hands-off

Read this when the user asks Solo to run a change without them: "lfg", "hands off", "run it end to end", "don't stop to ask", or an outcome that spans several Solo skills.

Hands-off decides who answers the questions along the way. The project's `merge` setting still decides whether the agent may merge; hands-off never changes it or works around it.

## Start

Ask once, before the first step, using [user-input.md](user-input.md) beside this file. A request that already says "hands off" or "lfg" answers the first question.

1. **How involved?** Offer "Hands off (Recommended)": take my recommended option at each decision, say what I chose, and stop only at the limits below. Also offer "Check in at decisions", the normal flow.
2. **Merge?** Only when `solo config` shows `merge = "ask"` and the user hasn't said to merge: offer "Stop at a ready PR (Recommended)" and "Merge when the required checks pass on the reviewed head". With `when-green`, say it will merge on green; with `never`, that it stops at a ready PR. Either way, say publishing is still asked separately.

Record both answers in the task record, for this task only; never save them to `.solo/config.toml`. With no answer to the first, run the normal flow. With no answer to the second, or "Stop at a ready PR", end at the ready PR and report it without asking again.

## While running

- Take the option you would have marked Recommended, preferring the reversible, smaller choice when two are close.
- Still ask the follow-up offers at the end, such as fixing findings, saving a lesson or publishing. Never pick one for the user.
- Keep a "Decided for you" list: each decision, what you chose and how to reverse it.
- Run the same chain, checks and review levels as a supervised task. Hands-off removes questions, never gates.
- On a failed required check, use solo-ship's CI repair, which has its own limit.
- After a compaction, reload skills with the host's skill tool, never by reading their files.

## Stop and ask

Stop and ask, using [user-input.md](user-input.md), for anything outside the task, and keep doing the independent work while the question waits:

- Publishing, releasing, deploying, spending, or sending anything to people.
- Deleting or rewriting work the task doesn't own, a force push, or history rewrites.
- Widening the scope, or a requirement whose answer would change what gets built and has no reversible default.
- Missing credentials or access, or a host permission prompt. A host gate always wins.
- Any merge the merge answer doesn't cover.
- A settings write through solo-setup: its comparison table (step 7) waits for the user's yes.

## Done when

In a plugin repo that follows the Agentskills house style, list the tree the plugin ships (`git ls-files plugins/<id>`), check it against the house style's Plugin layout before reporting done, and report every file outside it. A file outside the layout passes only when the CHANGELOG names that exact path as kept. Any other one, such as a pointer left at an old path, is removed before reporting done, or the run stops and says why.

Report the result as `detail` in [settings.md](settings.md) says, then the "Decided for you" list, what ran, what was skipped, and where it stopped and why.
