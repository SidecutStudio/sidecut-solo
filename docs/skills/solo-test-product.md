# Test product

## What it does

Tests whether a flow really works through the product's own interface: the browser, app, command or endpoint a person uses. You get each promised outcome with what was observed, and anything simulated is labelled.

## When to reach for it

- "qa the signup flow through the real interface"
- "test the cli command and check settings persist after a restart"
- "does turning off notifications survive a reload"

Not for reviewing a diff for defects: that's `solo-review-code`.

## It's working if

- Each promised outcome is passed, failed, blocked or not run, with what was seen.
- Saved state is checked after a reload, not only from a success message.
- It asks before any production write, payment or email, and never asks for a password in chat.
