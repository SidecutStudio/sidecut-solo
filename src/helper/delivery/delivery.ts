// Fail-closed current-head checks, verified merges and conservative cleanup of task-owned work.
import { existsSync, lstatSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import {
  type Branch,
  branches,
  git,
  gitRun,
  type Inventory,
  inventory,
  isPreservedIn,
  type Merged,
  mergedBranches,
  shellQuote,
  spawn,
  WorkflowError,
  worktrees,
  worktreeWarnings,
} from '../git/git.ts';
import { safeText } from '../review/present.ts';
import {
  commitsAfter,
  type Review,
  reviewProblems,
  saveReview,
  unreviewedCommits,
} from '../review/reviews.ts';
import { MERGE_METHODS } from '../settings/config.ts';
import {
  finished,
  type MergeIntent,
  now,
  type OwnedWorktree,
  ownerMarker,
  owns,
  type Store,
  type Task,
  unstartedMerge,
} from '../task/state.ts';

// `merged` statuses a delete accepts. All but `in-merged-pr` prove the branch's content is in the
// target. `in-merged-pr` proves only that the tip, or a commit with the same files, is kept in a
// merged PR's history on GitHub (refs/pull/N/head): the PR may have revised its changes before
// the merge, which the owner accepted by merging it.
const PROVEN = ['ancestor', 'squash-merged', 'content-in-target', 'pr-merged', 'in-merged-pr'];
const SHA = /^[0-9a-f]{40}$/;
const GITHUB_REPO = /^[\w.-]+\/[\w.-]+$/;

/** `text` as one shell word in sh and zsh, so a pasted name can't run anything. */
function quote(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}

/**
 * A remote's URLs: after `insteadOf` rewrites (`git remote get-url`) and as configured, since
 * either can be the one that names the GitHub repo.
 */
function remoteUrls(repo: string, remote: string): string[] {
  return [
    gitRun(repo, ['remote', 'get-url', remote]).stdout.trim(),
    gitRun(repo, ['config', '--get', `remote.${remote}.url`]).stdout.trim(),
  ].filter(Boolean);
}

/** The repo GitHub CLI resolves for this checkout, read without a prompt, or null. */
function ghRepo(repo: string): string | null {
  try {
    const view = gh(repo, ['repo', 'view', '--json', 'nameWithOwner,url'], [0], 30_000);
    const name = String(view?.nameWithOwner ?? '');
    return githubRepo(String(view?.url ?? ''))?.toLowerCase() === name.toLowerCase() ? name : null;
  } catch {
    return null;
  }
}

/**
 * `owner/name` of the GitHub repo `remote` points at, or null when that can't be worked out.
 * An SSH host alias (a `Host` entry in ~/.ssh/config) hides github.com, so for one GitHub CLI,
 * which reads the same SSH config, says which repo the checkout is, and it counts only when its
 * owner and name match the alias URL's path. Exported for tests.
 */
export function remoteGithubRepo(repo: string, remote: string): string | null {
  const urls = remoteUrls(repo, remote);
  for (const url of urls) {
    const found = githubRepo(url);
    if (found) return found;
  }
  const aliased = urls
    .map(remoteAddress)
    .find((address) => address && address.host !== 'github.com');
  if (!aliased) return null;
  const resolved = ghRepo(repo);
  return resolved?.toLowerCase() === aliased.repo.toLowerCase() ? resolved : null;
}

/**
 * Where to fetch `pull/N/head` from: the local remote that points at the PR's repo (by GitHub URL
 * first, else by owner and name in any URL, as with an SSH host alias), else that repo's HTTPS
 * URL, else `fallback` when the PR's repo is unknown.
 */
function prSource(repo: string, prRepo: string | undefined, fallback: string): string {
  if (!prRepo || !GITHUB_REPO.test(prRepo)) return fallback;
  const wanted = prRepo.toLowerCase();
  const remotes = git(repo, ['remote'])
    .split('\n')
    .filter((name) => REMOTE_NAME.test(name));
  const urls = new Map(remotes.map((name) => [name, remoteUrls(repo, name)]));
  const byGithub = remotes.find((name) =>
    urls.get(name)?.some((url) => githubRepo(url)?.toLowerCase() === wanted),
  );
  const byPath = remotes.find((name) =>
    urls.get(name)?.some((url) => remoteAddress(url)?.repo.toLowerCase() === wanted),
  );
  return byGithub ?? byPath ?? `https://github.com/${prRepo}.git`;
}

/**
 * The one-line shell command that puts a deleted branch back. An `in-merged-pr` branch comes back
 * at the commit the PR kept, fetched from the PR's head on GitHub when it isn't here any more.
 */
function restoreCommand(
  repo: string,
  row: Merged['branches'][number],
  fallback: string,
  recreate: (sha: string) => string,
): string {
  if (row.status !== 'in-merged-pr' || !row.pr) return recreate(row.tip);
  const sha = row.pr_commit ?? row.tip;
  const source = prSource(repo, row.pr_repo, fallback);
  // Quoted so zsh doesn't read ^ as a glob; braces group the fetch in sh and zsh alike.
  return `{ git cat-file -e '${sha}^{commit}' 2>/dev/null || git fetch ${quote(source)} pull/${row.pr}/head; } && ${recreate(sha)}`;
}

// biome-ignore lint/suspicious/noExplicitAny: gh JSON is checked field by field by its callers.
type Json = any;

// REST conclusions and commit-status states, as the buckets `gh pr checks` used to report.
const BUCKETS: Record<string, string> = {
  success: 'pass',
  failure: 'fail',
  error: 'fail',
  timed_out: 'fail',
  action_required: 'fail',
  startup_failure: 'fail',
  stale: 'fail',
  cancelled: 'cancel',
  skipped: 'skipping',
  neutral: 'skipping',
  pending: 'pending',
};

/** Lets tests act between the safety checks and the ref transaction. */
export const testHooks: { beforeRefTransaction?: () => void } = {};

/**
 * GitHub refused a request because the account is over a rate limit: the hourly one, or the
 * secondary one that guards bursts and concurrency. `headerWaitS` is how long GitHub's own
 * `retry-after` or `x-ratelimit-reset` header said to wait, when the headers were readable. Waits
 * follow GitHub's guidance: https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
 * and https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api
 */
export class RateLimitError extends WorkflowError {
  readonly headerWaitS?: number;
  constructor(detail: string, headerWaitS?: number) {
    const first = detail.split('\n')[0]?.trim().slice(0, 200) || 'rate limit';
    super(
      `GitHub is limiting requests (${first}); ${headerWaitS ? `GitHub asks for ${headerWaitS} seconds` : 'wait a few minutes'}, then run this again.`,
    );
    this.headerWaitS = headerWaitS;
  }
}

const RATE_LIMITED = /rate limit|abuse detection|HTTP 429/i;

/** Seconds from the first rate-limit wait to the cap the repeats climb to: 60, 120, 240. */
const RATE_LIMIT_FIRST_S = 60;
const RATE_LIMIT_CAP_S = 240;

/**
 * How long to wait after the `repeats`th rate-limited answer in a row (1 for the first). GitHub's
 * own header wins the first time; with none, the wait starts at a minute and doubles each repeat up
 * to four, and a repeat never waits less than the header said.
 */
export function rateLimitWaitS(error: RateLimitError, repeats: number): number {
  const escalated = Math.min(
    RATE_LIMIT_FIRST_S * 2 ** (Math.max(repeats, 1) - 1),
    RATE_LIMIT_CAP_S,
  );
  return repeats <= 1
    ? (error.headerWaitS ?? escalated)
    : Math.max(error.headerWaitS ?? 0, escalated);
}

/** The response headers `gh api --include` printed before the body, lower-cased, and the body. */
export function splitHeaders(stdout: string): { headers: Map<string, string>; body: string } {
  const headers = new Map<string, string>();
  if (!/^HTTP\/\S+ \d{3}/.test(stdout)) return { headers, body: stdout };
  const gap = /\r?\n\r?\n/.exec(stdout);
  const head = gap ? stdout.slice(0, gap.index) : stdout;
  for (const line of head.split(/\r?\n/).slice(1)) {
    const colon = line.indexOf(':');
    if (colon > 0)
      headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  return { headers, body: gap ? stdout.slice(gap.index + gap[0].length) : '' };
}

/** What GitHub's headers say to wait, in whole seconds: `retry-after`, else the reset time of an empty quota. */
export function headerWaitS(headers: Map<string, string>, nowMs = Date.now()): number | undefined {
  const retry = headers.get('retry-after');
  if (retry !== undefined) {
    const seconds = Number(retry);
    if (retry.trim() && Number.isFinite(seconds)) return Math.max(1, Math.ceil(seconds));
    const at = Date.parse(retry);
    if (!Number.isNaN(at)) return Math.max(1, Math.ceil((at - nowMs) / 1000));
  }
  if (headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(headers.get('x-ratelimit-reset'));
    if (Number.isFinite(reset) && reset > 0)
      return Math.max(1, Math.ceil(reset - nowMs / 1000) + 1);
  }
  return undefined;
}

/**
 * Whether a call's response headers are worth reading: a plain `gh api` read. Paginated, sliced
 * or filtered output would mix the headers into the JSON, and a write isn't a read.
 */
function readsHeaders(args: string[]): boolean {
  const skip = [
    '--paginate',
    '--slurp',
    '--jq',
    '-q',
    '--template',
    '-t',
    '--include',
    '-i',
    '--input',
    '--method',
    '-X',
  ];
  return args[0] === 'api' && !args.some((arg) => skip.includes(arg));
}

function gh(repo: string, args: string[], okCodes: number[] = [0], timeoutMs = 60_000): Json {
  const withHeaders = readsHeaders(args);
  let result: ReturnType<typeof spawn>;
  try {
    result = spawn(
      ['gh', ...(withHeaders ? [...args, '--include'] : args)],
      repo,
      undefined,
      timeoutMs,
    );
  } catch (error) {
    throw new WorkflowError(`GitHub check data unavailable: ${(error as Error).message}`);
  }
  const { headers, body } = withHeaders
    ? splitHeaders(result.stdout)
    : { headers: new Map<string, string>(), body: result.stdout };
  if (!okCodes.includes(result.code) || !body.trim()) {
    const detail = result.stderr.trim() || `exit ${result.code}`;
    if (RATE_LIMITED.test(`${detail}\n${body}`))
      throw new RateLimitError(detail, headerWaitS(headers));
    if (/unknown flag|unknown json field/i.test(detail)) {
      throw new WorkflowError(
        `Installed GitHub CLI lacks a required command option or JSON field: ${detail}`,
      );
    }
    throw new WorkflowError(`GitHub query failed: ${detail}`);
  }
  return JSON.parse(body);
}

/**
 * The commit of merged PR `pr` that keeps `tip`'s work: `tip` itself when the PR head descends
 * from it, else a PR commit with `tip`'s tree, else null. Read locally when the head commit is
 * here, else asked of GitHub. Any failure answers null.
 */
function keptBy(repo: string, target: string, tip: string, pr: Json): string | null {
  const head: string = pr.headRefOid ?? '';
  if (!SHA.test(head) || !SHA.test(tip)) return null;
  const tree = git(repo, ['rev-parse', `${tip}^{tree}`]);
  if (!gitRun(repo, ['cat-file', '-e', `${head}^{commit}`]).code) {
    if (!gitRun(repo, ['merge-base', '--is-ancestor', tip, head]).code) return tip;
    const listed = gitRun(repo, ['log', '--format=%H %T', head, '--not', target]).stdout;
    const match = listed.split('\n').find((line) => line.endsWith(` ${tree}`));
    return match ? match.slice(0, 40) : null;
  }
  try {
    // GitHub's compare reads base...head: "behind" means the PR head descends from the tip.
    const compared = gh(repo, [
      'api',
      `repos/{owner}/{repo}/compare/${head}...${tip}`,
      '--jq',
      '{status: .status}',
    ]);
    if (['behind', 'identical'].includes(compared.status)) return tip;
  } catch {
    // A tip GitHub never saw can still match a PR commit's tree.
  }
  try {
    const pages: Json[][] = gh(repo, [
      'api',
      '--paginate',
      '--slurp',
      `repos/{owner}/{repo}/pulls/${Number(pr.number)}/commits?per_page=100`,
    ]);
    const match = pages.flat().find((item) => item.commit?.tree?.sha === tree);
    return SHA.test(match?.sha ?? '') ? match.sha : null;
  } catch {
    return null;
  }
}

/**
 * Upgrade unproven branches using PRs merged into the target. Git alone can't prove a
 * squash-merged branch landed once later target commits touch the same lines. A merged PR whose
 * head is the tip proves it is in the target (`pr-merged`). A merged PR from a branch of the same
 * name whose head descends from the tip or holds a commit with its tree, as when the PR got review
 * fixes after it, keeps the tip or that commit in its history on GitHub (`in-merged-pr`); the PR
 * may have revised the tip's changes before the merge. Without gh the rows stay unproven.
 */
export function markPrMerged(repo: string, result: Merged): Merged {
  const unproven = result.branches.filter((row) => row.status === 'unproven');
  if (!unproven.length) return result;
  const remotes = git(repo, ['remote']).split('\n').filter(Boolean);
  const short = (ref: string) => {
    const remote = remotes.find((name) => ref.startsWith(`${name}/`));
    return remote ? ref.slice(remote.length + 1) : ref;
  };
  const base = short(result.into);
  let prs: Json[];
  try {
    // REST, not `gh pr list`: GraphQL is refused in some hosts, such as Claude Code on the web.
    const pages: Json[][] = gh(repo, [
      'api',
      '--paginate',
      '--slurp',
      `repos/{owner}/{repo}/pulls?state=closed&base=${encodeURIComponent(base)}&per_page=100`,
    ]);
    prs = pages
      .flat()
      .filter((pr) => pr.merged_at)
      .map((pr) => ({
        number: pr.number,
        headRefOid: pr.head?.sha,
        headRefName: pr.head?.ref,
        // The repo the lookup resolved to, which a restore fetches pull/N/head from.
        repo: pr.base?.repo?.full_name,
        mergeCommit: pr.merge_commit_sha ? { oid: pr.merge_commit_sha } : null,
      }));
  } catch (error) {
    return { ...result, pr_lookup: `unavailable: ${(error as Error).message}` };
  }
  // Historical landing only proves preservation when the provider's merge commit is already in
  // the resolved target's local history.
  const landed = (pr: Json) =>
    Boolean(pr?.mergeCommit?.oid) &&
    !gitRun(repo, ['merge-base', '--is-ancestor', pr.mergeCommit.oid, result.target]).code;
  const heads = new Map(prs.map((pr) => [pr.headRefOid, pr]));
  for (const row of unproven) {
    const exact = heads.get(row.tip);
    if (landed(exact)) {
      Object.assign(row, { status: 'pr-merged', pr: exact.number });
      continue;
    }
    const names = new Set([row.branch, row.upstream ? short(row.upstream) : row.branch]);
    for (const pr of prs) {
      if (!names.has(pr.headRefName) || !landed(pr)) continue;
      const kept = keptBy(repo, result.target, row.tip, pr);
      if (!kept) continue;
      Object.assign(row, {
        status: 'in-merged-pr',
        pr: pr.number,
        ...(kept !== row.tip ? { pr_commit: kept } : {}),
        ...(GITHUB_REPO.test(pr.repo ?? '') ? { pr_repo: pr.repo } : {}),
      });
      break;
    }
  }
  return { ...result, pr_lookup: `checked ${prs.length} merged PRs into ${base}` };
}

/** `merged` for the named local branches, or every one when none is named. */
export function listMerged(repo: string, into: string, names: string[] = []): Merged {
  if (!names.length) return markPrMerged(repo, mergedBranches(repo, into));
  const local = new Map(branches(repo).map((row) => [row.branch, row]));
  const missing = names.filter((name) => !local.has(name));
  if (missing.length) throw new WorkflowError(`No local branch named ${missing.join(', ')}`);
  const only = [...new Set(names)].map((name) => local.get(name) as Branch);
  return markPrMerged(repo, mergedBranches(repo, into, only));
}

/**
 * Whether `git config --remove-section` left nothing to clean up: it removed the section, or the
 * branch never had one. Older Git exits 5 for a missing section; newer Git exits 128 with
 * "no such section". Exported for tests.
 */
export function noSectionLeft(code: number, stderr: string): boolean {
  return code === 0 || code === 5 || /no such section/i.test(stderr);
}

/** One named branch a delete left alone, and why. */
type Kept = { branch: string; reason: string };

function nothingDeleted(kept: Kept[]): WorkflowError {
  return new WorkflowError(
    `Deleted nothing. ${kept.map((row) => `${row.branch}: ${row.reason}`).join('; ')}`,
  );
}

/**
 * Delete the named local branches that `merged` proves are in `into` or kept in a merged PR's
 * history, in one ref transaction, and keep the rest with a reason. Never a branch checked out in
 * any worktree or the target itself, and each ref only if its tip hasn't moved since it was
 * checked. Refuses outright when none can go.
 */
export function deleteMerged(repo: string, into: string, names: string[]) {
  if (!names.length) throw new WorkflowError('Name the branches to delete');
  const requested = new Set(names);
  // Only the named branches are classified, so GitHub is asked about nothing else.
  const named = branches(repo).filter((row) => requested.has(row.branch));
  const result = markPrMerged(repo, mergedBranches(repo, into, named));
  const rows = new Map(result.branches.map((row) => [row.branch, row]));
  const checkedOut = new Set(
    worktrees(repo)
      .map((tree) => tree.branch)
      .filter(Boolean),
  );
  const target = gitRun(repo, ['rev-parse', '--symbolic-full-name', into]).stdout.trim() || into;
  const selected: string[] = [];
  const kept: Kept[] = [];
  for (const name of requested) {
    const row = rows.get(name);
    const keep = (reason: string) => kept.push({ branch: name, reason });
    if (!row) keep('no such local branch');
    else if (target === `refs/heads/${name}`) keep('it is the target');
    else if (checkedOut.has(name)) keep('checked out in a worktree');
    else if (!PROVEN.includes(row.status)) keep(`${row.status}, not proven to be in ${into}`);
    else selected.push(name);
  }
  if (!selected.length) throw nothingDeleted(kept);
  const transaction = ['start'];
  if (target.startsWith('refs/')) transaction.push(`verify ${target} ${result.target}`);
  for (const name of selected) transaction.push(`delete refs/heads/${name} ${rows.get(name)?.tip}`);
  transaction.push('prepare', 'commit');
  testHooks.beforeRefTransaction?.();
  const completed = gitRun(repo, ['update-ref', '--stdin'], `${transaction.join('\n')}\n`);
  if (completed.code) {
    throw new WorkflowError(`Deleted nothing. Ref transaction failed: ${completed.stderr.trim()}`);
  }
  const remotes = git(repo, ['remote'])
    .split('\n')
    .filter((each) => REMOTE_NAME.test(each));
  const deleted = [];
  const cleanupErrors = [];
  for (const name of selected) {
    const row = rows.get(name) as Merged['branches'][number];
    // Used only when the PR's repo is unknown: the branch's upstream remote, else origin.
    const fallback = remotes.find((each) => row.upstream?.startsWith(`${each}/`)) ?? 'origin';
    const cleanup = gitRun(repo, ['config', '--remove-section', `branch.${name}`]);
    if (!noSectionLeft(cleanup.code, cleanup.stderr)) {
      cleanupErrors.push({ branch: name, error: cleanup.stderr.trim() || `exit ${cleanup.code}` });
    }
    deleted.push({
      branch: name,
      tip: row.tip,
      status: row.status,
      ...(row.pr ? { pr: row.pr } : {}),
      ...(row.pr_commit ? { pr_commit: row.pr_commit } : {}),
      restore: restoreCommand(repo, row, fallback, (sha) => `git branch ${quote(name)} ${sha}`),
    });
  }
  return { into, deleted, kept, cleanup_errors: cleanupErrors, pr_lookup: result.pr_lookup };
}

const REMOTE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

function knownRemote(repo: string, remote: string): void {
  if (!REMOTE_NAME.test(remote) || !git(repo, ['remote']).split('\n').includes(remote)) {
    throw new WorkflowError(`No remote named ${JSON.stringify(remote)}`);
  }
}

/** The remote-tracking branches this repo holds for `remote`, by branch name. */
function remoteRefs(repo: string, remote: string): Map<string, string> {
  const prefix = `refs/remotes/${remote}/`;
  const listed = gitRun(repo, ['for-each-ref', '--format=%(refname)%09%(objectname)', prefix]);
  const refs = new Map<string, string>();
  for (const line of listed.stdout.split('\n').filter(Boolean)) {
    const [name = '', oid = ''] = line.split('\t');
    const branch = name.slice(prefix.length);
    if (branch && branch !== 'HEAD') refs.set(branch, oid);
  }
  return refs;
}

/** The last lines of a failed Git command's output, redacted. */
function gitTail(result: { stdout: string; stderr: string }): string {
  return [result.stdout, result.stderr]
    .map((text) => safeText(text.trim()).split('\n').slice(-5).join('\n'))
    .filter(Boolean)
    .join('\n')
    .slice(-600);
}

/**
 * Fetch every branch of a remote and drop the remote-tracking branches it no longer has. No tags,
 * no merge, no change to local branches or the working tree.
 */
export function fetchRemote(repo: string, remote = 'origin') {
  knownRemote(repo, remote);
  const before = remoteRefs(repo, remote);
  const fetched = spawn(
    ['git', '-C', repo, 'fetch', '--prune', '--no-tags', remote],
    undefined,
    undefined,
    120_000,
  );
  if (fetched.code) {
    throw new WorkflowError(
      `Fetch from ${remote} failed (exit ${fetched.code}): ${gitTail(fetched)}`,
    );
  }
  const after = remoteRefs(repo, remote);
  return {
    remote,
    branches: after.size,
    added: [...after.keys()].filter((name) => !before.has(name)).sort(),
    removed: [...before.keys()].filter((name) => !after.has(name)).sort(),
    moved: [...after.keys()]
      .filter((name) => before.has(name) && before.get(name) !== after.get(name))
      .sort(),
  };
}

// A remote URL's host and `owner/name` path: `scheme://[user@]host[:port]/owner/name` or the
// scp-like `[user@]host:owner/name`, with or without `.git`.
const URL_FORMS = [
  /^(?:https?|ssh|git|git\+ssh|ssh\+git):\/\/(?:[^@/]+@)?([^/:@]+)(?::\d*)?\/+(.+)$/i,
  /^(?:[^@/:]+@)?([^/:@]+):(?!\/)(.+)$/,
];

function remoteAddress(url: string): { host: string; repo: string } | null {
  for (const form of URL_FORMS) {
    const match = form.exec(url.trim());
    if (!match) continue;
    const path = (match[2] ?? '').replace(/\/+$/, '').replace(/\.git$/, '');
    return GITHUB_REPO.test(path) ? { host: (match[1] ?? '').toLowerCase(), repo: path } : null;
  }
  return null;
}

/** `owner/name` for a github.com remote URL (HTTPS or SSH, any user or port), else null. Exported for tests. */
export function githubRepo(url: string): string | null {
  const address = remoteAddress(url);
  return address?.host === 'github.com' ? address.repo : null;
}

/**
 * Delete the named branches on a remote whose remote tip `merged` proves is in `into` or kept in
 * a merged PR's history, in one atomic push, and keep the rest with a reason. Fetches first, asks
 * the remote for its default branch and never deletes it or the target, and leases each delete on
 * the tip it checked, so a push that finds a branch moved deletes nothing. On a GitHub remote it
 * also keeps a branch while an open PR is based on it, since GitHub closes that PR. It keeps an
 * `in-merged-pr` branch that is an open PR's head too: that PR may hold work the target lacks,
 * and the delete would close it. A branch in the target leaves its open PR nothing to merge.
 * When it can't tell which GitHub repo the remote is, it keeps every `in-merged-pr` branch rather
 * than skip that check. Refuses outright when none can go.
 */
export function deleteRemoteMerged(repo: string, into: string, names: string[], remote = 'origin') {
  if (!names.length) throw new WorkflowError('Name the branches to delete');
  const fetched = fetchRemote(repo, remote);
  const refs = remoteRefs(repo, remote);
  // Asked of the remote every time: a local <remote>/HEAD can be missing or stale.
  const symref = spawn(
    ['git', '-C', repo, 'ls-remote', '--symref', remote, 'HEAD'],
    undefined,
    undefined,
    60_000,
  );
  const base = /^ref:\s+refs\/heads\/(\S+)\s+HEAD$/m.exec(symref.stdout)?.[1];
  if (symref.code || !base) {
    throw new WorkflowError(
      `Deleted nothing. Couldn't read the default branch of ${remote}, so it can't be protected`,
    );
  }
  const target = gitRun(repo, ['rev-parse', '--symbolic-full-name', into]).stdout.trim();
  const kept: Kept[] = [];
  const keep = (branch: string, reason: string) => kept.push({ branch, reason });
  const rows: Branch[] = [];
  for (const name of [...new Set(names)]) {
    const tip = refs.get(name);
    if (!BRANCH_NAME.test(name) || gitRun(repo, ['check-ref-format', `refs/heads/${name}`]).code) {
      keep(name, 'not a usable branch name');
    } else if (!tip) keep(name, `no such branch on ${remote}`);
    else if (name === base) keep(name, `it is the default branch of ${remote}`);
    else if (target === `refs/remotes/${remote}/${name}` || target === `refs/heads/${name}`) {
      keep(name, 'it is the target');
    } else
      rows.push({ branch: name, tip, upstream: null, ahead: null, behind: null, sync: remote });
  }
  if (!rows.length) throw nothingDeleted(kept);
  const result = markPrMerged(repo, mergedBranches(repo, into, rows));
  let proven = result.branches.filter((row) => {
    if (PROVEN.includes(row.status)) return true;
    keep(row.branch, `${row.status}, not proven to be in ${into}`);
    return false;
  });
  const github = remoteGithubRepo(repo, remote);
  if (!github) {
    // An in-merged-pr branch is only known through GitHub, so it may be an open PR's head there.
    proven = proven.filter((row) => {
      if (row.status !== 'in-merged-pr') return true;
      keep(
        row.branch,
        `couldn't check for open PRs on it: can't tell which GitHub repository ${remote} is`,
      );
      return false;
    });
  } else {
    const owner = github.split('/')[0];
    proven = proven.filter((row) => {
      const branch = encodeURIComponent(row.branch);
      let based: Json[];
      let fromIt: Json[] = [];
      try {
        based = gh(repo, ['api', `repos/${github}/pulls?state=open&base=${branch}&per_page=100`]);
        if (row.status === 'in-merged-pr') {
          // The open PR can live in this repo or, for a fork, in the repo the merged PR is in.
          for (const where of new Set([github, row.pr_repo ?? github])) {
            fromIt = fromIt.concat(
              gh(repo, [
                'api',
                `repos/${where}/pulls?state=open&head=${owner}:${branch}&per_page=100`,
              ]),
            );
          }
        }
      } catch (error) {
        keep(row.branch, `couldn't check for open PRs on it: ${(error as Error).message}`);
        return false;
      }
      if (based.length) {
        const prs = based.map((pr) => `#${pr.number}`).join(', ');
        keep(row.branch, `open PR ${prs} is based on it; retarget it first`);
        return false;
      }
      if (fromIt.length) {
        const prs = fromIt.map((pr) => `#${pr.number}`).join(', ');
        keep(row.branch, `open PR ${prs} comes from it; merge or close it first`);
        return false;
      }
      return true;
    });
  }
  if (!proven.length) throw nothingDeleted(kept);
  // A lease on the checked tip, not a force: the delete is refused if anyone moved the branch.
  const leases = proven.map((row) => `--force-with-lease=refs/heads/${row.branch}:${row.tip}`);
  const deletes = proven.map((row) => `:refs/heads/${row.branch}`);
  const pushed = spawn(
    ['git', '-C', repo, 'push', '--atomic', ...leases, remote, ...deletes],
    undefined,
    undefined,
    120_000,
  );
  if (pushed.code) {
    throw new WorkflowError(
      `Deleted nothing on ${remote} (exit ${pushed.code}): ${gitTail(pushed)}`,
    );
  }
  const listed = spawn(
    ['git', '-C', repo, 'ls-remote', '--heads', remote, ...deletes.map((d) => d.slice(1))],
    undefined,
    undefined,
    60_000,
  );
  if (listed.code || listed.stdout.trim()) {
    throw new WorkflowError(
      `Delete unconfirmed on ${remote}: ${listed.code ? gitTail(listed) : listed.stdout.trim()}`,
    );
  }
  return {
    remote,
    into,
    deleted: proven.map((row) => ({
      branch: row.branch,
      tip: row.tip,
      status: row.status,
      ...(row.pr ? { pr: row.pr } : {}),
      ...(row.pr_commit ? { pr_commit: row.pr_commit } : {}),
      restore: restoreCommand(
        repo,
        row,
        remote,
        (sha) => `git push ${quote(remote)} ${quote(`${sha}:refs/heads/${row.branch}`)}`,
      ),
    })),
    kept,
    fetched: { added: fetched.added, removed: fetched.removed, moved: fetched.moved },
    pr_lookup: result.pr_lookup,
  };
}

export function validatePr(pr: string): void {
  if (
    !/^[1-9][0-9]*$/.test(pr) &&
    !/^https:\/\/[a-zA-Z0-9.-]+\/[\w.-]+\/[\w.-]+\/pull\/[1-9][0-9]*$/.test(pr)
  ) {
    throw new WorkflowError('PR must be a positive number or an HTTPS pull-request URL');
  }
}

export type VersionClaim = { pr: number; branch: string; version_path: string; version: string };

/**
 * Open pull requests into `base`, other than this branch's own, whose head sets one of these files
 * to the version this checkout claims: two PRs that both bump to it would both pass the base-branch check.
 * Each head is fetched from `refs/pull/N/head` on `remote` to read the file. Its own PR is the same
 * head commit, or this branch in the same repository, so push before checking. Null when `remote`
 * isn't a GitHub repo, or GitHub, the fetch or a head can't be read: the claims went unchecked.
 */
export function versionClaims(
  repo: string,
  remote: string,
  base: string,
  versions: { version_path: string; local_version: string }[],
): VersionClaim[] | null {
  // The PRs of the repo `remote` points at, so their numbers match the refs fetched from it.
  const github = remoteGithubRepo(repo, remote);
  if (!github) return null;
  let pages: Json;
  try {
    pages = gh(repo, [
      'api',
      `repos/${github}/pulls?state=open&base=${encodeURIComponent(base)}&per_page=100`,
      '--paginate',
      '--slurp',
    ]);
  } catch {
    return null;
  }
  if (!Array.isArray(pages)) return null;
  const head = git(repo, ['rev-parse', 'HEAD']);
  const branch = gitRun(repo, ['symbolic-ref', '--quiet', '--short', 'HEAD']).stdout.trim();
  const others = pages
    .flatMap((page: Json) => (Array.isArray(page) ? page : [page]))
    .filter(
      (item: Json) =>
        Number.isInteger(item?.number) &&
        SHA.test(String(item?.head?.sha ?? '')) &&
        item.head.sha !== head &&
        !(
          item.head.ref === branch &&
          Boolean(item.head.repo?.full_name) &&
          item.head.repo.full_name === item.base?.repo?.full_name
        ),
    );
  if (!others.length) return [];
  try {
    const fetched = spawn(
      [
        ...['git', '-C', repo, 'fetch', '--no-tags', '--quiet', remote],
        ...others.map((item: Json) => `refs/pull/${item.number}/head`),
      ],
      undefined,
      undefined,
      60_000,
    );
    if (fetched.code) return null;
  } catch {
    return null;
  }
  const claims: VersionClaim[] = [];
  for (const item of others) {
    // A head that moved between the listing and the fetch isn't here: its claim is unknown.
    if (gitRun(repo, ['cat-file', '-e', `${item.head.sha}^{commit}`]).code) return null;
    for (const { version_path, local_version } of versions) {
      const shown = gitRun(repo, ['show', `${item.head.sha}:${version_path}`]);
      if (shown.code) continue;
      let version: unknown;
      try {
        version = JSON.parse(shown.stdout).version;
      } catch {
        continue;
      }
      if (version === local_version)
        claims.push({
          pr: item.number,
          branch: String(item.head.ref ?? ''),
          version_path,
          version,
        });
    }
  }
  return claims;
}

/** The `gh api` arguments for a PR given as a number (this repo) or an HTTPS URL. */
export function prApi(pr: string): { host: string[]; repoPath: string; prPath: string } {
  const url = pr.match(/^https:\/\/([^/]+)\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)$/);
  const repoPath = url ? `repos/${url[2]}/${url[3]}` : 'repos/{owner}/{repo}';
  const hostname = url?.[1];
  return {
    host: hostname && hostname !== 'github.com' ? ['--hostname', hostname] : [],
    repoPath,
    prPath: `${repoPath}/pulls/${url ? url[4] : pr}`,
  };
}

/** A REST pull request in the shape `gh pr view` gave, which `gate` and task records use. */
function viewPr(repo: string, pr: string): Json {
  const api = prApi(pr);
  const raw = gh(repo, ['api', ...api.host, api.prPath]);
  return {
    number: raw?.number,
    title: raw?.title,
    url: raw?.html_url,
    headRefOid: raw?.head?.sha,
    headRefName: raw?.head?.ref,
    createdAt: raw?.created_at,
    headRepo: raw?.head?.repo?.full_name,
    baseRefName: raw?.base?.ref,
    baseRepo: raw?.base?.repo?.full_name,
    state: raw?.merged_at ? 'MERGED' : String(raw?.state ?? '').toUpperCase(),
    mergeable:
      raw?.mergeable === true ? 'MERGEABLE' : raw?.mergeable === false ? 'CONFLICTING' : 'UNKNOWN',
    mergeStateStatus: String(raw?.mergeable_state ?? 'unknown').toUpperCase(),
    isDraft: raw?.draft === true,
    mergeCommit: raw?.merged_at && raw.merge_commit_sha ? { oid: raw.merge_commit_sha } : null,
    labels: ((raw?.labels ?? []) as Json[]).map((label) => String(label?.name ?? '')),
    autoMergeRequest: raw?.auto_merge ?? null,
  };
}

/**
 * GitHub's latest check-runs filter is per suite, not per workflow. A title edit, for example,
 * creates a second Actions suite on the same head. Supersede only a suite proven to belong to
 * an older run of the same workflow for this PR. Distinct apps, workflows, events and PRs
 * remain separate; an unreported check in the replacement suite is missing, never successful.
 */
function currentActionChecks(repo: string, pr: string, current: Json, checks: Json[]): Json[] {
  const positive = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) > 0;
  const isAction = (check: Json) =>
    check?.app?.slug === 'github-actions' &&
    check.head_sha === current.headRefOid &&
    positive(check.check_suite?.id);
  if (!checks.some(isAction) || !current.headRefName || !current.headRepo) return checks;
  const api = prApi(pr);
  const pages: Json[] = gh(repo, [
    'api',
    ...api.host,
    '--paginate',
    '--slurp',
    `${api.repoPath}/actions/runs?head_sha=${current.headRefOid}&event=pull_request&per_page=100`,
  ]);
  const all = pages.flatMap((page) => page?.workflow_runs ?? []);
  if (pages.some((page) => Number(page?.total_count) > all.length))
    throw new WorkflowError('GitHub did not return every workflow run for the reviewed head');
  const bySuite = new Map<number, Json>();
  const latest = new Map<number, Json>();
  for (const run of all) {
    if (
      run.event !== 'pull_request' ||
      run.head_sha !== current.headRefOid ||
      run.head_branch !== current.headRefName ||
      run.head_repository?.full_name?.toLowerCase() !== current.headRepo.toLowerCase() ||
      !Array.isArray(run.pull_requests) ||
      run.pull_requests.length !== 1 ||
      run.pull_requests[0]?.number !== current.number ||
      run.pull_requests[0]?.base?.ref !== current.baseRefName ||
      !positive(run.workflow_id) ||
      !positive(run.check_suite_id) ||
      !positive(run.run_number) ||
      !positive(run.run_attempt)
    )
      continue;
    if (bySuite.has(run.check_suite_id))
      throw new WorkflowError('GitHub returned ambiguous workflow suite metadata');
    bySuite.set(run.check_suite_id, run);
    const prior = latest.get(run.workflow_id);
    if (prior?.run_number === run.run_number)
      throw new WorkflowError('GitHub returned ambiguous workflow run numbers');
    if (!prior || prior.run_number < run.run_number) latest.set(run.workflow_id, run);
  }
  const reported = new Set(
    checks.filter(isAction).map((check) => `${check.check_suite.id}:${check.name}`),
  );
  const missing = new Set<string>();
  const currentChecks: Json[] = [];
  for (const check of checks) {
    const run = isAction(check) ? bySuite.get(check.check_suite.id) : undefined;
    const replacement = run && latest.get(run.workflow_id);
    if (!run || !replacement) {
      currentChecks.push(check);
      continue;
    }
    if (replacement.check_suite_id === run.check_suite_id) {
      // The check-runs endpoint may still show a prior attempt's completed job while a rerun
      // is starting. Wait for that suite to settle instead of reusing its previous success.
      if (run.run_attempt > 1 && run.status !== 'completed')
        currentChecks.push({ ...check, status: 'in_progress', conclusion: null });
      else currentChecks.push(check);
      continue;
    }
    const key = `${replacement.check_suite_id}:${check.name}`;
    if (!reported.has(key) && !missing.has(key)) {
      missing.add(key);
      currentChecks.push({ name: check.name, status: 'missing' });
    }
  }
  return currentChecks;
}

/** Check runs and commit statuses on one commit, as name, state, bucket and link. */
function commitChecks(repo: string, pr: string, current: Json, names: string[]): Json[] {
  const api = prApi(pr);
  const commit = `${api.repoPath}/commits/${current.headRefOid}`;
  const pages: Json[] = gh(repo, [
    'api',
    ...api.host,
    '--paginate',
    '--slurp',
    `${commit}/check-runs?per_page=100`,
  ]);
  const raw = pages
    .flatMap((page) => page?.check_runs ?? [])
    .filter((run) => names.includes(run.name));
  const runs = currentActionChecks(repo, pr, current, raw).map((run: Json) => {
    const done = run.status === 'completed';
    const outcome = String((done ? run.conclusion : run.status) ?? '').toLowerCase();
    return {
      name: run.name,
      state: outcome.toUpperCase(),
      bucket: outcome === 'missing' ? 'missing' : done ? (BUCKETS[outcome] ?? 'fail') : 'pending',
      link: run.html_url ?? '',
    };
  });
  const combined = gh(repo, ['api', ...api.host, `${commit}/status?per_page=100`]);
  const statuses = (combined?.statuses ?? []).map((status: Json) => ({
    name: status.context,
    state: String(status.state ?? '').toUpperCase(),
    bucket: BUCKETS[status.state] ?? 'fail',
    link: status.target_url ?? '',
  }));
  return [...runs, ...statuses];
}

/**
 * Check names GitHub itself holds a merge for on `base`: branch protection's and those of every
 * ruleset in force there. None when the branch has neither, or the plan offers neither.
 */
export function protectedChecks(repo: string, pr: string, base: string): string[] {
  const api = prApi(pr);
  const branch = encodeURIComponent(base);
  const read = (path: string): Json => {
    try {
      return gh(repo, ['api', ...api.host, `${api.repoPath}/${path}`]);
    } catch (error) {
      if (/HTTP 404|Upgrade to GitHub/.test((error as Error).message)) return undefined;
      throw error;
    }
  };
  const classic = read(`branches/${branch}/protection/required_status_checks`);
  const listed = read(`rules/branches/${branch}?per_page=100`);
  const rules: Json[] = Array.isArray(listed) ? listed : [];
  return [
    ...new Set<string>([
      ...(classic?.contexts ?? []),
      ...(classic?.checks ?? []).map((check: Json) => check.context),
      ...rules
        .filter((rule) => rule?.type === 'required_status_checks')
        .flatMap((rule) => rule.parameters?.required_status_checks ?? [])
        .map((check: Json) => check.context),
    ]),
  ];
}

/**
 * How many workflow runs GitHub lists for this commit, and whether any hasn't finished. GitHub
 * creates a job's check run only once the jobs it `needs` are done, so until then a required check
 * can be missing and still on its way.
 */
export function workflowRuns(repo: string, pr: string, sha: string) {
  const api = prApi(pr);
  const path = `${api.repoPath}/actions/runs?head_sha=${sha}&per_page=100`;
  const listed = gh(repo, ['api', ...api.host, path]);
  const runs: Json[] = listed?.workflow_runs ?? [];
  return {
    total: Number(listed?.total_count ?? runs.length),
    unfinished: runs.some((run) => run.status !== 'completed'),
  };
}

/**
 * The two REST calls that close and reopen a PR. Reopening sends a `pull_request` event, which is
 * how GitHub documents starting workflow runs it never started for a head.
 */
export function reopenCommands(pr: string): { close: string[]; reopen: string[] } {
  const api = prApi(pr);
  const patch = (state: string) => [
    'gh',
    'api',
    ...api.host,
    '--method',
    'PATCH',
    api.prPath,
    '-f',
    `state=${state}`,
  ];
  return { close: patch('closed'), reopen: patch('open') };
}

/**
 * What to do when required checks are missing and GitHub lists no workflow run at all for the
 * head: nothing will ever report them, so close and reopen the PR to start the runs. Undefined
 * when no check is missing, a run exists or GitHub can't say.
 */
export function missingRunsNext(
  repo: string,
  pr: string,
  seen: { head: string; required_checks: Json[] },
): string | undefined {
  const missing = seen.required_checks
    .filter((check) => check.bucket === 'missing')
    .map((check) => String(check.name));
  if (!missing.length) return undefined;
  try {
    if (workflowRuns(repo, pr, seen.head).total) return undefined;
  } catch {
    return undefined;
  }
  return noRunsText(pr, seen.head, missing);
}

/** The next step for required checks no workflow run on the head will ever report. */
export function noRunsText(pr: string, head: string, missing: string[]): string {
  const { close, reopen } = reopenCommands(pr);
  return `GitHub lists no workflow run for head ${head.slice(0, 12)}, so ${missing.join(', ')} will never report on ${missing.length > 1 ? 'their' : 'its'} own. If the push was more than a few minutes ago, close and reopen the PR to start the pull_request runs: ${close.join(' ')} && ${reopen.join(' ')}; then read the checks again.`;
}

/**
 * What one wait keeps between its reads, so each poll asks GitHub for less: the required check
 * names branch protection and rulesets gave for a base branch, which don't change in a wait.
 * `single` reads the PR once instead of before and after the checks: a wait only reports what it
 * saw, and a push mid-read shows as a new head on the next poll.
 */
export type PollReads = { protectedFor?: { base: string; names: string[] }; single?: boolean };

/**
 * Required checks come from `require`, or else from branch protection and rulesets (free private
 * GitHub repos have neither). Missing names fail the gate. Everything goes through the REST
 * API: GraphQL, which `gh pr` uses, is refused in some hosts, such as Claude Code on the web.
 * With `reviewedHead`, a PR whose head is no longer that commit fails instead of reporting checks.
 * A wait passes `reads` to keep what it can between polls.
 */
export function collectChecks(
  repo: string,
  pr: string,
  require: string[] = [],
  reviewedHead?: string,
  reads: PollReads = {},
) {
  validatePr(pr);
  if (reviewedHead !== undefined && !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(reviewedHead)) {
    throw new WorkflowError('--reviewed-head must be the full commit SHA you reviewed');
  }
  const before = viewPr(repo, pr);
  if (reviewedHead !== undefined && before.headRefOid !== reviewedHead) {
    throw new WorkflowError(
      `PR head moved: it is ${before.headRefOid}, not the reviewed head ${reviewedHead}. Review the new head before relying on its checks.`,
    );
  }
  let names = require;
  if (!names.length) {
    const base = String(before.baseRefName);
    if (reads.protectedFor?.base !== base)
      reads.protectedFor = { base, names: protectedChecks(repo, pr, base) };
    names = reads.protectedFor.names;
  }
  const checks = commitChecks(repo, pr, before, names).filter((check) =>
    names.includes(check.name),
  );
  const seen = new Set(checks.map((check) => check.name));
  for (const name of names) {
    if (!seen.has(name)) checks.push({ name, state: 'MISSING', bucket: 'missing', link: '' });
  }
  const after = reads.single ? before : viewPr(repo, pr);
  if (before.headRefOid !== after.headRefOid)
    throw new WorkflowError('PR head changed during check collection');
  if (before.title !== after.title || before.baseRefName !== after.baseRefName)
    throw new WorkflowError('PR title or base changed during check collection');
  return {
    head: after.headRefOid as string,
    ...(reviewedHead === undefined ? {} : { reviewed_head: reviewedHead }),
    observed_at: now(),
    source: 'live-gh',
    policy: require.length ? 'local-require' : 'branch-protection',
    pr: after,
    required_checks: checks,
  };
}

export type { Review };

export function gate(
  head: string,
  evidence: Json,
  authorized: boolean,
  review: Review,
  maxAgeSeconds = 300,
) {
  const reasons: string[] = [];
  if (!authorized) reasons.push('merge authorization missing');
  if (evidence?.source !== 'live-gh') {
    reasons.push('live GitHub check results required; fixture data cannot authorize a merge');
  }
  if (evidence?.head !== head) reasons.push('CI results are for a different commit than HEAD');
  // Only an ISO timestamp with a timezone counts; a local-time or free-form date is invalid.
  const stamp = evidence?.observed_at;
  const iso =
    typeof stamp === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(stamp);
  const observed = iso ? Date.parse(stamp) : Number.NaN;
  if (Number.isNaN(observed)) reasons.push('CI observation time missing or invalid');
  else {
    const age = (Date.now() - observed) / 1000;
    if (!(age >= 0 && age <= maxAgeSeconds))
      reasons.push('CI results are stale or timestamped in the future');
  }
  const checks = evidence?.required_checks;
  if (!Array.isArray(checks) || !checks.length) reasons.push('required check set empty or unknown');
  else {
    const names = new Set<string>();
    for (const check of checks) {
      if (
        !check?.name ||
        names.has(check.name) ||
        check.state !== 'SUCCESS' ||
        check.bucket !== 'pass'
      ) {
        reasons.push('required checks are missing, duplicated or not successful');
      }
      names.add(check?.name);
    }
  }
  const pr = evidence?.pr ?? {};
  if (pr.headRefOid !== head || pr.state !== 'OPEN') reasons.push('PR is not open at current HEAD');
  if (pr.isDraft) reasons.push(draftReason(String(pr.number ?? '')));
  else if (pr.mergeable !== 'MERGEABLE' || pr.mergeStateStatus !== 'CLEAN') {
    reasons.push('PR mergeability is not confirmed clean');
  }
  // A review records findings and who found them; it never grants the merge.
  if (review.head !== head) reasons.push('review does not cover current HEAD');
  reasons.push(...reviewProblems(review));
  return { allowed: !reasons.length, reasons, head };
}

/** Why a draft PR can't merge yet, and the one step that readies it. */
export function draftReason(pr: string): string {
  return `PR ${pr} is a draft, which GitHub won't merge: mark it ready for review with \`gh pr ready ${pr}\`, then run this again`;
}

type OpenPr = { number: number; head: string; base: string; sameRepo: boolean };

/**
 * Open PRs in the PR's repository, as number, head branch, base branch and whether the head branch
 * lives in that repository (a fork's branch can share a name with one here). Null when unreadable.
 */
export function openPrs(repo: string, pr: string): OpenPr[] | null {
  const api = prApi(pr);
  try {
    const pages = gh(repo, [
      'api',
      ...api.host,
      `${api.repoPath}/pulls?state=open&per_page=100`,
      '--paginate',
      '--slurp',
    ]);
    if (!Array.isArray(pages)) return null;
    return pages
      .flatMap((page: Json) => (Array.isArray(page) ? page : [page]))
      .filter((item: Json) => item?.number && item.head?.ref && item.base?.ref)
      .map((item: Json) => ({
        number: item.number,
        head: item.head.ref,
        base: item.base.ref,
        sameRepo:
          Boolean(item.head.repo?.full_name) &&
          item.head.repo.full_name === item.base.repo?.full_name,
      }));
  } catch {
    return null;
  }
}

/** The way out of a checkout that can't merge: a clean worktree of the PR head, made by Solo. */
function worktreeRoute(task: string, ref: string): string {
  return `make a clean worktree of it with \`solo worktree <new folder> --task ${task} --ref ${ref}\` and run the merge there (--repo <new folder>)`;
}

/** Where the PR head is checked out, when it isn't here: the fix for a HEAD mismatch. */
function headElsewhere(
  repo: string,
  pr: string,
  head: string,
  prHead: string,
  task: string,
): string {
  const mismatch = `HEAD here is ${head.slice(0, 12)}, not PR ${pr}'s head ${prHead.slice(0, 12)}`;
  const there = worktrees(repo).find((tree) => tree.head === prHead && !tree.current);
  return there
    ? `${mismatch}; it is checked out in ${there.path}: run the merge from there (--repo ${JSON.stringify(there.path)})`
    : `${mismatch}; check out the PR head, or ${worktreeRoute(task, prHead)}`;
}

/**
 * Whether the only change since a task record's snapshot is new commits on the same branch: both
 * trees clean, and the snapshot's head an ancestor of the current one. Uncommitted work, another
 * branch or a rewritten history still needs a look and `reconcile`.
 */
function ownCommits(repo: string, data: Task, actual: Inventory): boolean {
  const before = data.snapshot;
  return (
    Boolean(before.branch) &&
    !before.branch.startsWith('(') &&
    before.branch === actual.branch &&
    before.status.length === 0 &&
    actual.status.length === 0 &&
    before.head !== actual.head &&
    SHA.test(before.head) &&
    !gitRun(repo, ['merge-base', '--is-ancestor', before.head, actual.head]).code
  );
}

/** The exact calls that clear a record needing a look, then retry this merge. */
function reconcileSteps(store: Store, data: Task, pr: string): string {
  const solo = `solo --repo ${shellQuote(store.repo)} --task ${shellQuote(store.name)}`;
  const intent = data.merge_intent;
  const check = intent
    ? `check PR ${intent.pr} on GitHub (merged, or still open at ${intent.head.slice(0, 12)}?)`
    : 'check what changed (git status, git log) and that no work is lost';
  return `${check}, then run \`${solo} resume\` and \`${solo} reconcile --found "<what you checked and found>"\`, then \`solo merge ${pr}\` again`;
}

/**
 * Merges only when every requirement holds, and lists every one that doesn't in a single
 * refusal. `problems` are the caller's own blockers, such as missing permission; with any, the
 * provider isn't touched and the refusal names what can be known locally.
 */
export function merge(
  store: Store,
  pr: string,
  authorized: boolean,
  review: Review,
  method = 'squash',
  require: string[] = [],
  problems: string[] = [],
  baseBranch?: string,
) {
  if (!(MERGE_METHODS as readonly string[]).includes(method)) {
    throw new WorkflowError('Merge method must be squash, merge or rebase');
  }
  return store.writer(() => {
    const data = store.load();
    const actual = inventory(store.repo);
    if (finished(data)) {
      // An earlier merge under this record is done; its stale snapshot isn't this merge's risk.
      Object.assign(data, { end_state: 'merged', snapshot: actual });
    }
    if (
      unstartedMerge(data) &&
      (data.end_state === 'needs_reconciliation' ||
        data.snapshot.fingerprint !== actual.fingerprint)
    ) {
      // An earlier merge here was refused before it began, so nothing ran under this record.
      data.reconciliations.push({
        at: now(),
        resolution: 'superseded',
        note: `${data.goal} never started; this record now serves PR ${pr}`,
      });
      Object.assign(data, { goal: `Merge PR ${pr}`, end_state: 'in_progress', snapshot: actual });
    }
    if (
      data.end_state === 'needs_reconciliation' ||
      Object.values(data.actions).some((a) => a.status === 'started' || a.status === 'uncertain')
    ) {
      throw new WorkflowError(
        `Reconcile uncertain work before delivery: ${reconcileSteps(store, data, pr)}`,
      );
    }
    if (data.snapshot.fingerprint !== actual.fingerprint && ownCommits(store.repo, data, actual)) {
      // Commits on this branch since the record's snapshot are the work itself, not a risk.
      data.reconciliations.push({
        at: now(),
        resolution: 'advanced',
        note: `the branch's own commits since the record's snapshot (${data.snapshot.head.slice(0, 12)}..${actual.head.slice(0, 12)}) on a clean tree`,
      });
      data.snapshot = actual;
      store.save(data);
    }
    if (data.snapshot.fingerprint !== actual.fingerprint) {
      throw new WorkflowError(
        `Working state changed since the task record's snapshot; ${reconcileSteps(store, data, pr)}`,
      );
    }
    const reasons = [...problems];
    if (actual.status.length) {
      const shown = actual.status.slice(0, 3).join(', ');
      const more = actual.status.length > 3 ? ` and ${actual.status.length - 3} more` : '';
      reasons.push(
        `Delivery worktree must be clean (${shown}${more}); preserve user work separately, or ${worktreeRoute(basename(store.directory), actual.head)}`,
      );
    }
    if (problems.length) {
      reasons.push(
        ...reviewProblems(review),
        "the PR's checks and head are read once these are fixed",
      );
      throw new WorkflowError(`Merge blocked: ${reasons.join('; ')}`);
    }
    let evidence: ReturnType<typeof collectChecks>;
    try {
      evidence = collectChecks(store.repo, pr, require);
    } catch (error) {
      if (!reasons.length) throw error;
      reasons.push(`couldn't read the PR's checks: ${(error as Error).message}`);
      throw new WorkflowError(`Merge blocked: ${reasons.join('; ')}`);
    }
    // Without base_branch, the clone's own record of the remote default; no network under the lock.
    const base =
      baseBranch ||
      gitRun(store.repo, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
        .stdout.trim()
        .replace(/^origin\//, '');
    const prBase = evidence.pr?.baseRefName as string | undefined;
    if (evidence.pr?.state === 'MERGED') {
      // Already merged, by auto-merge or someone else: there is nothing left to merge, only to
      // check that what merged is what was reviewed.
      const at = String(evidence.pr.headRefOid ?? evidence.head);
      const oid = evidence.pr.mergeCommit?.oid as string | undefined;
      const merged = `PR ${pr} is already merged${oid ? ` as ${oid.slice(0, 12)}` : ''} at ${at.slice(0, 12)}`;
      // Stacked: merged into the branch below, so on the base only once that branch reached it.
      const onBase =
        oid !== undefined &&
        !gitRun(store.repo, ['merge-base', '--is-ancestor', oid, `refs/remotes/origin/${base}`])
          .code;
      if (base && prBase && prBase !== base && !onBase)
        throw new WorkflowError(
          `Merge blocked: PR ${pr} merged into ${prBase} (not ${base}) at ${at.slice(0, 12)}, and ${base} doesn't hold it yet: it gets there when ${prBase} merges into ${base}. Tell the user, then once it is on ${base} run \`solo --repo ${shellQuote(store.repo)} --task ${shellQuote(store.name)} reconcile --found "PR ${pr} reached ${base} through ${prBase}"\`.`,
        );
      if (at === actual.head && review.head === at && !reviewProblems(review).length) {
        const by = 'GitHub, before this merge ran';
        data.merge_history = [
          ...(data.merge_history ?? []),
          {
            pr,
            head: at,
            reviewer: review.reviewer as string,
            by,
            status: 'verified',
            at: now(),
            after: evidence.pr,
          },
        ];
        data.evidence.push(evidence);
        Object.assign(data, { end_state: 'merged', updated_at: now() });
        store.save(data);
        return {
          ...evidence.pr,
          already_merged: true,
          next: `${merged}, the reviewed head, so nothing was merged now. Carry on with the steps after the merge: confirm the merged head, then every requested release, deployment and cleanup.`,
        };
      }
      const solo = `solo --repo ${shellQuote(store.repo)} --task ${shellQuote(store.name)}`;
      throw new WorkflowError(
        at === actual.head
          ? `Merge blocked: ${merged}, which no saved review covers: review what merged and tell the user what you found, then run \`${solo} reconcile --found "PR ${pr} merged at ${at.slice(0, 12)} outside solo merge"\`.`
          : `Merge blocked: ${merged}, not this checkout's ${actual.head.slice(0, 12)}: find out what merged and tell the user, then run \`${solo} reconcile --found "<what merged>"\`.`,
      );
    }
    // Judge the PR at its own head, so a checkout elsewhere is one reason, not three.
    if (evidence.head !== actual.head)
      reasons.push(
        headElsewhere(store.repo, pr, actual.head, evidence.head, basename(store.directory)),
      );
    // Commits pushed after the review, such as a fix, need their own review before merging.
    const unreviewed = review.head
      ? commitsAfter(store.repo, review.head, evidence.head)
      : undefined;
    const judged = gate(evidence.head, evidence, authorized, review).reasons;
    reasons.push(
      ...(unreviewed === undefined
        ? judged
        : [
            unreviewedCommits(review.head as string, unreviewed, evidence.head),
            ...judged.filter((reason) => reason !== 'review does not cover current HEAD'),
          ]),
    );
    const noRuns = missingRunsNext(store.repo, pr, evidence);
    if (noRuns) reasons.push(noRuns);
    // A stacked PR merges into the branch below it, not the base: merge the stack bottom up.
    if (base && prBase && prBase !== base) {
      const below = openPrs(store.repo, pr)?.find((item) => item.sameRepo && item.head === prBase);
      if (below)
        reasons.push(
          `PR ${pr} is stacked on PR ${below.number} (${prBase}): merge PR ${below.number} first, then retarget this one to ${base} and review its new head`,
        );
    }
    if (reasons.length) throw new WorkflowError(`Merge blocked: ${reasons.join('; ')}`);
    // Host protection rules remain authoritative; no admin/auto/force switches.
    const intent: MergeIntent = {
      pr,
      head: actual.head,
      reviewer: review.reviewer as string,
      status: 'started',
      at: now(),
    };
    const prior = data.merge_intent;
    if (prior?.status === 'verified') {
      // Saved by an older helper that kept verified merges in place; it is history.
      data.merge_history = [...(data.merge_history ?? []), prior];
      delete data.merge_intent;
    } else if (prior) {
      throw new WorkflowError('Prior merge intent exists; query provider before any repeat');
    }
    data.merge_intent = intent;
    store.save(data);
    const api = prApi(pr);
    // `sha` makes GitHub refuse the merge if the PR head moved since the checks were read.
    const call = (): string | null => {
      try {
        const completed = spawn(
          [
            'gh',
            'api',
            ...api.host,
            '--method',
            'PUT',
            `${api.prPath}/merge`,
            '-f',
            `merge_method=${method}`,
            '-f',
            `sha=${actual.head}`,
          ],
          store.repo,
          undefined,
          120_000,
        );
        return completed.code
          ? completed.stderr.trim().slice(-2000) || `exit ${completed.code}`
          : null;
      } catch (error) {
        return (error as Error).message;
      }
    };
    /** The PR as GitHub has it now, or why it couldn't be read. */
    const look = (): Json | string => {
      try {
        return viewPr(store.repo, pr);
      } catch (error) {
        return (error as Error).message.slice(-500);
      }
    };
    const mergedHere = (view: Json | string) =>
      typeof view === 'object' &&
      view?.state === 'MERGED' &&
      Boolean(view.mergeCommit) &&
      view.headRefOid === actual.head;
    let failure = call();
    const firstFailure = failure;
    let after: Json | string | undefined;
    if (failure !== null) {
      // A failed call may still have merged: read the PR once before deciding.
      after = look();
      const openAtHead =
        typeof after === 'object' && after?.state === 'OPEN' && after.headRefOid === actual.head;
      // An empty reply (gh: "unexpected end of JSON input") is GitHub dropping the answer, not a
      // refusal; with the PR still open at the checked head, one retry is safe.
      if (openAtHead && /unexpected end of JSON input|^exit \d+$|\bEOF\b/.test(failure)) {
        const retried = call();
        after = look();
        failure = retried === null ? null : `${failure}; retry: ${retried}`;
      }
      if (failure !== null && !mergedHere(after)) {
        // The provider may or may not have merged: require inspection, then `reconcile`.
        Object.assign(intent, { status: 'uncertain', error: failure });
        Object.assign(data, { end_state: 'needs_reconciliation', updated_at: now() });
        store.save(data);
        const solo = `solo --repo ${shellQuote(store.repo)} --task ${shellQuote(store.name)}`;
        const state =
          typeof after === 'object' && after
            ? after.state === 'OPEN' && after.headRefOid === actual.head
              ? `PR ${pr} reads as still open at the checked head ${actual.head.slice(0, 12)}: check it on GitHub, then run \`${solo} resume\` and \`${solo} reconcile --found "PR ${pr} still open at ${actual.head.slice(0, 12)}, not merged"\`, then \`solo merge ${pr}\` again`
              : after.state === 'MERGED'
                ? `PR ${pr} is merged${after.mergeCommit?.oid ? ` as ${String(after.mergeCommit.oid).slice(0, 12)}` : ''}, but at ${String(after.headRefOid).slice(0, 12)}, not the checked head ${actual.head.slice(0, 12)}: review what merged, then run \`${solo} resume\` and \`${solo} reconcile --found "<what merged>"\``
                : `PR ${pr} is ${String(after.state).toLowerCase()} at ${String(after.headRefOid).slice(0, 12)}: find out why, then run \`${solo} resume\` and \`${solo} reconcile --found "<what you found>"\``
            : `reading PR ${pr} afterwards failed too (${String(after).slice(0, 200)}): check it on GitHub, then run \`${solo} resume\` and \`${solo} reconcile --found "<what you found>"\``;
        throw new WorkflowError(
          `Merge did not confirm success (${failure.slice(0, 300)}). ${state}. Don't merge it any other way.`,
        );
      }
    }
    try {
      if (!mergedHere(after as Json | string)) after = viewPr(store.repo, pr);
      if (!mergedHere(after)) {
        throw new WorkflowError('Post-merge state unconfirmed; do not claim delivery');
      }
    } catch (error) {
      Object.assign(intent, { status: 'uncertain', error: (error as Error).message.slice(-2000) });
      Object.assign(data, { end_state: 'needs_reconciliation', updated_at: now() });
      store.save(data);
      throw new WorkflowError(`Post-merge state unconfirmed: ${reconcileSteps(store, data, pr)}`);
    }
    // A failed call that merged anyway is a merge; keep what the call said.
    if (firstFailure !== null) intent.error = firstFailure;
    Object.assign(intent, { status: 'verified', after });
    // The merge is the review record's proof of use; keep one for this head either way.
    // A record already saved for this head stays; otherwise the review this merge relied on is saved.
    try {
      saveReview(store.repo, review, Number.POSITIVE_INFINITY, undefined, false);
    } catch {}
    // A verified merge is finished history; only started/uncertain intents block a new merge.
    data.merge_history = [...(data.merge_history ?? []), intent];
    delete data.merge_intent;
    data.evidence.push(evidence);
    Object.assign(data, { end_state: 'merged', updated_at: now() });
    store.save(data);
    // PRs stacked on the merged branch now point at a branch that is done; name each next step.
    const headRef = evidence.pr?.headRefName as string | undefined;
    const fromHere =
      Boolean(evidence.pr?.headRepo) && evidence.pr.headRepo === evidence.pr.baseRepo;
    const open = headRef && fromHere ? openPrs(store.repo, pr) : null;
    const stacked =
      headRef && open
        ? open
            .filter((item) => item.base === headRef)
            .map((item) => ({
              pr: item.number,
              next: `retarget PR ${item.number} to ${prBase}, merge ${prBase} into its branch (no rebase or force-push), then review and check its new head before \`solo merge ${item.number}\``,
              retarget: `gh api -X PATCH ${prApi(pr).repoPath}/pulls/${item.number} -f base=${prBase}`,
            }))
        : [];
    return stacked.length ? { ...after, stacked_prs: stacked } : after;
  });
}

const BRANCH_NAME = /^[A-Za-z0-9][\w./-]*$/;

/** The remote's default branch: the local `<remote>/HEAD` symref a clone keeps, else asked. */
function defaultBranch(repo: string, remote: string): string {
  const local = gitRun(repo, ['symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`]);
  if (!local.code) return local.stdout.trim().slice(remote.length + 1);
  const listed = spawn(
    ['git', '-C', repo, 'ls-remote', '--symref', remote, 'HEAD'],
    undefined,
    undefined,
    60_000,
  );
  return /^ref:\s+refs\/heads\/(\S+)\s+HEAD$/m.exec(listed.stdout)?.[1] ?? '';
}

/**
 * Push HEAD to the current branch's upstream by that branch's own name, so a worktree branch named
 * differently from the remote branch it tracks still lands there (a bare `git push` is refused in
 * that case under push.default=simple, and the refusal is easy to miss in hook output). A branch
 * whose upstream is the base branch pushes to a same-named remote branch and tracks that. Never
 * forces, never pushes the base branch, and says `pushed` only once the remote tip reads back as
 * HEAD, whatever the push's exit code was.
 */
export function push(
  repo: string,
  baseBranch?: string,
  options: { to?: string; remote?: string } = {},
) {
  const head = git(repo, ['rev-parse', '--verify', 'HEAD^{commit}']);
  const local = git(repo, ['branch', '--show-current']);
  const config = (key: string) => gitRun(repo, ['config', '--get', key]).stdout.trim();
  const trackedRemote = local ? config(`branch.${local}.remote`) : '';
  const trackedRef = local ? config(`branch.${local}.merge`) : '';
  const tracked =
    Boolean(trackedRemote) && trackedRemote !== '.' && trackedRef.startsWith('refs/heads/');
  const remote = options.remote ?? (tracked ? trackedRemote : 'origin');
  const trackedBranch = tracked ? trackedRef.slice('refs/heads/'.length) : '';
  const base = baseBranch ?? defaultBranch(repo, remote);
  // `git switch -c feature origin/main` tracks the base branch; a task branch never pushes there,
  // so it goes to a remote branch of its own name, which becomes its upstream.
  const offBase =
    !options.to && Boolean(base) && trackedBranch === base && Boolean(local) && local !== base;
  const branch = options.to ?? (offBase ? local : trackedBranch || local);
  if (!branch) throw new WorkflowError('Detached HEAD: name the remote branch with --to');
  if (
    !BRANCH_NAME.test(branch) ||
    gitRun(repo, ['check-ref-format', `refs/heads/${branch}`]).code
  ) {
    throw new WorkflowError(`Not a usable branch name: ${JSON.stringify(branch)}`);
  }
  if (!git(repo, ['remote']).split('\n').includes(remote)) {
    throw new WorkflowError(`No remote named ${JSON.stringify(remote)}`);
  }
  if (base && branch === base) {
    throw new WorkflowError(
      `Refusing to push ${branch}: it is the base branch, which changes only through a merged PR`,
    );
  }
  const tip = (): string | null => {
    const listed = spawn(
      ['git', '-C', repo, 'ls-remote', '--heads', remote, `refs/heads/${branch}`],
      undefined,
      undefined,
      60_000,
    );
    if (listed.code) {
      throw new WorkflowError(`Remote ${remote} unreachable: ${listed.stderr.trim()}`);
    }
    return listed.stdout.split(/\s+/)[0] || null;
  };
  const before = tip();
  const setUpstream = Boolean(local) && (!tracked || offBase);
  const note = offBase
    ? `${local} tracked ${remote}/${base}, the base branch; pushed to ${remote}/${branch} instead and made it the upstream`
    : undefined;
  const result = {
    remote,
    branch,
    head,
    before,
    after: before,
    status: 'up-to-date',
    ...(note && { note }),
  };
  if (before === head) {
    if (offBase) git(repo, ['config', `branch.${local}.merge`, `refs/heads/${branch}`]);
    return result;
  }
  let pushed: ReturnType<typeof spawn>;
  try {
    // Hooks such as a pre-push check run inside this call, so give them time.
    pushed = spawn(
      [
        'git',
        '-C',
        repo,
        'push',
        ...(setUpstream ? ['--set-upstream'] : []),
        remote,
        `HEAD:refs/heads/${branch}`,
      ],
      undefined,
      undefined,
      600_000,
    );
  } catch (error) {
    throw new WorkflowError(
      `${(error as Error).message}; the remote may or may not have moved. Run push again: it reads the remote first`,
    );
  }
  if (pushed.code) {
    // Git passes a pre-push hook's stdout through on its own stdout, so keep a tail of each stream:
    // the hook's lines say why, Git's last line only says that the push failed. Redact before
    // trimming, so a cut can't split a token or path out of the pattern that hides it.
    const tail = (text: string) =>
      safeText(text.trim()).split('\n').slice(-20).join('\n').slice(-1000);
    const detail = [pushed.stdout, pushed.stderr].map(tail).filter(Boolean).join('\n');
    const blocked = proxyRefusal(`${pushed.stdout}\n${pushed.stderr}`);
    throw new WorkflowError(
      `Push refused (exit ${pushed.code}):\n${detail}${blocked ? `\nnext: ${blocked}` : ''}`,
    );
  }
  const after = tip();
  if (after !== head) {
    throw new WorkflowError(
      `Push unconfirmed: ${remote}/${branch} is at ${after ?? 'no such branch'}, HEAD is ${head}`,
    );
  }
  return { ...result, after, status: 'pushed', upstream_set: setUpstream };
}

/** Signs that a session's network proxy, not the host itself, refused a request. */
const PROXY_REFUSAL = [
  /host not in allowlist/i,
  /agent[- ]proxy/i,
  /no rule or network setting allows/i,
  /ERR_PROXY_TUNNEL/,
  /proxy refused/i,
  /CONNECT tunnel failed, response 40[37]/i,
  /\bproxy\b[^\n]{0,80}\b40[37]\b|\b40[37]\b[^\n]{0,80}\bproxy\b/i,
];

/**
 * The next step when a hook or push failed because the session's network policy refused a host,
 * naming the hosts the output mentions, or undefined when nothing points at the proxy. A hook
 * that needs a blocked host is fixed by allowing the host, never by skipping the hook.
 */
export function proxyRefusal(output: string): string | undefined {
  if (!PROXY_REFUSAL.some((re) => re.test(output))) return undefined;
  const hosts = [
    ...new Set(
      [...output.matchAll(/\bhttps?:\/\/([a-z0-9.-]+\.[a-z]{2,})(?=[:/\s'"]|$)/gi)]
        .map((match) => (match[1] ?? '').toLowerCase())
        .filter((host) => !['127.0.0.1', 'localhost'].includes(host)),
    ),
  ].slice(0, 5);
  const named = hosts.length ? ` (${hosts.join(', ')})` : '';
  return `the output shows the session's network proxy refusing a host${named}, so a hook or the push couldn't reach it. Allow that host in the session's network settings (or ask the user to), then run solo push again; never skip or turn off the hook.`;
}

/** The commit a worktree starts from; a ref that isn't one names the remote's default branch. */
export function worktreeStart(repo: string, ref: string): string {
  const found = gitRun(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  if (!found.code) return found.stdout.trim();
  const head = gitRun(repo, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
  throw new WorkflowError(
    `worktree: --ref ${ref} isn't a commit in this repository; ${
      head.code
        ? "origin's default branch isn't known here: run `git remote set-head origin --auto`, then use origin/HEAD"
        : `origin's default branch is ${head.stdout.trim()}: pass --ref ${head.stdout.trim()}`
    }`,
  );
}

/** Lockfiles and the command that installs exactly what each one pins. */
const INSTALLS: [string, string][] = [
  ['package-lock.json', 'npm ci'],
  ['pnpm-lock.yaml', 'pnpm install --frozen-lockfile'],
  ['yarn.lock', 'yarn install --frozen-lockfile'],
  ['bun.lock', 'bun install --frozen-lockfile'],
  ['bun.lockb', 'bun install --frozen-lockfile'],
  ['uv.lock', 'uv sync --locked'],
  ['poetry.lock', 'poetry install'],
  ['Gemfile.lock', 'bundle install'],
];

/**
 * What to run in a new worktree before building or pushing: it has the files but no installed
 * packages, so a pre-push hook that runs the project's tools fails (exit 127) until they are.
 */
export function installNext(path: string): string | undefined {
  const commands = INSTALLS.filter(([lockfile]) => existsSync(join(path, lockfile))).map(
    ([, command]) => command,
  );
  if (!commands.length) return undefined;
  return `Install packages in ${path} before building, testing or pushing (a pre-push hook may need them), with the output visible, and check it succeeded: ${[...new Set(commands)].map((c) => `\`${c}\``).join(', then ')}.`;
}

export function createWorktree(store: Store, destination: string, ref: string): OwnedWorktree {
  const path = resolve(destination);
  if (existsSync(path)) throw new WorkflowError('Task worktree destination must not exist');
  const oid = worktreeStart(store.repo, ref);
  return store.writer(() => {
    const data = store.load();
    const record: OwnedWorktree = {
      path,
      created_from: oid,
      status: 'creating',
      at: now(),
      creation_token: crypto.randomUUID().replaceAll('-', ''),
    };
    data.owned_worktrees.push(record);
    store.save(data);
    git(store.repo, ['worktree', 'add', '--detach', path, oid]);
    // .native, as Git does, writes the drive letter and folder names in their real case on Windows.
    record.path = realpathSync.native(path);
    const admin = git(record.path, ['rev-parse', '--path-format=absolute', '--git-dir']);
    writeFileSync(join(admin, 'solo-workflow-owner'), record.creation_token, 'ascii');
    record.status = 'created';
    // The task now works in its worktree; later commands run with --repo pointing there.
    Object.assign(data, { snapshot: inventory(record.path), updated_at: now() });
    store.save(data);
    return record;
  });
}

/** A `solo` command line for a refusal, with the task given when one was. */
function soloCommand(argv: string[], task?: string): string {
  return `\`solo ${[...argv, ...(task ? ['--task', task] : [])].map(shellQuote).join(' ')}\``;
}

/** Folders that only hold package installs, build output or caches, rebuilt from the branch. */
const REBUILDABLE = new Set([
  'node_modules',
  '.pnpm-store',
  'dist',
  '.output',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.astro',
  '.vercel',
  '.turbo',
  '.parcel-cache',
  '.vite',
  'coverage',
  'storybook-static',
  'target',
  '__pycache__',
  '.venv',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  '.tox',
]);

/** Folders that only hold installed packages. */
const PACKAGES = new Set(['node_modules', '.pnpm-store']);

/** Files kept wherever they sit outside installed packages: local settings, secrets and databases are never rebuilt. */
const KEPT = /(^|\/)\.env[^/]*$|\.(sqlite3?|db)$/;

/** Whether an ignored path sits in a package install, build output or cache folder. */
function rebuildable(path: string): boolean {
  const parts = path.replace(/^"|"$/g, '').split('/');
  // Installed packages are never local data, even a fixture named like one.
  if (parts.slice(0, -1).some((part) => PACKAGES.has(part))) return true;
  if (KEPT.test(parts.join('/'))) return false;
  return (
    parts.slice(0, -1).some((part) => REBUILDABLE.has(part)) || /\.(tsbuildinfo|pyc)$/.test(path)
  );
}

export function cleanupWorktree(
  store: Store,
  destination: string,
  preservedRef: string,
  task?: string,
): OwnedWorktree {
  const path = existsSync(destination) ? realpathSync.native(destination) : resolve(destination);
  const adopt = soloCommand(['worktree', '--adopt', path], task);
  return store.writer(() => {
    const data = store.load();
    // A worktree adopted again after its first record went stale has a newer, owning record.
    const recorded = data.owned_worktrees.filter(
      (item) => item.path === path && item.status === 'created',
    );
    const owned = recorded.find(owns) ?? recorded[0];
    if (path === store.root()) {
      throw new WorkflowError(
        "Cleanup limited to this task's recorded worktrees, and it can't remove the checkout it " +
          `runs from. Run it from the original checkout; if Solo didn't create this worktree, run ${soloCommand(['worktree', '--adopt', path])} there first.`,
      );
    }
    if (!owned || lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      const holder = owned ? undefined : store.ownerElsewhere(path)?.name;
      if (holder)
        throw new WorkflowError(
          `Task '${store.name}' has no record of ${path}; task '${holder}' holds it. Run ` +
            `${soloCommand(['cleanup', path, '--preserved-ref', preservedRef], holder)} instead.`,
        );
      throw new WorkflowError(
        `Cleanup limited to this task's recorded worktrees, and task '${store.name}' has no record of ${path}. ` +
          `If the worktree is this task's to remove, record it with ${adopt} from this checkout, then run cleanup again.`,
      );
    }
    const before = inventory(path);
    if (!owns(owned))
      throw new WorkflowError('Worktree creation identity changed; preserve replacement worktree');
    // Includes ignored files: they may contain valuable local artifacts. Package installs and
    // build output are rebuilt from the branch, so they never hold the worktree back.
    const entries = git(path, ['status', '--porcelain', '--untracked-files=all', '--ignored'])
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !(line.startsWith('!! ') && rebuildable(line.slice(3))));
    if (entries.length) {
      const sample = entries.slice(0, 3).join(', ');
      const more = entries.length > 3 ? ', ...' : '';
      const ignoredOnly = entries.every((line) => line.startsWith('!! '));
      throw new WorkflowError(
        `Worktree has tracked, untracked or ignored work; preserve first (${sample}${more})` +
          (ignoredOnly
            ? `. They're all ignored files: if none is worth keeping, \`git -C ${shellQuote(path)} clean -fdX\` deletes them, then run cleanup again.`
            : ''),
      );
    }
    const durableRef = git(store.repo, ['rev-parse', '--symbolic-full-name', preservedRef]);
    if (
      preservedRef === 'HEAD' ||
      (!durableRef.startsWith('refs/heads/') && !durableRef.startsWith('refs/tags/'))
    ) {
      const remoteHint = durableRef.startsWith('refs/remotes/')
        ? ` (got remote-tracking ref ${preservedRef}; pass a local branch such as main)`
        : '';
      throw new WorkflowError(
        `Preservation requires a named local branch or tag, not HEAD or a SHA${remoteHint}`,
      );
    }
    const target = git(store.repo, ['rev-parse', '--verify', `${durableRef}^{commit}`]);
    if (!isPreservedIn(store.repo, before.head, target)) {
      throw new WorkflowError(
        `Worktree HEAD ${before.head} is not contained in ${durableRef}; anchor its commits before cleanup`,
      );
    }
    git(store.repo, ['worktree', 'remove', path]);
    const listing = git(store.repo, ['worktree', 'list', '--porcelain']);
    // Match whole `worktree <path>` lines under either spelling of the path, so a sibling such as
    // <path>-2 never trips the check.
    const slash = (item: string) => item.replaceAll('\\', '/');
    const spellings = new Set([path, resolve(destination)].map(slash));
    const listed = listing.split('\n').map((line) => slash(line.replace(/^worktree /, '')));
    if (existsSync(path) || listed.some((item) => spellings.has(item))) {
      throw new WorkflowError('Cleanup postcondition failed');
    }
    if (git(store.repo, ['rev-parse', `${durableRef}^{commit}`]) !== target) {
      throw new WorkflowError(
        'Preservation reference changed during cleanup; investigate immediately',
      );
    }
    Object.assign(owned, { status: 'removed', preserved_at: target, removed_at: now() });
    store.save(data);
    return owned;
  });
}

/**
 * Record an existing linked worktree of this repository in the task, so `cleanup` can remove it
 * with all its proofs. Writes the ownership marker when the worktree has none. Adopting a worktree
 * the task already holds returns its record unchanged.
 */
export function adoptWorktree(store: Store, destination: string): OwnedWorktree {
  const given = resolve(destination);
  if (lstatSync(given, { throwIfNoEntry: false })?.isSymbolicLink())
    throw new WorkflowError(`${given} is a symlink; adopt the worktree by its real path`);
  if (!existsSync(given)) throw new WorkflowError(`No worktree at ${given}`);
  const path = realpathSync.native(given);
  if (path === store.root()) {
    throw new WorkflowError(
      `Run adopt from the checkout that will clean up ${path}, not from inside it`,
    );
  }
  return store.writer(() => {
    const data = store.load();
    /** Retire this task's older records of the path, whose worktree was replaced. */
    const supersede = (current: OwnedWorktree) => {
      for (const item of data.owned_worktrees)
        if (
          item !== current &&
          item.path === path &&
          (item.status === 'created' || item.status === 'adopting')
        )
          item.status = 'superseded';
    };
    const rows = worktrees(store.repo);
    const at = rows.findIndex(
      (row) => existsSync(row.path) && realpathSync.native(row.path) === path,
    );
    const row = rows[at];
    if (!row) throw new WorkflowError(`${path} isn't a worktree of this repository`);
    if (at === 0 || row.bare)
      throw new WorkflowError(`${path} is the main checkout; only linked worktrees can be adopted`);
    if (row.broken) throw new WorkflowError(worktreeWarnings([row])[0] as string);
    if (row.locked) {
      const reason = row.locked === true ? 'no reason given' : `reason: ${row.locked}`;
      throw new WorkflowError(
        `${path} is locked (${reason}), so cleanup couldn't remove it. Leave it to whatever locked it; ` +
          `once that's done, \`git worktree unlock ${shellQuote(path)}\` lets you adopt it.`,
      );
    }
    const held = data.owned_worktrees.find(
      (item) => item.path === path && item.status === 'created' && owns(item),
    );
    if (held) return held;
    const other = store.ownerElsewhere(path);
    if (other) {
      const { name, data: owner, entry } = other;
      if (!existsSync(owner.repo)) {
        throw new WorkflowError(
          `${path} belongs to task '${name}', but that task's checkout ${owner.repo} is gone, so ` +
            `its record can't be used. Check ${path} for work its branch or tag doesn't hold ` +
            `(uncommitted, untracked or ignored files, unpushed commits), then remove it with \`git worktree remove ${shellQuote(path)}\`.`,
        );
      }
      const renew = owns(entry)
        ? ''
        : ` Its record no longer matches the worktree there: from ${owner.repo}, run ${soloCommand(['worktree', '--adopt', path], name)} to renew it first.`;
      throw new WorkflowError(
        `${path} belongs to task '${name}'; clean it up under that task from ${owner.repo} with ` +
          `${soloCommand(['cleanup', path, '--preserved-ref', 'BRANCH_OR_TAG'], name)}.${renew}`,
      );
    }
    const working = store.workingIn(path);
    if (working.length) {
      const finish = working
        .map((name) =>
          soloCommand(
            [
              '--repo',
              path,
              'checkpoint',
              'finish',
              '--next',
              'Clean up the worktree',
              '--acceptance',
              'Work merged or preserved',
            ],
            name,
          ),
        )
        .join(', ');
      throw new WorkflowError(
        `Task ${working.map((name) => `'${name}'`).join(', ')} is still working in ${path}. ` +
          `Leave the worktree to it. If that work is done (merged, or preserved on a branch), mark it finished with ${finish}, then adopt again.`,
      );
    }
    const marker = ownerMarker(path);
    if (marker.token !== null) {
      // A marker this task wrote before an interrupted adopt finishes that adopt.
      const pending = data.owned_worktrees.find(
        (item) => item.path === path && item.creation_token === marker.token,
      );
      if (!pending) {
        throw new WorkflowError(
          `${path} carries another Solo task's ownership marker; leave it to that task`,
        );
      }
      supersede(pending);
      pending.status = 'created';
      store.save(data);
      return pending;
    }
    const record: OwnedWorktree = {
      path,
      created_from: row.head ?? git(path, ['rev-parse', 'HEAD']),
      status: 'adopting',
      at: now(),
      creation_token: crypto.randomUUID().replaceAll('-', ''),
      adopted: true,
    };
    data.owned_worktrees.push(record);
    supersede(record);
    store.save(data);
    writeFileSync(marker.path, record.creation_token, { encoding: 'ascii', flag: 'wx' });
    record.status = 'created';
    data.updated_at = now();
    store.save(data);
    return record;
  });
}
