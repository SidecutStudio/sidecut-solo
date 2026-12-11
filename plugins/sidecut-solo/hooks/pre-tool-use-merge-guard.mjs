#!/usr/bin/env node
// In a repo with Solo settings, the Solo helper is the only way to merge a PR or hand one to
// automerge: `solo merge` and `solo automerge` check the saved review, the required checks and the
// user's permission first, and call gh directly rather than through the shell, so they never meet
// this hook. A shell command that names a gh merge is refused and sent to them.
//
// This is a word check, not a shell reader: any command whose text has `gh` and a merge (`pr merge`,
// a GraphQL merge or auto-merge mutation, a REST merge path) is refused, wherever it sits. A commit
// message or PR body that mentions one is refused too; put that text in a file. A label that a merge
// workflow acts on is left to the turn guard, which reads it from GitHub. Claude Code and Codex send
// the command as tool_input; Antigravity as toolCall.args.
//
// A merge that names another repository (`-R`/`--repo`, a PR URL, a REST path) isn't this repo's to
// guard, so it passes when every merge in the command names one that none of this checkout's remotes
// point at. A merge that names no repository, or a checkout whose GitHub remotes can't be read, is
// refused as before.
import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

const MERGE =
  /\bpr\s+(?:-R\s+\S+\s+|--repo[= ]\S+\s+)?merge\b|mergePullRequest|enablePullRequestAutoMerge|\/pulls\/\d+\/merge\b/;
const GH = /(?:^|[\s;&|(`'"/])gh\b/;

/** `owner/name`, lower case, from a GitHub repo argument or URL, or null. */
export function githubName(value) {
  const bare = String(value)
    .replace(/^['"]|['"]$/g, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '');
  // Drop a URL's scheme, user and host with any port, or scp-style `user@host:`.
  const path = /^[a-z][a-z+.-]*:\/\//i.test(bare)
    ? bare.replace(/^[a-z][a-z+.-]*:\/\/[^/]+\//i, '')
    : bare.replace(/^[^@/\s]+@[^:/\s]+:/, '');
  const parts = path.split('/').filter(Boolean);
  // owner/name, or host/owner/name (`--repo github.com/o/n`).
  const name = parts.length === 2 ? parts : parts.length === 3 ? parts.slice(1) : null;
  return name?.every((part) => /^[\w.-]+$/.test(part)) ? name.join('/').toLowerCase() : null;
}

/** Quoted text, such as a body or title, never sets a flag or turns auto-merge off. */
const unquoted = (part) => part.replace(/(["'])(?:\\.|(?!\1)[\s\S])*\1/g, '""');

/**
 * Every repository one merge could act on, or null when that can't be told. A `pr merge` must carry
 * its own `-R`/`--repo` (in a group of short flags too, as gh reads `-dR o/n`), and a REST merge
 * names its repository in its path. Every PR URL and REST merge path anywhere in it counts as well,
 * quoted or not, since gh takes the repository from a PR URL over `-R`. A merge phrase seen only in
 * quotes is a command inside another (`bash -c "…"`), and a GraphQL merge names a pull request by
 * id: neither can be told apart from this repository's.
 */
function targets(part) {
  const text = unquoted(part);
  if (!MERGE.test(text) || /mergePullRequest|enablePullRequestAutoMerge/.test(part)) return null;
  const flags = [...text.matchAll(/(?:^|\s)(?:-[a-zA-Z]*R(?:=|\s*)|--repo[= ])(\S+)/g)];
  const paths = [...part.matchAll(/repos\/([^/\s"']+\/[^/\s"']+)\/pulls\/\d+\/merge\b/g)];
  if (!flags.length && !paths.length) return null;
  const urls = [...part.matchAll(/github\.com\/([^/\s"']+\/[^/\s"']+)\/pull\/\d+/g)];
  const named = [...flags, ...paths, ...urls].map((match) => githubName(match[1]));
  return named.every(Boolean) ? named : null;
}

/**
 * Why `command` is refused here, or ''. `own` is this checkout's GitHub repos (`owner/name`), or
 * null when they can't be read, which refuses every merge. Exported for tests.
 */
export function refusal(command, own = null) {
  if (!GH.test(command)) return '';
  // Turning auto-merge off hands nothing over; it is how a session stops a merge.
  // Bash joins a line that ends in a backslash to the next.
  const parts = command
    .replace(/\\\r?\n/g, ' ')
    .split(/[\n;&|]+/)
    .filter((part) => MERGE.test(part) && !/--disable-auto\b/.test(unquoted(part)));
  if (!parts.length) return '';
  // Every repository each merge names must be another one: a second `-R` or a stray URL that names
  // this repo keeps the refusal.
  if (own?.length && parts.every((part) => targets(part)?.every((name) => !own.includes(name))))
    return '';
  return 'Sidecut Solo refuses a gh merge in this repo: merge with `solo merge <pr>`, or hand the PR to automerge with `solo automerge <pr>` (`--label <name>` where a label does the merge). Both check the saved review of the PR head, its required checks and your permission first; solo-ship lists every step. If the command only mentions a merge in text, such as a commit message or PR body, put that text in a file and pass the file instead.';
}

const gitOut = (dir, args) =>
  execFileSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 1000,
  }).trim();

/** The GitHub repos this checkout's remotes point at, or null when they can't be read. */
function ownRepos(dir) {
  try {
    const urls = gitOut(dir, ['remote'])
      .split('\n')
      .filter(Boolean)
      .flatMap((remote) => gitOut(dir, ['remote', 'get-url', '--all', remote]).split('\n'));
    const names = urls.map(githubName).filter(Boolean);
    return names.length ? names : null;
  } catch {
    return null;
  }
}

function soloRepo(dir) {
  try {
    const top = gitOut(dir, ['rev-parse', '--show-toplevel']);
    // An unmoved solo-workflow.toml (before 0.49.0) still marks a Solo repo, so the guard holds.
    return ['.solo/config.toml', 'solo-workflow.toml'].some((file) => existsSync(join(top, file)));
  } catch {
    return false;
  }
}

const isDir = (path) => {
  try {
    return typeof path === 'string' && statSync(path).isDirectory();
  } catch {
    return false;
  }
};

if (import.meta.main ?? process.argv[1]?.endsWith('pre-tool-use-merge-guard.mjs')) {
  let data;
  try {
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    data = JSON.parse(input);
  } catch {
    process.exit(0);
  }
  const antigravity = Boolean(data?.toolCall);
  const raw = antigravity
    ? data.toolCall.args?.CommandLine
    : (data?.tool_input?.command ?? data?.tool_input?.cmd);
  const command = [raw ?? ''].flat().join(' ');
  const cwd = [antigravity ? data.toolCall.args?.Cwd : data?.cwd, ...(data?.workspacePaths ?? [])]
    .concat(process.cwd())
    .find(isDir);
  // Remotes are read only for a command that names a merge in a Solo repo.
  const reason =
    typeof command === 'string' && refusal(command) && soloRepo(cwd)
      ? refusal(command, ownRepos(cwd))
      : '';
  if (reason)
    process.stdout.write(
      `${JSON.stringify(
        antigravity
          ? { decision: 'deny', reason }
          : {
              hookSpecificOutput: {
                hookEventName: 'PreToolUse',
                permissionDecision: 'deny',
                permissionDecisionReason: reason,
              },
            },
      )}\n`,
    );
  process.exit(0);
}
