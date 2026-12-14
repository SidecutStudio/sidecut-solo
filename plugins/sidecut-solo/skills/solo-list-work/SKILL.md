---
name: solo-list-work
description: "Shows unfinished work and what could be lost. Use when the user asks about branches, project copies, open PRs or whether a branch is safe to delete. Not for deleting it (use solo-ship)."
argument-hint: "[branch, PR or question]"
allowed-tools:
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" config *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" merged *)
  - mcp__plugin_sidecut-solo_solo__get_settings
  - mcp__plugin_sidecut-solo_solo__list_merged_branches
  - mcp__plugin_sidecut-solo_solo__get_work_state
---

# List work

Start project work with `get_settings` as `references/settings.md` from the loaded plugin root says.

Inspect the project's current work without changing it. Explain ownership, unfinished outcomes and cleanup risks in plain words.

For terminal reads or disconnected MCP, see `references/cli.md` in the plugin root. Use `solo status --repo PATH --json` for a local summary.

## Steps

1. Inventory the branch, head, worktrees, dirty and untracked files, branches, upstreams and open PRs.
2. Use `get_work_state` and `list_merged_branches`. `get_work_state` doesn't fetch, so its upstream counts reflect the last fetch. `list_merged_branches` checks local branches, including squash merges.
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
8. Recommend the next action. Route authorized cleanup or completion to `solo-ship`.

## Rules

`solo COMMAND` means `sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" COMMAND`. When a plugin path in this skill isn't absolute, follow `references/helper-launcher.md` from the loaded plugin root.

Do not commit, checkout, stash, delete or change branches and worktrees. Preserve every potentially unique copy.

## Red flags

- Answers "clean up the merged branches" with a list and stops, instead of handing the cleanup to `solo-ship` (0.45.1).
- Takes a request to delete branches itself instead of routing it to `solo-ship` (0.47.0).
- Calls a branch unmerged without `solo merged`, missing a squash merge (0.45.1).
- Reports a worktree as this session's own when Git says another worktree already uses it (0.13.1).

## Rationalizations

| What the agent tells itself | What's true |
| --- | --- |
| "Status isn't for cleanup." | `solo-ship` owns cleanup, and `solo merged` finds the squash-merged branches a plain list misses. |
| "It's about branches, so it's status." | Status shows what could be lost. Deleting belongs to `solo-ship`. |
| "The worktree is mine." | Two sessions once worked in one worktree within minutes. Report it, or work from a new branch. |

## Resolve inventory problems

- **The provider can't be reached:** report provider state as unverified. An unavailable provider is never a confirmed absence of work.
- **Remote references are stale and no fetch is authorized:** say so beside the counts, and keep every branch whose survival rests on them.
- **A check is missing, queued, skipped, cancelled or failed:** it is not a pass. Report the PR as unproven.

## Done when

- [ ] The answer states what is unfinished.
- [ ] It says who is waiting.
- [ ] It says what could be lost.
- [ ] A short table explains each branch or worktree's ownership and cleanup evidence.
