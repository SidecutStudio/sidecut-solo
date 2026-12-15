# Review screens

## What it does

Looks at a rendered screen the way the people using it will. It tells you what to improve in layout, clarity, words and accessibility, and checks each finding before reporting it. It changes nothing in the product.

See [a phone and laptop review after access is revoked](../../plugins/sidecut-solo/skills/solo-review-screens/references/review-example.md).

## When to reach for it

- "review the layout of the pricing screen"
- "is this dashboard accessible? critique the design"
- "does the settings page feel cramped on a phone"

Not for testing whether a flow actually works: that's `solo-test-product`.

## It's working if

- Findings come with screenshots or crops, ranked Critical, Moderate or Minor, each with a plain fix.
- Issues you already reported are listed with their status, not dropped.
- It says what it looked at and what it didn't reach.
