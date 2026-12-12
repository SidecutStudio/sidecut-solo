# Stacked PRs

Read this when a PR's base is another open PR's branch, or `solo merge` lists PRs stacked on the one it merged.

Merge a stack bottom up, one PR at a time. solo merge refuses a PR whose base is another open PR's branch, and after a merge lists the PRs stacked on it with the retarget command.

1. Commit or set aside your own uncommitted edits first; never merge or check out over them.
2. Retarget the next PR to the base branch with the listed command.
3. Merge the base branch into its branch. Never rebase and force-push a shared branch.
4. Review the new head and save it with solo review. A merge of the base without conflicts needs only a check that it changed nothing else; a resolved conflict needs a real review.
5. Wait for its required checks on that head, then solo merge it.
