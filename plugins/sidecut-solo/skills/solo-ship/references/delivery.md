# Deliver the reviewed head

Read this when preparing to push, merge or hand delivery to a repository workflow.

Use the repository's provider tools for the same guarantees if GitHub helpers are unavailable.

Missing tools, credentials, network access or required-check definitions block delivery.

## Push and checks

Use solo push with optional --to BRANCH and --remote NAME.

It pushes HEAD to the upstream's branch name, refuses the base branch and never forces.

A branch whose upstream is the base branch, as `git switch -c NAME origin/main` leaves it, goes to a remote branch of its own name, which becomes its upstream.

Claim pushed only after reading back the matching remote tip. A failed hook, refusal or timeout remains an error.

Use solo checks PR --reviewed-head FULL_SHA for the exact reviewed commit.

The helper checks for head movement while reading results.

Required checks come from repository configuration and provider protection.

Repeat --require-check NAME to add requirements. Pass identical additions to merge; flags never replace configured checks.

Missing, queued, skipped, cancelled, pending or failed required checks block merge.

## Permission

Inspect workflows to determine publication-effect: none, automatic or unknown. When merges may publish, the repo's publication_effect = "automatic" says so and solo authorization uses it without the flag. "none" is never a standing answer: a PR can add publishing, so check each one and pass --publication-effect none on that merge.

A draft release alone is distinct from published output. Classify actual triggered effects and requested outputs.

Inspect host-scope: allowed, approval_required or unknown. Unknown effects require inspection; unknown host scope requires the host's approval flow.

Use solo authorization with --publication-effect, --host-scope and existing permission flags.

Set --authorized only when the user already authorized merging. Set --publication-authorized only for publication already authorized.

For a hands-off run over several PRs, give the user's answers once: solo --task NAME start GOAL with --authorized, --publication-authorized and --publication-effect automatic keeps them on that named task for 12 hours, and every authorization, gate, merge and automerge under --task NAME uses them; `answered_by` names the task, when they were given and for which goal. Give them only for a run the user allowed end to end: --authorized and --publication-authorized can't be withdrawn per command, and other work needs another task name. start refuses --host-scope, which describes this session's approval mode and is given on each command, and --publication-effect none, which each PR answers on its own. The default per-worktree record keeps none of them.

These flags record permission; they cannot create it. A ready permission result does not prove checks or review passed.

Merge permission follows current task instructions and repository policy.

Merge it or when-green permits merging. Ship it or release it also permits the release outputs that merge triggers.

If merge is never, report the policy conflict and resolve it with the user before changing policy or merging.

Reuse permission throughout the task. Ask only when a prepared result still lacks necessary permission.

## Review record

Record the exact head, reviewer kind, blocking finding count and review notes.

Save it with solo review --reviewed-head SHA --reviewer SAME_AGENT|INDEPENDENT|USER --level LIGHT|STANDARD|DEEP --review-notes TEXT --blocking-findings NUMBER, adding --scope fix-diff for a review of only the fix. solo merge and solo automerge then read it for the head.

The same four flags can also go on solo merge, or --reviewed-head SHA alone to use the review saved for that commit.

Alternatively pass --review FILE containing head, reviewer, blocking_findings and notes.

Keep review files outside the worktree so they cannot change its fingerprint.

Count unresolved blocker, major and Critical design findings, plus minor findings made blocking by the user or repository.

State whether rendered design was reviewed. Name only reviewers that actually ran on that head.

## Merge

Merge only in-scope changes with preserved unrelated work, completed checks, a current review, passing CI and provider rules satisfied.

Run solo merge PR from the PR branch's worktree with --task, the review record and permission arguments.

The helper creates a required merge record when needed, refuses uncertain prior work and rejects records belonging to another worktree.

It rechecks working-state freshness, permission, exact head and CI before merging.

Merge method follows --method, then merge_method, then squash.

After a timeout or failure, inspect the provider and reconcile before retrying. A failed merge call reads the PR once: merged at the checked head counts as the merge, an empty reply with the PR still open is retried once, and otherwise the refusal names the PR's state and the exact `resume` and `reconcile --found` calls. Never merge it another way.

The merge guard refuses any gh merge in the shell, the admin override included. A merge label or GitHub auto-merge that a repository uses goes through solo automerge PR (--label NAME for a label workflow): it refuses until the head has a clean saved review and permission holds, makes the handoff, records it and waits for the merge. It cannot replace the provider-enforced required checks.

Run it straight after solo checks --reviewed-head. A job that needs other jobs, such as a gate, shows as missing until they finish. Run automerge anyway, with a --timeout long enough for the whole run: while a workflow run on the head is unfinished it waits for the check to be created, then hands off. When GitHub started no workflow run for the head 3 minutes after the push, the PR's opening and its own first look, it closes and reopens the PR once to start them and keeps waiting; if none starts, it stops with the commands to do it by hand, and if its timeout runs out first, run it again. solo checks and solo merge name the same commands as their next step. Don't poll for it yourself or ask the user to say merge again. When it returns ready-to-merge, run solo merge straight away on the same permission. It returns when the PR merges, closes or fails a required check, or at its timeout; then run solo wait-merge PR to keep waiting. A timeout's `next` names the checks still running, or says every check passed and GitHub hasn't merged it: then look at the PR on GitHub before waiting again. If solo merge finds the PR already merged at the reviewed head, it records the merge and merges nothing. Where the host wakes the session when a background command exits, run it in the background with a long --timeout and carry on with independent work. A CI watcher such as Auto-fix speaks up only on failures, so it never stands in for the wait.

When another session takes over waiting on the merge, run solo handoff PR --to SESSION (with --worktree PATH for that session's worktree of this repo): the turn guard here lets go, and only that session runs solo wait-merge PR.

A label or auto-merge set any other way is caught at the end of the turn from GitHub's view of the branch's PR, and sent back to solo automerge.

Recheck the reviewed head after confirmation. Any new push needs fresh review and checks, and may require removing the trigger.

## Stacked PRs

Merge a stack bottom up, one PR at a time. solo merge refuses a PR whose base is another open PR's branch, and after a merge lists the PRs stacked on it with the retarget command.

1. Commit or set aside your own uncommitted edits first; never merge or check out over them.
2. Retarget the next PR to the base branch with the listed command.
3. Merge the base branch into its branch. Never rebase and force-push a shared branch.
4. Review the new head and save it with solo review. A merge of the base without conflicts needs only a check that it changed nothing else; a resolved conflict needs a real review.
5. Wait for its required checks on that head, then solo merge it.

## Confirm outputs

Confirm merged state and the merged head through the provider.

If another head merged, identify that another session or tool pushed it; shared Git identity does not establish ownership.

Use repository release scripts and CI. Verify requested tags, releases, assets, packages, deployments and installed updates independently.

Name the repository in every provider command, such as `gh release view TAG --repo OWNER/REPO` or a `repos/OWNER/REPO/` path in `gh api`; without it, `gh` uses whichever checkout it runs in. A release or tag counts only when its repository, version and commit all match the merged head. The same version in another repository, or on another commit, is not this release.

Report each output as observed or still unverified.
