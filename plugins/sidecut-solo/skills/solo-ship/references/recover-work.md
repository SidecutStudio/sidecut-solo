# Recover interrupted work

Read this when a task record exists, an earlier action's outcome is uncertain, or a command asks to resume or reconcile.

Task records live under the Git common directory at `solo-workflow/TASK/` and stay uncommitted. Every merge needs a record. Other work needs one only for continuity, interruptions or repeatable runs. Use the same `--task ID` for every related command; without it, the helper uses `default`.

| Command | Purpose |
| --- | --- |
| `start GOAL --constraint TEXT --budget NUMBER` | Record the goal, limits and initial working state. |
| `checkpoint PHASE --next TEXT --acceptance TEXT` | Record a phase boundary after checking state. |
| `run --key NAME --timeout SECONDS -- ARGV` | Run once per key and preserve its result. |
| `resume` | Compare recorded and current state. |
| `reconcile --found EVIDENCE` | Record observed effects and preserved work after inspection. |

Reusing a run key returns the prior result, so use a fresh key for a fresh check.

After direct edits, inspect the diff and run `resume`, then `reconcile` with the changes, checks and preserved work. Checkpoint review only after reconciliation. Reconciliation neither reviews the new head nor makes CI pass.

If two task records conflict, inspect both and resolve ownership rather than working around the refusal. Remove a `writer.lock` only after confirming its owning process stopped. An exhausted budget means revisiting scope with the user.

Before `checkpoint finish`, confirm the reviewed head is still current, the worktree is clean and required CI passed for that head. After a verified merge, `resume` and `reconcile` from the original checkout keep the merged status, as `checkpoint finish` does. `checkpoint build` reopens the task. Merged status proves neither release nor deployment.
