// A merge that waits for another repository's tag: --requires-tag reads it over REST and refuses,
// naming the wait, until GitHub has it.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  parseRequiredTag,
  requiredTagProblems,
  tagCommand,
} from '../../src/helper/delivery/requires.ts';
import { cli, fakeGh, makeRepo, scratch } from './fixture.ts';

const TAG_PATH = 'repos/acme/rules/git/ref/tags/v0.30.6';

describe('--requires-tag', () => {
  test('reads OWNER/REPO@TAG and refuses anything else', () => {
    expect(parseRequiredTag('acme/rules@v0.30.6')).toEqual({
      owner: 'acme',
      name: 'rules',
      tag: 'v0.30.6',
      repository: 'acme/rules',
    });
    for (const bad of ['rules@v1', 'a/b', 'a/b@', 'a/b@../x', 'a/b@-x', 'a/b c@v1'])
      expect(() => parseRequiredTag(bad)).toThrow('OWNER/REPO@TAG');
    // REST only: GraphQL and gh release are refused in some hosts.
    expect(tagCommand('acme/rules@v0.30.6')).toEqual(['gh', 'api', TAG_PATH, '--jq', '.ref']);
  });

  test('a published tag holds; a missing or unreadable one names the wait', () => {
    const { repo } = makeRepo();
    fakeGh([
      { args: ['api', TAG_PATH], replies: [{ stdout: 'refs/tags/v0.30.6\n' }] },
      {
        args: ['api', 'repos/acme/rules/git/ref/tags/v0.30.7'],
        replies: [{ code: 1, stderr: 'gh: Not Found (HTTP 404)' }],
      },
      { args: ['api'], replies: [{ code: 1, stderr: 'gh: Forbidden (HTTP 403)' }] },
    ]);
    expect(requiredTagProblems(repo, ['acme/rules@v0.30.6'])).toEqual([]);
    const [missing] = requiredTagProblems(repo, ['acme/rules@v0.30.7']);
    expect(missing).toContain("acme/rules to publish tag v0.30.7, which GitHub doesn't have yet");
    expect(missing).toContain('run this again with the same --requires-tag');
    const [unread] = requiredTagProblems(repo, ['acme/ops@v2']);
    expect(unread).toContain("couldn't ask GitHub whether acme/ops has tag v2");
    expect(unread).toContain('HTTP 403');
  });

  test('gate refuses with the wait as its next step until the tag exists', () => {
    const { repo } = makeRepo();
    const calls = fakeGh([
      { args: ['api', TAG_PATH], replies: [{ code: 1, stderr: 'gh: Not Found (HTTP 404)' }] },
    ]);
    const empty = join(scratch(), 'empty.json');
    writeFileSync(empty, '{}');
    const out = cli([
      '--repo',
      repo,
      'gate',
      '--checks',
      empty,
      '--review',
      empty,
      '--requires-tag',
      'acme/rules@v0.30.6',
    ]);
    expect(out.code).toBe(1);
    const result = JSON.parse(out.stdout);
    expect(result.allowed).toBe(false);
    expect(result.next).toContain('to publish tag v0.30.6');
    expect(calls()).toEqual([['api', TAG_PATH, '--jq', '.ref']]);
  });

  test('merge names the missing tag with its other blockers, before reading the PR', () => {
    const { repo } = makeRepo();
    fakeGh([
      { args: ['api', TAG_PATH], replies: [{ code: 1, stderr: 'gh: Not Found (HTTP 404)' }] },
    ]);
    const out = cli([
      '--repo',
      repo,
      'merge',
      '1',
      '--reviewed-head',
      'a'.repeat(40),
      '--reviewer',
      'independent',
      '--review-notes',
      'read the whole change',
      '--blocking-findings',
      '0',
      '--authorized',
      '--publication-effect',
      'none',
      '--host-scope',
      'allowed',
      '--requires-tag',
      'acme/rules@v0.30.6',
    ]);
    expect(out.code).toBe(2);
    expect(out.stderr).toContain('to publish tag v0.30.6');
  });

  test('a malformed value is refused before anything runs', () => {
    const { repo } = makeRepo();
    const calls = fakeGh([]);
    const out = cli([
      '--repo',
      repo,
      'gate',
      '--checks',
      '{}',
      '--review',
      '{}',
      '--requires-tag',
      'home',
    ]);
    expect(out.code).toBe(2);
    expect(out.stderr).toContain('OWNER/REPO@TAG');
    expect(calls()).toEqual([]);
  });
});
