// The turn guard: a PR handed to automerge keeps the session going until something waits on it,
// and skills a brief names are raised when they never load. Handoffs come from the record
// `solo automerge` writes and from GitHub's own view of this branch's PR; no shell text is read.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { git } from '../src/helper/git/git.ts';
import { Store } from '../src/helper/task/state.ts';
import { homeEnv } from './env.ts';
import {
  cli,
  commit,
  fakeGh,
  makeRepo,
  pluginWithUserOnlySkill,
  type Rule,
  scratch,
  settingsPath,
} from './helpers/fixture.ts';
import { PLUGIN } from './package-rules.ts';

const HOOKS = join(PLUGIN, 'hooks');
const SCRIPT: Record<string, string> = {
  PostToolUse: 'post-tool-use-named-skills.mjs',
  UserPromptSubmit: 'user-prompt-submit-named-skills.mjs',
  Stop: 'stop-turn-guard.mjs',
};

/** The upstream tip of the last pushed repo soloRepo made: a matched PR's head must be it. */
let pushedTip = '';
function soloRepo({ pushed = false } = {}) {
  const { repo } = makeRepo();
  writeFileSync(settingsPath(repo), 'merge = "when-green"\n');
  git(repo, ['checkout', '-q', '-b', 'feature']);
  if (pushed) {
    // An upstream is all the guard needs to ask GitHub about this branch's PR.
    git(repo, ['remote', 'add', 'origin', join(repo, 'nowhere')]);
    git(repo, ['update-ref', 'refs/remotes/origin/feature', 'HEAD']);
    git(repo, ['branch', '-q', '--set-upstream-to', 'origin/feature']);
    pushedTip = git(repo, ['rev-parse', 'HEAD']);
  }
  return repo;
}

function hook(input: Record<string, unknown>, home: string, event = 'Stop', hooks = HOOKS) {
  const done = spawnSync('node', [join(hooks, SCRIPT[event] as string)], {
    input: JSON.stringify(input),
    env: { ...process.env, ...homeEnv(home) },
    encoding: 'utf8',
  });
  expect(done.status).toBe(0);
  return done.stdout.trim()
    ? (JSON.parse(done.stdout) as { decision: string; reason: string })
    : null;
}

const stop = (repo: string, session = 's1', active = false) => ({
  hook_event_name: 'Stop',
  session_id: session,
  cwd: repo,
  stop_hook_active: active,
});
const prompt = (repo: string, text: string, session = 's1') => ({
  hook_event_name: 'UserPromptSubmit',
  session_id: session,
  cwd: repo,
  prompt: text,
});

const handoffs = (repo: string) => join(repo, '.git', 'solo-handoffs');
const record = (repo: string, name = 'pr-461.json') =>
  JSON.parse(readFileSync(join(handoffs(repo), name), 'utf8'));
/** A handoff record as `solo automerge` leaves it for this worktree. */
const recorded = (repo: string, extra: Record<string, unknown> = {}) => {
  mkdirSync(handoffs(repo), { recursive: true });
  writeFileSync(
    join(handoffs(repo), 'pr-461.json'),
    JSON.stringify({ ref: '461', via: 'auto-merge', worktree: repo, blocks: 0, ...extra }),
  );
};

/** GitHub's answer for this branch's PR, as the REST pulls list gives it. The test remotes are
 * local paths, which name no owner, so the guard lists recent PRs and matches the head branch. */
const BRANCH_PULLS = ['api', 'repos/{owner}/{repo}/pulls?state=all&per_page=100'];
const branchView = (
  state: string,
  labels: string[],
  auto: boolean,
  args = BRANCH_PULLS,
  ref = 'feature',
  sha = pushedTip,
): Rule => ({
  args,
  replies: [
    {
      stdout: [
        // In the recent list, another branch's PR comes first.
        ...(args === BRANCH_PULLS
          ? [{ number: 9, state: 'open', head: { ref: 'other', sha }, labels: [], auto_merge: {} }]
          : []),
        {
          number: 461,
          head: { ref, sha },
          state: state === 'OPEN' ? 'open' : 'closed',
          merged_at: state === 'MERGED' ? '2026-12-01T00:00:00Z' : null,
          labels: labels.map((name) => ({ name })),
          auto_merge: auto ? { merge_method: 'squash' } : null,
        },
      ],
    },
  ],
});

const started: ChildProcess[] = [];
afterEach(() => {
  for (const child of started.splice(0)) child.kill('SIGKILL');
});
function sleeper() {
  const child = spawn('node', ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
  started.push(child);
  return child.pid as number;
}
const later = (ms: number) => new Date(Date.now() + ms).toISOString();

describe('automerge handoff', () => {
  test('a recorded handoff keeps the turn going until something waits on it', () => {
    // The session this guards against: hand the PR off, end the turn, and nobody wakes on the merge.
    const repo = soloRepo();
    const home = scratch();
    recorded(repo);
    const refused = hook(stop(repo), home);
    expect(refused?.decision).toBe('block');
    expect(refused?.reason).toContain('solo wait-merge 461');
    expect(refused?.reason).toContain('steps after the merge');
    expect(refused?.reason).toContain('run_in_background');
  });

  test('a live waiter inside its announced wait lets the turn end', () => {
    const repo = soloRepo();
    const home = scratch();
    recorded(repo, { waiter: { pid: sleeper(), at: 'now', until: later(60_000) } });
    expect(hook(stop(repo), home)).toBeNull();
  });

  test('a waiter past its wait, or a dead one, does not silence the hold', () => {
    const repo = soloRepo();
    const home = scratch();
    recorded(repo, { waiter: { pid: sleeper(), at: 'now', until: later(-1000) } });
    expect(hook(stop(repo), home)?.reason).toContain('solo wait-merge 461');
    const dead = spawnSync('node', ['-e', '0']).pid;
    recorded(repo, { waiter: { pid: dead, at: 'now', until: later(60_000) } });
    expect(hook(stop(repo), home)?.reason).toContain('solo wait-merge 461');
  });

  test('a PR passed to another session with solo handoff lets this turn end', () => {
    const repo = soloRepo();
    const home = scratch();
    // A record the guard made for auto-merge set outside Solo never passed the review gate.
    recorded(repo, { outside_solo: true });
    expect(cli(['--repo', repo, 'handoff', '461', '--to', 'peer']).stderr).toContain(
      'run solo automerge 461 first',
    );
    // A live wait-merge already waits on it.
    recorded(repo, { head: 'abc', waiter: { pid: sleeper(), at: 'now', until: later(60_000) } });
    expect(cli(['--repo', repo, 'handoff', '461', '--to', 'peer']).stderr).toContain(
      'already waits on PR 461',
    );
    recorded(repo, { head: 'abc' });
    expect(cli(['--repo', repo, 'handoff', '461', '--to', 'a\tb']).stderr).toContain(
      'no control characters',
    );
    const passed = cli(['--repo', repo, 'handoff', '461', '--to', 'Preview listener ownership']);
    expect(passed.code).toBe(0);
    expect(JSON.parse(passed.stdout)).toMatchObject({ status: 'handed-to', pr: '461' });
    expect(record(repo).handed_to.session).toBe('Preview listener ownership');
    expect(hook(stop(repo), home)).toBeNull();
    // Moved to that session's worktree, the guard there holds it instead.
    const other = join(scratch(), 'other');
    // A worktree without Solo's settings checked out would never hold it.
    const bare = join(scratch(), 'bare');
    git(repo, ['worktree', 'add', '-q', '-b', 'bare', bare]);
    expect(
      cli(['--repo', repo, 'handoff', '461', '--to', 'peer', '--worktree', bare]).stderr,
    ).toContain('no .solo/config.toml');
    // A registered worktree whose folder is gone doesn't break the lookup.
    const gone = join(scratch(), 'gone');
    git(repo, ['worktree', 'add', '-q', '-b', 'gone', gone]);
    rmSync(gone, { recursive: true, force: true });
    expect(
      cli(['--repo', repo, 'handoff', '461', '--to', 'peer', '--worktree', join(scratch(), 'nope')])
        .stderr,
    ).toContain("isn't a worktree of this repository");
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-qm', 'settings']);
    git(repo, ['worktree', 'add', '-q', '-b', 'other', other]);
    const moved = cli(['--repo', repo, 'handoff', '461', '--to', 'peer', '--worktree', other]);
    expect(moved.code).toBe(0);
    expect(hook(stop(repo), home)).toBeNull();
    expect(hook(stop(other), home)?.reason).toContain('solo wait-merge 461');
    // Only a PR handed off here can be passed on.
    expect(cli(['--repo', repo, 'handoff', '462', '--to', 'peer']).stderr).toContain(
      'solo automerge first',
    );
  });

  test("another worktree's handoff doesn't hold this one", () => {
    const repo = soloRepo();
    const home = scratch();
    recorded(repo, { worktree: '/elsewhere' });
    expect(hook(stop(repo), home)).toBeNull();
    // A wait alone names no worktree, so it holds no one either.
    recorded(repo, { worktree: undefined });
    expect(hook(stop(repo), home)).toBeNull();
  });

  test('the user still gets their stop after two refusals, until their next prompt', () => {
    const repo = soloRepo();
    const home = scratch();
    recorded(repo);
    expect(hook(stop(repo), home)?.decision).toBe('block');
    expect(hook(stop(repo, 's1', true), home)?.decision).toBe('block');
    expect(hook(stop(repo, 's1', true), home)).toBeNull();
    hook(prompt(repo, 'keep going'), home, 'UserPromptSubmit');
    expect(hook(stop(repo), home)?.decision).toBe('block');
  });

  test('auto-merge set on GitHub outside Solo is caught and sent to solo automerge', () => {
    const repo = soloRepo({ pushed: true });
    const home = scratch();
    fakeGh([branchView('OPEN', [], true)]);
    const refused = hook(stop(repo), home);
    expect(refused?.reason).toContain('not through Solo');
    expect(refused?.reason).toContain('`solo automerge 461`');
    expect(record(repo)).toMatchObject({ ref: '461', worktree: repo, outside_solo: true });
  });

  test("a fork's or second remote's PR is asked for by the upstream's owner", () => {
    const repo = soloRepo({ pushed: true });
    const home = scratch();
    git(repo, ['remote', 'set-url', 'origin', 'https://github.com/fork-owner/app.git']);
    const byOwner = [
      'api',
      'repos/{owner}/{repo}/pulls?head=fork-owner:feature&state=all&per_page=1',
    ];
    const calls = fakeGh([branchView('OPEN', [], true, byOwner)]);
    expect(hook(stop(repo), home)?.reason).toContain('`solo automerge 461`');
    expect(calls().some((call) => call[1] === BRANCH_PULLS[1])).toBe(false);
    // An owner whose query finds nothing has no PR: the recent list is never asked.
    const none = fakeGh([
      { args: byOwner, replies: [{ stdout: [] }] },
      branchView('OPEN', [], true),
    ]);
    const other = soloRepo({ pushed: true });
    git(other, ['remote', 'set-url', 'origin', 'https://github.com/fork-owner/app.git']);
    expect(hook(stop(other), home)).toBeNull();
    expect(none().some((call) => call[1] === BRANCH_PULLS[1])).toBe(false);
  });

  test('with no owner it matches the head branch, and an API error answers nothing', () => {
    const repo = soloRepo({ pushed: true });
    const home = scratch();
    // Only another branch's PR is handed off: nothing to catch here.
    fakeGh([branchView('OPEN', [], true, BRANCH_PULLS, 'elsewhere')]);
    expect(hook(stop(repo), home)).toBeNull();
    // A same-named branch on another fork has another head: not this branch's PR.
    fakeGh([branchView('OPEN', [], true, BRANCH_PULLS, 'feature', '0'.repeat(40))]);
    expect(hook(stop(repo), home)).toBeNull();
    fakeGh([{ args: BRANCH_PULLS, replies: [{ stderr: 'HTTP 502', code: 1 }] }]);
    expect(hook(stop(repo), home)).toBeNull();
  });

  test('the PR lists are projected to the fields the guard reads, and a long answer still fits', () => {
    const repo = soloRepo({ pushed: true });
    const home = scratch();
    // Over 1 MiB, as an unprojected list of 100 PRs is: still read whole.
    const rule = branchView('OPEN', [], true);
    const replies = rule.replies as { stdout: Record<string, unknown>[] }[];
    const big = replies[0] as { stdout: Record<string, unknown>[] };
    big.stdout = [
      { number: 1, state: 'open', head: { ref: 'x', sha: 'y' }, body: 'z'.repeat(1_200_000) },
      ...big.stdout,
    ];
    const calls = fakeGh([rule]);
    expect(hook(stop(repo), home)?.reason).toContain('`solo automerge 461`');
    const asked = calls().find((call) => call[1] === BRANCH_PULLS[1]);
    expect(asked?.[2]).toBe('--jq');
    for (const field of ['number', 'state', '{name}', 'auto_merge', '.head.ref', '.head.sha'])
      expect(asked?.[3]).toContain(field);
  });

  test('a merge label set outside Solo names the label to pass', () => {
    const repo = soloRepo({ pushed: true });
    const home = scratch();
    fakeGh([branchView('OPEN', ['bug', 'automerge'], false)]);
    expect(hook(stop(repo), home)?.reason).toContain('`solo automerge 461 --label automerge`');
  });

  test("GitHub's word that the PR merged or left automerge clears the record", () => {
    const repo = soloRepo({ pushed: true });
    const home = scratch();
    recorded(repo);
    fakeGh([branchView('MERGED', ['automerge'], false)]);
    expect(hook(stop(repo), home)).toBeNull();
    expect(existsSync(join(handoffs(repo), 'pr-461.json'))).toBe(false);
    // Each answer is kept a minute per branch, so the second case is a branch of its own.
    const other = soloRepo({ pushed: true });
    recorded(other);
    fakeGh([branchView('OPEN', ['bug'], false)]);
    expect(hook(stop(other), home)).toBeNull();
    expect(existsSync(join(handoffs(other), 'pr-461.json'))).toBe(false);
  });

  test('a tracked handoff is asked about once a minute, and again after a push', () => {
    const repo = soloRepo({ pushed: true });
    const home = scratch();
    recorded(repo);
    const calls = fakeGh([branchView('OPEN', [], true)]);
    const asked = () => calls().filter((call) => call[1] === BRANCH_PULLS[1]).length;
    hook(stop(repo), home);
    hook(stop(repo), home);
    hook(stop(repo), home);
    expect(asked()).toBe(1);
    commit(repo, 'second.txt', 'two', 'second');
    hook(stop(repo), home);
    expect(asked()).toBe(2);
    // An answer a minute old is asked for again.
    const file = join(repo, '.git', 'solo-branch-pr.json');
    const kept = JSON.parse(readFileSync(file, 'utf8'));
    for (const entry of Object.values(kept) as { at: number }[]) entry.at -= 61_000;
    writeFileSync(file, JSON.stringify(kept));
    hook(stop(repo), home);
    expect(asked()).toBe(3);
  });

  test('a damaged answer cache is set aside, and the handoff still holds the turn', () => {
    const nested = `{"a":${'['.repeat(10_000)}${']'.repeat(10_000)}}`;
    for (const damaged of [
      'null',
      '{"x":null}',
      '[1]',
      '{"a":{"at":1,"pr":null}}',
      'not json',
      nested,
    ]) {
      const repo = soloRepo({ pushed: true });
      recorded(repo);
      writeFileSync(join(repo, '.git', 'solo-branch-pr.json'), damaged);
      fakeGh([branchView('OPEN', [], true)]);
      expect(hook(stop(repo), scratch())?.decision).toBe('block');
    }
  });

  // Only an answer the guard would have written is reused: an open, handed-off PR, asked about
  // before now.
  test('a kept answer it would never have written is asked about again', () => {
    for (const pr of [
      { number: 461, open: true },
      { number: 461, open: false, handedOff: true },
    ]) {
      const repo = soloRepo({ pushed: true });
      recorded(repo);
      const key = `${git(repo, ['rev-parse', '--abbrev-ref', 'HEAD'])}@${git(repo, ['rev-parse', 'HEAD'])}`;
      writeFileSync(
        join(repo, '.git', 'solo-branch-pr.json'),
        JSON.stringify({ [key]: { at: Date.now(), pr } }),
      );
      fakeGh([branchView('OPEN', [], true)]);
      expect(hook(stop(repo), scratch())?.decision).toBe('block');
      expect(existsSync(join(handoffs(repo), 'pr-461.json'))).toBe(true);
    }
  });

  test('a branch with no handed-off PR writes no answer cache', () => {
    const repo = soloRepo({ pushed: true });
    fakeGh([branchView('OPEN', ['bug'], false)]);
    expect(hook(stop(repo), scratch())).toBeNull();
    expect(existsSync(join(repo, '.git', 'solo-branch-pr.json'))).toBe(false);
  });

  test('a handoff made outside Solo is seen on the next Stop, never hidden by a kept answer', () => {
    const repo = soloRepo({ pushed: true });
    const home = scratch();
    fakeGh([branchView('OPEN', ['bug'], false)]);
    expect(hook(stop(repo), home)).toBeNull();
    fakeGh([branchView('OPEN', ['bug', 'automerge'], false)]);
    expect(hook(stop(repo), home)?.reason).toContain('not through Solo');
  });

  test('a branch never pushed, or a repo without Solo settings, costs no GitHub call', () => {
    const repo = soloRepo();
    const home = scratch();
    const calls = fakeGh([branchView('OPEN', [], true)]);
    expect(hook(stop(repo), home)).toBeNull();
    const { repo: plain } = makeRepo();
    expect(hook(stop(plain), home)).toBeNull();
    expect(calls()).toEqual([]);
  });

  test('a GitHub that cannot answer lets the session carry on', () => {
    const repo = soloRepo({ pushed: true });
    const home = scratch();
    fakeGh([{ args: ['api'], replies: [{ code: 1, stderr: 'offline' }] }]);
    expect(hook(stop(repo), home)).toBeNull();
  });

  test('Antigravity gets the same hold in its own shape, fresh for each user message', () => {
    const repo = soloRepo();
    const home = scratch();
    recorded(repo);
    const stopIn = (said: string) =>
      hook({ conversationId: 'c1', workspacePaths: [repo], lastUserInput: said }, home);
    const held = stopIn('ship it');
    expect(held?.decision).toBe('continue');
    expect(held?.reason).toContain('solo wait-merge 461');
    expect(stopIn('ship it')?.decision).toBe('continue');
    expect(stopIn('ship it')).toBeNull();
    // No prompt hook there: a new user message is what gives the hold back.
    expect(stopIn('and the release?')?.decision).toBe('continue');
  });
});

describe('solo automerge and wait-merge', () => {
  const PR = 'repos/{owner}/{repo}/pulls/461';
  // Branch protection holds an open PR back while its required checks run.
  const rest = (head: string, merged: boolean, state = 'blocked', base = 'main') => ({
    number: 461,
    html_url: 'https://github.com/o/r/pull/461',
    head: { sha: head, ref: 'feature' },
    base: { ref: base },
    state: merged ? 'closed' : 'open',
    merged_at: merged ? '2026-11-26T19:34:50Z' : null,
    merge_commit_sha: merged ? '7f4d285' : null,
    mergeable: true,
    mergeable_state: state,
    // The label a merge workflow acts on: how the REST read says the PR is handed off.
    labels: [{ name: 'automerge' }],
  });
  const checks = (conclusion: string | null): Rule => ({
    args: ['api', '--paginate', '--slurp'],
    replies: [
      {
        stdout: [
          {
            check_runs: [
              {
                name: 'gate',
                status: conclusion ? 'completed' : 'in_progress',
                conclusion,
                html_url: 'https://ci/gate',
              },
            ],
          },
        ],
      },
    ],
  });
  const statuses: Rule = { args: ['api'], replies: [{ stdout: { statuses: [] } }] };
  const handOff: Rule = { args: ['pr', 'merge'], replies: [{ stdout: '' }] };
  const permission = ['--authorized', '--publication-effect', 'none', '--host-scope', 'allowed'];
  const reviewed = (repo: string, head: string) =>
    cli([
      ...['--repo', repo, 'review', '--reviewed-head', head, '--reviewer', 'independent'],
      ...['--level', 'standard', '--review-notes', 'read it', '--blocking-findings', '0'],
    ]);
  const automerge = (repo: string, ...extra: string[]) =>
    cli([
      ...['--repo', repo, 'automerge', '461', '--require-check', 'gate', '--interval', '0.05'],
      ...permission,
      ...extra,
    ]);

  test('hands off a reviewed head, records it for this worktree and waits for the merge', () => {
    const repo = soloRepo();
    const home = scratch();
    const head = git(repo, ['rev-parse', 'HEAD']);
    expect(reviewed(repo, head).code).toBe(0);
    const open = { stdout: rest(head, false) };
    const calls = fakeGh([
      { args: ['api', PR], replies: [open, open, open, open, { stdout: rest(head, true) }] },
      checks(null),
      {
        args: ['api', 'repos/{owner}/{repo}/branches/main/protection/required_status_checks'],
        replies: [{ stdout: { contexts: ['gate'] } }],
      },
      handOff,
      statuses,
    ]);
    const done = automerge(repo);
    expect(done.code).toBe(0);
    expect(JSON.parse(done.stdout)).toMatchObject({
      status: 'merged',
      via: 'auto-merge',
      merge_commit: '7f4d285',
    });
    expect(calls()).toContainEqual([
      ...['pr', 'merge', '461', '--auto', '--squash', '--match-head-commit', head],
    ]);
    expect(readdirSync(handoffs(repo))).toEqual([]);
    expect(hook(stop(repo), home)).toBeNull();
  });

  test('--no-wait leaves a record the turn guard holds the session to', () => {
    const repo = soloRepo();
    const home = scratch();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest(head, false) }] },
      checks(null),
      {
        args: ['api', 'repos/{owner}/{repo}/branches/main/protection/required_status_checks'],
        replies: [{ stdout: { contexts: ['gate'] } }],
      },
      handOff,
      statuses,
    ]);
    const done = automerge(repo, '--no-wait');
    expect(done.code).toBe(0);
    expect(JSON.parse(done.stdout).status).toBe('handed-off');
    expect(record(repo)).toMatchObject({ ref: '461', head, worktree: repo, method: 'squash' });
    expect(hook(stop(repo), home)?.reason).toContain('solo wait-merge 461');
  });

  test('a merge label goes on through the REST API', () => {
    const repo = soloRepo();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    const calls = fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest(head, false) }] },
      checks(null),
      { args: ['api', '--method', 'POST'], replies: [{ stdout: [] }] },
      statuses,
    ]);
    const done = automerge(repo, '--no-wait', '--label', 'automerge');
    expect(JSON.parse(done.stdout).via).toBe('label automerge');
    expect(record(repo).method).toBeUndefined();
    expect(calls()).toContainEqual([
      ...['api', '--method', 'POST', 'repos/{owner}/{repo}/issues/461/labels'],
      ...['-f', 'labels[]=automerge'],
    ]);
    expect(automerge(repo, '--no-wait', '--label', 'ready').stderr).toContain(
      "doesn't look like a merge label",
    );
  });

  test('refuses a draft PR and names the step that readies it', () => {
    const repo = soloRepo();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    const calls = fakeGh([
      { args: ['api', PR], replies: [{ stdout: { ...rest(head, false, 'draft'), draft: true } }] },
      checks(null),
      {
        args: ['api', 'repos/{owner}/{repo}/branches/main/protection/required_status_checks'],
        replies: [{ stdout: { contexts: ['gate'] } }],
      },
      handOff,
      statuses,
    ]);
    const draft = automerge(repo, '--no-wait');
    expect(draft.code).toBe(2);
    expect(draft.stderr).toContain('PR 461 is a draft');
    expect(draft.stderr).toContain('`gh pr ready 461`');
    expect(draft.stderr).not.toContain('GitHub reports this PR as draft');
    expect(calls().some((call) => call[0] === 'pr' && call[1] === 'merge')).toBe(false);
    // With a merge label too, and with its check never created, it refuses at once: no label, no wait.
    const labelled = fakeGh([
      { args: ['api', PR], replies: [{ stdout: { ...rest(head, false, 'draft'), draft: true } }] },
      { args: ['api', '--paginate', '--slurp'], replies: [{ stdout: [{ check_runs: [] }] }] },
      { args: ['api'], replies: [{ stdout: { statuses: [], workflow_runs: [] } }] },
    ]);
    const started = Date.now();
    const label = automerge(repo, '--label', 'automerge', '--timeout', '30');
    expect(label.code).toBe(2);
    expect(label.stderr).toContain('PR 461 is a draft');
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(labelled().some((call) => call.some((arg) => arg.includes('/labels')))).toBe(false);
  });

  test('refuses what auto-merge would merge at once, a missing check and a stacked PR', () => {
    const repo = soloRepo();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    // Nothing holds a clean PR back, so gh would merge it now instead of turning auto-merge on.
    let calls = fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest(head, false, 'clean') }] },
      checks(null),
      {
        args: ['api', 'repos/{owner}/{repo}/branches/main/protection/required_status_checks'],
        replies: [{ stdout: { contexts: ['gate'] } }],
      },
      handOff,
      statuses,
    ]);
    const clean = automerge(repo, '--no-wait');
    expect(clean.code).toBe(2);
    expect(clean.stderr).toContain('GitHub would merge this PR at once');
    expect(calls().some((call) => call[0] === 'pr' && call[1] === 'merge')).toBe(false);
    // Until GitHub has worked mergeability out, gh's own read could still find it clean.
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest(head, false, 'unknown') }] },
      checks(null),
      {
        args: ['api', 'repos/{owner}/{repo}/branches/main/protection/required_status_checks'],
        replies: [{ stdout: { contexts: ['gate'] } }],
      },
      handOff,
      statuses,
    ]);
    expect(automerge(repo, '--no-wait').stderr).toContain('run solo automerge again in a moment');
    // Auto-merge waits only for what branch protection requires; Solo's extra check must pass first.
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest(head, false) }] },
      checks(null),
      {
        args: ['api', 'repos/{owner}/{repo}/branches/main/protection/required_status_checks'],
        replies: [{ stdout: { contexts: ['build'] } }],
      },
      handOff,
      statuses,
    ]);
    expect(automerge(repo, '--no-wait').stderr).toContain("branch protection doesn't require gate");
    // A label workflow decides for itself.
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest(head, false, 'clean') }] },
      checks(null),
      { args: ['api', '--method', 'POST'], replies: [{ stdout: [] }] },
      statuses,
    ]);
    expect(automerge(repo, '--no-wait', '--label', 'automerge').code).toBe(0);
    // A required check that never reported can't be waited on.
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest(head, false) }] },
      { args: ['api', '--paginate', '--slurp'], replies: [{ stdout: [{ check_runs: [] }] }] },
      {
        args: ['api', 'repos/{owner}/{repo}/branches/main/protection/required_status_checks'],
        replies: [{ stdout: { contexts: ['gate'] } }],
      },
      handOff,
      statuses,
    ]);
    expect(automerge(repo, '--no-wait').stderr).toContain('gate (missing)');
    // A PR stacked on another open PR's branch waits for the one below.
    writeFileSync(settingsPath(repo, 'config.local.toml'), 'base_branch = "main"\n');
    calls = fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest(head, false, 'blocked', 'lower') }] },
      checks(null),
      {
        args: ['api', 'repos/{owner}/{repo}/pulls?state=open&per_page=100'],
        replies: [
          {
            stdout: [
              [
                {
                  number: 460,
                  head: { ref: 'lower', repo: { full_name: 'o/r' } },
                  base: { ref: 'main', repo: { full_name: 'o/r' } },
                },
              ],
            ],
          },
        ],
      },
      {
        args: ['api', 'repos/{owner}/{repo}/branches/main/protection/required_status_checks'],
        replies: [{ stdout: { contexts: ['gate'] } }],
      },
      handOff,
      statuses,
    ]);
    expect(automerge(repo, '--no-wait').stderr).toContain('stacked on PR 460');
    expect(calls().some((call) => call[0] === 'pr' && call[1] === 'merge')).toBe(false);
  });

  // `gate` needs another job: GitHub creates its check run only once that job is done.
  const gateRuns = (...replies: ('absent' | 'running' | 'success' | 'failure')[]): Rule => ({
    args: ['api', '--paginate', '--slurp'],
    replies: replies.map((state) => ({
      stdout: [
        {
          check_runs:
            state === 'absent'
              ? []
              : [
                  {
                    name: 'gate',
                    status: state === 'running' ? 'in_progress' : 'completed',
                    conclusion: state === 'running' ? null : state,
                  },
                ],
        },
      ],
    })),
  });
  const workflows = (head: string, status: string): Rule => ({
    args: ['api', `repos/{owner}/{repo}/actions/runs?head_sha=${head}&per_page=100`],
    replies: [{ stdout: { workflow_runs: [{ status: 'completed' }, { status }] } }],
  });
  // The studio's repos require checks through a ruleset, with no classic branch protection.
  const ruleset: Rule[] = [
    {
      args: ['api', 'repos/{owner}/{repo}/branches/main/protection/required_status_checks'],
      replies: [{ code: 1, stderr: 'gh: Branch not protected (HTTP 404)' }],
    },
    {
      args: ['api', 'repos/{owner}/{repo}/rules/branches/main?per_page=100'],
      replies: [
        {
          stdout: [
            { type: 'deletion' },
            {
              type: 'required_status_checks',
              parameters: { required_status_checks: [{ context: 'gate' }] },
            },
          ],
        },
      ],
    },
  ];
  const posted = (calls: string[][]) =>
    calls.some((call) => call.includes('--auto') || call.includes('POST'));
  const label: Rule = { args: ['api', '--method', 'POST'], replies: [{ stdout: [] }] };

  for (const via of [[], ['--label', 'automerge']])
    test(`waits for a required check GitHub has not created yet, then hands off ${via.join(' ')}`, () => {
      const repo = soloRepo();
      const head = git(repo, ['rev-parse', 'HEAD']);
      reviewed(repo, head);
      const open = { stdout: rest(head, false) };
      const calls = fakeGh([
        {
          args: ['api', PR],
          replies: [open, open, open, open, open, open, { stdout: rest(head, true) }],
        },
        gateRuns('absent', 'absent', 'running'),
        workflows(head, 'in_progress'),
        ...ruleset,
        handOff,
        label,
        statuses,
      ]);
      const done = automerge(repo, '--timeout', '30', ...via);
      expect(done.stderr).toBe('');
      expect(JSON.parse(done.stdout).status).toBe('merged');
      expect(posted(calls())).toBe(true);
    });

  test('a check that passes between two polls ends in solo merge, not a refusal', () => {
    const repo = soloRepo();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    const blocked = { stdout: rest(head, false) };
    const calls = fakeGh([
      { args: ['api', PR], replies: [blocked, blocked, { stdout: rest(head, false, 'clean') }] },
      gateRuns('absent', 'success'),
      workflows(head, 'in_progress'),
      ...ruleset,
      handOff,
      statuses,
    ]);
    const done = automerge(repo, '--timeout', '30');
    expect(done.stderr).toBe('');
    // Nothing failed: scripts and hooks must not read ready-to-merge as an error.
    expect(done.code).toBe(0);
    expect(JSON.parse(done.stdout)).toMatchObject({ status: 'ready-to-merge', head });
    expect(JSON.parse(done.stdout).next).toContain('solo merge 461');
    expect(posted(calls())).toBe(false);
    expect(existsSync(handoffs(repo))).toBe(false);
  });

  test('one failed read does not lose the wait', () => {
    const repo = soloRepo();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    const open = { stdout: rest(head, false) };
    const calls = fakeGh([
      {
        args: ['api', PR],
        replies: [{ code: 1, stderr: 'gh: Bad Gateway (HTTP 502)' }, open],
      },
      gateRuns('running'),
      label,
      statuses,
    ]);
    const done = automerge(repo, '--no-wait', '--label', 'automerge');
    expect(done.stderr).toContain('HTTP 502');
    expect(posted(calls())).toBe(false);
    // The label taken off by the time the wait looks again.
    const unlabelled = { stdout: { ...rest(head, false), labels: [] } };
    fakeGh([
      {
        args: ['api', PR],
        replies: [{ code: 1, stderr: 'gh: Bad Gateway (HTTP 502)' }, unlabelled],
      },
      gateRuns('running'),
      label,
      statuses,
    ]);
    const waited = automerge(repo, '--label', 'automerge', '--timeout', '5');
    expect(JSON.parse(waited.stdout)).toMatchObject({ status: 'not-handed-off' });
  });

  test('an uncreated check that then fails, or --no-wait, hands nothing off', () => {
    const repo = soloRepo();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    const rules = (...states: Parameters<typeof gateRuns>): Rule[] => [
      { args: ['api', PR], replies: [{ stdout: rest(head, false) }] },
      gateRuns(...states),
      workflows(head, 'queued'),
      ...ruleset,
      handOff,
      label,
      statuses,
    ];
    let calls = fakeGh(rules('absent', 'failure'));
    const failed = automerge(repo, '--timeout', '30', '--label', 'automerge');
    expect(failed.stderr).toContain('gate (fail)');
    expect(posted(calls())).toBe(false);
    calls = fakeGh(rules('absent'));
    const now = automerge(repo, '--no-wait', '--label', 'automerge');
    expect(now.code).toBe(2);
    expect(now.stderr).toContain("gate isn't created yet");
    expect(posted(calls())).toBe(false);
    calls = fakeGh(rules('absent'));
    expect(automerge(repo, '--timeout', '1').stderr).toContain("gate isn't created yet");
    expect(posted(calls())).toBe(false);
  });

  test('refuses a missing check once every workflow run on the head has finished', () => {
    const repo = soloRepo();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    const calls = fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest(head, false) }] },
      gateRuns('absent'),
      workflows(head, 'completed'),
      label,
      statuses,
    ]);
    const done = automerge(repo, '--label', 'automerge', '--timeout', '30');
    expect(done.stderr).toContain('gate (missing)');
    expect(posted(calls())).toBe(false);
    expect(reopenCalls(calls())).toEqual([]);
  });

  // GitHub sometimes starts no pull_request run for a new head; reopening the PR starts them.
  const noRuns = (head: string, ...later: { status: string }[][]): Rule => ({
    args: ['api', `repos/{owner}/{repo}/actions/runs?head_sha=${head}&per_page=100`],
    replies: [
      { workflow_runs: [], total_count: 0 },
      ...later.map((runs) => ({ workflow_runs: runs })),
    ].map((stdout) => ({ stdout })),
  });
  const activity = (head: string, minutesAgo: number): Rule => ({
    args: ['api', 'repos/{owner}/{repo}/activity?ref=refs%2Fheads%2Ffeature&per_page=100'],
    replies: [
      {
        stdout: [
          {
            after: head,
            activity_type: 'branch_creation',
            timestamp: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
          },
        ],
      },
    ],
  });
  const patch: Rule = { args: ['api', '--method', 'PATCH'], replies: [{ stdout: {} }] };
  const reopenCalls = (calls: string[][]) =>
    calls.filter((call) => call.includes('PATCH')).map((call) => call.at(-1));
  const closeAndReopen =
    'gh api --method PATCH repos/{owner}/{repo}/pulls/461 -f state=closed && gh api --method PATCH repos/{owner}/{repo}/pulls/461 -f state=open';

  const openedAgo = (head: string, minutes: number) => ({
    stdout: {
      ...rest(head, false),
      created_at: new Date(Date.now() - minutes * 60_000).toISOString(),
    },
  });
  /** A reviewed PR whose head GitHub started no run for, opened and pushed that many minutes ago. */
  const stalled = (head: string, opened: number, pushed = opened): Rule[] => [
    { args: ['api', PR], replies: [openedAgo(head, opened)] },
    gateRuns('absent'),
    noRuns(head),
    activity(head, pushed),
    patch,
    ...ruleset,
    handOff,
    statuses,
  ];

  test('closes and reopens a PR once when GitHub started no run for its head, then hands off', () => {
    const repo = soloRepo();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    const open = openedAgo(head, 10);
    const calls = fakeGh([
      {
        args: ['api', PR],
        replies: [open, open, open, open, open, open, { stdout: rest(head, true) }],
      },
      gateRuns('absent', 'absent', 'running'),
      noRuns(head, [{ status: 'in_progress' }]),
      activity(head, 10),
      patch,
      ...ruleset,
      handOff,
      statuses,
    ]);
    const done = automerge(repo, '--timeout', '30', '--runs-due', '0');
    expect(done.stderr).toBe('');
    const output = JSON.parse(done.stdout);
    expect(output.status).toBe('merged');
    expect(output.note).toContain('closed and reopened PR 461');
    expect(reopenCalls(calls())).toEqual(['state=closed', 'state=open']);
    expect(posted(calls())).toBe(true);
    expect(readdirSync(handoffs(repo))).toEqual([]);
  });

  test('a reopen that starts nothing within the due time is not repeated: it blocks and says so', () => {
    const repo = soloRepo();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    const calls = fakeGh(stalled(head, 10));
    const done = automerge(repo, '--timeout', '30', '--runs-due', '0.3');
    expect(done.code).toBe(2);
    expect(done.stderr).toContain('still lists no workflow run');
    expect(done.stderr).toContain('after Solo closed and reopened PR 461');
    expect(done.stderr).toContain(closeAndReopen);
    expect(reopenCalls(calls())).toEqual(['state=closed', 'state=open']);
    expect(posted(calls())).toBe(false);
  });

  test('a wait that runs out soon after its reopen says to wait again, not that runs never started', () => {
    const repo = soloRepo();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    // The reopen is due at once, and closing and reopening outlast the wait, so it ends first.
    const slow: Rule = {
      args: ['api', '--method', 'PATCH'],
      replies: [{ stdout: {}, sleep: 2.5 }],
    };
    const calls = fakeGh([slow, ...stalled(head, 10)]);
    const done = automerge(repo, '--timeout', '4', '--runs-due', '0');
    expect(done.code).toBe(2);
    expect(reopenCalls(calls())).toEqual(['state=closed', 'state=open']);
    expect(done.stderr).toContain('the wait ran out before any started');
    expect(done.stderr).toContain('run solo automerge again');
    expect(done.stderr).not.toContain('still lists no workflow run');
  });

  test('a branch pushed long before its PR opened is not reopened on the first look', () => {
    const repo = soloRepo();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    const calls = fakeGh(stalled(head, 1, 30));
    const done = automerge(repo, '--timeout', '1');
    expect(done.code).toBe(2);
    expect(reopenCalls(calls())).toEqual([]);
    expect(done.stderr).toContain(closeAndReopen);
  });

  test("an earlier run's reopen doesn't count for a rerun, which waits the full time again", () => {
    const repo = soloRepo();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    // What an earlier build left after its own reopen of this head.
    mkdirSync(handoffs(repo), { recursive: true });
    writeFileSync(
      join(handoffs(repo), 'reopened-pr-461.json'),
      JSON.stringify({ head, at: new Date(Date.now() - 10 * 60_000).toISOString() }),
    );
    const calls = fakeGh(stalled(head, 20));
    const done = automerge(repo, '--timeout', '1');
    expect(done.code).toBe(2);
    expect(done.stderr).not.toContain('after Solo closed and reopened');
    expect(done.stderr).toContain(closeAndReopen);
    expect(reopenCalls(calls())).toEqual([]);
  });

  test('without permission, or before the runs are overdue, nothing is reopened and the commands are given', () => {
    const repo = soloRepo();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    const rules = (minutesAgo: number): Rule[] => [
      { args: ['api', PR], replies: [{ stdout: rest(head, false) }] },
      gateRuns('absent'),
      noRuns(head),
      activity(head, minutesAgo),
      patch,
      ...ruleset,
      handOff,
      statuses,
    ];
    let calls = fakeGh(rules(10));
    const unallowed = cli([
      ...['--repo', repo, 'automerge', '461', '--require-check', 'gate', '--interval', '0.05'],
      ...['--timeout', '5'],
    ]);
    expect(unallowed.code).toBe(2);
    expect(unallowed.stderr).toContain('GitHub lists no workflow run for head');
    expect(unallowed.stderr).toContain(closeAndReopen);
    expect(reopenCalls(calls())).toEqual([]);
    calls = fakeGh(rules(0));
    const early = automerge(repo, '--timeout', '1');
    expect(early.code).toBe(2);
    expect(early.stderr).toContain(closeAndReopen);
    expect(reopenCalls(calls())).toEqual([]);
    expect(posted(calls())).toBe(false);
  });

  test('auto-merge counts the checks a ruleset requires', () => {
    const repo = soloRepo();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest(head, false) }] },
      gateRuns('running'),
      ...ruleset,
      handOff,
      statuses,
    ]);
    expect(automerge(repo, '--no-wait').stderr).toBe('');
  });

  test("a handoff the turn guard caught outside Solo is Solo's once solo automerge runs", () => {
    const repo = soloRepo();
    const home = scratch();
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    recorded(repo, { outside_solo: true, blocks: 2 });
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest(head, false) }] },
      checks(null),
      {
        args: ['api', 'repos/{owner}/{repo}/branches/main/protection/required_status_checks'],
        replies: [{ stdout: { contexts: ['gate'] } }],
      },
      handOff,
      statuses,
    ]);
    expect(automerge(repo, '--no-wait').code).toBe(0);
    expect(record(repo).outside_solo).toBeUndefined();
    expect(hook(stop(repo), home)?.reason).toContain('solo wait-merge 461');
  });

  test('refuses a head without a clean saved review, or without permission, and hands nothing off', () => {
    const repo = soloRepo();
    commit(repo, 'calc.py', 'def add(a, b):\n    return a * b\n', 'the change');
    const head = git(repo, ['rev-parse', 'HEAD']);
    reviewed(repo, head);
    commit(repo, 'calc.py', 'def add(a, b):\n    return a + b\n', 'fix');
    const next = git(repo, ['rev-parse', 'HEAD']);
    const calls = fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest(next, false) }] },
      checks(null),
      {
        args: ['api', 'repos/{owner}/{repo}/branches/main/protection/required_status_checks'],
        replies: [{ stdout: { contexts: ['gate'] } }],
      },
      handOff,
      statuses,
    ]);
    const unreviewed = automerge(repo, '--no-wait');
    expect(unreviewed.code).toBe(2);
    expect(unreviewed.stderr).toContain('1 commit after the reviewed head');
    const unallowed = cli([
      ...['--repo', repo, 'automerge', '461', '--require-check', 'gate', '--no-wait'],
    ]);
    expect(unallowed.stderr).toContain('inspect what merging triggers first');
    expect(calls().some((call) => call[0] === 'pr' && call[1] === 'merge')).toBe(false);
    expect(existsSync(handoffs(repo))).toBe(false);
  });

  // `gate` ran in GitHub Actions run 987; `deploy` reports from another service.
  const failedRuns: Rule = {
    args: ['api', '--paginate', '--slurp'],
    replies: [
      {
        stdout: [
          {
            check_runs: [
              {
                name: 'gate',
                status: 'completed',
                conclusion: 'failure',
                html_url: 'https://github.com/o/r/actions/runs/987/job/654',
              },
              {
                name: 'lint',
                status: 'completed',
                conclusion: 'cancelled',
                html_url: 'https://github.com/o/r/actions/runs/987/job/655',
              },
              {
                name: 'deploy',
                status: 'completed',
                conclusion: 'failure',
                html_url: 'https://deploys.example/42',
              },
            ],
          },
        ],
      },
    ],
  };
  const waitFailed = (repo: string) =>
    cli([
      ...['--repo', repo, 'wait-merge', '461', '--interval', '0.05'],
      ...['--require-check', 'gate', '--require-check', 'lint', '--require-check', 'deploy'],
    ]);

  test('a failed required check takes the PR off auto-merge and returns the exact steps', () => {
    const repo = soloRepo();
    const home = scratch();
    recorded(repo, { head: 'h', method: 'rebase' });
    const calls = fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest('h', false) }] },
      failedRuns,
      handOff,
      statuses,
      { args: ['pr', 'view', '461'], replies: [{ stdout: { labels: [], autoMergeRequest: {} } }] },
    ]);
    const done = waitFailed(repo);
    expect(done.code).toBe(1);
    const result = JSON.parse(done.stdout);
    expect(result).toMatchObject({
      status: 'check-failed',
      failed_checks: ['gate', 'lint', 'deploy'],
      commands: {
        off_automerge: 'gh pr merge 461 --disable-auto',
        rerun_failed: ['gh run rerun 987 --failed'],
        hand_back: 'solo automerge 461 --method rebase',
      },
    });
    expect(calls()).toContainEqual(['pr', 'merge', '461', '--disable-auto']);
    expect(result.next).toContain('taken off automerge');
    expect(result.next).toContain('gh run rerun 987 --failed');
    expect(result.next).toContain('once per delivery');
    // GitHub reruns failed jobs only once the whole run has finished.
    expect(result.next).toContain('gh run watch 987');
    expect(result.next).toContain('deploy');
    // Off automerge, nothing is left to wait on, so the turn guard lets the turn end.
    expect(readdirSync(handoffs(repo))).toEqual([]);
    expect(hook(stop(repo), home)).toBeNull();
  });

  test('a failed check on a labelled PR takes the label off and hands back with it', () => {
    const repo = soloRepo();
    recorded(repo, { via: 'label automerge' });
    const calls = fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest('h', false) }] },
      failedRuns,
      { args: ['api', '--method', 'DELETE'], replies: [{ stdout: [] }] },
      statuses,
    ]);
    const result = JSON.parse(waitFailed(repo).stdout);
    expect(calls()).toContainEqual([
      ...['api', '--method', 'DELETE', 'repos/{owner}/{repo}/issues/461/labels/automerge'],
    ]);
    expect(result.commands).toEqual({
      off_automerge: 'gh api --method DELETE repos/{owner}/{repo}/issues/461/labels/automerge',
      rerun_failed: ['gh run rerun 987 --failed'],
      hand_back: 'solo automerge 461 --label automerge',
    });
  });

  test('when taking it off automerge fails, the command to run comes first and the hold stays', () => {
    const repo = soloRepo();
    const home = scratch();
    recorded(repo);
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest('h', false) }] },
      failedRuns,
      { args: ['pr', 'merge'], replies: [{ code: 1, stderr: 'GraphQL: refused' }] },
      statuses,
    ]);
    const result = JSON.parse(waitFailed(repo).stdout);
    expect(result.status).toBe('check-failed');
    expect(result.next).toMatch(
      /^.*taking it off automerge failed \(GraphQL: refused\).*Run gh pr merge 461 --disable-auto now/,
    );
    expect(result.commands.hand_back).toBe('solo automerge 461');
    expect(record(repo).waiter).toBeUndefined();
    expect(hook(stop(repo), home)?.reason).toContain('solo wait-merge 461');
  });

  test('a wait that timed out gives the hold back, and its waiter announced its end', async () => {
    const repo = soloRepo();
    const home = scratch();
    recorded(repo);
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest('h', false) }] },
      checks(null),
      statuses,
    ]);
    const child = spawn(
      process.execPath,
      [
        join(PLUGIN, 'scripts', 'solo.mjs'),
        ...['--repo', repo, 'wait-merge', '461', '--timeout', '1', '--interval', '0.05'],
      ],
      { env: process.env, stdio: 'ignore' },
    );
    started.push(child);
    for (let i = 0; i < 100 && !record(repo).waiter; i++)
      await new Promise((done) => setTimeout(done, 20));
    const waiter = record(repo).waiter;
    expect(waiter.pid).toBe(child.pid);
    expect(Date.parse(waiter.until)).toBeGreaterThan(Date.now());
    expect(hook(stop(repo), home)).toBeNull();
    await new Promise((done) => child.on('exit', done));
    expect(record(repo).waiter).toBeUndefined();
    expect(hook(stop(repo), home)?.reason).toContain('solo wait-merge 461');
  });

  test('a push after the handoff takes the PR off automerge instead of merging it unreviewed', () => {
    const repo = soloRepo();
    const home = scratch();
    recorded(repo, { head: 'reviewed', via: 'label automerge' });
    const calls = fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest('pushed-later', false) }] },
      checks(null),
      { args: ['api', '--method', 'DELETE'], replies: [{ stdout: [] }] },
      statuses,
    ]);
    const done = cli([
      ...['--repo', repo, 'wait-merge', '461', '--require-check', 'gate', '--interval', '0.05'],
    ]);
    expect(done.code).toBe(1);
    expect(JSON.parse(done.stdout)).toMatchObject({ status: 'head-moved' });
    expect(JSON.parse(done.stdout).next).toContain('taken off automerge');
    expect(calls()).toContainEqual([
      ...['api', '--method', 'DELETE', 'repos/{owner}/{repo}/issues/461/labels/automerge'],
    ]);
    expect(readdirSync(handoffs(repo))).toEqual([]);
    expect(hook(stop(repo), home)).toBeNull();
  });

  test('a push that merged before a poll saw it is reported as merged unreviewed', () => {
    const repo = soloRepo();
    recorded(repo, { head: 'reviewed' });
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest('pushed-later', true) }] },
      checks('success'),
      statuses,
    ]);
    const done = cli([
      ...['--repo', repo, 'wait-merge', '461', '--require-check', 'gate', '--interval', '0.05'],
    ]);
    expect(done.code).toBe(1);
    const result = JSON.parse(done.stdout);
    expect(result.status).toBe('merged-unreviewed');
    expect(result.next).toContain('review reviewed..pushed-later');
    expect(readdirSync(handoffs(repo))).toEqual([]);
  });

  // Seen in a real repo: green checks, GitHub saying clean, auto-merge on, and the timeout still
  // said "checks pending".
  test('a wait that times out names what it is still waiting on', () => {
    const repo = soloRepo();
    const wait = [
      ...['--repo', repo, 'wait-merge', '461', '--require-check', 'gate'],
      ...['--timeout', '0.1', '--interval', '0.05'],
    ];
    recorded(repo);
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest('h', false, 'clean') }] },
      checks('success'),
      statuses,
    ]);
    const green = JSON.parse(cli(wait).stdout);
    expect(green.status).toBe('timeout');
    expect(green.pending_checks).toBeUndefined();
    expect(green.next).toContain(
      "Every required check passed and GitHub reads the PR as clean, but auto-merge hasn't merged it yet",
    );
    expect(green.next).not.toContain('pending');
    recorded(repo);
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest('h', false) }] },
      checks(null),
      statuses,
    ]);
    const running = JSON.parse(cli(wait).stdout);
    expect(running.pending_checks).toEqual(['gate']);
    expect(running.next).toContain("required check gate hasn't passed yet");
  });

  // Seen in a real repo: a task whose PR merged through auto-merge kept an unfinished record, and
  // the next merge in another worktree waited on it.
  test('a merge seen by wait-merge finishes the task record', () => {
    const repo = soloRepo();
    const store = new Store(repo, 'shipping');
    store.start('Ship it', []);
    recorded(repo, { head: 'h' });
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest('h', true) }] },
      checks('success'),
      statuses,
    ]);
    const done = cli([
      ...['--repo', repo, '--task', 'shipping', 'wait-merge', '461', '--interval', '0.05'],
    ]);
    const result = JSON.parse(done.stdout);
    expect(result).toMatchObject({ status: 'merged', task_record: 'shipping' });
    const data = store.load();
    expect(data.end_state).toBe('merged');
    expect(data.merge_history?.at(-1)).toMatchObject({
      pr: '461',
      head: 'h',
      by: 'auto-merge or a merge label',
      status: 'verified',
    });
    expect(new Store(repo, 'next').openElsewhere()).toEqual([]);
    // A wait on a merged PR nobody here handed off finishes nothing.
    const other = soloRepo();
    const unrelated = new Store(other, 'unrelated');
    unrelated.start('Something else', []);
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: rest('h', true) }] },
      checks('success'),
      statuses,
    ]);
    const seen = JSON.parse(
      cli([...['--repo', other, '--task', 'unrelated', 'wait-merge', '461', '--interval', '0.05']])
        .stdout,
    );
    expect(seen.status).toBe('merged');
    expect(seen.task_record).toBeUndefined();
    expect(unrelated.load().end_state).not.toBe('merged');
  });

  test('a label taken off ends the wait and the hold', () => {
    const repo = soloRepo();
    const home = scratch();
    recorded(repo);
    fakeGh([
      {
        args: ['api', PR],
        replies: [{ stdout: { ...rest('h', false), labels: [{ name: 'bug' }] } }],
      },
      checks(null),
      statuses,
    ]);
    const done = cli([
      ...['--repo', repo, 'wait-merge', '461', '--require-check', 'gate', '--interval', '0.05'],
    ]);
    expect(done.code).toBe(1);
    expect(JSON.parse(done.stdout).status).toBe('not-handed-off');
    expect(readdirSync(handoffs(repo))).toEqual([]);
    expect(hook(stop(repo), home)).toBeNull();
  });
});

describe('named skills', () => {
  const skillTool = (session: string, repo: string, skill: string) => ({
    hook_event_name: 'PostToolUse',
    session_id: session,
    cwd: repo,
    tool_name: 'Skill',
    tool_input: { skill: `sidecut-solo:${skill}` },
  });

  test('a slash-command ask that never loaded gets one reminder', () => {
    const home = scratch();
    const repo = scratch();
    const ask =
      'Fix the hook, then /sidecut-solo:solo-review-code and /sidecut-solo:solo-ship. Also /sidecut-solo:solo-plan and /sidecut-solo:solo-made-up.';
    hook(prompt(repo, ask), home, 'UserPromptSubmit');
    hook(skillTool('s1', repo, 'solo-plan'), home, 'PostToolUse');
    const raised = hook(stop(repo), home);
    expect(raised?.decision).toBe('block');
    expect(raised?.reason).toContain('sidecut-solo:solo-review-code, sidecut-solo:solo-ship');
    expect(raised?.reason).not.toContain('solo-plan');
    expect(raised?.reason).not.toContain('made-up');
    expect(hook(stop(repo), home)).toBeNull();
  });

  test('a user-only skill asked for mid-message is handed back to the user, not loaded', () => {
    const home = scratch();
    const repo = scratch();
    // The fixture skill sets disable-model-invocation, so the skill tool refuses it.
    const hooks = join(pluginWithUserOnlySkill(PLUGIN), 'hooks');
    const ask =
      'Ship it, then /sidecut-solo:solo-fixture-user-only and /sidecut-solo:solo-review-code.';
    hook(prompt(repo, ask), home, 'UserPromptSubmit', hooks);
    const raised = hook(stop(repo), home, 'Stop', hooks);
    expect(raised?.decision).toBe('block');
    expect(raised?.reason).toContain(
      'You asked for sidecut-solo:solo-review-code with a slash command',
    );
    expect(raised?.reason).toContain(
      '`/sidecut-solo:solo-fixture-user-only` only starts when the user sends it',
    );
    expect(raised?.reason).toContain("Don't load it");
    expect(raised?.reason).not.toMatch(/solo-review-code, sidecut-solo:solo-fixture-user-only/);
    expect(hook(stop(repo), home, 'Stop', hooks)).toBeNull();
  });

  test('a user-only skill alone never asks for the skill tool', () => {
    const home = scratch();
    const repo = scratch();
    const hooks = join(pluginWithUserOnlySkill(PLUGIN), 'hooks');
    hook(
      prompt(repo, 'Thanks. /sidecut-solo:solo-fixture-user-only'),
      home,
      'UserPromptSubmit',
      hooks,
    );
    const raised = hook(stop(repo), home, 'Stop', hooks);
    expect(raised?.reason).not.toContain('the Skill tool');
    expect(raised?.reason).toContain('ask the user in one line to send the command by itself');
  });

  test('no shipped Solo skill is user-only, so the skill tool can load every one', () => {
    const home = scratch();
    const repo = scratch();
    hook(prompt(repo, 'Thanks. /sidecut-solo:solo-test-plugin'), home, 'UserPromptSubmit');
    const raised = hook(stop(repo), home);
    expect(raised?.reason).toContain('sidecut-solo:solo-test-plugin');
    expect(raised?.reason).not.toContain('only starts when the user sends it');
  });

  test('prose names in a brief never trigger it', () => {
    const home = scratch();
    const repo = scratch();
    const brief =
      'Plan with `solo-plan`, build with solo-build and deliver through sidecut-solo:solo-ship. Next steps: /solo-test-product.';
    hook(prompt(repo, brief, 'b1'), home, 'UserPromptSubmit');
    expect(hook(stop(repo, 'b1'), home)).toBeNull();
  });

  test('slash commands in quotes, code or relayed text never trigger it', () => {
    const home = scratch();
    const repo = scratch();
    const quoted = [
      'Thanks, carry on.',
      '<cross-session-message from="local_x">Ran /sidecut-solo:solo-test-product; green.</cross-session-message>',
      '<~agent-message>/sidecut-solo:solo-review-code</~agent-message>',
      '<side-sessions-event>/sidecut-solo:solo-plan finished</side-sessions-event>',
      // Claude Code's own paste shape: the closing tag repeats the id.
      '<pasted_content id="p1">\nRun /sidecut-solo:solo-ship now.\n</pasted_content id="p1">',
      '> Earlier: /sidecut-solo:solo-write',
      'Compare `/sidecut-solo:solo-build` with:',
      '```',
      '/sidecut-solo:solo-test-plugin',
      '```',
      'Path skills/sidecut-solo:solo-debug/SKILL.md',
      'Double ``/sidecut-solo:solo-update-context`` code, and a longer close:',
      '```',
      '/sidecut-solo:solo-list-work',
      '````',
      '<task-notification>/sidecut-solo:solo-research done',
    ].join('\n');
    hook(prompt(repo, quoted, 'q1'), home, 'UserPromptSubmit');
    expect(hook(stop(repo, 'q1'), home)).toBeNull();
  });

  test('own words after a paste or a truncated relayed report still count', () => {
    const home = scratch();
    const repo = scratch();
    const text = [
      '<pasted_content id="p1">',
      'error log',
      '</pasted_content id="p1">',
      '<agent-message>',
      '```',
      'log cut off',
      '</agent-message>',
      'Fix it, then /sidecut-solo:solo-ship',
    ].join('\n');
    hook(prompt(repo, text, 'a1'), home, 'UserPromptSubmit');
    expect(hook(stop(repo, 'a1'), home)?.reason).toContain('sidecut-solo:solo-ship');
  });

  test('on Codex a slash command opening the prompt is still owed', () => {
    const home = scratch();
    const repo = scratch();
    const codex = { ...prompt(repo, '/sidecut-solo:solo-review-code PR 32', 'o1'), turn_id: 't' };
    hook(codex, home, 'UserPromptSubmit');
    expect(hook({ ...stop(repo, 'o1'), turn_id: 't' }, home)?.reason).toContain(
      'sidecut-solo:solo-review-code',
    );
  });

  test('a `$` mention counts as loaded only on Codex', () => {
    const home = scratch();
    const repo = scratch();
    hook(
      prompt(repo, 'They said use $sidecut-solo:solo-review-code', 'm1'),
      home,
      'UserPromptSubmit',
    );
    hook(prompt(repo, 'Now /sidecut-solo:solo-review-code', 'm1'), home, 'UserPromptSubmit');
    expect(hook(stop(repo, 'm1'), home)?.reason).toContain('sidecut-solo:solo-review-code');
  });

  test('a skill the host loads itself, or a prompt the host made, needs no reminder', () => {
    const home = scratch();
    const repo = scratch();
    // Claude Code expands a slash command that opens the prompt; Codex injects a `$` mention.
    hook(prompt(repo, '/sidecut-solo:solo-review-code PR 31', 'h1'), home, 'UserPromptSubmit');
    expect(hook(stop(repo, 'h1'), home)).toBeNull();
    const codex = {
      ...prompt(repo, 'Run $sidecut-solo:solo-test-product on it', 'h2'),
      turn_id: 't',
    };
    hook(codex, home, 'UserPromptSubmit');
    expect(hook({ ...stop(repo, 'h2'), turn_id: 't' }, home)).toBeNull();
    const wakeup = {
      ...prompt(repo, 'Then /sidecut-solo:solo-ship', 'h3'),
      source: 'loop_wakeup',
    };
    hook(wakeup, home, 'UserPromptSubmit');
    expect(hook(stop(repo, 'h3'), home)).toBeNull();
  });

  test('Codex raises an owed slash command the same way, and a read SKILL.md counts as loaded', () => {
    const home = scratch();
    const repo = scratch();
    const ask = 'Review it, then /sidecut-solo:solo-review-code and /sidecut-solo:solo-ship.';
    hook({ ...prompt(repo, ask, 'c1'), turn_id: 't' }, home, 'UserPromptSubmit');
    hook(
      {
        hook_event_name: 'PostToolUse',
        session_id: 'c1',
        turn_id: 't',
        cwd: repo,
        tool_name: 'Bash',
        tool_input: {
          command: `sed -n 1,200p ${join(PLUGIN, 'skills', 'solo-review-code', 'SKILL.md')}`,
        },
      },
      home,
      'PostToolUse',
    );
    const raised = hook({ ...stop(repo, 'c1'), turn_id: 't' }, home);
    expect(raised?.decision).toBe('block');
    expect(raised?.reason).toContain('sidecut-solo:solo-ship');
    expect(raised?.reason).not.toContain('solo-review-code');
  });

  test('Codex on Windows reading SKILL.md through PowerShell, with backslashes, counts as loaded', () => {
    const home = scratch();
    const repo = scratch();
    hook(
      { ...prompt(repo, 'Then /sidecut-solo:solo-ship.', 'w1'), turn_id: 't' },
      home,
      'UserPromptSubmit',
    );
    hook(
      {
        hook_event_name: 'PostToolUse',
        session_id: 'w1',
        turn_id: 't',
        cwd: repo,
        tool_name: 'Bash',
        tool_input: {
          command:
            'Get-Content -Raw C:\\Users\\a\\.codex\\plugins\\cache\\sidecut\\sidecut-solo\\0.66.33\\skills\\solo-ship\\SKILL.md',
        },
      },
      home,
      'PostToolUse',
    );
    expect(hook({ ...stop(repo, 'w1'), turn_id: 't' }, home)).toBeNull();
  });

  test('a huge run of one character is read quickly', () => {
    const home = scratch();
    const repo = scratch();
    for (const text of [
      '`'.repeat(200_000),
      ' '.repeat(200_000),
      '<agent-message '.repeat(20_000),
      // One line of backtick runs of 1,400 different lengths, about 1 MB.
      Array.from({ length: 1400 }, (_, k) => `${'`'.repeat(k + 1)} a `).join(''),
      '```x\n'.repeat(50_000),
    ]) {
      const started = Date.now();
      hook(prompt(repo, text, 'p1'), home, 'UserPromptSubmit');
      expect(Date.now() - started).toBeLessThan(3000);
    }
  });
});

describe('a merge that publishes', () => {
  const commit = 'a'.repeat(40);
  const publishing = (repo: string, extra: Record<string, unknown> = {}) => {
    mkdirSync(handoffs(repo), { recursive: true });
    writeFileSync(
      join(handoffs(repo), 'publish-461.json'),
      JSON.stringify({ ref: '461', merge_commit: commit, worktree: repo, blocks: 0, ...extra }),
    );
  };

  // The session this guards against: merge, start the release wait in the background, end the turn.
  test('holds the turn until something waits on the runs its merge commit started', () => {
    const repo = soloRepo();
    const home = scratch();
    publishing(repo, { at: new Date().toISOString() });
    const refused = hook(stop(repo), home);
    expect(refused?.decision).toBe('block');
    expect(refused?.reason).toContain(`solo wait-runs ${commit}`);
    expect(refused?.reason).toContain('merging publishes');
  });

  test('a record a day old is dropped instead of holding the turn', () => {
    const repo = soloRepo();
    const home = scratch();
    publishing(repo, { at: new Date(Date.now() - 25 * 3600 * 1000).toISOString() });
    expect(hook(stop(repo), home)).toBeNull();
    expect(existsSync(join(handoffs(repo), 'publish-461.json'))).toBe(false);
  });

  test('an old record already refused twice, or one with no readable time, is dropped too', () => {
    for (const extra of [
      { at: new Date(Date.now() - 25 * 3600 * 1000).toISOString(), blocks: 2 },
      { at: 'not a time' },
      {},
    ]) {
      const repo = soloRepo();
      publishing(repo, extra);
      expect(hook(stop(repo), scratch())).toBeNull();
      expect(existsSync(join(handoffs(repo), 'publish-461.json'))).toBe(false);
    }
  });

  test('a live wait-runs lets the turn end', () => {
    const repo = soloRepo();
    const home = scratch();
    publishing(repo, { waiter: { pid: sleeper(), at: 'now', until: later(60_000) } });
    expect(hook(stop(repo), home)).toBeNull();
    // Watched, it is kept even with no readable time.
    expect(existsSync(join(handoffs(repo), 'publish-461.json'))).toBe(true);
  });
});
