---
title: Non-interactive Git and SSH
applies_when:
  - Editing src/helper/settings/packs.ts or subprocess Git calls
  - Adding remote Git fetch or ls-remote commands
tags: [git, ssh, helper]
---

# Non-interactive Git and SSH

Every subprocess `git` call that can reach a remote must disable interactive prompts for both HTTPS and SSH:

- Set `GIT_TERMINAL_PROMPT: '0'` and an empty `GIT_ASKPASS` so HTTPS never blocks waiting for credentials or opens an editor's password window.
- Set `GIT_SSH_COMMAND` to `ssh -o BatchMode=yes -o ConnectTimeout=15` by default (respecting an explicit caller override) so unknown host keys, missing SSH agents or unreachable hosts fail fast instead of hanging until timeout.
- The HTTPS retry for a GitHub SSH source clears every credential helper and adds only `!gh auth git-credential`. Credentials never go in a URL, a stored remote or the output.

## How to check

Inspect `run()` in `src/helper/settings/packs.ts` and confirm these environment variables are set before calling `git`.

## Evidence

Commit `d46d6d4` (`SidecutStudio/sidecut-solo#67`) fixed non-interactive shells hanging on SSH host-key confirmation during `solo packs`.
