// What a merge publishes. When merging publishes (publication effect `automatic`), the runs the
// merge commit starts on GitHub, such as a release or a tag, are still owed after the merge: a
// merge that `solo merge`, `solo automerge` or `solo wait-merge` saw writes
// solo-handoffs/publish-<n>.json under the Git common directory, and the turn guard holds the turn
// on it as it does on a handoff. `solo wait-runs COMMIT` waits until every workflow run for that
// commit has finished and no new one has started for a while (a release that runs after the
// checks starts only once they finish), names their results and clears the record. While it runs
// it marks itself as the record's waiter, so the turn may end.
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { commonDir, git, spawn, WorkflowError } from '../git/git.ts';
import { atomicJson, now } from '../git/state.ts';

const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
/** How long past its announced end a waiter still counts, for the poll in flight. */
const GRACE_MS = 60_000;

type Publication = {
  ref?: string;
  merge_commit?: string;
  worktree?: string;
  waiter?: { pid: number; at: string; until?: string };
  [key: string]: unknown;
};

type Run = { name: string; status: string; conclusion: string; event: string; url: string };

export type RunsResult = {
  status: 'runs-passed' | 'runs-failed' | 'no-runs' | 'timeout';
  commit: string;
  runs: Run[];
  next: string;
};

const handoffDir = (repo: string) => join(commonDir(repo), 'solo-handoffs');

function read(path: string): Publication {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Publication;
  } catch {
    return {};
  }
}

/**
 * Notes a merge whose commit publishes, for the turn guard, and says to wait on its runs. Returns
 * the outcome unchanged unless it merged, publishing is `automatic` and the merge commit is known.
 */
export function notePublishing<T extends object>(
  repo: string,
  outcome: T,
  effect: string | undefined,
): T | (T & { publishing: string; next: string }) {
  const seen = outcome as {
    status?: unknown;
    state?: unknown;
    already_merged?: unknown;
    merge_commit?: unknown;
    mergeCommit?: { oid?: unknown } | null;
    pr?: unknown;
    number?: unknown;
    next?: unknown;
  };
  const merged =
    seen.status === 'merged' || seen.state === 'MERGED' || seen.already_merged === true;
  const commit = String(seen.merge_commit ?? seen.mergeCommit?.oid ?? '');
  const pr = String(seen.pr ?? seen.number ?? '');
  if (effect !== 'automatic' || !merged || !SHA.test(commit) || !/^[1-9][0-9]*$/.test(pr))
    return outcome;
  atomicJson(join(handoffDir(repo), `publish-${pr}.json`), {
    ref: pr,
    merge_commit: commit,
    worktree: git(repo, ['rev-parse', '--show-toplevel']),
    at: now(),
    blocks: 0,
  });
  const step = `Merging publishes: run \`solo wait-runs ${commit}\` to wait for the runs its merge commit started (a release, a tag), then confirm each requested release, tag, asset and deployment.`;
  const before = typeof seen.next === 'string' ? `${seen.next} ` : '';
  return { ...outcome, publishing: commit, next: `${before}${step}` };
}

function runsFor(repo: string, commit: string): Run[] {
  const listed = spawn(
    [
      ...['gh', 'run', 'list', '--commit', commit, '--limit', '100'],
      ...['--json', 'name,status,conclusion,event,url'],
    ],
    repo,
    undefined,
    60_000,
  );
  if (listed.code)
    throw new WorkflowError(
      `wait-runs: GitHub's runs for ${commit.slice(0, 12)} couldn't be read: ${(listed.stderr || listed.stdout).trim().slice(0, 300)}`,
    );
  const runs = JSON.parse(listed.stdout || '[]') as Partial<Run>[];
  return runs.map((run) => ({
    name: String(run.name ?? ''),
    status: String(run.status ?? ''),
    conclusion: String(run.conclusion ?? ''),
    event: String(run.event ?? ''),
    url: String(run.url ?? ''),
  }));
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** This repo's records that wait on `commit`'s runs. */
function recordsFor(repo: string, commit: string): string[] {
  const dir = handoffDir(repo);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /^publish-[1-9][0-9]*\.json$/.test(name))
    .map((name) => join(dir, name))
    .filter((path) => read(path).merge_commit === commit);
}

/**
 * Waits for every workflow run on `commit` to finish, with no new one for `settleS` seconds, for at
 * most `timeoutS`. With none at all after `settleS`, the commit started none.
 */
export async function waitRuns(
  repo: string,
  commit: string,
  timeoutS: number,
  intervalS: number,
  settleS: number,
): Promise<RunsResult> {
  if (!SHA.test(commit)) throw new WorkflowError('wait-runs: give the merge commit as a full SHA');
  if (!(timeoutS > 0) || !(intervalS > 0) || !(settleS >= 0))
    throw new WorkflowError('--timeout and --interval must be positive and --settle not negative');
  const started = Date.now();
  const deadline = started + timeoutS * 1000;
  const paths = recordsFor(repo, commit);
  const until = new Date(deadline + GRACE_MS).toISOString();
  for (const path of paths)
    atomicJson(path, { ...read(path), waiter: { pid: process.pid, at: now(), until } });
  const finish = () => {
    for (const path of paths) rmSync(path, { force: true });
  };
  let quietSince = started;
  let seen = '';
  try {
    for (;;) {
      const runs = runsFor(repo, commit);
      const open = runs.filter((run) => run.status !== 'completed');
      // Any change, a run finishing or a new one starting, restarts the quiet time.
      const state = JSON.stringify(runs.map((run) => [run.name, run.status, run.conclusion]));
      if (state !== seen || open.length) quietSince = Date.now();
      seen = state;
      const settled = !open.length && Date.now() - quietSince >= settleS * 1000;
      if (settled && !runs.length) {
        finish();
        return {
          status: 'no-runs',
          commit,
          runs,
          next: `GitHub started no workflow run for ${commit.slice(0, 12)}. Check whatever publishes outside GitHub Actions, then confirm each requested release, tag and deployment.`,
        };
      }
      if (settled) {
        finish();
        const failed = runs.filter(
          (run) => !['success', 'skipped', 'neutral'].includes(run.conclusion),
        );
        return failed.length
          ? {
              status: 'runs-failed',
              commit,
              runs,
              next: `${failed.map((run) => `${run.name} (${run.conclusion || run.status})`).join(', ')} didn't pass on the merge commit: read ${failed.length > 1 ? 'their logs' : 'its log'} (${failed.map((run) => run.url).join(', ')}) and tell the user what didn't publish.`,
            }
          : {
              status: 'runs-passed',
              commit,
              runs,
              next: 'Every run the merge commit started passed. A passing run proves no release on its own: confirm each requested release, tag, asset and deployment.',
            };
      }
      if (Date.now() + intervalS * 1000 > deadline)
        return {
          status: 'timeout',
          commit,
          runs,
          next: open.length
            ? `Still running: ${open.map((run) => run.name).join(', ')}. Run solo wait-runs ${commit} again to keep waiting.`
            : `Every run has finished, but a later one may still start. Run solo wait-runs ${commit} again to be sure.`,
        };
      await sleep(intervalS * 1000);
    }
  } finally {
    for (const path of paths) {
      if (!existsSync(path)) continue;
      const record = read(path);
      if (record.waiter?.pid === process.pid) {
        delete record.waiter;
        atomicJson(path, record);
      }
    }
  }
}
