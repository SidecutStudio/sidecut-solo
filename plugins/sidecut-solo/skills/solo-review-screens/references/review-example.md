# What happened to yesterday’s shoot?

Fictional contact sheet report. The sample results and capture names illustrate how to present a review. Replace them with observations and actual crops from the build.

## Product checks from the tester

- Passed · A-5. Killing the worker after publication left one readable PDF and one Ready row after restart.
- Passed · A-7. The phone received only the allowed fields. A direct retry returned 403 and left the queue unchanged.
- Failed · A-8. After revocation the service refused the phone, but reopening the app restored cached shoot names underneath “Pair again”.
- Blocked · Physical pairing required a second device. The results above used two isolated browser sessions.
- Not run · Native sleep. The scheduler checks used a controlled clock.

## What the photographer sees

The laptop makes the finished sheet easy to open. The phone still shows private shoot names after access ends. Hold the release until those names disappear.

**Critical · Still open.** A revoked phone can read the previous shoot list after refresh. Clear it before showing “Pair again”. Keep the time of the last update visible only while the device is still paired.

**Moderate · New.** On a narrow phone a long shoot name pushes “Offline” out of view. Yesterday’s result looks current. Put connection status on its own line above the cards.

**Fixed.** The old report that Retry vanished on the laptop no longer reproduces. It appears on failed jobs and works by keyboard. Its absence from the phone is intentional.

Fix the private history first, then the missing status. The recovery result is worth keeping. The app found the finished sheet without making a duplicate.

## Implementation handoff

Fixture preview `http://localhost:4173/history`, sample revision `abc1234`, laptop owner and paired viewer. Check 1440 × 900, 390 × 844 and 320 × 640 in both themes and reading directions. Compare empty, running, failed, ready, offline and revoked states.

Cold look · The second reviewer received only the URL and prior reports about cached names and Retry. They found the offline label missing at 320 pixels before reading the first review.

| Source | Observation and challenge | Completion check |
| --- | --- | --- |
| Reviewer, R-3.1, `phone/History.tsx:28` | In the tester’s revoked fixture, refresh restored two cached cards. A clean profile showed none. The independent verifier reproduced it in dark mode. Compare revoked-before and revoked-after crops. | Clear stored and in-memory rows on denial. Refresh and navigate back. No private text appears, even briefly or in the accessibility tree. |
| Cold look, R-3.1, `phone/Status.tsx:42` | In offline-320 the status ends beyond the viewport. A short alias hid the defect. Repeating with a long alias in right-to-left mode reproduced it. | Use the existing full-width notice. At 320 pixels with large text, show status and time without sideways scrolling. Announce reconnect once. |
| Reviewer, R-2.2, `desktop/History.tsx:71` | Compared failed and completed cards. Tab focus reaches Retry only on failure. The tester confirmed a single new attempt. | Preserve visible focus, keyboard activation and the disabled state while retrying. |
