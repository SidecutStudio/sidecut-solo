# Use the current project's settings

In a Git project, resolve the target checkout and read its instructions. Run `solo config --repo REPO` as [helper-launcher.md](helper-launcher.md) says, or `get_settings` with the checkout's absolute path, and reuse the result until the checkout or settings change. With no project, apply the user's instructions and any defaults in `~/.config/solo/preferences.toml`; standalone tasks need no setup.

- **`setup_needed`:** run `solo-setup`'s first-run flow before project work, offering it at the start of review and planning too (offering is read-only). Load the skill, or read its `SKILL.md` when the host can't. Save settings only with consent. A handoff never repeats the offer.
- **`move_needed`:** the repo has `solo-workflow.toml` and no `.solo/config.toml`, so none of its values apply. Offer `solo-setup`, which moves it with `solo config --migrate`. Until then the enforcing commands refuse.
- **No helper:** read `.solo/config.toml`, `.solo/config.local.toml` and `~/.config/solo/preferences.toml` where they exist, and report a `solo-workflow.toml` as above. Offer setup only when all are absent. The project's checks and merge policy still apply.
- **`new_settings`:** keys added since the file's template version. When this skill would use one, ask once, one question for all of them, recommending each default. Save every answer, a kept default too, with `solo config --answer 'key=<TOML value>' --write` (`--personal` for the preferences file) and commit it with the work. Hands-off: use the default and don't save.
- **`stale_settings`:** a pinned model its host no longer lists; offer its `fix` then.
- **Apply them:** mention the relevant choices and their sources once. Unset choices take Solo's neutral defaults and facts verified in this repository. Never copy policies from other checkouts or the publisher's environment.
- **`plans_dir`:** where `solo-plan` saves plans when the request names none, read from the checkout. A folder outside the repo belongs only in a local or personal file. Unset, the repo's plans folder, else `docs/plans/`.
- **Integrations** (issue trackers, task boards, external CI) come only from `[integrations]` or explicit instructions for this project or task, never from an installed tool, repository name or remote owner. Leave unset or `"off"` services out. A setting grants no permission to change a service.
- **`detail`:** `short` (default) or `full`. Reports open with the outcome in one plain sentence, then what needs the user, then details, folded at `short`, open at `full`. Gaps stay visible.
- **`commit_style`:** `match` (default) copies the last 20 subjects; `conventional` is `type(scope): summary`, version in parentheses on a release. PR titles too.
