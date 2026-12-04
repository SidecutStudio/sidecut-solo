import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { deleteRemoteMerged, fetchRemote, githubRepo } from '../../src/helper/lib/delivery.ts';
import { git, gitRun } from '../../src/helper/lib/git.ts';
import { cli, commit, fakeGh, makeRepo } from './fixture.ts';

/** A repo whose main is pushed to a bare origin. */
function withRemote() {
  const { repo, tmp } = makeRepo();
  const remote = join(tmp, 'remote.git');
  git(tmp, ['init', '--bare', '-b', 'main', remote]);
  git(repo, ['remote', 'add', 'origin', remote]);
  git(repo, ['push', '-u', 'origin', 'main']);
  return { repo, tmp, remote };
}

function remoteTip(remote: string, branch: string): string | null {
  return gitRun(remote, ['rev-parse', '--verify', `refs/heads/${branch}`]).stdout.trim() || null;
}

/** A branch on the remote whose tip is already in main, and one with a commit main lacks. */
function withBranches() {
  const setup = withRemote();
  const { repo } = setup;
  git(repo, ['push', 'origin', 'main:refs/heads/done']);
  git(repo, ['switch', '-c', 'unique']);
  commit(repo, 'unique.txt', 'only here\n', 'unique work');
  git(repo, ['push', 'origin', 'unique']);
  git(repo, ['switch', 'main']);
  git(repo, ['branch', '-D', 'unique']);
  return setup;
}

describe('fetch', () => {
  test('reports branches the remote added and dropped', () => {
    const { repo, remote } = withBranches();
    git(remote, ['branch', '-D', 'done']);
    git(remote, ['branch', 'later', 'main']);
    const result = fetchRemote(repo);
    expect(result).toMatchObject({ remote: 'origin', added: ['later'], removed: ['done'] });
    expect(gitRun(repo, ['rev-parse', '--verify', 'refs/remotes/origin/done']).code).not.toBe(0);
  });

  test('refuses an unknown remote', () => {
    const { repo } = withRemote();
    expect(() => fetchRemote(repo, 'upstream')).toThrow('No remote named "upstream"');
  });
});

describe('delete-remote-merged', () => {
  test('deletes a branch whose tip is in the target and says how to restore it', () => {
    const { repo, remote } = withBranches();
    const tip = remoteTip(remote, 'done');
    const result = deleteRemoteMerged(repo, 'origin/main', ['done']);
    expect(result.deleted).toEqual([
      {
        branch: 'done',
        tip,
        status: 'ancestor',
        restore: `git push origin ${tip}:refs/heads/done`,
      },
    ]);
    expect(remoteTip(remote, 'done')).toBeNull();
    expect(gitRun(repo, ['push', 'origin', `${tip}:refs/heads/done`]).code).toBe(0);
    expect(remoteTip(remote, 'done')).toBe(tip);
  });

  test('deletes the proven branches and keeps the rest with a reason', () => {
    const { repo, remote } = withBranches();
    fakeGh([{ args: ['api'], replies: [{ code: 1, stderr: 'offline' }] }]);
    const result = deleteRemoteMerged(repo, 'origin/main', ['done', 'unique', 'main', 'gone']);
    expect(result.deleted.map((row) => row.branch)).toEqual(['done']);
    expect(result.kept).toEqual([
      { branch: 'main', reason: 'it is the default branch of origin' },
      { branch: 'gone', reason: 'no such branch on origin' },
      { branch: 'unique', reason: 'unproven, not proven to be in origin/main' },
    ]);
    expect(remoteTip(remote, 'done')).toBeNull();
    expect(remoteTip(remote, 'unique')).not.toBeNull();
    expect(remoteTip(remote, 'main')).not.toBeNull();
  });

  test('deletes nothing when no named branch is proven', () => {
    const { repo, remote } = withBranches();
    fakeGh([{ args: ['api'], replies: [{ code: 1, stderr: 'offline' }] }]);
    expect(() => deleteRemoteMerged(repo, 'origin/main', ['unique', 'main'])).toThrow(
      'Deleted nothing. main: it is the default branch of origin; unique: unproven, not proven to be in origin/main',
    );
    expect(remoteTip(remote, 'unique')).not.toBeNull();
  });

  test('refuses the default branch, the target and branches the remote lacks', () => {
    const { repo, remote } = withBranches();
    expect(() => deleteRemoteMerged(repo, 'origin/main', ['main'])).toThrow(
      'main: it is the default branch of origin',
    );
    expect(() => deleteRemoteMerged(repo, 'origin/done', ['done'])).toThrow(
      'done: it is the target',
    );
    expect(() => deleteRemoteMerged(repo, 'origin/main', ['gone'])).toThrow(
      'gone: no such branch on origin',
    );
    expect(remoteTip(remote, 'main')).not.toBeNull();
    expect(remoteTip(remote, 'done')).not.toBeNull();
  });

  test('works from the CLI, with the remote named', () => {
    const { repo, remote } = withBranches();
    const result = cli([
      '--repo',
      repo,
      'delete-remote-merged',
      '--into',
      'origin/main',
      '--remote',
      'origin',
      'done',
    ]);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout).deleted[0]).toMatchObject({ branch: 'done' });
    expect(remoteTip(remote, 'done')).toBeNull();
  });
});

describe('githubRepo', () => {
  test('reads owner and name from GitHub remote URLs only', () => {
    expect(githubRepo('https://github.com/SidecutStudio/sidecut-solo.git')).toBe(
      'SidecutStudio/sidecut-solo',
    );
    expect(githubRepo('https://github.com/a/b')).toBe('a/b');
    expect(githubRepo('/tmp/remote.git')).toBeNull();
    expect(githubRepo('https://example.com/a/b.git')).toBeNull();
  });
});
