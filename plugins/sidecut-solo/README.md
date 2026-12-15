# Sidecut Solo

A plugin for taking a coding task from your first prompt to a reviewed pull request.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/SidecutStudio/sidecut-solo/main/plugins/sidecut-solo/assets/readme/cover-dark.png">
  <img alt="Sidecut Solo: plan, build, review and ship. Exact commit, required checks, safe handoff." src="https://raw.githubusercontent.com/SidecutStudio/sidecut-solo/main/plugins/sidecut-solo/assets/readme/cover-light.png">
</picture>

[Install](#install) · [Try it](#try-it) · [Skills](#skills) · [Settings](#settings) · [Releases](https://github.com/SidecutStudio/sidecut-solo/releases)

You ask your agent to fix something. It writes the code. Then a check fails, or you discover the agent never reviewed its own change. Solo gives it a way to finish the job without you shepherding every step.

It runs in your existing Claude Code, Codex, or Antigravity session. A local helper reads Git and GitHub using your existing sign-in. Your project's rules decide what it can deliver; permissions and host approvals still apply.

## Install

You'll need Git, Node.js 24.2 or newer, and the GitHub CLI (`gh`) signed in for GitHub delivery. Install at user level so every project uses the same plugin.

<details open>
<summary><b>Claude Code</b></summary>

```text
/plugin marketplace add SidecutStudio/sidecut-solo
/plugin install sidecut-solo@sidecut-solo
```

</details>

<details>
<summary><b>Codex</b></summary>

```bash
codex plugin marketplace add SidecutStudio/sidecut-solo
codex plugin add sidecut-solo@sidecut-solo
```

</details>

<details>
<summary><b>Antigravity</b></summary>

```bash
git clone https://github.com/SidecutStudio/sidecut-solo
agy plugin install ./sidecut-solo/plugins/sidecut-solo
```

</details>

## Try it

Open an existing Git project and ask your agent:

```text
Set up Solo for this repo.
```

Solo looks at the project, proposes its base branch and required checks, and asks how you want delivery to work. Save those choices once. Then try a real task:

```text
Fix the signup error, test it, review the change and get it merged.
```

When the project permits merging, Solo can carry the approved job through to the merge. Otherwise, it brings you the review and check results and asks for approval.

### What happens next

| Step | What you get |
| --- | --- |
| Plan | A scoped change with a way to tell when it works. |
| Build | The fix, relevant tests, and a branch that keeps other work intact. |
| Review | Findings tied to the diff; review depth sized to the risk. |
| Ship | A merge decision based on the reviewed commit and its required checks. |

Review depth follows the risk of the change. A light review can be a separate self-review; higher-risk work calls for an independent reviewer when available. Findings are checked against the code, and any fallback is identified as such.

The helper checks the exact pull request head again before merging. A queued, missing, skipped, or failed check isn't a pass. If the branch moves, its earlier review no longer covers it. Solo keeps task records in Git's common directory so a resumed session can reconcile what happened rather than guessing.

Try other jobs without committing to a merge:

```text
Find out why checkout is slow. Don't change anything yet.
Review this PR and test whether saved settings survive a refresh.
What's unfinished here? Is anything at risk of being lost?
```

## Skills

Ask in ordinary language, or invoke a skill by name. `solo` routes the job to the relevant skill.

| When you need to… | Reach for |
| --- | --- |
| Decide what to do | [solo-decide](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-decide.md), [solo-research](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-research.md), [solo-plan](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-plan.md), [solo-shape-domain](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-shape-domain.md), [solo-design-spec](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-design-spec.md) |
| Make a change | [solo-debug](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-debug.md), [solo-build](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-build.md), [solo-write](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-write.md), [solo-hand-off](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-hand-off.md) |
| Prove it works | [solo-test-product](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-test-product.md), [solo-test-plugin](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-test-plugin.md), [solo-review-code](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-review-code.md), [solo-review-screens](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-review-screens.md) |
| Finish or recover work | [solo-ship](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-ship.md), [solo-list-work](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-list-work.md) |
| Make the next job easier | [solo-setup](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-setup.md), [solo-update-context](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-update-context.md), [solo-prevent-mistake](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo-prevent-mistake.md) |

[Read how the router works](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/skills/solo.md).

## Settings

Your repo keeps the delivery policy in `.solo/config.toml`. Start with a configuration that matches checks your CI really reports:

```toml
base_branch = "main"
merge = "ask"
required_checks = ["test", "lint"]
worktrees = "when-overlapping"
review = "auto"
protected_paths = ["dist/"]

[checks]
test = "npm test"
lint = "npm run lint"
```

| Setting | What it controls |
| --- | --- |
| `merge` | `ask` waits for approval. `when-green` permits a merge through the gates. `never` prevents merging. |
| `required_checks` | Exact names of the GitHub checks that must pass. |
| `worktrees` | When to isolate work in a linked checkout. |
| `review` | How much scrutiny a change needs; the default is automatic. |
| `protected_paths` | Generated or vendored files to preserve and regenerate from source. |

Use `solo-update-context` to record rules your agent should read for particular files. Set `voice_guide` or keep a `VOICE.md` for writing preferences.

[Full settings, helper commands, and privacy details](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/usage.md).

## Where Solo runs

Solo is an installed plugin, not a hosted coding agent. The helper performs the Git and GitHub operations the workflow authorizes; the hooks are mistake guards, not a security boundary. Review may use other agents on your host and their plan or API limits. The optional local skill log records skill names and timing, not prompts or output. Turn it off with `SIDECUT_SKILL_LOG=0` or `DO_NOT_TRACK=1`.

### Windows

Solo supports native Windows in Claude Code (desktop app or CLI) and Codex, without WSL. Its full check runs there too: the Windows workflow, started by hand, runs it on GitHub-hosted Windows. The hooks and MCP server run on Node.js as on macOS and Linux, and skills start the helper with `sh`, which comes with Git for Windows. Claude Code runs its shell commands through Git Bash, so installing Git for Windows is enough. Codex runs them in PowerShell, so also add Git's `bin` folder (usually `C:\Program Files\Git\bin`) to your `PATH`.

## Develop

See [repository guidance](https://github.com/SidecutStudio/sidecut-solo/blob/main/AGENTS.md), the [product specification](https://github.com/SidecutStudio/sidecut-solo/blob/main/docs/specification.md), and [contributing](https://github.com/SidecutStudio/sidecut-solo/blob/main/.github/CONTRIBUTING.md). Run `npm ci` followed by `npm run check` in a clone to verify the source and package.

## License

MIT. See [LICENSE](LICENSE).

Built by [Sidecut Studio](https://sidecut.dev). If you're building plugins of your own, see [Sidecut Agentskills](https://github.com/SidecutStudio/sidecut-agentskills).
