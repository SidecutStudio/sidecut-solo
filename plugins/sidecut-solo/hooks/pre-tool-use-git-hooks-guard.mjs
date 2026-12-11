#!/usr/bin/env node
// In a repo with Solo settings, Git hooks are checks: a failing hook is a failing check, fixed rather
// than skipped. A shell command that would skip them is refused: `--no-verify` (or a prefix git
// accepts) on a git command, `git commit -n`, a hook manager's off switch or skip list (LEFTHOOK=0,
// HUSKY=0, LEFTHOOK_EXCLUDE=, SKIP=) on a git command, `lefthook uninstall` or `husky uninstall`, or
// setting or unsetting `core.hooksPath` (in `git config`, `git -c` or the GIT_CONFIG variables).
// Reading `core.hooksPath` with `git config`, or searching for it outside git, passes.
//
// Like the merge guard this is a word check, not a shell reader: a message that mentions one of these
// is refused too; put that text in a file. It guards against mistakes and is not a security boundary.
import { deny, readCommand, soloRepo, unquoted } from './lib/shell-command.mjs';

const GIT = /(?:^|[\s;&|(`'"/])git\b/;
// Git accepts any unique prefix of a long option: `--no-veri` is --no-verify (`--no-ver` is ambiguous).
const NO_VERIFY = /\s--no-veri(?:f|fy)?(?=[\s=]|$)/;
// git, its global options, then `commit`: there `-n` is --no-verify; on push it is a dry run.
const COMMIT =
  /(?:^|[\s;&|(`'"/])git(?:\s+(?:-[Cc]\s+\S+|--[\w-]+(?:=\S*)?))*\s+commit(?=\s|$)(.*)$/;
const SHORT_N = /\s-[a-zA-Z]*n[a-zA-Z]*(?=\s|$)/;
// A hook manager's off switch or skip list, set for the command.
const OFF_SWITCH = /(?:^|[\s(`'"])(?:(?:LEFTHOOK|HUSKY)=(?:0|false)\b|LEFTHOOK_EXCLUDE=|SKIP=)/;
const UNINSTALL = /\b(?:lefthook|husky)\s+uninstall\b/;
const HOOKS_PATH = /core\.hookspath/i;
// Reading the setting: `git [-C dir] config [flags or get]... core.hooksPath` with no value, and no
// flag that writes.
const READ_HOOKS_PATH =
  /^\s*git(?:\s+-C\s+\S+)?\s+config\s+(?:(?:--[\w-]+(?:=\S+)?|get)\s+)*core\.hookspath\s*$/i;
const WRITE_FLAG = /\s--(?:unset|add|replace|rename|remove|edit)/;

const skipsHooks = (part) => {
  const git = GIT.test(part);
  const commit = part.match(COMMIT)?.[1];
  return (
    (git && NO_VERIFY.test(part)) ||
    (commit !== undefined && SHORT_N.test(` ${commit}`)) ||
    (git && OFF_SWITCH.test(part)) ||
    UNINSTALL.test(part) ||
    ((git || /\bGIT_CONFIG/.test(part)) &&
      HOOKS_PATH.test(part) &&
      !(READ_HOOKS_PATH.test(part) && !WRITE_FLAG.test(part)))
  );
};

/** Why the command is refused, or '' when it skips no Git hook. */
export function refusal(command) {
  // Bash joins a line that ends in a backslash to the next; an exported switch reaches later git.
  const joined = command.replace(/\\\r?\n/g, ' ');
  const parts = joined.split(/[\n;&|]+/);
  const exported = /\bexport\s+(?:LEFTHOOK|HUSKY)=(?:0|false)\b/.test(joined) && GIT.test(joined);
  // Quoting can split a word the shell joins (`--no-'verify'`): check each part with it removed too.
  const skips = exported || parts.some((part) => skipsHooks(part) || skipsHooks(unquoted(part)));
  if (!skips) return '';
  return "Sidecut Solo refuses skipping Git hooks in this repo (`--no-verify`, `commit -n`, a hook manager's off switch or uninstall, or changing `core.hooksPath`): a failing hook is a failing check, so fix what it reports and run the command again. If the command only mentions one of these in text, such as a commit message or PR body, put that text in a file and pass the file instead.";
}

if (import.meta.main ?? process.argv[1]?.endsWith('pre-tool-use-git-hooks-guard.mjs')) {
  const input = await readCommand();
  const reason = input ? refusal(input.command) : '';
  if (reason && soloRepo(input.cwd)) deny(reason, input.antigravity);
  process.exit(0);
}
