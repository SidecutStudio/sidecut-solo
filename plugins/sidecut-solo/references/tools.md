# Solo's tools and their helper commands

Each need has a Solo tool and the helper command it runs. Call the tool; where the host has no Solo tools, run the command as [helper-launcher.md](helper-launcher.md) says. The tools take the checkout's absolute path. Load a deferred one by name through the host's tool search.

| Need | Tool | Helper command |
| --- | --- | --- |
| The project's settings and whether setup is needed | `get_settings` | `solo config` |
| Worktrees, branches, unsaved work and open PRs | `get_work_state` | `solo inventory` |
| A PR's required checks on one head | `get_pr_checks` | `solo checks PR --reviewed-head SHA` |
| Which branches are already in a target | `list_merged_branches` | `solo merged --into REF` |
| Which changed files people see, and the review level | `get_user_facing_changes` | `solo user-facing` |
| Doc paths, links and names that no longer match | `get_docs_problems` | `solo docs-check` |
| Pack rules a set of files or a diff touches | `list_pack_rules` | `solo packs --offline` |
| Mentions of retired Solo names | `list_retired_names` | `solo retired-names` |
| Push the branch | `push_branch` | `solo push` |
| Fetch the remote | `fetch_remote` | `solo fetch` |
| Delete local branches proven merged | `delete_merged_branches` | `solo delete-merged --into REF BRANCHES` |
| Delete remote branches proven merged | `delete_remote_branches` | `solo delete-remote-merged --into REF BRANCHES` |

The `get_` and `list_` tools change nothing. The other four each run their one helper command, with its checks. Everything else, merging included, is a helper command only.
