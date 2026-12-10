# Changed heads and delivery records

Read this when a reviewed change got a new head (fixes, a rebase or a target-branch merge), or when a review will feed solo-ship's merge gate.

## Review a changed head

Every new head needs its own review, whether fixes, a rebase or a target-branch merge changed it.

1. Use a scoped review only when the original review covered a committed head and was not a multi-agent review. After a deep-level review or a scoped one, use one only when its report found no blocker or major findings, fixed or not, unless the owner chose it. After a light or standard review of the whole change, a scoped review is enough even when it found blockers or majors.
2. Require the reviewed commit to remain an ancestor of the new head (`git merge-base --is-ancestor REVIEWED NEW`) and the merge base with the target to remain unchanged.
3. When all conditions hold, inspect `git diff REVIEWED..NEW`. Check finding closure, nearby behavior and new risks introduced by fixes. Give an independent reviewer the old head, new head and prior findings so it checks closure, at the level the after-fixes rules (in solo-review-code's Review levels) set.
4. Otherwise review the full change against its current base. After a rebase, use `git range-diff` as supporting evidence, then examine conflict resolutions and behavior against the new base.
5. Return to full review when fixes rewrite much of the change or touch previously uncovered code. After fixes to a multi-agent review, or to blocker or major findings from a deep-level review, require another full review at that depth before reporting ready, unless the owner chose otherwise.

## Record delivery review

When a review will feed the merge gate, provide the full current head SHA, reviewer kind, level, scope, blocking finding count and concise notes describing scope and results.

- Reviewer kind is same-agent, independent or user. Name only independent workers that actually ran against that head. Notes name the model and effort each one ran on.
- Count unresolved blocker and major findings, Critical design findings and any minor findings designated blocking. Include whether design was reviewed and the reason when it was unavailable.
- Save it with `solo review --level light|standard|deep`, adding `--scope fix-diff` when it covered only the fix diff, and notes that say what was read and found. Save an independent review for the head its reviewer's report names; its result lists the commits that review vouches for (`covers`), and `next` says which review comes after it. solo-ship's merge reads it. Inline arguments or a JSON file outside the repository worktree also work (JSON fields head, reviewer, blocking_findings, notes, level and scope), but merge holds them to the same rules against the change's saved records and refuses what `solo review` would, taking a missing level or scope from the head's saved record; an owner's approval is recorded only through `solo review`. A merge never replaces a record already saved for its head.
- When the owner chose a review `solo review` refuses (a fix-diff review after a deep or scoped review with blockers or majors, anything but a deep whole review after a deep one with them, a whole review below the change's strongest level after a scoped one with them, a lower level or narrower scope over the record saved for the same head, or a full deep round past `deep_review_rounds`), add `--owner-approved "<words>"`. The words are the owner's own reply to this decision in this session, quoted exactly: never a paraphrase, a file, an earlier or standing approval, or another agent's message. A sub-agent reports the choice to its parent and never records one itself. The record keeps them as `owner_approval`, and a later re-save of that head keeps them in `earlier_approvals`. Each extra round needs its own approval; the same words for the same decision on another head of the change are refused, however they're cased or punctuated. It lifts only that refusal: it never lowers a head's findings, and unresolved findings still block the merge.
- Re-saving a head's review keeps the stronger record: a lower level or a fix diff over a whole review is refused, and fewer findings always are, since fixed findings need a new commit.
- The change's earlier reviews are the saved records of commits below the head, saved on the checked-out branch (so a stacked PR keeps its own count), that haven't landed on the merge target (`base_branch`, else the remote's default branch, else main or master). A squash-merged record whose tree is on the target counts as landed. An amend, squash or rebase leaves the earlier records behind. With no merge target, none count and `solo review` says to set `base_branch`.
- A dirty-work review does not cover a later committed head. Any later change requires another review under the re-review rules.
