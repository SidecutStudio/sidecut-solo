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

Inspect workflows to determine publication-effect: none, automatic or unknown. solo authorization reads `.github/workflows/` for you and reports `publication_inference`: a likely effect, with each workflow that runs on a push to the base branch, or after a workflow on it, and tags, releases, publishes or deploys. It is evidence to check, not the answer: it never sets the effect or grants publication. Finding nothing reads `unknown`, never `none`: it can't see reusable workflows, scripts or a host's Git deploys (Vercel, Netlify). When merges may publish, the repo's publication_effect = "automatic" says so and solo authorization uses it without the flag. "none" is never a standing answer: a PR can add publishing, so check each one and pass --publication-effect none on that merge.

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

One independent review can cover PRs in several repositories, as solo-review-code's record rules say: save one record per repository and head, from that repository's checkout, with the full head SHA the reviewer's report names for that PR.

Count unresolved blocker, major and Critical design findings, plus minor findings made blocking by the user or repository.

State whether rendered design was reviewed. Name only reviewers that actually ran on that head.

## Merge

Merge only in-scope changes with preserved unrelated work, completed checks, a current review, passing CI and provider rules satisfied.

Run solo merge PR from the PR branch's worktree with --task, the review record and permission arguments.

The helper creates a required merge record when needed, refuses uncertain prior work and rejects records belonging to another worktree.

It rechecks working-state freshness, permission, exact head and CI before merging.

Merge method follows --method, then merge_method, then squash.

When a PR can merge only after another repository publishes a tag, such as a pin moved to a release that isn't out yet, add `--requires-tag OWNER/REPO@TAG` to solo merge or solo automerge (repeat it for each). It reads the tag over REST and refuses, naming the wait, until GitHub has it; give the same flag again once it exists.

After a timeout or failure, inspect the provider and reconcile before retrying. A failed merge call reads the PR once: merged at the checked head counts as the merge, an empty reply with the PR still open is retried once, and otherwise the refusal names the PR's state and the exact `resume` and `reconcile --found` calls: run them as [recover-work.md](recover-work.md) says. Never merge it another way.

The merge guard refuses any gh merge in the shell, the admin override included. A merge label or GitHub auto-merge that a repository uses goes through `solo automerge PR`, as [automerge.md](automerge.md) says.

Recheck the reviewed head after confirmation. Any new push needs fresh review and checks, and may require removing the trigger.

## Confirm outputs

Confirm merged state and the merged head through the provider.

If another head merged, identify that another session or tool pushed it; shared Git identity does not establish ownership.

Use repository release scripts and CI. Verify requested tags, releases, assets, packages, deployments and installed updates independently.

Name the repository in every provider command, such as a `repos/OWNER/REPO/` path in `gh api` (`gh api repos/OWNER/REPO/releases/tags/TAG` for a release, `gh api repos/OWNER/REPO/git/ref/tags/TAG` for a tag); without it, `gh` uses whichever checkout it runs in. A release or tag counts only when its repository, version and commit all match the merged head. The same version in another repository, or on another commit, is not this release.

Read them over REST with `gh api`: GraphQL, and the `gh pr` and `gh release` commands built on it, are refused in some hosts, such as Claude Code on the web.

Report each output as observed or still unverified.
