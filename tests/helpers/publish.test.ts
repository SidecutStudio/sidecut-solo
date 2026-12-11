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
