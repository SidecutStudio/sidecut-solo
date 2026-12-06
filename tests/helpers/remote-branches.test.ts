import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  deleteMerged,
  deleteRemoteMerged,
  fetchRemote,
  githubRepo,
  remoteGithubRepo,
} from '../../src/helper/delivery/delivery.ts';
import { git, gitRun } from '../../src/helper/git/git.ts';
import { cli, commit, fakeGh, makeRepo } from './fixture.ts';
import { branchLine, fetchFirst, githubRemote, prune, pushLine, runRestore } from './restore.ts';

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

/** A merged PR as GitHub's pulls list returns it, from `acme/app`. */
function pr(number: number, head: string, ref: string, mergeCommit: string) {
  return {
    number,
    head: { sha: head, ref },
    base: { ref: 'main', repo: { full_name: 'acme/app' } },
    merged_at: '2026-01-01T00:00:00Z',
    merge_commit_sha: mergeCommit,
  };
}

/**
 * On main: a PR from `name` got one more commit after `tip`, was squash-merged, and main edited
 * the same file later, so Git alone can't prove `tip` landed. Leaves no local branch `name`; the
 * PR head stays on disk unreferenced, as after a fetch of the PR.
 */
function prBranch(repo: string, name: string) {
  git(repo, ['checkout', '-q', '-b', name, 'main']);
  commit(repo, `${name}.txt`, 'one\n', `${name} work`);
  const tip = git(repo, ['rev-parse', 'HEAD']);
  commit(repo, `${name}.txt`, 'one\ntwo\n', `${name} review fix`);
  const head = git(repo, ['rev-parse', 'HEAD']);
  git(repo, ['checkout', '-q', 'main']);
  git(repo, ['merge', '--squash', name]);
  git(repo, ['commit', '-m', `${name} (squash)`]);
  const squash = git(repo, ['rev-parse', 'HEAD']);
  commit(repo, `${name}.txt`, 'revised on main\n', `later edit to ${name}`);
  git(repo, ['branch', '-D', name]);
  return { tip, head, squash };
}

/**
 * Adds remote `origin` at `url`, served by a new bare repo under `tmp` through an `insteadOf` on
 * that exact URL, so Git reaches the bare repo while the configured URL stays `url`.
 */
function remoteAt(repo: string, tmp: string, url: string, config: string[][] = []): string {
  const bare = join(tmp, 'origin.git');
  git(tmp, ['init', '--bare', '-q', '-b', 'main', bare]);
  git(repo, ['remote', 'add', 'origin', url]);
  for (const [key = '', value = ''] of config) git(repo, ['config', key, value]);
  git(repo, ['config', `url.${bare}.insteadOf`, url]);
  git(repo, ['push', '-q', 'origin', 'main']);
  return bare;
}

/** A merged PR #7 from `early`, with `early` and the PR head on the remote. */
function earlyOnRemote(repo: string) {
  const early = prBranch(repo, 'early');
  git(repo, [
    'push',
    '-q',
    'origin',
    `${early.tip}:refs/heads/early`,
    `${early.head}:refs/pull/7/head`,
    'main',
  ]);
  return early;
}

const VIEW = { nameWithOwner: 'acme/app', url: 'https://github.com/acme/app' };

// Spliced into URLs with a user name, which otherwise read as email addresses.
const GITHUB = 'github.com';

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
        restore: pushLine('origin', 'done', String(tip)),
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

  test('a branch kept in a merged PR is restored from the PR head', () => {
    const { repo, tmp } = makeRepo();
    const remote = githubRemote(repo, tmp, 'origin', 'acme/app');
    git(repo, ['push', '-q', 'origin', 'main']);
    git(repo, ['checkout', '-b', 'early']);
    commit(repo, 'notes.txt', 'only in the tip\n', 'add notes');
    const tip = git(repo, ['rev-parse', 'HEAD']);
    git(repo, ['push', 'origin', 'early']);
    git(repo, ['rm', '-q', 'notes.txt']);
    commit(repo, 'feature.txt', 'one\n', 'drop notes, add feature');
    const head = git(repo, ['rev-parse', 'HEAD']);
    git(repo, ['push', 'origin', `${head}:refs/pull/7/head`]);
    git(repo, ['checkout', 'main']);
    git(repo, ['merge', '--squash', head]);
    git(repo, ['commit', '-m', 'feature (#7)']);
    git(repo, ['push', 'origin', 'main']);
    const squash = git(repo, ['rev-parse', 'HEAD']);
    git(repo, ['branch', '-D', 'early']);
    fakeGh([
      {
        args: ['api', '--paginate', '--slurp'],
        replies: [
          {
            stdout: [
              [
                {
                  number: 7,
                  head: { sha: head, ref: 'early' },
                  merged_at: '2026-01-01T00:00:00Z',
                  merge_commit_sha: squash,
                },
              ],
            ],
          },
        ],
      },
      // No open PR is based on it or comes from it.
      { args: ['api'], replies: [{ stdout: [] }] },
    ]);
    const result = deleteRemoteMerged(repo, 'origin/main', ['early']);
    const restore = result.deleted[0]?.restore as string;
    expect(result.deleted[0]).toMatchObject({ branch: 'early', status: 'in-merged-pr', pr: 7 });
    expect(restore).toBe(fetchFirst(tip, 'origin', 7, pushLine('origin', 'early', tip)));
    expect(remoteTip(remote, 'early')).toBeNull();
    prune(repo);
    expect(gitRun(repo, ['cat-file', '-e', `${tip}^{commit}`]).code).not.toBe(0);
    expect(runRestore(repo, restore)).toMatchObject({ code: 0 });
    expect(remoteTip(remote, 'early')).toBe(tip);
  });

  test('a PR that kept a copy of the tip restores the branch at that copy', () => {
    const { repo, tmp } = makeRepo();
    const bare = githubRemote(repo, tmp, 'origin', 'acme/app');
    git(repo, ['push', '-q', 'origin', 'main']);
    git(repo, ['checkout', '-q', '-b', 'early']);
    commit(repo, 'notes.txt', 'mine\n', 'add notes');
    const tip = git(repo, ['rev-parse', 'HEAD']);
    // The PR holds a reworded copy of the tip: same files, another commit.
    git(repo, ['checkout', '-q', '--detach', tip]);
    git(repo, ['commit', '--amend', '-m', 'add notes, reworded']);
    const copy = git(repo, ['rev-parse', 'HEAD']);
    git(repo, ['push', '-q', 'origin', `${copy}:refs/pull/7/head`]);
    git(repo, ['checkout', '-q', 'main']);
    git(repo, ['merge', '--squash', copy]);
    git(repo, ['commit', '-m', 'notes (#7)']);
    const squash = git(repo, ['rev-parse', 'HEAD']);
    commit(repo, 'notes.txt', 'revised on main\n', 'later edit');
    fakeGh([
      {
        args: ['api', '--paginate', '--slurp'],
        replies: [{ stdout: [[pr(7, copy, 'early', squash)]] }],
      },
    ]);
    const result = deleteMerged(repo, 'main', ['early']);
    const restore = result.deleted[0]?.restore as string;
    expect(result.deleted[0]).toMatchObject({ status: 'in-merged-pr', pr: 7, pr_commit: copy });
    expect(restore).toBe(fetchFirst(copy, 'origin', 7, branchLine('early', copy)));
    prune(repo);
    expect(gitRun(repo, ['cat-file', '-e', `${tip}^{commit}`]).code).not.toBe(0);
    expect(gitRun(repo, ['cat-file', '-e', `${copy}^{commit}`]).code).not.toBe(0);
    expect(runRestore(repo, restore)).toMatchObject({ code: 0 });
    expect(git(repo, ['rev-parse', 'early'])).toBe(copy);
    expect(git(repo, ['show', 'early:notes.txt'])).toBe('mine');
    expect(remoteTip(bare, 'early')).toBeNull();
  });

  test('in a fork the restore fetches from the remote the PR is on', () => {
    const { repo, tmp } = makeRepo();
    githubRemote(repo, tmp, 'origin', 'me/app');
    const upstream = githubRemote(repo, tmp, 'upstream', 'acme/app');
    const { tip, head, squash } = prBranch(repo, 'early');
    git(repo, ['push', '-q', 'upstream', `${head}:refs/pull/7/head`]);
    expect(gitRun(upstream, ['rev-parse', '--verify', 'refs/pull/7/head']).code).toBe(0);
    git(repo, ['branch', '-q', 'early', tip]);
    git(repo, ['config', 'branch.early.remote', 'origin']);
    git(repo, ['config', 'branch.early.merge', 'refs/heads/early']);
    fakeGh([
      {
        args: ['api', '--paginate', '--slurp'],
        replies: [{ stdout: [[pr(7, head, 'early', squash)]] }],
      },
    ]);
    const result = deleteMerged(repo, 'main', ['early']);
    const restore = result.deleted[0]?.restore as string;
    expect(restore).toBe(fetchFirst(tip, 'upstream', 7, branchLine('early', tip)));
    prune(repo);
    expect(gitRun(repo, ['cat-file', '-e', `${tip}^{commit}`]).code).not.toBe(0);
    expect(runRestore(repo, restore)).toMatchObject({ code: 0 });
    expect(git(repo, ['rev-parse', 'early'])).toBe(tip);
  });

  test("keeps a branch that is an open PR's head and deletes the rest", () => {
    const { repo, tmp } = makeRepo();
    const bare = githubRemote(repo, tmp, 'origin', 'acme/app');
    git(repo, ['push', '-q', 'origin', 'main']);
    const early = prBranch(repo, 'early');
    const later = prBranch(repo, 'later');
    git(repo, [
      'push',
      '-q',
      'origin',
      `${early.tip}:refs/heads/early`,
      `${early.head}:refs/pull/7/head`,
    ]);
    git(repo, [
      'push',
      '-q',
      'origin',
      `${later.tip}:refs/heads/later`,
      `${later.head}:refs/pull/8/head`,
    ]);
    git(repo, ['push', '-q', 'origin', 'main']);
    const open = (query: string) => `repos/acme/app/pulls?state=open&${query}&per_page=100`;
    fakeGh([
      {
        args: ['api', '--paginate', '--slurp'],
        replies: [
          {
            stdout: [
              [pr(7, early.head, 'early', early.squash), pr(8, later.head, 'later', later.squash)],
            ],
          },
        ],
      },
      { args: ['api', open('head=acme:early')], replies: [{ stdout: [{ number: 9 }] }] },
      { args: ['api', open('head=acme:later')], replies: [{ stdout: [] }] },
      { args: ['api', open('base=early')], replies: [{ stdout: [] }] },
      { args: ['api', open('base=later')], replies: [{ stdout: [] }] },
    ]);
    const result = deleteRemoteMerged(repo, 'origin/main', ['early', 'later']);
    expect(result.kept).toEqual([
      { branch: 'early', reason: 'open PR #9 comes from it; merge or close it first' },
    ]);
    expect(remoteTip(bare, 'early')).toBe(early.tip);
    const restore = result.deleted[0]?.restore as string;
    expect(result.deleted[0]).toMatchObject({ branch: 'later', status: 'in-merged-pr', pr: 8 });
    expect(restore).toBe(
      fetchFirst(later.tip, 'origin', 8, pushLine('origin', 'later', later.tip)),
    );
    expect(remoteTip(bare, 'later')).toBeNull();
    prune(repo);
    expect(gitRun(repo, ['cat-file', '-e', `${later.tip}^{commit}`]).code).not.toBe(0);
    expect(runRestore(repo, restore)).toMatchObject({ code: 0 });
    expect(remoteTip(bare, 'later')).toBe(later.tip);
  });

  // An SSH host alias, a URL GitHub CLI shortens through insteadOf, and HTTPS with a user name.
  test.each([
    ['git@github-work:acme/app.git', []],
    ['gh:acme/app', [['url.https://github.com/.insteadOf', 'gh:']]],
    [`https://user@${GITHUB}/acme/app.git`, []],
  ])('keeps an open PR on a branch of a remote at %s', (url, config) => {
    const { repo, tmp } = makeRepo();
    const bare = remoteAt(repo, tmp, url, config);
    const early = earlyOnRemote(repo);
    fakeGh([
      {
        args: ['api', '--paginate', '--slurp'],
        replies: [{ stdout: [[pr(7, early.head, 'early', early.squash)]] }],
      },
      { args: ['repo', 'view'], replies: [{ stdout: VIEW }] },
      { args: ['api'], replies: [{ stdout: [{ number: 9 }] }] },
    ]);
    expect(() => deleteRemoteMerged(repo, 'origin/main', ['early'])).toThrow(
      'Deleted nothing. early: open PR #9 is based on it; retarget it first',
    );
    expect(remoteTip(bare, 'early')).toBe(early.tip);
  });

  test("keeps a branch kept in a merged PR when it can't tell the remote's GitHub repo", () => {
    const { repo, tmp } = makeRepo();
    const bare = remoteAt(repo, tmp, 'git@github-work:acme/app.git');
    const early = earlyOnRemote(repo);
    git(repo, ['push', '-q', 'origin', 'main:refs/heads/done']);
    fakeGh([
      {
        args: ['api', '--paginate', '--slurp'],
        replies: [{ stdout: [[pr(7, early.head, 'early', early.squash)]] }],
      },
      { args: ['repo', 'view'], replies: [{ code: 1, stderr: 'no default repository' }] },
      { args: ['api'], replies: [{ stdout: [{ number: 9 }] }] },
    ]);
    const result = deleteRemoteMerged(repo, 'origin/main', ['early', 'done']);
    expect(result.kept).toEqual([
      {
        branch: 'early',
        reason: "couldn't check for open PRs on it: can't tell which GitHub repository origin is",
      },
    ]);
    expect(result.deleted.map((row) => row.branch)).toEqual(['done']);
    expect(remoteTip(bare, 'early')).toBe(early.tip);
    expect(remoteTip(bare, 'done')).toBeNull();
  });

  test('restores a branch through a remote at an SSH host alias, by its name', () => {
    const { repo, tmp } = makeRepo();
    const bare = remoteAt(repo, tmp, 'git@github-work:acme/app.git');
    const { tip, head, squash } = prBranch(repo, 'early');
    git(repo, ['push', '-q', 'origin', `${head}:refs/pull/7/head`]);
    expect(gitRun(bare, ['rev-parse', '--verify', 'refs/pull/7/head']).code).toBe(0);
    git(repo, ['branch', '-q', 'early', tip]);
    fakeGh([
      {
        args: ['api', '--paginate', '--slurp'],
        replies: [{ stdout: [[pr(7, head, 'early', squash)]] }],
      },
    ]);
    const restore = deleteMerged(repo, 'main', ['early']).deleted[0]?.restore as string;
    expect(restore).toBe(fetchFirst(tip, 'origin', 7, branchLine('early', tip)));
    prune(repo);
    expect(gitRun(repo, ['cat-file', '-e', `${tip}^{commit}`]).code).not.toBe(0);
    expect(runRestore(repo, restore)).toMatchObject({ code: 0 });
    expect(git(repo, ['rev-parse', 'early'])).toBe(tip);
  });

  test('reads the GitHub repo through insteadOf without asking GitHub CLI', () => {
    const { repo } = makeRepo();
    git(repo, ['remote', 'add', 'origin', 'gh:acme/app']);
    git(repo, ['config', 'url.https://github.com/.insteadOf', 'gh:']);
    const calls = fakeGh([]);
    expect(remoteGithubRepo(repo, 'origin')).toBe('acme/app');
    expect(calls()).toEqual([]);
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
    expect(githubRepo('https://github.com.example.com/a/b.git')).toBeNull();
    expect(githubRepo('git@github-work:a/b.git')).toBeNull();
  });

  test('accepts a user name, a token and an SSH port', () => {
    expect(githubRepo(`https://user@${GITHUB}/a/b.git`)).toBe('a/b');
    expect(githubRepo(`https://user:token@${GITHUB}/a/b`)).toBe('a/b');
    expect(githubRepo(`ssh://git@${GITHUB}:22/a/b.git`)).toBe('a/b');
    expect(githubRepo(`me@${GITHUB}:a/b.git`)).toBe('a/b');
  });
});
