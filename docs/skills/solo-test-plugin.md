# Test plugin

## What it does

Tries a plugin or skill in a fresh host session: whether the right skill starts on its own or only when named, and whether it does the job. It also records what a plugin did for you in real sessions, and compares runs with and without the plugin, or two of its versions. Conclusions stay inside what the records show, with sample counts and costs.

## When to reach for it

Ask for it when you want a plugin, skill or MCP server tried for real. A controlled comparison or anything that spends waits for your yes.

- "try the notes plugin in a fresh session and see if its export skill starts on its own"
- "log how the plugin did in this session"
- "run solo-test-plugin on 0.46 and 0.47 from the recorded runs"
- "solo-test-plugin: compare this task with and without the plugin"

Not for testing whether your own product works: that's `solo-test-product`.

## It's working if

- Each record passes `solo qa-check` and says which skills ran and how each one started.
- The report gives sample counts, controls and costs, and calls a single session's result inconclusive.
- An older plugin version is never labelled as the run without the plugin.
