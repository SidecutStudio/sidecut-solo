# Domain model

The terms Sidecut Solo uses across its skills, helper CLI, MCP server, and hooks.

## Glossary

| Term | Meaning | Lives in |
| --- | --- | --- |
| **Settings** | Layered repository and personal rules (`base_branch`, `merge`, `required_checks`, `worktrees`, `review`, `plans_dir`, `detail`, `commit_style`, `[[packs]]`) loaded from `.solo/config.toml`, `.solo/config.local.toml`, and `~/.config/solo/preferences.toml`. | `src/helper/lib/config.ts`, `src/helper/lib/settings-file.ts` |
| **Task** | A named unit of work recorded under `.git/solo-tasks/<id>.json` with its goal, phase, snapshot fingerprint, owned worktrees, and reconciliation history. | `src/helper/lib/state.ts` |
| **Worktree** | A Git working tree belonging to the repository, tracked with its branch, dirty file counts, and `missing` or `broken` status so cleanup never drops unpreserved work. | `src/helper/lib/git.ts` |
| **Review** | A saved record under `.git/solo-reviews/<sha>.json` naming the reviewed commit SHA, reviewer (`same-agent`, `independent`, `user`), `level` (`light`, `standard`, `deep`), `scope` (`whole`, `fix-diff`), and `blocking_findings`, plus `owner_approval` (the owner's words and time) when the owner chose a review the helper would refuse. | `src/helper/lib/reviews.ts`, `src/helper/lib/review.ts` |
| **Delivery** | Pushing a branch (`solo push`), verifying required GitHub checks (`solo checks`), and merging (`solo merge`) or handing off to GitHub automerge (`solo automerge`) at the exact reviewed head. | `src/helper/lib/delivery.ts`, `src/helper/lib/handoff.ts` |
| **Authorization** | Explicit permission flags separating merge approval (`--authorized`), publication approval (`--publication-authorized`), and host scope (`--host-scope`) before any remote write. | `src/helper/lib/authorization.ts` |
| **Context pack** | A folder of Markdown rules with YAML frontmatter (`title`, `applies_when`, `tags`) under `docs/context-packs/` or a pinned Git source under `[[packs]]`, matched against touched paths by `solo packs`. | `src/helper/lib/packs.ts` |
| **Dogfood record** | A paired `scenario.json` and `run.json` validated by `solo qa-check` (and compared across with/without arms by `solo qa-compare`). | `src/helper/lib/qa.ts` |
| **Guard hook** | Host hooks that route shell `gh pr merge` calls to `solo merge`/`solo automerge` (`pre-tool-use-merge-guard.mjs`), keep a session alive until an automerge PR lands (`stop-turn-guard.mjs`), and record local skill usage (`post-tool-use-skill-log.mjs`). | `plugins/sidecut-solo/hooks/` |

## Lifecycles

- **Task end state:** `in_progress | needs_reconciliation | completed | blocked`
- **Review level:** `light | standard | deep` (capped at `deep_review_rounds`, default `3`, for `scope = "whole"`)
- **Merge policy:** `ask | when-green | never`
- **Branch merge proof:** `ancestor | squash-merged | content-in-target | pr-merged | in-merged-pr | unproven`. All but `in-merged-pr` and `unproven` mean the branch is in the target; `in-merged-pr` means the tip, or a commit with the same files, is kept in a merged PR's history on GitHub (`refs/pull/N/head`), its changes possibly revised before the merge.
