# Design spec

## What it does

Writes down what a feature or screen must do and look like, precisely enough that an agent who never saw the conversation can build it and someone else can check it. Each requirement says the starting state, what the person does, what they see, the edge cases and what's kept, and whether it was seen, inferred, decided or still open.

## When to reach for it

- "write a design spec for the waitlist before we build it"
- "turn these mockups into a design spec with acceptance examples"
- "the builder asked three questions, revise the spec"

Not for picking between looks (`solo-decide`), naming things and routes (`solo-shape-domain`) or ordering the work (`solo-plan`).

## It's working if

- Scope says, in the user's own answer, whether the server and data are in and whether appearance is in.
- Every screen and route the change touches is in Coverage, and every noticeable requirement has an acceptance example, failures included.
- Gaps are numbered open questions with a recommended answer, not invented features, and numbers never change across revisions.
