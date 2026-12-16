# Use the current project's settings

In a Git project, resolve the target checkout and read its instructions. Call `get_settings` (load it by name through the host's tool search if deferred) and reuse it until the checkout or settings change. When a Solo tool a skill names isn't available, run its helper command from [tools.md](tools.md) instead. With no project, apply the user's instructions and any defaults in `~/.config/solo/preferences.toml`; standalone tasks need no setup.

- **`setup_needed`:** run `solo-setup`'s first-run flow before project work, offering it at the start of review and planning too (offering is read-only). Load the skill, or read its `SKILL.md` when the host can't. Save settings only with consent. A handoff never repeats the offer.
- **`move_needed`** means the project still uses the old settings file. Before 0.49.0, projects used `solo-workflow.toml`. If that file exists without `.solo/config.toml`, Solo ignores its values and blocks enforcement. Offer `solo-setup` to migrate it with `solo config --migrate`.
- **Without a helper or tool**, read `.solo/config.toml`, `.solo/config.local.toml` and `~/.config/solo/preferences.toml` where available. Check for the old file as above. Offer first-time setup only when all are absent. The project's checks and merge policy still apply.
- **`new_settings`:** keys added since the file's template version. When this skill would use one, ask once about all, recommending each default. Save them in one `solo config --answer 'key=<TOML value>' --write` (`--personal` for preferences) and commit it. Hands-off: use the default and don't save.
- **`stale_settings`:** a pinned model its host no longer lists; offer its `fix` then.
- **Apply them:** mention the relevant choices and their sources once. Unset choices take Solo's defaults and facts verified here. Never copy policies from other checkouts or the publisher's environment.
- **`plans_dir`, `specs_dir`:** where `solo-plan` and `solo-design-spec` save files (outside the repo only in a local or personal file); unset uses the repo's folder, else `docs/plans/` or `docs/specs/`.
- **Integrations** (issue trackers, task boards, external CI) come only from `[integrations]` or explicit instructions for this project or task, never from an installed tool, repository name or remote owner. Leave unset or `"off"` services out. A setting grants no permission to change a service.
- **`detail`:** `short` (default) or `full`. Reports open with the outcome in one plain sentence, then what needs the user, then details, folded at `short`. Gaps stay visible.
- **`commit_style`:** `match` (default) copies the last 20 subjects; `conventional` is `type(scope): summary`, version in parentheses on a release. PR titles too.
