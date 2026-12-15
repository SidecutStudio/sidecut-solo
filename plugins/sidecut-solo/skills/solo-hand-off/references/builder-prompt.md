# Builder prompt

Fill every angle-bracket placeholder and save the result as `prompt.md` in the hand-off folder. The builder remembers nothing from this conversation, so the prompt carries the task, the inputs and the way to report, and nothing else. Keep held-out examples, rejected ideas and guesses about the code out of it.

```markdown
Build part of <product> from its spec. You work alone from this prompt; nobody will fill in context later.

Spec: <path to the spec>, revision <n> at commit <full sha>. Read all of it before writing code. It is the only source of what to build: when it and anything else disagree, the spec wins.
Hand off: <the areas and requirement IDs you own, such as Area 2, R-2.1 to R-2.3>. Other requirements are context, not work.
Work in: <worktree path>, on branch <branch>. Change only the files this work needs.
Stack: <the project's stack and anything the user decided, or "follow the repository's existing stack">.
Design system: <name and folder, or none>. Screens and their measured values are in <folder>.
Outside services: give the product a development mode with fakes for every outside service and agent it calls, so each acceptance example runs offline.
Decided limits: <each limit the user chose, or none>.

Build one requirement area at a time, in the spec's order. For each:
1. Build the thinnest complete path a person can use: stored data, server, API and screen.
2. Write tests from its acceptance examples, checking what a person or client observes, not just that an element exists.
3. Add only the edge cases the spec lists. Note anything beyond them as a follow-up.
4. Run the focused tests, then the project's full check once the area is done.

Report in <hand-off folder>, or in your reply with the same sections if you can't write there:
- PROGRESS.md: each finished area with its requirement IDs, the checks you ran and their results, and a "Decisions I made" list for every choice the spec didn't settle (a size, a label, an order). Update it before you stop.
- QUESTIONS.md: numbered questions about behaviour the spec doesn't answer. Ask about what a person sees, not about code. Keep building other requirements while you wait; when told a new spec revision answers a question, read the spec again.

<The paragraph `solo brief` prints, when you will push or open a pull request.>

When you stop, return: the areas finished, how to start the product, the checks you ran and their results, and the requirements still unbuilt or unclear.
```

## Filling it in

- **Hand off:** name requirement IDs, not features in prose, so the report maps back to the spec.
- **Stack and limits:** only what the repository or the user already decided. "Choose your own approach" is a valid answer for a new area.
- **Fakes:** say which outside services exist so the builder fakes all of them, not just the first it meets.
- **Delivery:** paste the `solo brief` paragraph whole, never a summary. Leave it out for a builder that only commits locally and lets you deliver.
