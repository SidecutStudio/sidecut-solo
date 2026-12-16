import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { inventory } from '../../src/helper/git/git.ts';
import { cli, makeRepo, scratch } from './fixture.ts';

function setup() {
  const { repo } = makeRepo();
  const head = inventory(repo).head;
  const file = join(scratch(), 'checks.json');
  const check = (data: object) => {
    writeFileSync(file, JSON.stringify({ head, checks: { focused: 'pass' }, risks: [], ...data }));
    return cli(['--repo', repo, 'review-ready', '--level', 'standard', '--checks', file]);
  };
  return { repo, check };
}
test('local edits need no research, but a broken fixture, pending checks and moving heads stop dispatch', () => {
  const { repo, check } = setup();
  expect(check({}).code).toBe(0);
  for (const status of ['fixture', 'failed', 'pending', 'skipped'])
    expect(check({ checks: { focused: status } }).stderr).toContain('focused');
  expect(check({ head: '0'.repeat(40) }).stderr).toContain('head');
  writeFileSync(join(repo, 'uncommitted'), 'edit');
  expect(check({}).stderr).toContain('clean');
});
test('each declared risk needs sources and a passing exercise, including newly exposed paths', () => {
  const { check } = setup();
  const risks = ['changed destination', 'uncertain retry'];
  expect(check({ risks }).stderr).toContain('sources');
  const research = {
    sources: ['https://example.org/v2/writes'],
    comparison: 'client at abc123 checks for an existing write',
    decision: 'pin identity, reconcile before replay',
  };
  const checks: Record<string, string> = { 'changed destination': 'pass' };
  expect(check({ risks, research, checks }).stderr).toContain('uncertain retry');
  checks['uncertain retry'] = 'pass';
  expect(check({ risks, research, checks }).code).toBe(0);
  for (const invalid of [
    { sources: ['?'] },
    { comparison: '?' },
    { decision: '?' },
    { comparison: 'N/A' },
  ])
    expect(check({ risks, checks, research: { ...research, ...invalid } }).code).toBe(2);
  expect(
    check({ risks, checks, research: { ...research, decision: '先确认结果再重试' } }).code,
  ).toBe(0);
  risks.push('queued writer', 'restart', 'fallback');
  for (const path of risks.slice(2)) {
    expect(check({ risks, research, checks }).stderr).toContain(path);
    checks[path] = 'pass';
  }
  expect(check({ risks, research, checks }).code).toBe(0);
});
