# Solo helper

Rules protecting non-interactive execution and worktree safety in the Solo helper CLI.

| Rule | Applies when |
| --- | --- |
| [Non-interactive Git and SSH](non-interactive-git.md) | Changing `src/helper/lib/packs.ts`, `src/helper/lib/git.ts`, or subprocess Git calls |
| [Tolerate broken sibling worktrees](worktree-isolation.md) | Changing `src/helper/lib/git.ts` worktree inventory or `tests/helpers/git.test.ts` |
