# Solo's tools and their helper commands

Use the tool first. Where a helper command is listed, [helper-launcher.md](helper-launcher.md) explains how to run it without MCP. Project tools take the checkout's absolute path. Load a deferred one by name through the host's tool search.

| Need | Tool | Helper command or usage |
| --- | --- | --- |
| The project's settings and whether setup is needed | `get_settings` | `solo config` |
| Worktrees, branches, unsaved work and open PRs | `get_work_state` | `solo inventory` |
| A failed tool call or an updated plugin | `get_plugin_health` | Inspect the running server and installed files before retrying. |
| A browser walkthrough | `get_browser_capabilities` | Find drivers and known versions. Confirm launch separately. |
| Requirements before implementation | `get_spec_coverage` | Give project-relative spec and plan Markdown paths. Check headings, decisions and acceptance IDs, then read the linked work for meaning. |
| Journeys, devices, states and backend failures | `get_verification_coverage` | Give scenario and run JSON paths. Map each named target to all required check IDs. Unspecified categories remain open. |
| Review through publication | `get_delivery_status` | Give the PR number and optionally a release tag and marketplace repository and plugin. A matching source pin leaves installation unverified. |
| A PR's required checks on one head | `get_pr_checks` | `solo checks PR --reviewed-head SHA` |
| Which branches are already in a target | `list_merged_branches` | `solo merged --into REF` |
| Which changed files people see, and the review level | `get_user_facing_changes` | `solo user-facing` |
| Doc paths, links and names that no longer match | `get_docs_problems` | `solo docs-check` |
| Pack rules a set of files or a diff touches | `list_pack_rules` | `solo packs --offline` |
| Mentions of retired Solo names | `list_retired_names` | `solo retired-names` |
| Which reviewer model each host uses | `get_review_models` | `solo models` |
| What a saved task record says against Git now, saving nothing | `get_task_state` | `solo resume --peek` |
| What a task may do: merge, publish | `get_task_authorization` | `solo authorization` |
| How a QA run breaks its scenario | `get_qa_run_problems` | `solo qa-check` |
| The helper paragraph to paste into a sub-agent's prompt | `get_subagent_brief` | `solo brief` |
| Push the branch | `push_branch` | `solo push` |
| Fetch the remote | `fetch_remote` | `solo fetch` |
| Delete local branches proven merged | `delete_merged_branches` | `solo delete-merged --into REF BRANCHES` |
| Delete remote branches proven merged | `delete_remote_branches` | `solo delete-remote-merged --into REF BRANCHES` |

The `get_` and `list_` tools change nothing. The other four each run their one helper command, with its checks. Everything else, merging included, is a helper command only. For terminal reads or disconnected MCP, see [cli.md](cli.md).

## Check plan and spec delivery

Use the request and task records to identify the files and their intended destination. Leaving a file out of one PR applies to that PR alone. Leave unrelated work alone and honour explicit local-only decisions. If the destination is unsettled, carry that question forward without publishing.

For each committed revision requested on a branch, run the bundled helper `solo inventory --source SOURCE_SHA --base DESTINATION_SHA --document PATH`. Use the latest full document commit ID and the freshly verified destination tip. Repeat `--document` for each repository-relative path at that revision. Check for newer uncommitted edits in the owning worktree first. A branch without an upstream has no ahead count.

Report each path, revision, destination and result. Only `matches` confirms the same committed file there. For `different`, check for a newer revision before proposing changes. For `missing`, continue separate delivery through solo-ship within existing permission. Preserve uncommitted work and report failed or unavailable comparisons as unverified. Carry the next action or blocker into the handoff.
