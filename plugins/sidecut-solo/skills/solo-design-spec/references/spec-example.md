# Overnight contact sheets

An original app example. A photographer wants to leave a laptop processing a shoot, check progress on a phone and find one printable sheet in the morning. All names, captures, paths and results in this walkthrough are illustrative.

## Scope

Revision 2 covers a new laptop app, a paired phone view, the local service, storage and a background renderer. Start with an empty project. Use the laptop’s folder chooser and the studio’s approved type and colour tokens. No cloud storage, remote commands, editing photos or real customer data.

## Behaviour

### Area 1. Set up a shoot

#### R-1.1 · Schedule one sheet · Decided, D-1

- Starting state — The owner opens an empty library on the laptop.
- Action — Choose a source folder, a separate output folder and a daily time with a named time zone. Preview the next two runs and save.
- Result — Show the next run and number of photos. Originals remain untouched.
- Edge cases — Reject an unreadable source or overlapping folders before saving. Show “No photos yet” for an empty source. A repeated save request creates one schedule.
- Persistence — Reopening the app restores folders, time and zone. A failed edit leaves the previous schedule intact.

### Area 2. Run unattended

#### R-2.1 · Wake after missed runs · Decided, D-1

- Starting state — An active schedule passed one or more deadlines while the laptop slept.
- Action — The service wakes or two timers fire together.
- Result — Queue only the latest due date. Record earlier dates as skipped. Freeze the list of input files for that run.
- Edge cases — Skip an empty shoot with a reason. For a skipped clock time use the first valid minute, for a repeated time use the first occurrence. A busy renderer leaves the new job queued.
- Persistence — One history entry per schedule and local date survives restart.

#### R-2.2 · Recover an interrupted render · Decided, D-2

- Starting state — A worker has claimed a queued run.
- Action — Render thumbnails into a temporary PDF and publish it in the output folder.
- Result — Show “Ready” only when the final PDF can be opened and verified against the run’s saved digest.
- Edge cases — If a source disappears, fail visibly. A retry uses the saved input list. A conflicting output goes to “Needs attention” without overwriting it. An interrupted worker cannot leave the next run permanently blocked.
- Persistence — Restarting after publication repairs history without publishing twice. A failed retry stays on the same history row with a new attempt.

### Area 3. Check away from the laptop

#### R-3.1 · Pair and revoke · Decided, D-3

- Starting state — The owner has the laptop and an unpaired phone on the same trusted network.
- Action — Scan a single-use invitation and approve that phone on the laptop.
- Result — The phone shows shoot alias, date, status and last update. Only the laptop can open files, retry or edit.
- Edge cases — Expired or reused invitations fail. Offline, show the last update as stale. Revoke on the laptop and deny subsequent reads, including an open status stream.
- Persistence — Pairing survives refresh. On reconnect after revocation, clear cached history and show “Pair again” before displaying any new data.

## Architecture

The laptop service owns schedules, device grants and history. Both screens read through it. The scheduler records due work before waking the renderer. The renderer accepts a run ID and resolves approved inputs locally. The phone gets a separate read-only view with no paths, file names or raw errors. Check permissions at the service on every request and before each stream update.

## Data

Keep schedules and runs in one local database. Insert due dates and advance the schedule cursor in one transaction. Enforce uniqueness on schedule and local date. Claim a job with an expiring lease and increasing attempt number. Only the current attempt may publish under a per-run lock. Persist the digest before placing the file at its final, run-specific path without replacement. On recovery check that path and digest before rendering again. The file and database cannot commit together.

## Interfaces

| Request | Success | Failure and remaining state |
| --- | --- | --- |
| Laptop POST /schedules with request ID, folder grants, time and zone | 201 with ID and next run, replay returns same ID | 422 for overlapping folders, no row |
| Laptop POST /runs/42/retry | 202 on failed run | 409 when already active, no extra attempt |
| Paired GET /status | 200 with alias, date, state and update time | 401 after revocation, no rows |
| Phone POST /runs/42/retry | Never allowed | 403, no queue change |

## Operations

Create the schema before enabling timers. Leave existing output folders alone. Count overdue jobs, expired leases and digest mismatches without recording file names. If verification fails, pause new claims, drain active work and reconcile pending files. Retain history and outputs when disabling the first release.

## Test fixtures and coverage

Use disposable folders with three synthetic images, a fake clock, a renderer that can stop after any write and separate laptop and phone sessions.
| Surface | Scope | Requirement and checks |
| --- | --- | --- |
| Laptop setup, folder grants and saved schedule | Included | R-1.1 · A-1, A-2 |
| Clock, scheduler and run history | Included | R-2.1 · A-3, A-4, A-12 |
| Worker, files, lease and retry | Included | R-2.2 · A-5, A-6, A-9, A-11 |
| Pairing, service permissions, stream and phone cache | Included | R-3.1 · A-7, A-8, A-10 |
| Native sleep and physical pairing | Open verification | Repeat A-3 on a sleeping laptop and A-7, A-8, A-10 on a paired phone before release |
| Cloud uploads and remote control | Excluded | D-2 and D-3 |

## Acceptance examples

| ID | Requirement | Starting state | Action | Expected result |
| --- | --- | --- | --- | --- |
| A-1 | R-1.1 | empty app | save twice with one request ID, reopen | one schedule with the original zone |
| A-2 | R-1.1 | saved schedule | change output to a source subfolder | rejected, previous output retained |
| A-3 | R-2.1 | three missed dates | wake two schedulers together | two skips, one job for the latest date |
| A-4 | R-2.1 | fake zone repeats 01:30 | advance through both occurrences | one run at the first occurrence |
| A-5 | R-2.2 | PDF published, history still running | kill worker and restart | same file, one Ready row, next job can start |
| A-6 | R-2.2 | run failed on missing input | restore it and retry twice concurrently | one accepted attempt, one conflict |
| A-7 | R-3.1 | paired phone | read status then request retry | safe fields only, 403 on retry, queue unchanged |
| A-8 | R-3.1 | phone offline | revoke, finish a run, reconnect | Pair again, no cached rows or new result |
| A-9 | R-2.2 | old attempt resumes after lease expiry | try publishing after replacement claims the run | stale write refused, replacement alone can publish |
| A-10 | R-3.1 | revoked device with open stream | publish another update and reuse the invite | no update, invitation rejected |
| A-11 | R-2.2 | unrelated file at final path | restart twice | bytes unchanged, one Needs attention row |
| A-12 | R-2.1 | clock skips scheduled minute | wake at first valid minute | one job for that date |

## Presentation and screens

Laptop at 1440 × 900 shows setup beside the next run, then history with Open or Retry. Phone at 390 × 844 and 320 × 640 stacks alias, status and time. Keep stale status in text above the cards. Announce state changes once and preserve keyboard focus. Check light, dark and right-to-left layouts.

No reference screens exist for this new app. Capture empty setup, invalid folders, recovery, offline and revoked states from the first build with measured styles. Do not claim visual fidelity before those captures exist.

## Open questions

O-1 asked whether waking should process every missed date. Resolved by D-1. No build decision remains open.

## Decisions

- D-1 · The owner wants the latest sheet. Replaying every date would repeatedly render today’s folder and imply historical snapshots exist.
- D-2 · The owner prefers a local worker with restart recovery over uploading originals to a hosted queue. Processing waits for the laptop.
- D-3 · The owner chose status-only pairing. Remote retry would require new permissions and confirmation.

## Differences by design

The phone omits file controls even when the screen is wide enough.

## Revisions

2. Defined missed dates and clock changes in R-2.1 and added A-3 and A-4.
1. Defined setup, rendering, recovery and phone status.
