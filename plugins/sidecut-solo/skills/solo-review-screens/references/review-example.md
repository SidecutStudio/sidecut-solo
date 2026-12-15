# Waitlist screen review

A fictional report for the waitlist spec from `solo-design-spec`. The observations, capture names and code locations illustrate the format. Replace them with real findings and attach the actual crops when reviewing a product.

## Product checks supplied by the tester

- Passed · A-5. Signing in returned the owner to the list.
- Failed · A-7. Opening the downloaded CSV showed positions 3, 2, 1. The file should start with 1. The button worked. The file order was wrong.
- Blocked · A-11. The non-owner fixture was unavailable.
- Not run · Signup was outside this owner-page review.

## What the owner sees

The count and newest entry are easy to find. Keep the cards on phones. A long address can hide the one detail that tells two people apart.

**Moderate · Still open.** On a phone, two addresses with the same beginning look identical. Let each address wrap so the full ending stays visible. The desktop table already shows both.

**Fixed.** The previously reported missing export button now sits below the count on phones and beside the title on desktop. Its pale appearance on an empty list is intentional. We confirmed it was disabled.

Fix the file order separately from the phone layout. Keep the newest person first on screen. No Critical screen finding remains. Access for non-owners still needs a separate check.

## Implementation handoff

Sample preview `http://localhost:4173/waitlist`, revision `abc1234`, owner fixture. Light and dark at 390 × 844 and 1440 × 900. Compare the same pair of long addresses in the phone and desktop crops, `cards-390.png` and `table-1440.png`.

Cold look · Before comparing notes, the second reviewer received only the preview URL and the two prior reports about clipped addresses and missing export. They saw the same clipping in dark mode and found the button below the count.

Challenge · We tried to reveal the full text with touch and keyboard, then compared the button across empty and filled lists.

- Reviewer · R-2.1, `OwnerCard.tsx:28`. The email ends in an ellipsis even after reload. Neither touch nor keyboard focus reveals the ending. Use the existing wrapping text style. At 390 pixels both domains must be readable without horizontal scrolling or overlap with the position. Recheck desktop alignment.
- Independent reviewer · R-2.2, `OwnerList.tsx:42`. Challenged the missing-button report with empty and filled fixtures. The control stays visible in both. It accepts focus when filled and is disabled only when empty. Loading and error states were unavailable.
- Product tester · R-2.2, `routes/export.ts:18`. Recheck the actual CSV after fixing its order. A screenshot of the table cannot establish what the file contains.
