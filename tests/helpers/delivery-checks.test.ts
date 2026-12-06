import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { collectChecks, gate, protectedChecks } from '../../src/helper/delivery/delivery.ts';
import {
  cleanReview,
  cli,
  evidence,
  fakeGh,
  makeRepo,
  type Rule,
  settingsPath,
} from './fixture.ts';
import { NO_STATUSES, PR, PROTECTION, provider, restPr, runs } from './gh-replies.ts';

describe('checks', () => {
  test('a head change during collection blocks', () => {
    const { repo } = makeRepo();
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: restPr('old') }, { stdout: restPr('new') }] },
      { args: ['api', '--paginate', '--slurp'], replies: [{ stdout: runs(['tests', 'success']) }] },
      NO_STATUSES,
    ]);
    expect(() => collectChecks(repo, '1', ['tests'])).toThrow('head changed');
  });

  const REVIEWED = 'a'.repeat(40);
  const MOVED = 'b'.repeat(40);
  const atHead = (head: string): Rule[] => [
    { args: ['api', PR], replies: [{ stdout: restPr(head) }] },
    { args: ['api', '--paginate', '--slurp'], replies: [{ stdout: runs(['tests', 'success']) }] },
    NO_STATUSES,
  ];

  test('--reviewed-head passes when the PR head is the reviewed commit', () => {
    const { repo } = makeRepo();
    fakeGh(atHead(REVIEWED));
    const result = collectChecks(repo, '1', ['tests'], REVIEWED);
    expect(result.head).toBe(REVIEWED);
    expect(result.reviewed_head).toBe(REVIEWED);
    const shown = cli(['--repo', repo, 'checks', '1', '--reviewed-head', REVIEWED]);
    expect(shown.code).toBe(0);
    expect(JSON.parse(shown.stdout).reviewed_head).toBe(REVIEWED);
  });

  test('--reviewed-head refuses a PR whose head moved, before reading checks', () => {
    const { repo } = makeRepo();
    const calls = fakeGh(atHead(MOVED));
    expect(() => collectChecks(repo, '1', ['tests'], REVIEWED)).toThrow(
      `PR head moved: it is ${MOVED}, not the reviewed head ${REVIEWED}`,
    );
    expect(calls().some((args) => args.includes('--paginate'))).toBe(false);
    const shown = cli(['--repo', repo, 'checks', '1', '--reviewed-head', REVIEWED]);
    expect(shown.code).toBe(2);
    expect(shown.stderr).toContain('PR head moved');
  });

  for (const head of ['abc', 'A'.repeat(40), `${'a'.repeat(40)} `]) {
    test(`--reviewed-head refuses ${JSON.stringify(head)}, which isn't a full SHA`, () => {
      const { repo } = makeRepo();
      const calls = fakeGh(atHead(REVIEWED));
      expect(() => collectChecks(repo, '1', ['tests'], head)).toThrow('full commit SHA');
      expect(calls()).toEqual([]);
    });
  }

  for (const pr of ['--admin', '-1', '0', 'https://example.com/x/y/pull/1?token=bad']) {
    test(`refuses PR selector ${pr}`, () => {
      const { repo } = makeRepo();
      expect(() => collectChecks(repo, pr)).toThrow('positive number');
    });
  }

  test('missing checks with no workflow run on the head name the close-and-reopen commands', () => {
    const { repo } = makeRepo();
    const actions = 'repos/{owner}/{repo}/actions/runs?head_sha=abc&per_page=100';
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: restPr('abc') }] },
      { args: ['api', '--paginate', '--slurp'], replies: [{ stdout: runs() }] },
      {
        args: ['api', actions],
        replies: [
          { stdout: { total_count: 0, workflow_runs: [] } },
          { stdout: { total_count: 1, workflow_runs: [{ status: 'completed' }] } },
        ],
      },
      NO_STATUSES,
    ]);
    const none = JSON.parse(cli(['--repo', repo, 'checks', '1', '--require-check', 'lint']).stdout);
    expect(none.next).toContain('GitHub lists no workflow run for head abc');
    expect(none.next).toContain(
      'gh api --method PATCH repos/{owner}/{repo}/pulls/1 -f state=closed && gh api --method PATCH repos/{owner}/{repo}/pulls/1 -f state=open',
    );
    // A run on the head may still report the check: no reopening then.
    const ran = JSON.parse(cli(['--repo', repo, 'checks', '1', '--require-check', 'lint']).stdout);
    expect(ran.next).toBeUndefined();
  });

  test('local required checks cover unprotected repos and missing ones fail', () => {
    const { repo } = makeRepo();
    const calls = fakeGh(provider('abc'));
    const result = collectChecks(repo, '1', ['tests', 'lint']);
    expect(calls().some((args) => args.join(' ').includes('protection'))).toBe(false);
    expect(result.policy).toBe('local-require');
    expect(
      result.required_checks.filter((check: { name: string }) => check.name === 'lint'),
    ).toEqual([{ name: 'lint', state: 'MISSING', bucket: 'missing', link: '' }]);
    expect(
      gate(
        'abc',
        { ...evidence('abc'), required_checks: result.required_checks },
        true,
        cleanReview('abc'),
      ).allowed,
    ).toBe(false);
  });

  const matrix: [Record<string, string>, string[], string[]][] = [
    [{ 'config.toml': '["tests"]' }, ['smoke'], ['tests', 'smoke']],
    [
      { 'config.toml': '["obsolete"]', 'config.local.toml': '["tests"]' },
      ['smoke'],
      ['tests', 'smoke'],
    ],
    [{ 'config.toml': '["tests"]' }, [], ['tests']],
    [{}, ['tests', 'smoke'], ['tests', 'smoke']],
    [{ 'config.toml': '["tests", "tests"]' }, ['tests', 'smoke', 'smoke'], ['tests', 'smoke']],
  ];
  for (const testsState of ['SUCCESS', 'FAILURE', 'MISSING']) {
    for (const [files, flags, expected] of matrix) {
      test(`extra checks add to repo requirements (${testsState}, ${JSON.stringify(files)} + ${flags})`, () => {
        const { repo } = makeRepo();
        for (const [name, list] of Object.entries(files))
          writeFileSync(settingsPath(repo, name), `required_checks = ${list}\n`);
        const saved = Object.fromEntries(
          Object.keys(files).map((name) => [name, readFileSync(settingsPath(repo, name), 'utf8')]),
        );
        const reported: [string, string][] = [['smoke', 'success']];
        if (testsState !== 'MISSING') reported.push(['tests', testsState.toLowerCase()]);
        fakeGh([
          { args: ['api', PR], replies: [{ stdout: restPr('abc') }] },
          { args: ['api', '--paginate', '--slurp'], replies: [{ stdout: runs(...reported) }] },
          NO_STATUSES,
        ]);
        const result = cli([
          '--repo',
          repo,
          'checks',
          '1',
          ...flags.flatMap((name) => ['--require-check', name]),
        ]);
        expect(result.code).toBe(0);
        const shown = JSON.parse(result.stdout);
        expect(new Set(shown.required_checks.map((check: { name: string }) => check.name))).toEqual(
          new Set(expected),
        );
        expect(shown.required_checks).toHaveLength(expected.length);
        expect(gate('abc', shown, true, cleanReview('abc')).allowed).toBe(testsState === 'SUCCESS');
        for (const [name, content] of Object.entries(saved))
          expect(readFileSync(settingsPath(repo, name), 'utf8')).toBe(content);
      });
    }
  }
});

describe('REST check data', () => {
  test('branch protection names the required checks', () => {
    const { repo } = makeRepo();
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: restPr('abc') }] },
      { args: ['api', PROTECTION], replies: [{ stdout: { contexts: ['tests'], checks: [] } }] },
      {
        args: ['api', 'repos/{owner}/{repo}/rules/branches/main?per_page=100'],
        replies: [{ stdout: [] }],
      },
      {
        args: ['api', '--paginate', '--slurp'],
        replies: [{ stdout: runs(['tests', 'success'], ['lint', 'failure']) }],
      },
      NO_STATUSES,
    ]);
    const result = collectChecks(repo, '1');
    expect(result.policy).toBe('branch-protection');
    expect(result.required_checks).toEqual([
      { name: 'tests', state: 'SUCCESS', bucket: 'pass', link: 'https://ci/tests' },
    ]);
    expect(gate('abc', result, true, cleanReview('abc')).allowed).toBe(true);
  });

  test('rulesets name required checks too, and a plan without either has none', () => {
    const { repo } = makeRepo();
    const rules = 'repos/{owner}/{repo}/rules/branches/main?per_page=100';
    const upgrade = { code: 1, stderr: 'gh: Upgrade to GitHub Pro (HTTP 403)' };
    const required = { required_status_checks: [{ context: 'gate' }] };
    fakeGh([
      { args: ['api', PROTECTION], replies: [upgrade] },
      {
        args: ['api', rules],
        replies: [{ stdout: [{ type: 'required_status_checks', parameters: required }] }],
      },
    ]);
    expect(protectedChecks(repo, '1', 'main')).toEqual(['gate']);
    fakeGh([
      { args: ['api', PROTECTION], replies: [upgrade] },
      { args: ['api', rules], replies: [upgrade] },
    ]);
    expect(protectedChecks(repo, '1', 'main')).toEqual([]);
  });

  test('an unprotected branch with no local list blocks the gate', () => {
    const { repo } = makeRepo();
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: restPr('abc') }] },
      {
        args: ['api', PROTECTION],
        replies: [{ code: 1, stderr: 'gh: Branch not protected (HTTP 404)' }],
      },
      {
        args: ['api', 'repos/{owner}/{repo}/rules/branches/main?per_page=100'],
        replies: [{ stdout: [] }],
      },
      { args: ['api', '--paginate', '--slurp'], replies: [{ stdout: runs(['tests', 'success']) }] },
      NO_STATUSES,
    ]);
    const result = collectChecks(repo, '1');
    expect(result.required_checks).toEqual([]);
    expect(gate('abc', result, true, cleanReview('abc')).reasons).toContain(
      'required check set empty or unknown',
    );
  });

  test('running checks are pending and commit statuses count', () => {
    const { repo } = makeRepo();
    fakeGh([
      { args: ['api', PR], replies: [{ stdout: restPr('abc') }] },
      {
        args: ['api', '--paginate', '--slurp'],
        replies: [{ stdout: [{ check_runs: [{ name: 'tests', status: 'in_progress' }] }] }],
      },
      {
        args: ['api'],
        replies: [
          { stdout: { statuses: [{ context: 'deploy', state: 'success', target_url: 'u' }] } },
        ],
      },
    ]);
    const result = collectChecks(repo, '1', ['tests', 'deploy']);
    expect(result.required_checks).toEqual([
      { name: 'tests', state: 'IN_PROGRESS', bucket: 'pending', link: '' },
      { name: 'deploy', state: 'SUCCESS', bucket: 'pass', link: 'u' },
    ]);
    expect(gate('abc', result, true, cleanReview('abc')).allowed).toBe(false);
  });

  test('a conflicting or still-computing PR is not clean', () => {
    const { repo } = makeRepo();
    for (const mergeable of [false, null]) {
      fakeGh([
        { args: ['api', PR], replies: [{ stdout: restPr('abc', false, mergeable) }] },
        {
          args: ['api', '--paginate', '--slurp'],
          replies: [{ stdout: runs(['tests', 'success']) }],
        },
        NO_STATUSES,
      ]);
      const result = collectChecks(repo, '1', ['tests']);
      expect(gate('abc', result, true, cleanReview('abc')).reasons).toContain(
        'PR mergeability is not confirmed clean',
      );
    }
  });

  test('a PR URL on another host names that host and repo', () => {
    const { repo } = makeRepo();
    const calls = fakeGh([
      {
        args: ['api', '--hostname', 'git.example.com', 'repos/o/r/pulls/5'],
        replies: [{ stdout: restPr('abc') }],
      },
      {
        args: ['api', '--hostname', 'git.example.com', '--paginate'],
        replies: [{ stdout: runs(['tests', 'success']) }],
      },
      { args: ['api', '--hostname', 'git.example.com'], replies: [{ stdout: { statuses: [] } }] },
    ]);
    collectChecks(repo, 'https://git.example.com/o/r/pull/5', ['tests']);
    expect(calls()[1]?.at(-1)).toBe('repos/o/r/commits/abc/check-runs?per_page=100');
  });
});
