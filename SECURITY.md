# Security

<!-- sidecut:start house-style -->

## Reporting a vulnerability

Report it privately to Sidecut Studio through a GitHub security advisory on SidecutStudio/sidecut-solo, or through [sidecut.dev](https://sidecut.dev). Don't open a public issue or pull request for it. Include what you found, how to reproduce it and the plugin version.

<!-- sidecut:end house-style -->

## What the plugin runs

Sidecut Solo is mostly instructions for an agent. The parts that run on your machine are:

- **Node helper:** The bundled helper, `plugins/sidecut-solo/scripts/solo.mjs`, runs on Node.js 24 or later through its `solo` launcher. It needs no dependency installation. It uses Git and authenticated GitHub CLI with your existing permissions. Its `run` command executes the requested command and records the result.
- **`gh`:** used for PR checks and merges, only when a skill asks for them.
- **Pack sources:** `solo packs` clones a git source declared under `[[packs]]` into `.git/solo-packs/` (or `~/.cache/solo/packs/`), checks out its pinned tag or commit with hooks off and your global and system Git config ignored, and runs `git ls-remote` once a run for a tag to report one that moved. It never runs pack content. A private source needs SSH, since credential helpers are off.
- **Merge guard hook:** `plugins/sidecut-solo/hooks/pre-tool-use-merge-guard.mjs`, a Node.js script that Claude Code and Codex run before each shell command. In a repo with `.solo/config.toml` (or an unmoved `solo-workflow.toml` from before 0.49.0) it refuses `gh pr merge --admin` and never asks you; it never runs the command itself. Required checks are enforced by GitHub's ruleset or branch protection, not by the hook. It guards against mistakes and is not a security boundary.
- **Git hooks guard:** `plugins/sidecut-solo/hooks/pre-tool-use-git-hooks-guard.mjs`, run before each shell command like the merge guard. In a repo with Solo settings it refuses commands that skip Git hooks (`--no-verify`, `git commit -n`, a hook manager's off switch or uninstall, changing `core.hooksPath`) and never runs the command itself. It guards against mistakes and is not a security boundary.
- **Skill usage log hook:** `plugins/sidecut-solo/hooks/post-tool-use-skill-log.mjs`, a Node.js script that appends skill name, plugin, host, timestamp, and project directory to `~/.claude/sidecut-skill-log.jsonl` when a skill runs (turn off with `SIDECUT_SKILL_LOG=0` or `DO_NOT_TRACK=1`).
