---
name: solo-shape-domain
description: "Shapes an app's domain model: names, states, routes and folder layout. Use when the user wants to name things, shape a new area, plan routes or restructure folders, or asks where code should go. Not for renaming one variable (use solo-build)."
argument-hint: "[area, term or restructure]"
allowed-tools:
  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" config *)
  - mcp__plugin_sidecut-solo_solo__get_settings
---

# Shape domain

Start project work with `get_settings` as `references/settings.md` from the loaded plugin root says.

`solo COMMAND` means `sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" COMMAND`. When a plugin path in this skill isn't absolute, follow `references/helper-launcher.md` from the loaded plugin root.

Settle the words, states, routes and folders before code spreads them. Follow `references/modeling.md` from the loaded plugin root; it holds the rules and the file shapes.

For a restructure, go straight to Restructure below.

## Steps

1. Read `docs/domain.md` and `docs/domain/` when they exist, then the code the request touches: its types, schema, routes and top-level folders.
2. List the terms the request uses. For each, find the glossary entry and every name the code uses for it. A second name for one concept, or one name for two, is the first thing to settle.
3. Resolve one conflict at a time. Settle the relationship before the name. Show where two simultaneous items live and what happens when one stops. Ask about the label separately. Follow `references/user-input.md` from the loaded plugin root.
4. Stress-test the model with concrete cases before you settle it: an interview moved twice, an application withdrawn after an offer, a contact shared by two applications. Each case either fits a state and a rule or shows what's missing.
5. Write the glossary entry in `docs/domain.md` the moment a term is settled, creating the file if needed. Check screens, routes, stored records and tools before claiming a rename has reached them all.
6. State the shape the change should take: the lifecycle as one union, where each rule lives, the routes and resources with their parents, and the feature folder. Hand it to `solo-plan` or `solo-build` when building is authorized.

## Restructure

For "how should this be structured", change nothing until the user picks:

1. Map today's layout: each top-level folder, what it holds, and the rules in `utils/`, route handlers and components, each with its file.
2. Propose the target: folders by context or feature, each rule's new home, the lifecycle as one union, and the route and resource map from old to new. Never keep or propose generic catch-all folders (`utils/`, `helpers/`, `common/`, `shared/`, `lib/`) in the target layout or as destinations for moved rules — move every rule into a named context or feature folder.
3. Give a safe order of moves, each small enough to review, with the check that proves nothing broke and a redirect for every moved URL.
4. Write a decision record only for the one choice that is hard to reverse, as `references/modeling.md` from the loaded plugin root says.

## Red flags

- Declares a type that copies another under a new name, or re-declares a union by hand (review, 0.48.0).
- Adds a boolean beside a lifecycle, like an `archived` flag next to the stage (review, 0.48.0).
- Copies one domain rule into several route components or a flat `lib/` folder (review, 0.48.0).
- Names server functions after a verb and the technology they use, not the resource they act on (review, 0.48.0).

## Rationalizations

| What the agent tells itself | What's true |
| --- | --- |
| "It's just a small flag." | Each flag doubles the states: an `archived` flag beside the stage allows an archived application still at Offer. |
| "`utils/` is where shared code goes." | A rule used by one context belongs to that context's model. |
| "The table already has these columns, so the API can match." | The API shape is what callers need, not how rows are stored. |

## Done when

- [ ] Every term the change uses has one glossary entry and one name in code, routes, tables, folders and copy.
- [ ] Each state is one union value, and each rule has a named home in the model.
- [ ] Routes and resources use the glossary's nouns under one parent each.
- [ ] For a restructure, the user has the target layout, each rule's new home and a safe order of moves, and nothing moved.
