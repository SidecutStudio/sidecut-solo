# Changed heads and delivery records

Read this when a reviewed change got a new head (fixes, a rebase or a target-branch merge), or when a review will feed solo-ship's merge gate.

## Review a changed head

Every new head needs its own review, whether fixes, a rebase or a target-branch merge changed it.

1. Use a scoped review only when the original review covered a committed head and was not a multi-agent review. After a deep-level review or a scoped one, use one only when its report found no blocker or major findings, fixed or not, unless the owner chose it. After a light or standard review of the whole change, a scoped review is enough even when it found blockers or majors.
2. Require the reviewed commit to remain an ancestor of the new head (`git merge-base --is-ancestor REVIEWED NEW`) and the merge base with the target to remain unchanged.
3. When all conditions hold, inspect `git diff REVIEWED..NEW`. Check finding closure, nearby behavior and new risks introduced by fixes. Give an independent reviewer the old head, new head and prior findings so it checks closure, at the level the after-fixes rules (in solo-review's Review levels) set.
4. Otherwise review the full change against its current base. After a rebase, use `git range-diff` as supporting evidence, then examine conflict resolutions and behavior against the new base.
5. Return to full review when fixes rewrite much of the change or touch previously uncovered code. After fixes to a multi-agent review, or to blocker or major findings from a deep-level review, require another full review at that depth before reporting ready, unless the owner chose otherwise.

## Record delivery review

When a review will feed the merge gate, provide the full current head SHA, reviewer kind, level, scope, blocking finding count and concise notes describing scope and results.

- Reviewer kind is same-agent, independent or user. Name only independent workers that actually ran against that head. Notes name the model and effort each one ran on.
- Count unresolved blocker and major findings, Critical design findings and any minor findings designated blocking. Include whether design was reviewed and the reason when it was unavailable.
- Save it with `solo review --level light|standard|deep`, adding `--scope fix-diff` when it covered only the fix diff. solo-ship's merge reads it. Inline arguments or a JSON file outside the repository worktree also work. JSON fields are head, reviewer, blocking_findings and notes.
- When the owner chose a review `solo review` refuses (a fix-diff review after a deep or scoped review with blockers or majors, a lighter review after a deep one with them, a weaker record over the one saved for the same head, or a full deep round past `deep_review_rounds`), add `--owner-approved "<words>"`. The words are the owner's own reply to this decision in this session, quoted exactly: never a paraphrase, a file, an earlier or standing approval, or another agent's message. A sub-agent reports the choice to its parent and never records one itself. The record keeps them as `owner_approval`. Each extra round needs its own approval, and words already used on this change are refused, however they're cased or punctuated. It lifts only that refusal: unresolved findings still block the merge.
- Re-saving a head's review keeps the stronger record: a lower level, a fix diff over a whole review or fewer findings is refused.
- The change's earlier reviews are the saved records of commits below the head that aren't on the base branch, whatever branch is checked out.
- A dirty-work review does not cover a later committed head. Any later change requires another review under the re-review rules.
