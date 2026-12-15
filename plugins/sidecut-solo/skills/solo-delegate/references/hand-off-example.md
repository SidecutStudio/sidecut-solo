# Handing off recovery without giving away the tests

Fictional continuation of the contact sheet build. The coordinator owns the spec and database migration. The builder owns Area 2 in an isolated checkout. The phone team uses recorded responses until the worker is ready.

## prompt.md

> Build unattended rendering for the contact sheet app. Read the entire spec at `docs/specs/contact-sheets.md`, revision 2, commit `4be1c0f2a9d34e7781b0c6f5e2a17d9c3f08b6e1`. It governs the work. Confirm you can read it and the three generated photos in `tests/shoot` before editing.
>
> Own R-2.1 and R-2.2 in `../render-recovery` on `codex/render-recovery`. Setup and a single working render already exist. Use the existing scheduler, renderer and desktop history components. Keep the shared schema and phone contract unchanged. Raise a missing field with the coordinator.
>
> Use the app’s local service, database and desktop tokens. No reference screenshots exist. Capture the recovery states in the fixture. Use a fake clock and disposable files. Never open personal folders or contact outside services.
>
> Build wake-up first, then restart recovery. Exercise A-3 through A-6, A-9, A-11 and A-12 and run the project check. Return a local commit only. In your reply give PROGRESS.md with requirement IDs, checks, results and decisions you made. Put unresolved behaviour questions in QUESTIONS.md and continue independent work.

## Coordinator only · held-out.md

Keep this file outside the builder’s checkout. Verify the delivered prompt includes the right revision and assets, then compare the builder’s acknowledgement with those inputs.

| ID | Requirement | Starting state | Action | Expected result |
| --- | --- | --- | --- | --- |
| H-1 | R-2.1 | laptop wakes after two missed dates, latest shoot empty | fire both timers together | two distinct skipped dates with reasons, no blank PDF |
| H-2 | R-2.2 | old worker still rendering, replacement has already finished | resume old worker with different output | Ready stays intact and the digest is unchanged |
| H-3 | R-2.2 | failed job waiting for a missing photo | add a different photo and retry | job stays failed, no substitute photo used |

## Builder reply

**PROGRESS.md** · Read revision 2 and opened all three samples. A-3 through A-6, A-9, A-11, A-12 and the project check passed. I chose to show skipped dates in descending order.

**QUESTIONS.md** · Q-1. Should the phone show the name of the missing photo to explain a failure?

## Coordinator’s decision

R-3.1 already limits the phone to safe summary fields. Answer Q-1 with “Show Failed on the phone. Keep file details on the laptop.” The coordinator rejects the extra sorting rule. Ask the builder to remove it and render the existing history order unchanged. Verify mixed skipped and finished rows retain the order supplied by the service. No new product decision remains.

On the returned commit, A-3 through A-6, A-9, A-11, A-12, H-1 and H-3 passed. H-2 failed. Send only “R-2.2 still lets an expired attempt publish. Check ownership at publication.” Keep the hidden scenario private. On the replacement commit rerun the public and held-out checks, then verify the next job can run. A green builder report alone cannot close this slice.
