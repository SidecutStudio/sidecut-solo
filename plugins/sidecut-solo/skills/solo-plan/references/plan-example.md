# Waitlist plan

This example uses revision 2 of the waitlist spec from `solo-design-spec`. The paths belong to the fictional app.

Visitors should keep their place even when a request times out. Only the owner can read or export addresses. Use the existing Postgres database so assigning a place and saving the address happen together. The owner ruled out confirmation emails. No decisions block the first step.

## 1. Check existing addresses before changing storage

D-4 · A-12 · Start here

Run the read-only check in `db/waitlist.sql` on a copy containing both Dana@example.com and dana@example.com. Trimming and lowercasing would merge two places. Expect the migration to stop with both rows unchanged. Keep the old app serving until the owner resolves any collisions. On clean data, apply the unique key and verify the old app can still read every row.

## 2. Join once, even on retry

R-1.1 and R-1.2 · A-1 through A-4 and A-8 through A-10 · After step 1

Connect `LaunchForm.tsx` through `POST /api/waitlist` in `routes/join.ts` to `services/waitlist.ts`. Only the service touches storage. Start each check with three entries.

- Reject an invalid address inline and retain the input. A valid signup shows place 4 and moves focus to the message. Check the stacked phone form and single desktop row.
- Submit BEN@example.com against the seeded list. Expect “You're already on the list, #2” and exactly three rows.
- Double-press Join, then separately race two spellings of Dana’s address. Expect one new row after restart. Both racing requests return place 4, one with 201 and one with 200. Retrying after a lost response returns that same place.
- Force a failed insert. Expect 503 and one more failure counted without the address in logs. Restore writes and retry. Place 4 must still be available.

## 3. Open the owner list

R-2.1 · A-5 and A-6 · After step 2 supplies saved entries

Use the existing session guard in `routes/owner.ts` before reading through the service. In `OwnerList.tsx`, show newest first after reload, as cards on phones and a table on desktop. Check the empty message too. Sign out and verify sign-in returns to the list. A signed-in non-owner sees the missing-page screen.

## 4. Export in position order

R-2.2 · A-7 and A-11 · After step 3 supplies the guard and list

Add Export CSV to `OwnerList.tsx` and guard `routes/export.ts` before reading entries. With no rows the button stays disabled. With three, inspect the downloaded file for the specified header, positions 1 to 3 and UTC times. Request the URL directly as a non-owner and expect 404 with no addresses.

Run the acceptance checks on a migrated fixture before rollout. If the new app fails, restore the previous build and verify it still reads every saved place.
