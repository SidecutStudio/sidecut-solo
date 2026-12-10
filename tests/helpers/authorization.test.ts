import { readdirSync, writeFileSync } from 'node:fs';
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

  test('a named task keeps the permission answers given when it started', () => {
    const { repo } = makeRepo();
    const answers = [
      '--authorized',
      '--publication-effect',
      'automatic',
      '--publication-authorized',
      '--host-scope',
      'allowed',
    ];
    expect(
      cli(['--repo', repo, '--task', 'quiet', 'start', 'Ship', '--publication-effect', 'none'])
        .stderr,
    ).toContain('checked merge by merge');
    // Only a named task keeps them, so a worktree's default record never inherits them.
    expect(cli(['--repo', repo, 'start', 'Ship the fixes', ...answers]).stderr).toContain(
      'pass --task NAME',
    );
    const started = cli(['--repo', repo, '--task', 'run', 'start', 'Ship the fixes', ...answers]);
    expect(started.code).toBe(0);
    expect(JSON.parse(started.stdout).gate_answers).toMatchObject({
      authorized: true,
      publication_authorized: true,
      publication_effect: 'automatic',
      host_scope: 'allowed',
    });
    const kept = JSON.parse(cli(['--repo', repo, '--task', 'run', 'authorization']).stdout);
    expect(kept.ready).toBe(true);
    expect(kept.answered_by).toMatchObject({ authorized: 'task run', host_scope: 'task run' });
    // Another task, or no task, gets none of them.
    expect(JSON.parse(cli(['--repo', repo, 'authorization']).stdout).ready).toBe(false);
    expect(JSON.parse(cli(['--repo', repo, '--task', 'other', 'authorization']).stdout).ready).toBe(
      false,
    );
    // A flag on one command still overrides what the task keeps.
    const overridden = JSON.parse(
      cli(['--repo', repo, '--task', 'run', 'authorization', '--host-scope', 'approval_required'])
        .stdout,
    );
    expect(overridden.host_scope).toBe('approval_required');
    expect(overridden.ready).toBe(false);
  });
});
