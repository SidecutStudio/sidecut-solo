// `--serve`: a read-only JSON view of one checkout for Sidecut Desk, on 127.0.0.1:8780. It reads
// only local Git and Solo's own records: no fetch, no GitHub, no writes. Each section stands on its
// own, so a read that fails says why in that section and the rest still answer.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve, sep } from 'node:path';
import {
  type Branch,
  commonDir,
  git,
  gitRun,
  inventory,
  mergedBranches,
  shellQuote,
  type Worktree,
} from '../helper/git/git.ts';
import { pluginRoot } from '../helper/git/paths.ts';
import { finished, type Task, unstartedMerge } from '../helper/git/state.ts';
import { commitsAfter, type Review } from '../helper/review/reviews.ts';
import { load } from '../helper/settings/config.ts';
import { retiredNames } from '../helper/settings/names.ts';

export const PORT = 8780; // Reserved in Sidecut Home's local-services/ports.toml.
const RECENT_DAYS = 14;
const SAFE = new Set(['ancestor', 'squash-merged', 'content-in-target']);

type Unknown = { unknown: string };
const section = <T>(read: () => T): T | Unknown => {
  try {
    return read();
  } catch (error) {
    return { unknown: (error as Error).message || 'the read failed' };
  }
};

/** Where landed work sits: origin/<base_branch>, else origin/main, else the local base. */
function baseRef(root: string, base: string): string | null {
  for (const ref of [`origin/${base}`, base]) {
    if (!gitRun(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).code) return ref;
  }
  return null;
}

function fetchedAt(root: string): string | null {
  const file = join(commonDir(root), 'FETCH_HEAD');
  return existsSync(file) ? statSync(file).mtime.toISOString() : null;
}

/** Unfinished task records touched in the last two weeks. */
function tasks(root: string) {
  const dir = join(commonDir(root), 'solo-workflow');
  if (!existsSync(dir)) return [];
  const since = Date.now() - RECENT_DAYS * 86_400_000;
  const rows = [];
  for (const id of readdirSync(dir).sort()) {
    const file = join(dir, id, 'task.json');
    if (!existsSync(file)) continue;
    let data: Task;
    try {
      data = JSON.parse(readFileSync(file, 'utf8')) as Task;
    } catch {
      rows.push({ id, unknown: "the record couldn't be read" });
      continue;
    }
    if (finished(data) || unstartedMerge(data)) continue;
    if (Date.parse(data.updated_at) < since) continue;
    const pr = Number(data.merge_intent?.pr);
    rows.push({
      id,
      goal: data.goal,
      phase: data.phase,
      nextAction: data.next_action || null,
      branch: data.snapshot?.branch ?? null,
      pr: Number.isInteger(pr) && pr > 0 ? pr : null,
      updatedAt: data.updated_at,
    });
  }
  return rows;
}

function couldBeLost(branches: Branch[], trees: Worktree[]) {
  const rows: Record<string, unknown>[] = [];
  for (const b of branches) {
    if (b.sync === 'no upstream') rows.push({ kind: 'no-upstream', branch: b.branch });
    else if (b.sync === 'upstream gone') rows.push({ kind: 'upstream-gone', branch: b.branch });
    else if (b.ahead) rows.push({ kind: 'unpushed', branch: b.branch, commits: b.ahead });
  }
  for (const t of trees) {
    const files = t.files ? t.files.changed + t.files.untracked : 0;
    if (files) rows.push({ kind: 'dirty-worktree', worktree: t.path, branch: t.branch, files });
  }
  return rows;
}

/** Saved reviews, newest first per branch, from Solo's review folder. */
function savedReviews(root: string): Map<string, Review[]> {
  const dir = join(commonDir(root), 'solo-reviews');
  const byBranch = new Map<string, Review[]>();
  if (!existsSync(dir)) return byBranch;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    let review: Review;
    try {
      review = JSON.parse(readFileSync(join(dir, name), 'utf8')) as Review;
    } catch {
      continue;
    }
    review.head ??= name.slice(0, -5);
    if (!review.branch) continue;
    byBranch.set(review.branch, [...(byBranch.get(review.branch) ?? []), review]);
  }
  for (const list of byBranch.values())
    list.sort((a, b) => Date.parse(b.at ?? '') - Date.parse(a.at ?? ''));
  return byBranch;
}

/** Each branch's newest review on its own line of commits, and whether the branch moved since. */
function reviews(root: string, branches: Branch[], base: string | null) {
  const saved = savedReviews(root);
  const rows = [];
  for (const b of branches) {
    if (base && !gitRun(root, ['merge-base', '--is-ancestor', b.tip, base]).code) continue;
    const review = (saved.get(b.branch) ?? []).find(
      (r) =>
        r.head === b.tip ||
        (r.head && !gitRun(root, ['merge-base', '--is-ancestor', r.head, b.tip]).code),
    );
    if (!review?.head) continue;
    const blocking = review.blocking_findings;
    rows.push({
      branch: b.branch,
      head: b.tip,
      reviewedHead: review.head,
      level: review.level ?? null,
      blocking: typeof blocking === 'number' ? blocking : null,
      moved: review.head !== b.tip,
      commitsAfter: review.head === b.tip ? 0 : (commitsAfter(root, review.head, b.tip) ?? null),
      at: review.at ?? null,
    });
  }
  return rows;
}

/** Branches and worktrees Solo can prove are in the base, as of the last fetch. */
function cleanup(
  root: string,
  base: string | null,
  baseBranch: string,
  branches: Branch[],
  trees: Worktree[],
) {
  if (!base) throw new Error(`no ${baseBranch} or origin/${baseBranch} to compare against`);
  const checkedOut = new Map(trees.map((t) => [t.branch, t]));
  const proven: string[] = [];
  const skipped: string[] = [];
  for (const b of branches) {
    if (b.branch === baseBranch) continue;
    try {
      const row = mergedBranches(root, base, [b]).branches[0];
      if (row && SAFE.has(row.status)) proven.push(b.branch);
    } catch {
      skipped.push(b.branch);
    }
  }
  const worktrees = trees
    .filter((t) => !t.current && t.branch && proven.includes(t.branch))
    .filter((t) => t.files && t.files.changed + t.files.untracked === 0)
    .map((t) => ({ path: t.path, branch: t.branch }));
  const deletable = proven.filter((name) => !checkedOut.has(name));
  const helper = join(pluginRoot, 'scripts', 'solo');
  return {
    base,
    fetchedAt: fetchedAt(root),
    branches: deletable,
    worktrees,
    ...(skipped.length ? { notChecked: skipped } : {}),
    command: deletable.length
      ? `sh ${shellQuote(helper)} --repo ${shellQuote(root)} delete-merged --into ${base} ${deletable.map(shellQuote).join(' ')}`
      : null,
    skill: 'solo-ship',
  };
}

/** Everything Desk shows for one checkout. */
export function workOf(repo: string) {
  const root = realpathSync(git(repo, ['rev-parse', '--show-toplevel']));
  const settings = section(() => load(root));
  const baseBranch = 'config' in settings ? String(settings.config.base_branch ?? 'main') : 'main';
  const inv = section(() => inventory(root));
  const base = section(() => baseRef(root, baseBranch));
  const branches = 'unknown' in inv ? null : inv.branches;
  const trees = 'unknown' in inv ? null : inv.worktrees;
  const needsInventory = (): never => {
    throw new Error(`Git state couldn't be read: ${(inv as Unknown).unknown}`);
  };
  return {
    version: 1,
    repo: root,
    at: new Date().toISOString(),
    setup:
      'unknown' in settings
        ? settings
        : {
            needed: settings.setup_needed,
            newSettings: (settings.new_settings ?? []).map((s) => s.key),
            // Checking pins asks each host for its model list, which this read-only view doesn't.
            staleSettings: { unknown: 'run solo config, which reads each host’s model list' },
            problems: settings.problems,
          },
    retiredNames: section(() =>
      retiredNames(root).findings.map((f) => ({
        file: f.file,
        line: f.line,
        old: f.found,
        now: f.use,
      })),
    ),
    tasks: section(() => tasks(root)),
    couldBeLost: section(() =>
      branches && trees ? couldBeLost(branches, trees) : needsInventory(),
    ),
    reviews: section(() =>
      branches ? reviews(root, branches, typeof base === 'string' ? base : null) : needsInventory(),
    ),
    cleanup: section(() =>
      branches && trees
        ? cleanup(root, typeof base === 'string' ? base : null, baseBranch, branches, trees)
        : needsInventory(),
    ),
  };
}

/** The folder every repo must sit in: SIDECUT_DEVELOPER_DIR, else ~/Developer. */
function checkoutFolder(): string {
  const dir = process.env.SIDECUT_DEVELOPER_DIR || join(homedir(), 'Developer');
  try {
    return realpathSync(dir);
  } catch {
    return resolve(dir);
  }
}

/** The checkout a request names, or why it can't be read. */
function requestedRepo(value: string | null, folder = checkoutFolder()): string | Error {
  if (!value || !isAbsolute(value)) return new Error('Give repo as an absolute path.');
  let path: string;
  try {
    path = realpathSync(value);
  } catch {
    return new Error(`No folder at ${value}.`);
  }
  if (path !== folder && !path.startsWith(`${folder}${sep}`))
    return new Error(`Only checkouts inside ${folder} can be read.`);
  if (!statSync(path).isDirectory()) return new Error(`${value} isn't a folder.`);
  return path;
}

const json = (
  status: number,
  body: unknown,
  extra: Record<string, string> = {},
): { status: number; body: string; headers: Record<string, string> } => ({
  status,
  body: JSON.stringify(body),
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
});

/** One request's answer: loopback Host only, GET and HEAD only, no route that changes anything. */
export function answer(
  method: string,
  url: string,
  host: string | undefined,
  port: number,
  folder?: string,
) {
  const allowed = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  if (!host || !allowed.has(host)) return json(403, { error: 'Forbidden host.' });
  if (method !== 'GET' && method !== 'HEAD')
    return json(405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD' });
  const parsed = new URL(url, `http://${host}`);
  if (parsed.pathname === '/health') return json(200, { ok: true });
  if (parsed.pathname === '/api/work') {
    const repo = requestedRepo(parsed.searchParams.get('repo'), folder);
    if (repo instanceof Error) return json(400, { error: repo.message });
    try {
      return json(200, workOf(repo));
    } catch (error) {
      return json(400, { error: `Not a Git checkout: ${(error as Error).message}` });
    }
  }
  return json(404, { error: 'Not found.' });
}

/** Serves the routes on 127.0.0.1 until stopped. */
export function servePage(port = PORT): Server {
  const server = createServer((req, res) => {
    // Desk calls from its own server, not a browser, so it sends no Origin; a browser page that
    // does is refused, so no other site can read this.
    if (req.headers.origin) {
      res.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Forbidden origin.' }));
      return;
    }
    const actual = (server.address() as { port: number } | null)?.port ?? port;
    const out = answer(req.method ?? 'GET', req.url ?? '/', req.headers.host, actual);
    res.writeHead(out.status, out.headers);
    res.end(req.method === 'HEAD' ? undefined : out.body);
  });
  return server.listen(port, '127.0.0.1');
}
