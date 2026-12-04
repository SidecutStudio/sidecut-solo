---
title: Hooks never block a session they don't mean to
applies_when:
  - Editing plugins/sidecut-solo/hooks/*.mjs or plugins/sidecut-solo/hooks/lib/
  - Changing hooks/hooks.json, hooks/codex-hooks.json or the plugin's root hooks.json
tags: [hooks, sessions]
---

# Hooks never block a session they don't mean to

A hook runs in every session of every project that has Solo installed, so a crash, a hang or a stray decision costs the user a session. Only the merge guard and the turn guard's Stop refusals may hold anything up, and only for the reasons the specification gives.

- Run the handler through `runHook`: it catches every error and exits 0. Bad input, a missing Git, a slow `solo config` or an unreadable file leave the session as it was.
- Give every subprocess a timeout well inside the hook's registered `timeout`, and register one for every hook.
- SessionStart adds context only when there's something to act on and prints nothing otherwise. PreCompact prints nothing: a blocking answer there would stop the summary.
- Strip every `GIT_*` variable from a Git run in another folder: under a Git hook they point at the hook's own repo.

## How to check

`npx vitest run tests/session-context.test.ts tests/turn-guard.test.ts` passes, including "bad input never fails the session", and each new hook entry has a `timeout`.
