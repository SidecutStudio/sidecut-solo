# Hand-off example

One round of a hand-off for the waitlist spec in `solo-design-spec`'s example: the owner list (Area 2) goes to a builder in its own worktree while the coordinator keeps the spec. Every file below sits in the hand-off folder, `<git common dir>/solo-workflow/hand-offs/waitlist/`.

## prompt.md

```markdown
Build part of the launch site from its spec. You work alone from this prompt; nobody will fill in context later.

Spec: docs/specs/waitlist.md, revision 2 at commit 4be1c0f2a9d34e7781b0c6f5e2a17d9c3f08b6e1. Read all of it before writing code. It is the only source of what to build: when it and anything else disagree, the spec wins.
Hand off: Area 2, R-2.1 and R-2.2. Area 1 is built; read it as context.
Work in: ../launch-site-owner-list, on branch feat/waitlist-owner-list. Change only the files this work needs.
Stack: follow the repository's existing stack (its server routes, database and test runner).
Design system: the app's tokens in src/styles/tokens.css. Screens and their measured values are in docs/specs/waitlist/.
Outside services: none for this area; sign-in uses the app's existing test sign-in.
Decided limits: no live update on the owner list (D-1).

Build one requirement area at a time ... (as in builder-prompt.md)

Report in /repo/.git/solo-workflow/hand-offs/waitlist/ ... (as in builder-prompt.md)

Deliver through the Sidecut Solo helper ... (the full paragraph `solo brief` printed)
```

## held-out.md

Written by the coordinator, never shown to the builder:

| ID | Requirement | Starting state | Action | Expected result |
| --- | --- | --- | --- | --- |
| H-1 | R-2.1 | owner, empty list | open /waitlist | "No one has joined yet"; no table; Export CSV disabled |
| H-2 | R-2.2 | owner, an entry whose email contains a comma | press Export CSV | that email quoted in its row |
| H-3 | R-2.1 | owner, 390 wide | open /waitlist | one card per entry, email first; no sideways scroll |

## PROGRESS.md after the first slice

```markdown
## R-2.1 Owner list: done
- Checks: owner-list.test.ts (A-5, A-6 and the filled list), full check passed.
- Decisions I made:
  - Joined time uses the browser's time zone, since the spec says "the owner's time zone" and the app stores none.
  - The count reads "1 person waiting" for a single entry.

## R-2.2 Export: in progress
```

## QUESTIONS.md

```markdown
1. Should the export include entries removed by the owner? The spec doesn't say entries can be removed; is there a remove action I should build?
```

## What the coordinator did with them

- Question 1: no remove action exists in the spec, and the user confirmed none is wanted. Recorded as D-4 in revision 3, with no requirement change. Told the builder: "Revision 3 at commit 9d2e… answers question 1."
- The time zone decision matched what the user expected: kept as D-5. The singular count was a sensible fix the spec missed: added to R-2.1's result in revision 3.
- Ran `solo-test-product` on the branch with A-5 to A-7 and H-1 to H-3. H-1 failed: the export button was enabled on an empty list. R-2.2 already says it's disabled, so the failure went straight back to the builder as "R-2.2: Export CSV is enabled with no entries; the spec says disabled", without changing the spec. The message names the requirement, not the held-out example, so H-2 and H-3 stay unseen.
