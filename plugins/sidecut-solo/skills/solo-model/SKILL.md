---
name: solo-model
description: "Shapes an app's domain model: names, states, routes and folder layout. Use when the user wants to name things, shape a new area, plan routes or restructure folders, or asks where code should go. Not for renaming one variable (use solo-build)."
argument-hint: "[area, term or restructure]"
allowed-tools:
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/server/data/helper/solo" config *)
  - mcp__plugin_sidecut-solo_solo__get_settings
---

# Model

Start project work with `solo config` as `server/data/settings.md` from the loaded plugin root says.

Settle the words, states, routes and folders before code spreads them. Follow `server/data/modeling.md` from the loaded plugin root; it holds the rules and the file shapes.

For a restructure, go straight to Restructure below.

## Steps

1. Read `docs/domain.md` and `docs/domain/` when they exist, then the code the request touches: its types, schema, routes and top-level folders.
2. List the terms the request uses. For each, find the glossary entry and every name the code uses for it. A second name for one concept, or one name for two, is the first thing to settle.
3. Ask about one overloaded or unclear term at a time, offering the meanings you found. Follow `server/data/user-input.md` from the loaded plugin root.
4. Stress-test the model with concrete cases before you settle it: an interview moved twice, an application withdrawn after an offer, a contact shared by two applications. Each case either fits a state and a rule or shows what's missing.
5. Write the glossary entry in `docs/domain.md` the moment a term is settled, creating the file if needed. Check what the user says against the code, and say where they disagree.
6. State the shape the change should take: the lifecycle as one union, where each rule lives, the routes and resources with their parents, and the feature folder. Hand it to `solo-plan` or `solo-build` when building is authorized.

## Restructure

For "how should this be structured", change nothing until the user picks:

1. Map today's layout: each top-level folder, what it holds, and the rules in `utils/`, route handlers and components, each with its file.
2. Propose the target: folders by context or feature, each rule's new home, the lifecycle as one union, and the route and resource map from old to new.
3. Give a safe order of moves, each small enough to review, with the check that proves nothing broke and a redirect for every moved URL.
4. Write a decision record only for the one choice that is hard to reverse, as `server/data/modeling.md` says.

## Red flags

- Adds a new name for a concept the glossary already has (seen in an app, 0.48.0).
- Adds a boolean to describe a state instead of extending the lifecycle (seen in an app, 0.48.0).
- Names a route after a function, like `/api/getBoardData` (seen in an app, 0.48.0).
- Puts a domain rule in `utils/` or a component (seen in an app, 0.48.0).

## Rationalizations

| What the agent tells itself | What's true |
| --- | --- |
| "It's just a small flag." | Each flag doubles the states; two flags already allow an offer that was rejected. |
| "`utils/` is where shared code goes." | A rule used by one context belongs to that context's model. |
| "The table already has these columns, so the API can match." | The API shape is what callers need, not how rows are stored. |

## Done when

- [ ] Every term the change uses has one glossary entry and one name in code, routes, tables, folders and copy.
- [ ] Each state is one union value, and each rule has a named home in the model.
- [ ] Routes and resources use the glossary's nouns under one parent each.
- [ ] For a restructure, the user has the target layout, each rule's new home and a safe order of moves, and nothing moved.
