---
tags: [trigger]
runs: 1
max_turns: 6
allowed_tools: [Read, Glob, Grep, Skill]
---

Twice now a green worker test hid a broken restore because the fixture created a fresh database on restart. Trace both incidents and make the smallest durable change that prevents repeating the mistake. Prove it catches the old behavior.
