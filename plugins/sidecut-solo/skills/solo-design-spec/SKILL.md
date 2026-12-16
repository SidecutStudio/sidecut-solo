---
name: solo-design-spec
description: "Writes a full-stack design spec covering architecture, APIs, data, screens and acceptance examples. Use for backend or frontend requirements, a system design spec, mockups or revisions before building. For visual choices use solo-decide, for naming solo-shape-domain and for sequencing solo-plan."
argument-hint: "[feature, service, screen or existing spec]"
allowed-tools:
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" config *)
  - mcp__plugin_sidecut-solo_solo__get_settings
---

# Design spec

Start project work with `get_settings` as `references/settings.md` from the loaded plugin root says.

Write one spec that another person can build and verify without the conversation. Describe what must happen and the architectural decisions that make it possible. Leave task order to solo-plan.

For a revision after builder questions or a verifier's findings, go straight to Revise a spec below.

## Steps

1. Recover the goal, the people it's for, settled decisions and exclusions from the conversation, the repository and any reference the user points at: a mockup, screenshots, an existing screen or another product. Check old notes against the code.
2. Trace the whole journey by default, from a screen, API client, event or scheduled job through the server and stored data. Respect explicit limits. Record what changes and what stays compatible. Ask only about unresolved scope, including appearance and design system, using `references/user-input.md` from the loaded plugin root.
3. When the change names new things, routes or states, send them through `solo-shape-domain` first and use its glossary words everywhere in the spec.
4. Save the spec where Save the spec below says, starting from [spec-template.md](references/spec-template.md). Read [spec-example.md](references/spec-example.md) for the level of detail before writing the first requirement.
5. Write each requirement as Write requirements below says, grouped into areas a person would recognize (Signup, Owner list), numbered so the numbers survive revisions.
6. Design the system below for the affected layers. When appearance is in scope, record each target screen as Record screens below says. Screenshots alone make a builder redraw by eye.
7. Fill Coverage with each affected screen, service, interface, store and job, each covered, excluded or open. Write acceptance examples for every requirement and architectural constraint, including the failure cases.
8. Number each unknown and each guess that would matter if wrong as an open question with a recommended answer. Never fill a gap with an invented feature.
9. Check the spec against Done when, then show the user its scope lines, open questions and coverage. Hand it to `solo-plan` to order the work, or to `solo-delegate` when another agent will build it.

## Save the spec

One spec per feature or area, kept current in place, not one per conversation.

1. The folder the user's request names.
2. `specs_dir` from Solo settings. A relative path is read from the checkout. A folder outside the repo, such as one that holds specs spanning several repos, comes only from `.solo/config.local.toml` or `~/.config/solo/preferences.toml`.
3. The repository's existing specs folder.
4. `docs/specs/<area>.md`, using the glossary's word for the area.

When appearance is in scope, keep its screens in `<area>/` beside the spec file. When the host can publish a document artifact, publish the spec as one and put its link on the second line as `Page: <link>`; the file stays the source.

## Write requirements

Each requirement answers the same five questions, so a builder never has to guess which one was skipped:

- **Starting state:** what's already true, signed in or not, which data exists.
- **Action:** what the person does, or what arrives from outside (a webhook, a timer).
- **Result:** what they see, and what the product now keeps.
- **Edge cases:** invalid input, empty and full states, permission, retry and recovery.
- **Persistence:** what survives a refresh, a restart or another device, and how fast it shows.

Mark each with where it came from: **observed** (seen in the running reference or mockup), **inferred** (reasoned from evidence, and say what), **decided** (the user chose it, and say so when it departs from the reference) or **open** (points at its open question). Write observable behaviour: labels on screen, status codes a client sees, what's stored. Leave out function names, file paths and library choices unless the user decided them.

## Design the system

1. Read the current contracts, schema, deployment boundaries and architecture decisions. Trace a success and a failure through the parts that own them. Separate existing facts from proposed changes. A screenshot cannot establish a backend design.
2. In Architecture, name each responsibility, its owner and trust boundary. Show the path of a request or event. For a consequential choice, compare a viable alternative, give the trade-off and link the decision to requirements. Mark unresolved choices open.
3. In Interfaces and Data, specify validation, permissions, success and error examples, ownership, keys, invariants and transaction boundaries. Where relevant, cover concurrent writes, duplicate delivery, ordering, timeouts, retry and partial failure.
4. In Operations, explain compatibility, migration, rollout, rollback, failure signals and recovery. Use measurable limits only when supported. Give checks at the API, job or storage boundary for outcomes a screen cannot prove. Include denial and failure cases with the state left behind.
   For interactive answers, specify allowed read-only views, validated data and an equivalent text result. Local filters need no request. Keep execution in the app. Reject a stale approval and accept a fresh one exactly once. Check that a mode change preserves history and permissions and respects locks.
5. For a service without a UI, mark visual sections inapplicable and skip captures. For a screen-only change, identify the contracts it consumes and leave their internals alone.

## Record screens

1. Capture each target screen at desktop and phone width from the running reference or mockup, in each state that matters (empty, filled, error), using Solo's bundled capture script (resolve `${CLAUDE_PLUGIN_ROOT}` from the loaded plugin root, as `references/helper-launcher.md` says):

   ```sh
   node "${CLAUDE_PLUGIN_ROOT}/scripts/capture-styles.cjs" <url> <width>x<height> <out.png> [--full-page] [--hide <selector>]...
   ```

   Use `--hide <selector>` to hide another product's logo, brand colour or marketing copy before capturing. The script uses Playwright from the project or `PLAYWRIGHT_PATH`.
2. Each run writes `<out.png>` and `<out>.styles.json` beside it with the measured values a builder must match: sizes, type, colours, corners, shadows and spacing of the main regions, read from the browser's computed styles.
3. List every screenshot in the spec with the screen it targets and its width. Say which ones still show colours the rebuild won't keep.

Skip screenshots when appearance is out of scope.

## Revise a spec

1. Turn each question or finding into a question about behaviour, an interface or an architecture decision. Update affected contracts, data flows and verification steps together.
2. Answer it, or ask the user, and record the answer under Decisions by its open question number. Move the requirement it settles to decided.
3. Add or change requirements and acceptance examples. Keep every existing number; retire a requirement by marking it removed, never by renumbering.
4. Add a Revisions line saying which requirements changed and why, in behaviour terms. Confirm the edit landed and rerun affected checks before committing. A check before a failed write covers the previous text.

An answer that lives only in a prompt to a builder never reaches whoever checks the build. It goes in the spec.

## Red flags

- Writes "screens only" or "the API stays" into scope when the user never said so.
- Hands over screenshots with no measured values, so the builder redraws by eye.
- Answers an open question only in the builder's prompt, so the checker tests something else.

## Rationalizations

| What the agent tells itself | What's true |
| --- | --- |
| "The builder can work out the edge cases." | It works them out differently from the verifier. Write the edge case and its acceptance example. |
| "I'll tell the builder the answer directly." | The checker reads the spec, not the prompt. Record it under Decisions. |
| "The screenshot shows it." | A picture gives no sizes, type or colours, so the builder guesses them. Save the measured values beside it. |

## Done when

- [ ] Scope names the affected layers and respects explicit exclusions.
- [ ] Every requirement answers the five questions and carries observed, inferred, decided or open.
- [ ] Coverage maps every affected layer to requirements and checks.
- [ ] Every requirement and architectural constraint has an acceptance example, failures included.
- [ ] Every open question has a number and a recommended answer.
- [ ] When appearance is in scope, every screenshot has its measured values and a line in the spec.
- [ ] The reply names where the spec is saved.

## References

| Read | When |
| --- | --- |
| [spec-template.md](references/spec-template.md) | Starting a spec |
| [spec-example.md](references/spec-example.md) | A complete contact sheet app, from scheduling through device revocation |
| [The last seat](references/last-seat.md) | When expiry, duplicate payments and worker recovery interact |
