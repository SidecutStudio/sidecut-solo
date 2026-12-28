# Domain model

The terms Sidecut Solo uses across its skills, helper CLI, MCP server, and hooks.

## Glossary

| Term | Meaning | Lives in |
| --- | --- | --- |
| **Settings** | Layered repository and personal choices: `base_branch`, `checks`, `merge`, `merge_method`, `publication_effect`, `required_checks`, `worktrees`, `protected_paths`, `review`, `review_tier`, `deep_review_tier`, the three host model pins, `review_effort`, `deep_review_rounds`, `voice_guide`, `plans_dir`, `specs_dir`, `detail`, `commit_style`, `integrations` and `[[packs]]`, loaded from `.solo/config.toml`, `.solo/config.local.toml` and `~/.config/solo/preferences.toml`. | `src/helper/settings/config.ts`, `src/helper/settings/settings-file.ts` |
| **Settings template version** | The `# solo-template-version: N` first line of a settings file: the template it was answered up to (none counts as 1). Each key records the version and release it arrived in, and adding a key raises the version. | `src/helper/settings/config.ts` (`KEY_ARRIVALS`), `plugins/sidecut-solo/assets/settings/config.template.toml` |
| **New setting** | A key newer than a file's template version that the file doesn't set, listed by `solo config` as `new_settings`. The next skill that would use it asks once; `solo config --answer` saves the answers, leaves a kept default unwritten so a lower layer still shows through, and raises the version line once every newer key is answered: a once-only question. | `src/helper/settings/config.ts`, `src/helper/settings/settings-file.ts` |
| **Model tier** | `fast`, `standard` or `deep`: the role a reviewer model plays. Review tier settings name a tier (`review_tier`, `deep_review_tier`); separate pin settings can name specific host models. | `src/helper/project/models.ts` |
| **Tier table** | The one map from each tier to each host: a Claude Code alias, and for Codex and Antigravity a model family and effort that `solo models` matches against the host's live list, with a last known name for when the list can't be read. | `src/helper/project/models.ts` (`TIER_TABLE`) |
| **Pin** | A model named in settings (`review_model`, `codex_review_model`, `agy_review_model`) in place of the review tier's. `""` means no pin. | `src/helper/project/models.ts` |
| **Stale pin** | A pin its host no longer lists. The tier is used instead, with a warning, and `solo config` lists it under `stale_settings` with a one-line fix. | `src/helper/project/models.ts` (`stalePins`) |
| **Task** | A named unit of work recorded under `<git common dir>/solo-workflow/<task>/task.json` with its goal, phase, snapshot fingerprint, owned worktrees, and reconciliation history. | `src/helper/task/state.ts` |
| **Work view** | What `server.mjs --serve` answers at `GET /api/work?repo=<checkout>` for Sidecut Desk: settings setup, retired names, unfinished tasks, work that could be lost, saved reviews per branch and what's proven safe to clean up, each section its value or `{ "unknown": reason }`. Read from local Git and Solo's records only. | `src/server/page.ts` |
| **Worktree** | A Git working tree belonging to the repository, tracked with its branch, dirty file counts, and `missing` or `broken` status so cleanup never drops unpreserved work. | `src/helper/git/git.ts` |
| **Review** | A saved record under `.git/solo-reviews/<sha>.json` naming the reviewed commit SHA, reviewer (`same-agent`, `independent`, `user`), `level` (`light`, `standard`, `deep`), `scope` (`whole`, `fix-diff`), `model` (what it ran on), and `blocking_findings`, plus `owner_approval` (the owner's words and time) when the owner chose a review the helper would refuse. | `src/helper/review/reviews.ts`, `src/helper/review/review.ts` |
| **Delivery** | Pushing a branch (`solo push`), verifying required GitHub checks (`solo checks`), and merging (`solo merge`) or handing off to GitHub automerge (`solo automerge`) at the exact reviewed head. | `src/helper/delivery/delivery.ts`, `src/helper/delivery/handoff.ts` |
| **Authorization** | Explicit permission flags separating merge approval (`--authorized`), publication approval (`--publication-authorized`), and host scope (`--host-scope`) before any remote write. | `src/helper/delivery/authorization.ts` |
| **Context pack** | A folder of Markdown rules with YAML frontmatter (`title`, `applies_when`, `tags`) under `docs/context-packs/` or a pinned Git source under `[[packs]]`, matched against touched paths by `solo packs`. | `src/helper/project/packs.ts` |
| **Dogfood record** | A paired `scenario.json` and `run.json` validated by `solo qa-check` (and compared across with/without arms by `solo qa-compare`). | `src/helper/review/qa.ts` |
| **Guard hook** | Host hooks that route shell `gh pr merge` calls to `solo merge`/`solo automerge` (`pre-tool-use-merge-guard.mjs`), refuse commands that skip Git hooks (`pre-tool-use-git-hooks-guard.mjs`), keep a session alive until an automerge PR lands (`stop-turn-guard.mjs`), and record local skill usage (`post-tool-use-skill-log.mjs`). | `plugins/sidecut-solo/hooks/` |
| **Session context hook** | The SessionStart hook (`session-start-task-context.mjs`). In a checkout with Solo settings it adds one line, only when there's something to act on: new settings, stale pins, settings still in the old file, or an unfinished task. After a summary (source `compact`) it adds the saved task state and tells the agent to reload the skills it lists with the host's skill tool. It never blocks a session. | `plugins/sidecut-solo/hooks/lib/session-context.mjs` |
| **Saved task state** | What the PreCompact hook (`pre-compact-save-task.mjs`) keeps before a summary: each checkout the session worked in with its task, branch, PR and last reviewed head, the skills the session loaded or asked for with a slash command (and, apart, those its prompts only named), and the helper launcher it ran. One file per session at `<git-dir>/solo-saved-task/<session>.json` in the checkout's own Git folder, so it's per checkout and never committed; the session notes point to it and the SessionStart hook reads it back after the summary. Kept a week. | `plugins/sidecut-solo/hooks/lib/session-context.mjs` |
| **Helper launcher** | `plugins/sidecut-solo/scripts/solo`: the shell script every skill runs as `solo COMMAND`. It runs the bundled helper, `plugins/sidecut-solo/scripts/solo.mjs`, on Node.js. | `plugins/sidecut-solo/scripts/solo` |
| **Read tool** | An MCP tool named `get_` or `list_` that stands in for one read-only helper command and changes nothing. | `src/server/index.ts` |
| **Change tool** | An MCP tool that changes Git (`push_branch`, `fetch_remote`, `delete_merged_branches`, `delete_remote_branches`). It runs one helper command with that command's own checks, and no skill lists it in `allowed-tools`, so the host asks first. | `src/server/index.ts` |

## Lifecycles

- **Task end state:** `in_progress | needs_reconciliation | completed | blocked`
- **Model tier:** `fast | standard | deep`
- **Review level:** `light | standard | deep` (capped at `deep_review_rounds`, default `3`, for `scope = "whole"`)
- **MCP tool kind:** `read | change`
- **Merge policy:** `ask | when-green | never`
- **Branch merge proof:** `ancestor | squash-merged | content-in-target | pr-merged | in-merged-pr | unproven`. All but `in-merged-pr` and `unproven` mean the branch is in the target; `in-merged-pr` means the tip, or a commit with the same files, is kept in a merged PR's history on GitHub (`refs/pull/N/head`), its changes possibly revised before the merge.
