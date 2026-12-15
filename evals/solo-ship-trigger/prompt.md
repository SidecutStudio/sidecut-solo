---
tags: [trigger]
runs: 1
max_turns: 6
allowed_tools: [Read, Glob, Grep, Skill]
---

Resume delivery of our reviewed PR. Main moved during the checks. Verify that review and every required check still cover the exact commit before merging. If it already merged, verify the release instead of repeating it.
