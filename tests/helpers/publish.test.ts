// What a merge publishes: a merge with publication effect `automatic` leaves a record the turn
// guard holds on, and `solo wait-runs` waits for the runs its merge commit started, then clears it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { notePublishing } from '../../src/helper/delivery/publish.ts';
import { cli, fakeGh, makeRepo } from './fixture.ts';

const commit = 'b'.repeat(40);
const record = (repo: string) => join(repo, '.git', 'solo-handoffs', 'publish-12.json');
const run = (name: string, status: string, conclusion = '') => ({
  name,
  status,
  conclusion,
  event: 'push',
  url: `https://github.com/o/r/actions/runs/${name}`,
});
const runList = (...replies: unknown[]) => [
  { args: ['run', 'list', '--commit', commit], replies: replies.map((stdout) => ({ stdout })) },
];
const waitRuns = (repo: string) =>
  cli(['--repo', repo, 'wait-runs', commit, '--interval', '1', '--settle', '1', '--timeout', '60']);

describe('a merge that publishes', () => {
  test('a merged outcome with automatic publishing leaves a record and names the wait', () => {
    const { repo } = makeRepo();
    const merged = { number: 12, state: 'MERGED', mergeCommit: { oid: commit }, next: 'Done.' };
    const noted = notePublishing(repo, merged, 'automatic') as typeof merged & { next: string };
    expect(noted.next).toContain(`solo wait-runs ${commit}`);
    expect(JSON.parse(readFileSync(record(repo), 'utf8')).merge_commit).toBe(commit);
  });

  test('a merge that landed unreviewed still owes its runs, and one found long merged does not', () => {
    const { repo } = makeRepo();
    const unreviewed = { pr: '12', status: 'merged-unreviewed', merge_commit: commit };
    expect(notePublishing(repo, unreviewed, 'automatic')).not.toBe(unreviewed);
    expect(existsSync(record(repo))).toBe(true);
    const other = makeRepo().repo;
    const old = { number: 12, state: 'MERGED', mergeCommit: { oid: commit }, already_merged: true };
    expect(notePublishing(other, old, 'automatic')).toBe(old);
    expect(existsSync(record(other))).toBe(false);
  });

  test('the record keeps the PR repo, and wait-runs reads the runs there', () => {
    const { repo } = makeRepo();
    const merged = {
      number: 12,
      state: 'MERGED',
      mergeCommit: { oid: commit },
      url: 'https://github.com/o/r/pull/12',
    };
    notePublishing(repo, merged, 'automatic');
    expect(JSON.parse(readFileSync(record(repo), 'utf8')).github).toBe('o/r');
    const calls = fakeGh(runList([run('Release', 'completed', 'success')]));
    expect(JSON.parse(waitRuns(repo).stdout).status).toBe('runs-passed');
    expect(calls()[0]).toContain('--repo');
    expect(calls()[0]).toContain('o/r');
  }, 30_000);

  test("wait-runs refuses a record whose repo isn't a plain GitHub owner/name", () => {
    const { repo } = makeRepo();
    mkdirSync(join(repo, '.git', 'solo-handoffs'), { recursive: true });
    for (const github of ['--hostname=evil.example', 'o/r/extra', 'o', '-R/x', '../..', 'o/..']) {
      writeFileSync(
        record(repo),
        JSON.stringify({ ref: '12', merge_commit: commit, worktree: repo, github }),
      );
      const calls = fakeGh(runList([run('Release', 'completed', 'success')]));
      const refused = waitRuns(repo);
      expect(refused.code).toBe(2);
      expect(refused.stderr).toContain("isn't a GitHub owner/name");
      expect(calls()).toEqual([]);
    }
  }, 30_000);

  // A run waiting on an approval only the user can give would otherwise hold every later turn.
  test('--stop-waiting clears the record with a reason, and a timeout keeps it', () => {
    const { repo } = makeRepo();
    mkdirSync(join(repo, '.git', 'solo-handoffs'), { recursive: true });
    writeFileSync(
      record(repo),
      JSON.stringify({ ref: '12', merge_commit: commit, worktree: repo }),
    );
    fakeGh(runList([run('Deploy', 'waiting')]));
    const timedOut = JSON.parse(
      cli([
        ...['--repo', repo, 'wait-runs', commit],
        ...['--interval', '1', '--settle', '1', '--timeout', '3'],
      ]).stdout,
    );
    expect(timedOut.status).toBe('timeout');
    expect(timedOut.next).toContain('--stop-waiting');
    expect(existsSync(record(repo))).toBe(true);
    const stopped = JSON.parse(
      cli(['--repo', repo, 'wait-runs', commit, '--stop-waiting', 'deploy needs approval']).stdout,
    );
    expect(stopped.status).toBe('stopped');
    expect(existsSync(record(repo))).toBe(false);
  }, 30_000);

  test('a timeout too short to settle is refused', () => {
    const { repo } = makeRepo();
    const refused = cli(['--repo', repo, 'wait-runs', commit, '--timeout', '100']);
    expect(refused.code).toBe(2);
    expect(refused.stderr).toContain('longer than --settle plus --interval');
  });

  test('nothing is owed when merging publishes nothing or nothing merged', () => {
    const { repo } = makeRepo();
    const merged = { number: 12, state: 'MERGED', mergeCommit: { oid: commit } };
    expect(notePublishing(repo, merged, 'none')).toBe(merged);
    const open = { pr: '12', status: 'timeout', merge_commit: commit };
    expect(notePublishing(repo, open, 'automatic')).toBe(open);
    expect(existsSync(record(repo))).toBe(false);
  });

  // A release that runs after the checks starts only once they finish: one finished run isn't the end.
  test('wait-runs waits for a run that starts after the first ones finish, then clears the record', () => {
    const { repo } = makeRepo();
    mkdirSync(join(repo, '.git', 'solo-handoffs'), { recursive: true });
    writeFileSync(
      record(repo),
      JSON.stringify({ ref: '12', merge_commit: commit, worktree: repo }),
    );
    fakeGh(
      runList(
        [run('Check', 'in_progress')],
        [run('Check', 'completed', 'success')],
        [run('Check', 'completed', 'success'), run('Release', 'in_progress')],
        [run('Check', 'completed', 'success'), run('Release', 'completed', 'success')],
      ),
    );
    const result = JSON.parse(waitRuns(repo).stdout);
    expect(result.status).toBe('runs-passed');
    expect(result.runs.map((item: { name: string }) => item.name)).toEqual(['Check', 'Release']);
    expect(existsSync(record(repo))).toBe(false);
  }, 30_000);

  test('wait-runs names a run that failed, and says when the commit started none', () => {
    const { repo } = makeRepo();
    fakeGh(runList([run('Release', 'completed', 'failure')]));
    const failed = JSON.parse(waitRuns(repo).stdout);
    expect(failed.status).toBe('runs-failed');
    expect(failed.next).toContain('Release (failure)');
    const other = makeRepo().repo;
    fakeGh(runList([]));
    expect(JSON.parse(waitRuns(other).stdout).status).toBe('no-runs');
  }, 30_000);
});
