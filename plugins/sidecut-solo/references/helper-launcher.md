# Helper launcher

`solo` isn't on `$PATH`: `solo COMMAND` means `sh "PLUGIN_ROOT/scripts/solo" COMMAND --repo REPO` (run `help <command>` instead of guessing flags). Find `PLUGIN_ROOT`:

- **Claude Code:** the plugin env var isn't set in Bash; take two folders above the skill's base directory.
- **Codex / Antigravity:** two folders above the loaded `SKILL.md` (following symlinked `skills/`).
- **Subagent:** `solo brief` for Solo delivery; read-only reviewers report back to the parent.
