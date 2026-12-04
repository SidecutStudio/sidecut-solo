# Helper launcher

`solo COMMAND` runs `sh "PLUGIN_ROOT/scripts/solo" COMMAND --repo REPO`, where `PLUGIN_ROOT` is the plugin's installed folder:

- **Claude Code** writes that path into the loaded skill's text; it's two folders above the "Base directory for this skill" line. The variable isn't set in Bash: never put `$CLAUDE_PLUGIN_ROOT` in a command.
- **Codex and Gemini/Antigravity** leave `${CLAUDE_PLUGIN_ROOT}` as written: read it as two folders above the loaded skill's folder, following a symlinked `skills/`.
- **A subagent** uses the absolute path in its brief's `solo brief` paragraph.
