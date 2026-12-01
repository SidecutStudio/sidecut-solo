# Sidecut Solo

Hand your coding agent a whole change and get back a reviewed pull request that follows your repo's rules.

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

Say "fix signup and get it merged" and it finds the cause, makes the fix, gets it reviewed and merges it once the checks pass, stopping only when a decision is yours. It works across Claude Code, Codex and Gemini/Antigravity.

The hard part isn't writing the code. It's everything an agent tends to skip after that: calling a queued check a pass, merging a commit nobody reviewed, losing uncommitted work while cleaning up, or saying "shipped" when only the merge happened. Solo moves those steps out of the agent's judgment and into a helper that checks them:

- **Merges only what was reviewed.** The helper merges a pull request at the exact commit that was reviewed, and only once every required check passed on that commit. A missing, skipped, queued or cancelled check is never a pass.
- **A second pair of eyes, sized to the risk.** A typo gets a careful pass from the agent itself. An ordinary fix goes to an independent reviewer agent that reads the exact diff cold, and the agent then checks the reviewer's claims against the code. Sign-in, payments, CI or hooks get a deep review, and a refuter agent challenges any surprising serious finding before you see it.
- **Work survives the session.** Each task keeps a record of what's been pushed and merged, so the next session resumes from what's really on disk and on GitHub instead of what an old message claimed.
- **Nothing lost in cleanup.** Branches and worktrees are deleted only once the helper proves their commits are already in the target branch.
- **Your rules, per repo.** One small settings file per project says when the agent may merge and which checks and files it must respect.

The `solo` skill routes each request to the right step, or you can name one:

| Skill | Does |
| --- | --- |
| `solo` | Coordinates project work through the appropriate Solo skills. |
| `solo-build` | Implements a requested change and checks its behavior. |
| `solo-context` | Maintains repo-owned context packs and evidence-backed coding standards and review guidance. |
| `solo-debug` | Investigates a failure or performance problem using evidence. |
| `solo-decide` | Compares workable approaches for a grounded recommendation. |
| `solo-design` | Reviews rendered screens for concrete design improvements. |
| `solo-dogfood` | Compares plugin sessions and controlled runs from recorded evidence. |
| `solo-plan` | Turns a settled change into ordered steps with checks. |
| `solo-qa` | Tests what a product does through its real interface. |
| `solo-research` | Finds outside facts with current sources. |
| `solo-retro` | Removes the cause of a recurring project mistake. |
| `solo-review` | Reviews code for defects and delivery risks. |
| `solo-setup` | Maintains Solo settings and repository instruction wiring. |
| `solo-ship` | Delivers authorized work through project checks, merge and cleanup. |
| `solo-status` | Shows unfinished work and what could be lost. |
| `solo-write` | Writes words people read so they're specific, sound like their author and carry no AI-writing tells. |

## Skills

Each skill in a line: when to reach for it, and what you see when it's working.

| Skill | Reach for it when | You can tell it's working when |
| --- | --- | --- |
| `solo` | You want an outcome that spans several steps, or a hands-off run ("fix signup and get it merged") | It names the skills it chains, stops only at a decision that is yours, and ends with what changed, what was checked and what remains |
| `solo-build` | The change is settled: a feature, a bug fix or a small edit | A bug gets a failing check before the fix, and the report gives the branch, commit, checks and what it skipped |
| `solo-context` | You want a context pack, project standards or review docs, or to refresh them from history | New pointers resolve, a matching task finds the docs and an unrelated one skips them |
| `solo-debug` | Something fails or is slow and nobody knows why yet | It leads with the cause, or with the observation that would settle it, and changes no code |
| `solo-decide` | You're choosing between approaches, or a new page or visual identity has no direction yet | It leads with one recommendation and its reason, and names the result that would change it |
| `solo-design` | You want a rendered screen critiqued for layout, clarity or accessibility | Findings come with screenshots or crops, ranked, with what was and wasn't looked at |
| `solo-dogfood` | You're comparing plugin sessions, versions, or with and without a plugin | Records pass `solo qa-check`, and the report gives sample counts, controls and costs |
| `solo-plan` | Work is agreed and needs ordered steps before anyone builds it | Every requirement has a step and every step has a check; the riskiest unknown is named |
| `solo-qa` | You need to know whether a flow really works through the product's own interface | Each promised outcome has a result and an observation, and simulated checks are labelled as such |
| `solo-research` | You need current outside facts: docs, versions, capabilities or prices | The answer comes first and each finding links its source and date |
| `solo-retro` | The same wrong command, missed check or instruction conflict keeps happening | It names the cause and the concrete change, and reruns the case to show it's gone |
| `solo-review` | You want a diff or PR reviewed, or to know whether it's safe to merge | It says ready, needs fixes or blocked, with findings worst first and the scope it covered |
| `solo-setup` | You're setting Solo up in a repo or changing its checks, merge rule or worktrees | `solo-workflow.toml` matches the repo's real checks, and each changed value is reported |
| `solo-ship` | Reviewed work is ready to merge, or merged branches and old worktrees need cleaning up | It merges only the reviewed commit after its required checks pass, and states the merge commit |
| `solo-status` | You want to know what's unfinished, who's waiting and what could be lost | A table gives each branch or worktree its owner and the evidence that it's safe to delete, or not |
| `solo-write` | Text people read needs writing or fixing: a page, README, release notes or post | The words land where they'll live, and every name, number and link matches its source |

Solo 0.47.0 renamed every skill. `solo retired-names` lists the old names a project still uses, with the new one for each.

## Settings

The first time Solo works in a Git project without settings or personal preferences, it offers one short setup. It proposes the base branch and checks it can verify and asks how you want merges, reviews, worktrees, writing and optional integrations to work. You can save your choices or continue with the defaults.

Shared choices go in `solo-workflow.toml` at the repo root. A typical file:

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

Personal review, worktree and voice defaults can go in `~/.config/solo/preferences.toml`. Shared project settings take precedence. Put personal changes for one project in `solo-workflow.local.toml`, which stays out of Git and takes precedence over both files.

For writing, set `voice_guide` to a path or keep a `VOICE.md` at the repo root. You can start a guide from your own examples, adapt Solo's general guidance or use a guide you already have. To teach the agent your codebase, ask `solo-context` to scaffold context packs and review guidance from your history. To change Solo itself, fork this repo, edit the skills under `plugins/sidecut-solo/skills/`, and add your fork as the marketplace instead.

## Privacy

Solo is mostly instructions. The parts that execute are:

- **The helper**, `server/data/helper/solo`: a small shell launcher that runs the bundled Node.js file (`solo.mjs`) with no dependencies to install. It reads Git and GitHub with your existing sign-in and does the pushes, merges and deletions the skills ask for, after its own checks.
- **An MCP server** with views of settings, work state, PR checks, merged branches and user-facing changes, plus tools that push a branch and delete merged branches with Solo's checks, on your computer even when the agent's shell is sandboxed (Cowork).
- **Hooks.** In projects with Solo settings, a merge guard sends every merge through the helper, and a turn guard keeps the session going until a PR it handed to automerge has merged, reading GitHub so a handoff made by hand is caught too. They guard against mistakes and aren't a security boundary. Another writes the skill log below.

Codex runs hooks only after you trust them.

Nothing is sent anywhere. This record stays in a file on your machine:

| Record | File | Holds | Turn off |
| --- | --- | --- | --- |
| Skill log, on by default | `~/.sidecut/skill-log.jsonl` | Time, plugin, skill and host for each Solo skill run | `SIDECUT_SKILL_LOG=0` or `DO_NOT_TRACK=1`; off in CI |

`tests/skill-log.test.ts` fails if the skill log ever stores an argument, output or path. To see which skills ran, install [Sidecut Agentskills](https://github.com/SidecutStudio/sidecut-agentskills) and ask "show my skill usage": its `agentskills-show-usage` skill reads this log for every Sidecut plugin.

## Develop

The commands and repo rules are in [AGENTS.md](https://github.com/SidecutStudio/sidecut-solo/blob/main/AGENTS.md). [CONTRIBUTING.md](https://github.com/SidecutStudio/sidecut-solo/blob/main/.github/CONTRIBUTING.md) covers pull requests, and [SECURITY.md](https://github.com/SidecutStudio/sidecut-solo/blob/main/SECURITY.md) covers reporting a vulnerability. The full product contract ships with the plugin in [`server/data/specification.md`](https://github.com/SidecutStudio/sidecut-solo/blob/main/plugins/sidecut-solo/server/data/specification.md).

## License

MIT. See [LICENSE](LICENSE).
