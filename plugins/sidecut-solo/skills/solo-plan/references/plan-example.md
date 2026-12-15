# From empty folder to the first overnight run

This fictional build follows revision 2 of the contact sheet spec in `solo-design-spec`. Start from an empty project. Done means a photographer can schedule a shoot, close the window, wake the laptop and open one verified sheet. A phone can check progress without gaining control.

Use a local service and a durable database because the window may close. A browser timer would lose work. Keep the originals on the laptop and the phone read-only. No product decisions block the first slice.

## 1. Prove the risky part first

R-2.2 · A-5 and A-11 · Before building screens

In `tests/publication.test.ts`, use a disposable folder and three generated photos. Let `worker/publish.ts` write a PDF, then terminate the process before it marks the run Ready. Restart against the same database. Expect one readable three-image sheet, the original digest and one Ready row. Replace the file with unrelated bytes in a separate run. Recovery must leave it untouched and show Needs attention. Stop if either check fails.

## 2. Make one shoot work from the laptop

R-1.1 and R-2.2 · A-1, A-2, A-6 · Uses the verified publisher

Create `db/schema.sql`, `service/schedules.ts` and `desktop/Setup.tsx`. Save folder grants and a daily time. Close and reopen. Check that a repeated save returns the same schedule and an invalid output leaves the last good choice intact.

Advance the test clock to the first due time. Follow one job through `worker/render.ts` to `desktop/History.tsx`. Open the PDF and compare all three thumbnails with the inputs. Delete a source before the next render. Restore it and retry twice together. One attempt starts, the other gets a conflict. The failure and retry share one history row.

## 3. Survive sleep and a lost worker

R-2.1 and R-2.2 · A-3, A-4, A-5, A-9 and A-12 · Needs the schedule and history contract

In `service/scheduler.ts`, wake two schedulers after three missed dates. Inspect storage for two skips and one job. Repeat with the clock moving forward and back. Suspend a worker until its lease expires. Start a replacement, then resume the first worker. Assert only the current attempt publishes and the next job starts.

Hand this slice to a builder using `solo-delegate`. Keep the database migration with one owner. The phone view can proceed in parallel against saved status responses once the fields are settled.

## 4. Pair the phone and take access away

R-3.1 · A-7, A-8 and A-10 · Integrate after step 3

Connect `desktop/Devices.tsx`, `service/status.ts` and `phone/History.tsx`. Pair once, reject a reused invitation and inspect the actual response for private paths. Try retrying from the phone directly. Expect 403 and no queue change. Disconnect, revoke on the laptop and reconnect. Verify the cached rows disappear on refresh. In a separate run keep the status stream open, revoke the phone and publish another update. Assert that no event reaches the phone and the old invitation cannot pair it again.

## 5. Rehearse release and recovery

Run the complete journey on a fresh profile, then upgrade a profile with an interrupted job. Check the installed build with a real laptop sleep and paired device before claiming those paths work. In `tests/release.test.ts` disable new claims mid-run, drain work, reconcile outputs and reopen history. Never delete a completed sheet to undo a release.

Ship only the reviewed revision after required checks pass. Verify the installed version and repeat the first shoot. If history disagrees with disk, pause scheduling and keep lookup available until the discrepancy is resolved.
