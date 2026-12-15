# Spec example

A finished spec for a made-up product: a waitlist for a launch page, with a signup form and an owner's list. It shows the level of detail a builder needs to work without asking: every requirement answers the five questions, every result is something a person or client can observe, and every gap is a numbered question rather than a guess.

```markdown
# Waitlist spec

Revision: 2, owner export added after O-2 was answered

## Scope

Visitors join a waitlist from the launch page; the owner sees who joined and exports the list.

Server, API and data: in scope

Appearance: in scope (design system: the app's own tokens in src/styles/tokens.css)

Reference: two mockup screenshots from the owner, and the live signup form on the current launch page

Platforms and widths: current Chrome, Safari and Firefox; 1440x900 and 390x844

Journeys:
1. A visitor joins the waitlist and sees their place in line.
2. The owner signs in, sees everyone who joined, and exports the list.

Fidelity: behaviour matches every acceptance example; screens match the mockups' layout and measured values within the agreed tolerance after the first comparison.

## Behaviour

### Area 1: Signup

#### R-1.1: Join with an email

- Starting state: a visitor on the launch page, signed out. The waitlist has any number of entries.
- Action: types an email in "Your email" and presses "Join the waitlist".
- Result: the form is replaced by "You're #<n> in line", where n is their position. The product keeps the email, lowercased and trimmed, with the time it joined.
- Edge cases: an empty or malformed email shows "Enter a valid email" under the field and keeps what was typed. The button is disabled while the request is in flight, so a double press stores one entry. If the server can't be reached, "Couldn't join. Try again." appears and the typed email stays.
- Persistence: the entry survives a server restart. Reloading the page after joining shows the form again (the visitor isn't remembered on this device).
- Status: observed (form and messages from the live page); position message decided (the user chose to show it).

#### R-1.2: Join twice with the same email

- Starting state: the email is already on the waitlist.
- Action: the visitor submits it again, in any letter case.
- Result: "You're already on the list, #<n>" with their original position. Nothing new is stored.
- Edge cases: two submissions of the same new email at the same moment store one entry; both visitors see the same position.
- Persistence: as R-1.1.
- Status: inferred (the live page stores duplicates; the owner said duplicates "shouldn't count", so one entry per email).

### Area 2: Owner list

#### R-2.1: See who joined

- Starting state: the owner is signed in. Signed-out visitors and signed-in non-owners can't open it.
- Action: opens /waitlist.
- Result: a table of entries, newest first, with email, position and joined time in the owner's time zone ("3 Dec, 14:05"). A count above it: "128 people waiting".
- Edge cases: an empty list shows "No one has joined yet" and no table. A signed-out visitor is sent to sign-in and returned to /waitlist after. A non-owner sees the app's not-found page, not an error.
- Persistence: new entries appear on reload; no live update.
- Status: observed (mockup 1); live update decided (the user said reload is enough).

#### R-2.2: Export the list

- Starting state: as R-2.1, with at least one entry.
- Action: presses "Export CSV".
- Result: the browser downloads waitlist-<yyyy-mm-dd>.csv with a header row "email,position,joined_at" and one row per entry in position order, joined_at in UTC ISO 8601.
- Edge cases: with no entries the button is disabled. An email containing a comma is quoted.
- Persistence: nothing stored.
- Status: decided (D-2).

## Presentation

Signup: the form sits under the launch headline, field and button on one line at desktop width, stacked at phone width with the button full width. The success message replaces the form in place without moving the headline. Focus moves to the message after joining.

Owner list: page title, count, then the table; the export button sits right of the title at desktop width and below the count at phone width. At phone width the table becomes one card per entry with email first.

States: field focus ring from the tokens, disabled button at 50% opacity, error text in the danger colour role under the field. Measured values for each screen are in the files listed under Screens.

## Architecture

D-4 (R-1.1, R-1.2, R-2.2). The public form sends the address to the waitlist service. The service validates it, commits the entry and returns its position. Only the service reads the store. It checks the owner session before reading rows for export.

## Data

The service owns the entries. A unique trimmed, lowercase address maps to one immutable position and a UTC join time. Allocate the next position and insert in one transaction. A concurrent duplicate reads the winning position. An aborted transaction consumes no position.

## Operations

Before enforcing uniqueness, check existing rows for collisions. Block rollout on a collision and keep the old version serving until the owner resolves it. Preserve the old read format for rollback. Count write failures without logging addresses. If the response is lost, retry with the same address to recover the committed position.

## Interfaces

POST /api/waitlist with {"email": "ana@example.com"}
- 201 {"position": 129} for a new email
- 200 {"position": 12, "existing": true} for an email already on the list
- 422 {"error": "invalid_email"} for a malformed email
- 503 {"error": "unavailable"} if the write fails

GET /api/waitlist.csv returns text/csv for the owner, 404 for anyone else.

## Test fixtures

A seeded waitlist of three entries: ana@example.com (#1), ben@example.com (#2), chen@example.com (#3), joined one minute apart starting 2026-01-05T09:00:00Z. One owner account and one non-owner account; their sign-in uses the app's existing test sign-in.

## Coverage

| Screen or route | Status | Notes |
| --- | --- | --- |
| Launch page signup form | covered | R-1.1, R-1.2 |
| /waitlist | covered | R-2.1, R-2.2 |
| POST /api/waitlist and entry store | covered | R-1.1, R-1.2, A-8 to A-10 |
| GET /api/waitlist.csv | covered | R-2.2, A-7, A-11 |
| Migration | covered | D-4, A-12 |
| Email confirmation | excluded | the user's decision: no email for now |

## Acceptance examples

| ID | Requirement | Starting state | Action | Expected result |
| --- | --- | --- | --- | --- |
| A-1 | R-1.1 | seeded list | join with dana@example.com | "You're #4 in line"; four entries stored |
| A-2 | R-1.1 | seeded list | join with "dana@" | "Enter a valid email"; field still shows dana@; three entries |
| A-3 | R-1.2 | seeded list | join with BEN@example.com | "You're already on the list, #2"; three entries |
| A-4 | R-1.1 | seeded list | double-press Join with eve@example.com | one new entry, #4 |
| A-5 | R-2.1 | signed out | open /waitlist | sign-in, then back on /waitlist |
| A-6 | R-2.1 | signed in as non-owner | open /waitlist | not-found page |
| A-7 | R-2.2 | owner, seeded list | press Export CSV | file with header and rows #1 to #3 in order |
| A-8 | R-1.2 | seeded list | submit Dana@example.com and dana@example.com concurrently | one 201 and one 200, both position 4, four rows after restart |
| A-9 | R-1.2 | commit succeeds, response lost | retry the same email | 200, original position, no new row |
| A-10 | R-1.1 | three entries, store rejects the insert | submit valid email, restore writes and retry | 503, no new row, failure count rises by one, then 201 with position 4 |
| A-11 | R-2.2 | non-owner | request CSV directly | 404, no addresses returned |
| A-12 | D-4 | existing addresses differ only by case | run migration check | rollout stops, both rows unchanged |

## Screens

| File | Screen and state | Width | Notes |
| --- | --- | --- | --- |
| waitlist/signup-1440.png | signup, empty | 1440 | signup-1440.styles.json |
| waitlist/signup-390.png | signup, empty | 390 | signup-390.styles.json |
| waitlist/owner-list-1440.png | owner list, filled | 1440 | owner-list-1440.styles.json; mockup accent colour is not ours |

## Open questions

- O-1: Should the owner see entries live as they arrive? Recommended: no, reload is enough at this size. Blocks: R-2.1. Answered as D-1.
- O-2: Does the owner need an export? Recommended: yes, CSV. Blocks: none. Answered as D-2.

## Decisions

- D-1 (answers O-1): no live update; the user said reload is enough. Settles R-2.1.
- D-2 (answers O-2): CSV export, the user's choice. Adds R-2.2.
- D-3: no confirmation email, the user's decision. Excludes the email screen.
- D-4: the owner chose a single transactional store over a queue so the response can include a committed position. Joins wait for the write. Covers R-1.1 and R-1.2.

## Differences by design

- The live page stores duplicate emails; this build keeps one per email (R-1.2), as the owner asked.

## Revisions

- 2: added R-2.2 and A-7 for export (D-2).
- 1: first version.
```
