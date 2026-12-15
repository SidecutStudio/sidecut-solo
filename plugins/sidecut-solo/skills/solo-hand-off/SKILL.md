---
name: solo-hand-off
description: "Hands a spec to another agent to build, with a prompt it can act on cold and a fixed way to report back. Use when the user wants another agent, session or subagent to build from a spec, asks to hand off or delegate a feature, or the builder sent questions or finished a slice. Not for writing the spec (use solo-design-spec) or a hands-off run to merge (use solo)."
argument-hint: "[spec and the areas to hand off]"
allowed-tools:
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" config *)
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" brief *)
  - Bash(git rev-parse *)
  - mcp__plugin_sidecut-solo_solo__get_settings
---

# Hand off

Start project work with `get_settings` as `references/settings.md` from the loaded plugin root says.

`solo COMMAND` means `sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" COMMAND`. When a plugin path in this skill isn't absolute, follow `references/helper-launcher.md` from the loaded plugin root.

Give another agent everything it needs to build part of a spec without this conversation, keep the spec the one place answers live, and check the result against examples the builder never saw. You stay the coordinator: you review, answer and check; the builder builds.

When the builder has sent questions or finished a slice, go straight to Run the loop below.

## Steps

1. Find the spec and the areas to hand off. Without a committed spec, run `solo-design-spec` first. Answer every open question that blocks the first area before the builder starts.
2. Pick the receiver: the host's subagent, a new session, or a task runner the user names. Give each builder its own branch and worktree, and never two builders on the same files. Follow the skill `solo`'s orchestration guidance for splitting work.
3. Make the hand-off folder: `<git rev-parse --git-common-dir>/solo-workflow/hand-offs/<area>/`. Every worktree of the repository can read it, and nothing in it lands in a pull request.
4. Write `held-out.md` there: two or three acceptance examples per area in the spec's table shape, written now and kept out of the spec and the builder's prompt. They catch a build that passes only the examples it saw.
5. Write `prompt.md` there from [builder-prompt.md](references/builder-prompt.md), filling every placeholder. Paste the paragraph `solo brief` prints when the builder will push or open a pull request. Read [hand-off-example.md](references/hand-off-example.md) for a filled prompt.
6. Start the builder with the whole of `prompt.md` as its first message. Then read back what it received and its first reply: confirm it named the spec commit and the first requirement it's building.
7. Run the loop below until every handed-off requirement is built and checked, or a blocker needs the user.

## Run the loop

The builder keeps two files in the hand-off folder, or returns the same sections in its reply when it can't reach the folder:

- `PROGRESS.md`: each finished slice with its requirements, the checks it ran, and a **Decisions I made** list for anything the spec didn't settle.
- `QUESTIONS.md`: numbered questions about behaviour it couldn't answer from the spec. It keeps building other requirements while it waits.

Each round:

1. Turn each question into a spec revision through `solo-design-spec`'s Revise a spec section. Tell the builder only the new revision's commit and which question it answers; the answer itself lives in the spec.
2. Move each item under **Decisions I made** into the spec: keep it as a decision, or reverse it as a revision. A choice that stays in a progress file is invisible to whoever checks the build.
3. When a slice is done, check it as Check the build below says before the builder moves far past it.
4. Send a failure against an unchanged requirement straight to the builder with its requirement or acceptance example ID, never the held-out example itself. Send a finding that changes a requirement through a spec revision first.

## Check the build

1. Run `solo-test-product` on the builder's branch with the spec's acceptance examples for the slice and the matching held-out examples. Record each by its ID as passed, failed, blocked or not run.
2. Read the builder's tests beside the examples they claim to cover. Report any test that checks less than its example, such as an element existing instead of the text a person sees.
3. Rerun a failure once from a fresh start before sending it back, to rule out your own setup.
4. When appearance is in scope, run `solo-review-screens` against the spec's screens and their measured values.

When every handed-off requirement passes, deliver the builder's branch through `solo-review-code` and `solo-ship` as usual.

## Rules

- Keep conversation history, rejected ideas and your own guesses about the code out of the prompt. The builder gets the spec, its scope for this hand-off and the constraints the user decided.
- Never add a limit the user didn't decide, such as "no new endpoints".
- Never do the builder's work in the coordinator. Fix a broken hand-off by revising the spec or the prompt and telling the builder.
- A builder that goes quiet hasn't finished. Read its files, then resume it from them.

## Red flags

Learned in Reference Rebuild, whose hand-off this one follows.

- Tells the builder to "work as long as you can", and it polishes one helper while nothing becomes usable (Reference Rebuild).
- Checks the build only against the examples the builder saw (Reference Rebuild).
- Answers a builder question in a message and never in the spec (Reference Rebuild).

## Rationalizations

| What the agent tells itself | What's true |
| --- | --- |
| "The builder will mention any choices it made." | In a real run it wrote one in its progress file and nowhere else. Sweep **Decisions I made** every round. |
| "Its architecture notes describe the build." | Its own plan drifted from what it built within a few slices. Check the branch, not the notes. |
| "I'll fix this one thing myself, it's faster." | Then nobody reviewed it against the spec, and the builder's next slice overwrites it. Send it back. |

## Done when

- [ ] The prompt names the spec's commit, the requirements handed off and the report files.
- [ ] Held-out examples exist for each handed-off area and never reached the builder.
- [ ] Every builder question is answered in the spec, and every **Decisions I made** item is kept or reversed there.
- [ ] Every handed-off acceptance example and held-out example has a result by ID.
- [ ] The reply lists what passed, what failed and what is still open.

## References

| Read | When |
| --- | --- |
| [builder-prompt.md](references/builder-prompt.md) | Writing the builder's prompt |
| [hand-off-example.md](references/hand-off-example.md) | Before the first hand-off, to see a filled prompt, report files and held-out examples |
