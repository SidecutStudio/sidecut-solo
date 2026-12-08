# Sidecut Solo

Hand your coding agent a whole change and get back a reviewed pull request that follows your repo's rules.

Say "fix signup and get it merged" and Solo walks your agent through the whole job. It finds the cause, makes the fix, and gets a second pair of eyes on the diff, then merges once every required check passes on that exact commit. It works in Claude Code, Codex, and Antigravity, stopping only when a decision or permission is yours.

The hard part isn't writing the code. It's everything an agent tends to skip after that: calling a queued check a pass, merging an unreviewed commit, or losing uncommitted work during cleanup. Solo moves those gates out of the agent's judgment and into a small local helper that verifies them against Git and GitHub.

## Install

You need Git, Node.js 24 or newer, and, to deliver through GitHub, the GitHub CLI (`gh`) signed in.

In Claude Code, add this repo's marketplace, then install the plugin:

```text
/plugin marketplace add SidecutStudio/sidecut-solo
/plugin install sidecut-solo@sidecut-solo
```

In Codex, run:

```bash
codex plugin marketplace add SidecutStudio/sidecut-solo
codex plugin add sidecut-solo@sidecut-solo
```

In Antigravity, from a clone of this repo:

```bash
agy plugin install ./plugins/sidecut-solo
```

Install it at user level rather than in a repository's own settings, so every worktree uses the same current copy.

## Use

Open a project and ask in plain words:

- "Set up Solo for this repo."
- "Fix signup and get it merged."
- "Why is checkout slow? Find the cause before changing anything."
- "Review this change and test whether saved settings survive a refresh."
- "What's unfinished here, and is anything at risk of being lost?"

## What it does

- **Merges only what was reviewed.** The helper merges a pull request at the exact commit that was reviewed, and only once every required check passed on that commit. A missing, skipped, queued or cancelled check is never a pass.
- **A second pair of eyes, sized to the risk.** A typo gets a careful pass from the agent itself. An ordinary fix goes to an independent reviewer agent that reads the exact diff cold, and the agent then checks the reviewer's claims against the code. Sign-in, payments, CI or hooks get a deep review, and a refuter agent challenges any surprising serious finding before you see it.
- **Work survives the session.** Each task keeps a record of what's been pushed and merged, so the next session resumes from what's really on disk and on GitHub instead of what an old message claimed.
- **Nothing lost in cleanup.** Branches and worktrees are deleted only once the helper proves their commits are already in the target branch.
- **Your rules, per repo.** One small settings file per project says when the agent may merge and which checks and files it must respect.

The `solo` skill routes each request to the right step, or you can name one:

| Skill | Does |
| --- | --- |
| [`solo`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo.md) | Coordinates project work through the appropriate Solo skills. |
| [`solo-build`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-build.md) | Implements a requested change and checks its behavior. |
| [`solo-debug`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-debug.md) | Investigates a failure or performance problem using evidence. |
| [`solo-decide`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-decide.md) | Compares workable approaches for a grounded recommendation. |
| [`solo-list-work`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-list-work.md) | Shows unfinished work and what could be lost. |
| [`solo-plan`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-plan.md) | Turns a settled change into ordered steps with checks. |
| [`solo-prevent-mistake`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-prevent-mistake.md) | Removes the cause of a recurring project mistake. |
| [`solo-research`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-research.md) | Finds outside facts with current sources. |
| [`solo-review-code`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-review-code.md) | Reviews code for defects and delivery risks. |
| [`solo-review-screens`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-review-screens.md) | Reviews rendered screens for concrete design improvements. |
| [`solo-setup`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-setup.md) | Maintains Solo settings and repository instruction wiring. |
| [`solo-shape-domain`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-shape-domain.md) | Shapes an app's domain model: names, states, routes and folder layout. |
| [`solo-ship`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-ship.md) | Delivers authorized work through project checks, merge and cleanup. |
| [`solo-test-plugin`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-test-plugin.md) | Tries a plugin or skill in real host sessions and compares recorded runs. |
| [`solo-test-product`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-test-product.md) | Tests what a product does through its real interface. |
| [`solo-update-context`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-update-context.md) | Maintains repo-owned context packs, coding standards and review guidance. |
| [`solo-write`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-write.md) | Writes words people read so they're specific, sound like their author and carry no AI-writing tells. |

## Skills

Each skill's page says when to reach for it and how to tell it's working: follow its name in the table above.

Solo 0.47.0 renamed every skill. `solo retired-names` lists the old names a project still uses, with the new one for each.

## Settings

The first time Solo works in a Git project without settings or personal preferences, it offers one short setup. It proposes the base branch and checks it can verify and asks how you want merges, reviews, worktrees, writing and optional integrations to work. You can save your choices or continue with the defaults.

Shared choices go in `.solo/config.toml`. Setup writes it from a template that lists every key, commented out with its default, and uncomments your answers. A typical file, with the template's comments left out:

```toml
base_branch = "main"
merge = "ask"                    # ask | when-green | never
required_checks = ["test", "lint"]
worktrees = "when-overlapping"   # always | when-overlapping | never
review = "auto"                  # auto | deep | light
protected_paths = ["dist/"]

[checks]
test = "npm test"
lint = "npm run lint"
```

`merge = "ask"` is the default. The agent prepares everything and waits for your yes. `when-green` lets it merge once the required checks pass on the reviewed commit and the other delivery gates are met. Optional integrations are left unset until you select them for the project.

Personal review, worktree and voice defaults can go in `~/.config/solo/preferences.toml`. Shared project settings take precedence. Put personal changes for one project in `.solo/config.local.toml`, which stays out of Git and takes precedence over both files.

Before 0.49.0 the settings lived in `solo-workflow.toml` and `solo-workflow.local.toml` at the repo root. Since 0.50.0 Solo no longer reads them: `solo config` says it found the old file and that settings now live in `.solo/config.toml`, and lists it under `problems`. `solo config --migrate` (run by `solo-setup`) moves them into `.solo/`, keeping every value and comment, and `solo config --refresh` rebuilds a file on a newer template.

For writing, set `voice_guide` to a path or keep a `VOICE.md` at the repo root. You can start a guide from your own examples, adapt Solo's general guidance or use a guide you already have. To teach the agent your codebase, ask `solo-update-context` to scaffold context packs and review guidance from your history. To change Solo itself, fork this repo, edit the skills under `plugins/sidecut-solo/skills/`, and add your fork as the marketplace instead.

## Privacy

Solo is mostly instructions. The parts that execute are:

- **The helper**, `plugins/sidecut-solo/scripts/solo`: a small shell launcher that runs the bundled Node.js file (`solo.mjs`) with no dependencies to install. It reads Git and GitHub with your existing sign-in and does the pushes, merges and deletions the skills ask for, after its own checks.
- **An MCP server** with views of settings, work state, PR checks, merged branches and user-facing changes, plus tools that push a branch and delete merged branches with Solo's checks, on your computer even when the agent's shell is sandboxed (Cowork). Started with `--serve`, the same file answers read-only JSON for Sidecut Desk, the studio's local dashboard, on `http://127.0.0.1:8780` instead: `GET /api/work?repo=<checkout>` lists unfinished tasks, work that could be lost, saved reviews and whether each branch moved since, and branches proven to be in `main`, read from local Git and Solo's own records with no fetch and no GitHub call. It reads only checkouts inside `SIDECUT_DEVELOPER_DIR` (default: `Developer` in the home folder) and refuses another host, a browser origin and any method but GET.
- **Hooks.** In projects with Solo settings, a merge guard sends every merge through the helper, and a turn guard keeps the session going until a PR it handed to automerge has merged, reading GitHub so a handoff made by hand is caught too. They guard against mistakes and aren't a security boundary. At session start, a line says when there are new settings to answer, a pinned reviewer model its host dropped, or an unfinished task here. Before the conversation is summarized, Solo saves the task, branch, PR, last reviewed commit, skills and helper path in the checkout's Git folder, and hands them back afterwards with a reminder to reload the skills. Another hook writes the skill log below.

- **Packs.** When the settings declare a git source under `[[packs]]`, `solo packs` clones it into `.git/solo-packs/` (or `~/.cache/solo/packs/` outside a repo) and checks out the pinned tag or commit; for a tag it runs `git ls-remote` once a run to report a tag that moved. It reads the rules as text and runs nothing from them, with your global and system Git config switched off, so credential helpers don't apply: a private source needs SSH. `--offline` reads the cache only.

Codex runs hooks only after you trust them.

Nothing is sent anywhere. This record stays in a file on your machine:

| Record | File | Holds | Turn off |
| --- | --- | --- | --- |
| Skill log, on by default | `~/.sidecut/skill-log.jsonl` | Time, plugin, skill and host for each Solo skill run | `SIDECUT_SKILL_LOG=0` or `DO_NOT_TRACK=1`; off in CI |

`tests/skill-log.test.ts` fails if the skill log ever stores an argument, output or path. To see which skills ran, install [Sidecut Agentskills](https://github.com/SidecutStudio/sidecut-agentskills) and ask "show my skill usage": its `agentskills-show-usage` skill reads this log for every Sidecut plugin.

## Develop

The commands and repo rules are in [AGENTS.md](https://github.com/SidecutStudio/sidecut-solo/blob/main/AGENTS.md). [CONTRIBUTING.md](https://github.com/SidecutStudio/sidecut-solo/blob/main/.github/CONTRIBUTING.md) covers pull requests, and [SECURITY.md](https://github.com/SidecutStudio/sidecut-solo/blob/main/SECURITY.md) covers reporting a vulnerability. The full product contract is [`docs/specification.md`](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/specification.md).

## License

MIT. See [LICENSE](LICENSE).
