# Dogfood

## What it does

Records what a plugin actually did for you in real sessions. It can also compare runs with and without the plugin, or two of its versions. Conclusions stay inside what the records show, with sample counts and costs.

## When to reach for it

You start it yourself, by typing `/sidecut-solo:solo-dogfood` or asking for `solo-dogfood` by name. The agent suggests it when it fits but never starts it on its own.

- "/sidecut-solo:solo-dogfood log how the plugin did in this session"
- "run solo-dogfood on 0.46 and 0.47 from the recorded runs"
- "solo-dogfood: compare this task with and without the plugin"

Not for testing whether your own product works: that's `solo-qa`.

## It's working if

- Each record passes `solo qa-check` and says which skills ran and how each one started.
- The report gives sample counts, controls and costs, and calls a single session's result inconclusive.
- An older plugin version is never labelled as the run without the plugin.
