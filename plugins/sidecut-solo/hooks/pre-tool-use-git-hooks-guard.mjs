#!/usr/bin/env node
// In a repo with Solo settings, Git hooks are checks: a failing hook is a failing check, fixed rather
// than skipped. A shell command that would skip them is refused: `--no-verify` on a git command,
// `git commit -n`, a hook manager's off switch (LEFTHOOK=0, HUSKY=0) before git, or setting or
// unsetting `core.hooksPath` (in `git config`, `git -c` or the GIT_CONFIG variables). Reading
// `core.hooksPath` with `git config` passes.
//
// Like the merge guard this is a word check, not a shell reader: a message that mentions one of these
// is refused too; put that text in a file. It guards against mistakes and is not a security boundary.
import { deny, readCommand, soloRepo } from './lib/shell-command.mjs';

const GIT = /(?:^|[\s;&|(`'"/])git\b/;
// `-n` is --no-verify only on commit; on push it is a dry run.
const COMMIT_N = /\bcommit\b.*\s-[a-zA-Z]*n[a-zA-Z]*(?:\s|$)/;
const OFF_SWITCH = /(?:^|[\s;&|(`'"])(?:LEFTHOOK|HUSKY)=(?:0|false)\b|\bLEFTHOOK_EXCLUDE=/;
// Reading the setting: `git config [--get|--get-all|get|--show-origin|--show-scope]... core.hooksPath`.
const READ_HOOKS_PATH =
  /^\s*git\s+config\s+(?:(?:--get|--get-all|get|--show-origin|--show-scope|--local|--global|--system)\s+)*core\.hookspath\s*$/i;

/** Why the command is refused, or '' when it skips no Git hook. */
export function refusal(command) {
  const joined = command.replace(/\\\r?\n/g, ' ');
  const parts = joined.split(/[\n;&|]+/);
  const skips =
    (GIT.test(joined) && /--no-verify\b/.test(joined)) ||
    parts.some((part) => GIT.test(part) && COMMIT_N.test(part)) ||
    (GIT.test(joined) && OFF_SWITCH.test(joined)) ||
    parts.some((part) => /core\.hookspath/i.test(part) && !READ_HOOKS_PATH.test(part));
  if (!skips) return '';
  return "Sidecut Solo refuses skipping Git hooks in this repo (`--no-verify`, `commit -n`, a hook manager's off switch, or changing `core.hooksPath`): a failing hook is a failing check, so fix what it reports and run the command again. If the command only mentions one of these in text, such as a commit message or PR body, put that text in a file and pass the file instead.";
}

if (import.meta.main ?? process.argv[1]?.endsWith('pre-tool-use-git-hooks-guard.mjs')) {
  const input = await readCommand();
  const reason = input ? refusal(input.command) : '';
  if (reason && soloRepo(input.cwd)) deny(reason, input.antigravity);
  process.exit(0);
}
