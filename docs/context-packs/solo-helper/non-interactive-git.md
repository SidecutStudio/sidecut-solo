---
title: Non-interactive Git and SSH
applies_when:
  - Editing src/helper/lib/packs.ts or subprocess Git calls
  - Adding remote Git fetch or ls-remote commands
tags: [git, ssh, helper]
---

# Non-interactive Git and SSH

Every subprocess `git` call that can reach a remote must disable interactive prompts for both HTTPS and SSH:

- Set `GIT_TERMINAL_PROMPT: '0'` so HTTPS never blocks waiting for credentials.
- Set `GIT_SSH_COMMAND` to `ssh -o BatchMode=yes` by default (respecting an explicit caller override) so unknown host keys or missing SSH agents fail fast instead of hanging until timeout.
- The HTTPS retry for a GitHub SSH source clears every credential helper and adds only `!gh auth git-credential`, with `GIT_ASKPASS` empty. Credentials never go in a URL, a stored remote or the output.

## How to check

Inspect `run()` in `src/helper/lib/packs.ts` and confirm both environment variables are set before calling `git`.

## Evidence

Commit `d46d6d4` (`SidecutStudio/sidecut-solo#67`) fixed non-interactive shells hanging on SSH host-key confirmation during `solo packs`.
