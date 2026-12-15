# Design spec

## What it does

Traces a feature from a screen, API call or event through the services and data it touches. The spec explains who owns each part, which requests are allowed, how changes survive failures and how to verify the result. A backend-only spec needs no screenshots.

See [the full contact sheet app spec](../../plugins/sidecut-solo/skills/solo-design-spec/references/spec-example.md) and [a concert checkout failure](../../plugins/sidecut-solo/skills/solo-design-spec/references/last-seat.md).

## When to reach for it

- "design a webhook that handles duplicate deliveries and a database outage"
- "write a design spec for the waitlist before we build it"
- "turn these mockups into a design spec with acceptance examples"
- "the builder asked three questions, revise the spec"

Not for picking between looks (`solo-decide`), naming things and routes (`solo-shape-domain`) or ordering the work (`solo-plan`).

## It's working if

- Scope follows the whole journey, respects explicit limits and identifies any unresolved decisions.
- Coverage links screens, services, interfaces, stored data and jobs to acceptance examples for success and failure.
- Gaps are numbered open questions with a recommended answer, not invented features, and numbers never change across revisions.
