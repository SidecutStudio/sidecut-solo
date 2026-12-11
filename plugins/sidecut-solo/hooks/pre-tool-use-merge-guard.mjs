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
// A merge in another repository isn't this repo's to guard. It passes only when gh would read it
// plainly (no comment, substitution or redirection, only flags gh documents) as a `gh pr merge` with
// its own `-R`/`--repo` or a `gh api` merge of `repos/O/N/pulls/N/merge`, and every repository it acts
// on (the last `-R`, a PR URL given as the PR, the path) is one none of this checkout's remotes point
// at. Anything else, or a checkout whose GitHub remotes can't be read, is refused as before.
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
  // Drop a URL's scheme, user and host with any port, or scp-style `[user@]host:` (Git's rule: a
  // colon before any slash, the user optional).
  const path = /^[a-z][a-z+.-]*:\/\//i.test(bare)
    ? bare.replace(/^[a-z][a-z+.-]*:\/\/[^/]+\//i, '')
    : bare.replace(/^(?:[^@/\s]+@)?[^@:/\s]{2,}:/, '');
  const parts = path.split('/').filter(Boolean);
  // owner/name, or host/owner/name (`--repo github.com/o/n`).
  const name = parts.length === 2 ? parts : parts.length === 3 ? parts.slice(1) : null;
  return name?.every((part) => /^[\w.-]+$/.test(part)) ? name.join('/').toLowerCase() : null;
}

/**
 * The words a shell would pass, or null when the text does more than pass words: a comment,
 * substitution, redirection, subshell or escape makes what gh receives something a word check can't
 * read.
 */
export function words(part) {
  const out = [];
  let word = null;
  let quote = '';
  // The shell splits words only on spaces and tabs; any other control or Unicode space outside
  // quotes would be split differently here, so it can't be read.
  for (const char of part.replace(/^[ \t]+|[ \t]+$/g, '')) {
    if (quote) {
      if (char === quote) quote = '';
      else if (quote === '"' && /[$`\\]/.test(char)) return null;
      else word += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      word ??= '';
    } else if (char === ' ' || char === '\t') {
      if (word !== null) out.push(word);
      word = null;
    } else if (/[#$`<>(){}\\*?[\]~!]|[^\x21-\x7e]/.test(char)) return null;
    else word = (word ?? '') + char;
  }
  if (quote) return null;
  if (word !== null) out.push(word);
  return out;
}

// gh's own flags for the two commands, from `gh pr merge --help` and `gh api --help`: a value flag
// takes the next word whatever it starts with, as gh's flag parser does.
const PR_VALUES = { A: 'author-email', b: 'body', F: 'body-file', t: 'subject', R: 'repo' };
const PR_LONG_VALUES = new Set([...Object.values(PR_VALUES), 'match-head-commit']);
const PR_BOOLS = { d: 'delete-branch', m: 'merge', r: 'rebase', s: 'squash' };
const PR_LONG_BOOLS = new Set([
  ...Object.values(PR_BOOLS),
  'admin',
  'auto',
  'disable-auto',
  'help',
]);
const API_VALUES = {
  F: 'field',
  H: 'header',
  q: 'jq',
  X: 'method',
  p: 'preview',
  f: 'raw-field',
  t: 'template',
};
const API_LONG_VALUES = new Set([...Object.values(API_VALUES), 'cache', 'hostname', 'input']);
const API_BOOLS = { i: 'include' };
const API_LONG_BOOLS = new Set([
  ...Object.values(API_BOOLS),
  'allow-escape-sequences',
  'paginate',
  'silent',
  'slurp',
  'verbose',
  'help',
]);

/** Reads gh flags and arguments the way gh does: `{ flags, args }`, or null on anything unknown. */
function parse(argv, values, longValues, bools, longBools) {
  const flags = [];
  const args = [];
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i];
    if (word === '--') {
      args.push(...argv.slice(i + 1));
      break;
    }
    if (word.startsWith('--')) {
      const [name, value] = word.slice(2).split(/=(.*)/s);
      if (longValues.has(name)) {
        if (value !== undefined) flags.push([name, value]);
        else if (i + 1 < argv.length) flags.push([name, argv[++i]]);
        else return null;
      } else if (longBools.has(name)) {
        if (value !== undefined && !/^(true|false)$/.test(value)) return null;
        flags.push([name, value ?? 'true']);
      } else return null;
    } else if (word.startsWith('-') && word.length > 1) {
      for (let j = 1; j < word.length; j++) {
        const letter = word[j];
        if (values[letter]) {
          const rest = word.slice(j + 1).replace(/^=/, '');
          if (rest) flags.push([values[letter], rest]);
          else if (i + 1 < argv.length) flags.push([values[letter], argv[++i]]);
          else return null;
          break;
        }
        if (!bools[letter]) return null;
        flags.push([bools[letter], 'true']);
      }
    } else args.push(word);
  }
  return { flags, args };
}

/** A `gh pr merge` command's flags and arguments, or null when it isn't one gh would read plainly. */
function prMerge(argv) {
  if (!argv || !/^(?:.*\/)?gh$/.test(argv[0] ?? '') || argv[1] !== 'pr' || argv[2] !== 'merge')
    return null;
  return parse(argv.slice(3), PR_VALUES, PR_LONG_VALUES, PR_BOOLS, PR_LONG_BOOLS);
}

/** Whether a merge only turns auto-merge off: gh reads `--disable-auto` as set, the last time. */
function turnsOffAuto(part) {
  const flag = prMerge(words(part))
    ?.flags.filter(([name]) => name === 'disable-auto')
    .at(-1);
  return flag?.[1] === 'true';
}

/** `owner/name` from a PR URL on any host, or null. */
function pullName(value) {
  const match = /^https?:\/\/[^/]+\/([^/]+\/[^/]+)\/pull\/\d+\/?$/i.exec(value);
  return match ? githubName(match[1]) : null;
}

/**
 * Every repository one merge acts on, or null when that can't be told. Only a plain `gh pr merge`
 * with its own `-R`/`--repo`, or a plain `gh api` PUT to `repos/O/N/pulls/N/merge`, can be told; a
 * PR URL given as the PR counts too, since gh takes the repository from it over `-R`.
 */
function targets(part) {
  const argv = words(part);
  if (!argv || !/^(?:.*\/)?gh$/.test(argv[0] ?? '')) return null;
  if (argv[1] === 'pr' && argv[2] === 'merge') {
    const read = prMerge(argv);
    const repos = read?.flags.filter(([name]) => name === 'repo').map(([, value]) => value);
    if (!read || !repos?.length || read.args.length > 1) return null;
    // gh keeps the last -R.
    const named = [githubName(repos.at(-1))];
    const selector = read.args[0] ?? '';
    if (/\/pull\//i.test(selector)) named.push(pullName(selector));
    else if (selector.includes('/')) return null;
    return named.every(Boolean) ? named : null;
  }
  if (argv[1] === 'api') {
    const read = parse(argv.slice(2), API_VALUES, API_LONG_VALUES, API_BOOLS, API_LONG_BOOLS);
    if (read?.args.length !== 1 || read.flags.some(([name]) => name === 'hostname')) return null;
    const path = read.args[0].replace(/^https:\/\/api\.github\.com\//i, '').replace(/^\//, '');
    const match = /^repos\/([^/]+\/[^/]+)\/pulls\/\d+\/merge$/.exec(path);
    const name = match && githubName(match[1]);
    return name ? [name] : null;
  }
  return null;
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
    .filter((part) => MERGE.test(part) && !turnsOffAuto(part));
  if (!parts.length) return '';
  // Each merge must be one gh reads plainly, and every repository it acts on another one.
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
    const names = urls
      .filter((url) => /^[a-z][a-z+.-]*:\/\/|^(?:[^@/\s]+@)?[^@:/\s]{2,}:/i.test(url))
      .map(githubName)
      .filter(Boolean);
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
