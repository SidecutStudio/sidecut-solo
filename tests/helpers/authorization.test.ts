import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { resolveAuthorization } from '../../src/helper/delivery/authorization.ts';
import scenarios from '../fixtures/delivery-scenarios.json';
import { cli, fakeGh, makeRepo, settingsPath } from './fixture.ts';

describe('authorization', () => {
  for (const scenario of scenarios.cases) {
    test(`scenario ${scenario.id}`, () => {
      const input = scenario.input;
      const result = resolveAuthorization(input.merge_policy, {
        userMerge: input.user_merge,
        userPublication: input.user_publication,
        publicationEffect: input.publication_effect,
        hostScope: input.host_scope,
      });
      const picked: Record<string, unknown> = Object.fromEntries(
        Object.keys(scenario.expected).map((key) => [key, result[key as keyof typeof result]]),
      );
      expect(picked).toEqual({ ...scenario.expected });
    });
  }

  test('unknown context does not erase existing task authorization', () => {
    const result = resolveAuthorization('ask', {
      userMerge: true,
      userPublication: false,
      publicationEffect: 'unknown',
      hostScope: 'unknown',
    });
    expect(result.missing_user_authorizations).toEqual([]);
    expect(result.unresolved).toHaveLength(2);
    expect(result.ready).toBe(false);
  });

  test('invalid inputs are refused', () => {
    expect(() =>
      resolveAuthorization('sometimes', {
        userMerge: true,
        userPublication: false,
        publicationEffect: 'none',
        hostScope: 'allowed',
      }),
    ).toThrow('Invalid authorization input');
  });

  for (const policy of ['ask', 'when-green']) {
    test(`merge with ${policy} enforces publication before touching the provider`, () => {
      const { repo, tmp } = makeRepo();
      writeFileSync(settingsPath(repo), `merge = "${policy}"\n`);
      writeFileSync(join(tmp, 'review.json'), '{}');
      const calls = fakeGh([]);
      const result = cli([
        '--repo',
        repo,
        'merge',
        '1',
        '--authorized',
        '--review',
        join(tmp, 'review.json'),
        '--publication-effect',
        'automatic',
        '--host-scope',
        'allowed',
      ]);
      expect(result.code).toBe(2);
      expect(result.stderr).toContain('publishes a release the user has not allowed');
      expect(result.stderr).toContain('reviewer as same-agent, independent or user');
      expect(() => calls()).not.toThrow();
      expect(calls()).toEqual([]);
    });
  }

  test('authorization reads existing config and writes nothing', () => {
    const { repo } = makeRepo();
    writeFileSync(settingsPath(repo), 'merge = "when-green"\n');
    // The project's files, not Git's own bookkeeping under .git.
    const files = () =>
      readdirSync(repo, { recursive: true })
        .map(String)
        .filter((f) => f !== '.git' && !f.startsWith('.git/'))
        .sort();
    const before = files();
    const result = cli([
      '--repo',
      repo,
      'authorization',
      '--publication-effect',
      'none',
      '--host-scope',
      'allowed',
    ]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout).ready).toBe(true);
    expect(files()).toEqual(before);
  });

  test('publication_effect in the settings answers what merging publishes', () => {
    const { repo } = makeRepo();
    writeFileSync(settingsPath(repo), 'publication_effect = "automatic"\n');
    const shown = JSON.parse(cli(['--repo', repo, 'authorization']).stdout);
    expect(shown.publication_effect).toBe('automatic');
    expect(shown.answered_by).toEqual({ publication_effect: '.solo/config.toml' });
    expect(shown.missing_user_authorizations).toContain('publication');
    // A flag still wins.
    const flagged = JSON.parse(
      cli(['--repo', repo, 'authorization', '--publication-effect', 'none']).stdout,
    );
    expect(flagged.publication_effect).toBe('none');
    expect(flagged.answered_by).toBeUndefined();
    writeFileSync(settingsPath(repo), 'publication_effect = "unknown"\n');
    const unset = JSON.parse(cli(['--repo', repo, 'authorization']).stdout);
    expect(unset.publication_effect).toBe('unknown');
    expect(unset.answered_by).toBeUndefined();
    // "none" is never a standing answer: a PR can add publishing.
    writeFileSync(settingsPath(repo), 'publication_effect = "none"\n');
    expect(cli(['--repo', repo, 'authorization']).stderr).toContain('publication_effect');
    writeFileSync(settingsPath(repo), 'publication_effect = "sometimes"\n');
    expect(cli(['--repo', repo, 'authorization']).stderr).toContain('publication_effect');
  });

  test('a named task keeps the permission answers given when it started, for one run', () => {
    const { repo } = makeRepo();
    const answers = [
      '--authorized',
      '--publication-effect',
      'automatic',
      '--publication-authorized',
    ];
    const run = (...args: string[]) => cli(['--repo', repo, ...args]);
    expect(
      run('--task', 'quiet', 'start', 'Ship', '--publication-effect', 'none').stderr,
    ).toContain('checked merge by merge');
    // Host scope is this session's approval mode, never a kept answer.
    expect(run('--task', 'quiet', 'start', 'Ship', '--host-scope', 'allowed').stderr).toContain(
      "isn't kept on a task",
    );
    // Only a named task keeps them, so a worktree's default record never inherits them.
    expect(run('start', 'Ship the fixes', ...answers).stderr).toContain('pass --task NAME');
    const started = run('--task', 'run', 'start', 'Ship the fixes', ...answers);
    expect(started.code).toBe(0);
    const gate = JSON.parse(started.stdout).gate_answers;
    expect(gate).toMatchObject({
      authorized: true,
      publication_authorized: true,
      publication_effect: 'automatic',
      goal: 'Ship the fixes',
    });
    expect(gate.host_scope).toBeUndefined();
    const kept = JSON.parse(
      run('--task', 'run', 'authorization', '--host-scope', 'allowed').stdout,
    );
    expect(kept.ready).toBe(true);
    expect(kept.answered_by.authorized).toContain('task run (given');
    expect(kept.answered_by.authorized).toContain('"Ship the fixes"');
    // Host scope still comes from each command.
    expect(JSON.parse(run('--task', 'run', 'authorization').stdout).host_scope).toBe('unknown');
    // Another task, or no task, gets none of them.
    expect(JSON.parse(run('authorization', '--host-scope', 'allowed').stdout).ready).toBe(false);
    expect(
      JSON.parse(run('--task', 'other', 'authorization', '--host-scope', 'allowed').stdout).ready,
    ).toBe(false);
    // Starting other work under the same name says the task carries them.
    expect(run('--task', 'run', 'start', 'Something else').stderr).toContain(
      'keeps merge permission answers',
    );
    // They end with the run: past their time, the task asks again.
    const record = join(repo, '.git', 'solo-workflow', 'run', 'task.json');
    const data = JSON.parse(readFileSync(record, 'utf8'));
    data.gate_answers.until = new Date(Date.now() - 1000).toISOString();
    writeFileSync(record, JSON.stringify(data));
    const expired = JSON.parse(
      run('--task', 'run', 'authorization', '--host-scope', 'allowed').stdout,
    );
    expect(expired.ready).toBe(false);
    expect(expired.answered_by).toBeUndefined();
  });
});
