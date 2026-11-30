---
name: solo-list-work
description: "Shows unfinished work and what could be lost. Use when the user asks about branches, project copies, open PRs or whether a branch is safe to delete. Not for deleting it (use solo-deliver-change)."
argument-hint: "[branch, PR or question]"
allowed-tools:
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/server/data/helper/solo" config *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/server/data/helper/solo" inventory *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/server/data/helper/solo" merged *)
  - mcp__plugin_sidecut-solo_solo__get_settings
  - mcp__plugin_sidecut-solo_solo__get_work_state
  - mcp__plugin_sidecut-solo_solo__list_merged_branches
---

# List work

Before project work, run `solo config` for the target checkout. If `setup_needed` is true, pause and invoke `solo-configure-project` for first-run setup. Follow `server/data/settings.md` from the loaded plugin root.

Inspect the project's current work without changing it. Explain ownership, unfinished outcomes and cleanup risks in plain words.

## Steps

1. Inventory the branch, head, worktrees, dirty and untracked files, branches, upstreams and open PRs.
2. Use `get_work_state` and `list_merged_branches`, or the helper's `solo inventory` and `solo merged --into REF` commands. `inventory` doesn't fetch, so its upstream counts reflect the last fetch. `merged` checks local branches, including squash merges.
3. Verify provider PR and CI state separately on the exact current PR head. Name the repository in every provider command, with `--repo OWNER/REPO` or a `repos/OWNER/REPO/` path. Use REST endpoints through `gh api` when GraphQL is unavailable.
4. Distinguish local evidence from provider state. State when remote references are stale. A fetch updates remote references, so disclose any authorized fetch; a read-only investigator never fetches.
5. Classify the work:

   | Category | Examples | Treatment |
   | --- | --- | --- |
   | The user's | Uncommitted changes, untracked notes, stashes and user-created branches | Preserve |
   | This task's | Task-created branches and worktrees | Confirm contents before cleanup |
   | Only known copy | Local-only commits or unpushed tags | Preserve until content survives elsewhere |
   | Unknown | Work without attributable ownership | Treat as the user's |

   Show what task-owned, unique and unknown work contains before recommending deletion. A dirty worktree elsewhere may hold someone's only copy.
6. Check handoff notes and dated plans against the code and Git history. Identify stale claims without deleting the notes.
7. Call something safe to remove only with proof its contents survive elsewhere. A merged ancestor proves historical merging, not that later commits kept the behavior, so inspect the current files. Use merge-base diffs to find the branch's changes and compare those files with the proposed surviving branch. Never infer equivalence from branch names.
8. Recommend the next action. Route authorized cleanup or completion to `solo-deliver-change`.

## Rules

Do not commit, checkout, stash, delete or change branches and worktrees. Preserve every potentially unique copy.

## Resolve inventory problems

- **The provider can't be reached:** report provider state as unverified. An unavailable provider is never a confirmed absence of work.
- **Remote references are stale and no fetch is authorized:** say so beside the counts, and keep every branch whose survival rests on them.
- **A check is missing, queued, skipped, cancelled or failed:** it is not a pass. Report the PR as unproven.

## Done when

The answer states what is unfinished, who is waiting and what could be lost. A short table explains each branch or worktree's ownership and cleanup evidence.
