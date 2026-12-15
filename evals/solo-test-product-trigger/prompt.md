---
tags: [trigger]
runs: 1
max_turns: 6
allowed_tools: [Read, Glob, Grep, Skill]
---

Use the local fake payment service to race two buyers for one seat. Lose the refund reply, restart the worker and reload both accounts. Verify one ticket and one external refund, even when the confirmation is delivered twice. No live charges.
