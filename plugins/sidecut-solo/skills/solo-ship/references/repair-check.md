# Repair a failed check

Read this when a required check fails on the PR head.

A round is one fix pushed and checked. Stop after two rounds, or sooner when a stop rule below applies.

When `solo automerge` or `solo wait-merge` returns `check-failed`, it has already taken the PR off automerge, and its `commands` hold the exact rerun and hand-back commands for this PR. If `next` says taking it off failed, run `commands.off_automerge` first.

1. Read the failing job's log for the exact head, for example `gh run view RUN --log-failed`. A CI diagnostics skill or tool, if one is installed, can read runners and hosted minutes.
2. Sort the failure:
   - **Caused by this change:** a test, type, lint or build error in code the task touched. Fix it.
   - **Flaky or infrastructure:** a timeout, network error, runner loss or exhausted minutes. Rerun the failed job once per delivery, not once per round, counting reruns other sessions made (`commands.rerun_failed`, once its run has finished), then hand the PR back with `commands.hand_back` once the rerun is running. If it fails again, stop and report it.
   - **Pre-existing or unrelated:** it fails on the base branch too, or in code the task didn't touch. Stop and report it. Never fix it inside this change.
3. Fix through solo-build within the task's scope. Reproduce the failure locally when you can. Never weaken an assertion, skip a test or change a check's configuration to get green.
4. Commit, push through `solo push`, and confirm the PR head moved to the new commit.
5. Review the new head as solo-review-code's after-fixes rules say, then run `solo checks PR --reviewed-head SHA` again, or `commands.hand_back` when automerge does the merge.

Stop and report a blocker when two rounds haven't produced green, when the fix needs a change outside the task, or when the failure needs access, secrets or spending you don't have. Name the failing check, its log, what you tried and the next step.
