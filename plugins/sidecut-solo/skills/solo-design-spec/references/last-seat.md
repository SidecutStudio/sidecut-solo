# The last seat · a failure case

A fictional concert checkout. Use this smaller example when the hard part is a decision at one instant. The venue has one remaining seat, B12. No real payments are involved.

## R-1.1 · Whose seat is it?

- Starting state — Jo starts a five-minute session at 20:00:00 and selects B12 at 20:04:40. The phone shows 20 seconds left. Reloading does not reset it.
- Action — Lee claims B12 at 20:05:00. Jo’s payment arrives one second later, twice under different event IDs.
- Result — Lee keeps the hold. Jo sees “Payment received too late” and one pending refund. After Lee pays, only Lee can open a ticket.
- Edge cases — The phone clock may be wrong. Ignore stale releases for an earlier hold. A late pending event cannot undo a settled outcome.
- Persistence — Restarting the service or reopening either account must preserve the same ticket owner and refund status.

**Decision D-1.** The venue chose a strict deadline. Under the seat lock, compare server time with expiry and verify the current hold version. Equality means expired. An earlier bank timestamp cannot displace Lee. This accepts more refunds in exchange for keeping a promise already made to another buyer.

## How to falsify the design

Use two signed-in browsers, one performance, a controllable clock and a fake provider. Reset between rows.

| Case | Change one event | Observable result |
| --- | --- | --- |
| A-1 | Commit Jo’s booking one second before expiry, lose the reply and replay it after expiry | Lee gets a conflict. Jo has one ticket and no refund. |
| A-2 | Run the opening sequence with the expiry cleanup job disabled | One ticket for Lee, one refund request for Jo. Each buyer gets a denial on the other order. |
| A-3 | Let the provider accept Jo’s refund, drop its reply and kill the worker | On restart the worker checks the same refund key. One external refund, one completed record. While unknown, show Refund pending and suppress Pay. |

The booking service authenticates each event and matches order, amount and currency. For each payment, commit the outcome together with either the ticket or a durable refund request. Deduplicate by payment, since two notifications can describe one charge. The worker uses one stable refund key across retries. Inspect the provider ledger as well as the screen. A single confirmation message can hide two refunds.
