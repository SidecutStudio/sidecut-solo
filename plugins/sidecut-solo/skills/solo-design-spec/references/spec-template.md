# Spec template

Copy this into the spec file and replace every angle-bracket placeholder. Keep the headings in this order so builders and checkers find the same part in the same place. Leave a section with one line saying why it's empty rather than deleting it.

```markdown
# <Area> spec

Revision: <n>, <one line on what this revision changed>

## Scope

<One paragraph: what the change is for and who uses it.>

Server, API and data: <in scope, or not in scope (the user's decision: ...)>

Appearance: <in scope (design system: <name or folder>), or not in scope>

Reference: <what the spec was written from: a mockup, screenshots, the current screen, another product described neutrally, or nothing>

Platforms and widths: <browsers or devices, desktop and phone widths>

Journeys:
1. <A journey a person takes from start to finish>

Fidelity: <how closely behaviour and appearance must match the reference, and how it's measured>

## Behaviour

### Area 1: <name a person would recognize>

#### R-1.1: <what the person gets>

- Starting state: <what's already true>
- Action: <what the person does, or what arrives from outside>
- Result: <what they see, and what the product now keeps>
- Edge cases: <invalid input, empty and full, permission, retry, recovery>
- Persistence: <what survives a refresh, a restart or another device, and timing>
- Status: <observed | inferred (from ...) | decided (the user chose ...) | open (O-n)>

## Presentation

<Layout of each screen, its regions and how they relate; type, colour roles and spacing; how it changes at phone width; hover, focus, loading, empty and error states; motion; accessibility. With appearance in scope, point at the screenshots below for the measured values.>

## Architecture

<Current and proposed boundaries, owners, trust checks and the path of a request or event. Link each choice and trade-off to D-n and R-n.>

## Data

<Source of truth, records, keys, relationships, invariants, atomic writes, concurrency, retention and access.>

## Operations

<Compatibility, migration and rollback, retry limits, failure signals and recovery checks. Identify any open targets.>

## Interfaces

<Each API request and response, event or file format a client or another system relies on, with a neutral example. Status codes and error shapes a client sees. Leave out internal calls.>

## Test fixtures

<Every fake service, sample file or seeded record the acceptance examples need, described precisely enough to rewrite: inputs, outputs in order, exit status or response, and each condition that changes them. Where the sample data lives.>

## Coverage

| Screen, service, interface, store or job | Status | Notes |
| --- | --- | --- |
| <component or path> | <covered, excluded or open> | <R-n and A-n, or reason for exclusion> |

## Acceptance examples

| ID | Requirement | Starting state | Action | Expected result |
| --- | --- | --- | --- | --- |
| A-1 | R-1.1 | <state> | <action> | <what a person or client observes> |

## Screens

| File | Screen and state | Width | Notes |
| --- | --- | --- | --- |
| <area>/<screen>-<width>.png | <screen, state> | <width> | <measured values file; any colours the build won't keep> |

## Open questions

- O-1: <question>. Recommended: <answer and why>. Blocks: <R-n>.

## Decisions

- D-1 (answers O-<n>): <the answer, who decided, the requirement it settles>.

## Differences by design

- <Where the build deliberately departs from the reference, and the user's reason.>

## Revisions

- <n>: <requirements added, changed or removed, in behaviour terms>.
```

Numbers never change once written. A removed requirement stays with "Status: removed in revision <n>", so older questions, plans and test results still point at the right thing.
