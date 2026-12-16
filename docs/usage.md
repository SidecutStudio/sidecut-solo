# Using Solo

## Settings

The first time Solo works in a Git project without settings or personal preferences, it offers one short setup. It proposes the base branch and checks it can verify and asks how you want merges, reviews, worktrees, writing and optional integrations to work. You can save your choices or continue with the defaults.

Shared choices go in `.solo/config.toml`. See the [example configuration in the README](../README.md#settings). Personal defaults live in `~/.config/solo/preferences.toml`; shared project settings take precedence. A project's ignored `.solo/config.local.toml` takes precedence over both.

Use `solo config` to inspect effective settings and problems, and `solo config --explain` to list every setting with the value in use, where it came from (the repo, a local or personal file, or the default), its default and what it does, including a personal value a repo value hides. Ask `solo-setup` to refresh the template or migrate legacy settings, preserving your choices.

For writing, set `voice_guide` to a path or keep a `VOICE.md` at the repo root. You can start a guide from your own examples, adapt Solo's general guidance or use a guide you already have. To teach the agent your codebase, ask `solo-update-context` to scaffold context packs and review guidance from your history. To change Solo itself, fork this repo, edit the skills under `plugins/sidecut-solo/skills/`, and add your fork as the marketplace instead.

## Privacy

Solo is mostly instructions. The parts that execute are:

- **The helper**, `plugins/sidecut-solo/scripts/solo`: a small shell launcher that runs the bundled Node.js file (`solo.mjs`) with no dependencies to install. It reads Git and GitHub with your existing sign-in and does the pushes, merges and deletions the skills ask for, after its own checks.
- **An MCP server** with views of settings, work state, PR checks, merged branches, user-facing changes, docs problems, context-pack rules and retired names, plus tools that push a branch and delete merged branches with Solo's checks, on your computer even when the agent's shell is sandboxed (Cowork). Started with `--serve`, the same file answers read-only JSON for Sidecut Desk, the studio's local dashboard, on `http://127.0.0.1:8780` instead: `GET /api/work?repo=<checkout>` lists unfinished tasks, work that could be lost, saved reviews and whether each branch moved since, and branches proven to be in `main`, read from local Git and Solo's own records with no fetch and no GitHub call. It reads only checkouts inside `SIDECUT_DEVELOPER_DIR` (default: `Developer` in the home folder) and refuses another host, a browser origin and any method but GET.

  `get_settings`, `get_work_state` and `get_pr_checks` load at session start instead of waiting behind the host's tool search, so reading state takes one call: Claude Code through each tool's `anthropic/alwaysLoad`, Antigravity through the plugin's `mcp_config.json` `eager` list. Claude Code's MCP docs (https://code.claude.com/docs/en/mcp) say how to keep a server's tools deferred. Codex offers plugins no such switch, so there they stay behind tool search.
- **Hooks.** In projects with Solo settings, a merge guard sends every merge through the helper, and a turn guard keeps the session going until a PR it handed to automerge has merged, reading GitHub so a handoff made by hand is caught too. They guard against mistakes and aren't a security boundary. At session start, a line says when there are new settings to answer, a pinned reviewer model its host dropped, or an unfinished task here. Before the conversation is summarized, Solo saves the task, branch, PR, last reviewed commit, skills and helper path in the checkout's Git folder, and hands them back afterwards with a reminder to reload the skills. Another hook writes the skill log below.

- **Packs.** When the settings declare a git source under `[[packs]]`, `solo packs` clones it into `.git/solo-packs/` (or `~/.cache/solo/packs/` outside a repo) and checks out the pinned tag or commit; for a tag it runs `git ls-remote` once a run to report a tag that moved. It reads the rules as text and runs nothing from them, with your global and system Git config switched off, so credential helpers don't apply: a private source needs SSH. `--offline` reads the cache only.

Codex runs hooks only after you trust them.

Solo's usage record stays on your machine. Git and GitHub operations, pack fetching, and reviewer-agent calls can use the network:

| Record | File | Holds | Turn off |
| --- | --- | --- | --- |
| Skill log, on by default | `~/.sidecut/skill-log.jsonl` | Time, plugin, skill, host, version and detection method when recorded | `SIDECUT_SKILL_LOG=0` or `DO_NOT_TRACK=1`; off in CI |

`tests/skill-log.test.ts` fails if the skill log ever stores an argument, output or path. To see which skills ran, install [Sidecut Agentskills](https://github.com/SidecutStudio/sidecut-agentskills) and ask "show my skill usage": its `agentskills-show-usage` skill reads this log for every Sidecut plugin.

## Helper commands

From the installed plugin root, run `sh scripts/solo --help` to list commands. From a checkout of this repository, run `sh plugins/sidecut-solo/scripts/solo --help`. The helper reads project settings and uses your current Git and GitHub authentication. Use `solo-ship` for delivery and `solo-list-work` for a read-only inventory.

Linked Git worktrees inherit reviewer tiers, model pins and effort from the main checkout’s `.solo/config.local.toml` after project settings. The linked checkout’s local choices win per key. Review scope, round limits and other local settings stay separate. Check the source of each choice with `solo config`.
