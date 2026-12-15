---
tags: [trigger]
runs: 1
max_turns: 6
allowed_tools: [Read, Glob, Grep, Skill]
---

The service runs two workers. Is this change safe to merge if the first worker resumes after its lease expires? Review only this diff and show a concrete failure if you find one.

```diff
- await publishIfCurrent(run.id, attempt, digest)
+ if (await ownsLease(run.id, attempt)) {
+   await uploadPreview(run.id)
+   await publish(run.id, digest)
+ }
```
