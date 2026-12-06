# Solo helper

Rules protecting non-interactive execution, worktree safety, reviewer models and settings in the Solo helper CLI.

| Rule | Applies when |
| --- | --- |
| [Non-interactive Git and SSH](non-interactive-git.md) | Changing `src/helper/settings/packs.ts`, `src/helper/git/git.ts`, or subprocess Git calls |
| [Tolerate broken sibling worktrees](worktree-isolation.md) | Changing `src/helper/git/git.ts` worktree inventory or `tests/helpers/git.test.ts` |
| [Model names live only in the tier table](model-names.md) | Starting a reviewer or naming a model in skills, docs or helper code |
| [A new settings key raises the template version](settings-keys.md) | Adding a key to `KEYS` or editing the settings template |
