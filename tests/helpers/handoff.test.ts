import { describe, expect, test } from 'vitest';
import { failedCheckSteps } from '../../src/helper/lib/handoff.ts';

describe('steps after a failed check', () => {
  test('a PR named by URL reruns in its own repo, once per workflow run', () => {
    const steps = failedCheckSteps('https://github.com/o/r/pull/7', 'auto-merge', 'squash', [
      { name: 'gate', link: 'https://github.com/o/r/actions/runs/11/job/1' },
      { name: 'lint', link: 'https://github.com/o/r/actions/runs/11/job/2' },
      { name: 'e2e', link: 'https://github.com/o/r/actions/runs/12/job/3' },
      { name: 'deploy', link: '' },
    ]);
    expect(steps.commands).toEqual({
      off_automerge: 'gh pr merge https://github.com/o/r/pull/7 --disable-auto',
      rerun_failed: ['gh run rerun 11 --failed -R o/r', 'gh run rerun 12 --failed -R o/r'],
      hand_back: 'solo automerge https://github.com/o/r/pull/7 --method squash',
    });
    expect(steps.elsewhere).toEqual(['deploy']);
    expect(steps.watch).toEqual(['gh run watch 11 -R o/r', 'gh run watch 12 -R o/r']);
  });

  test('a label a shell would expand is quoted, and only the gh placeholders stay bare', () => {
    const braces = failedCheckSteps('7', 'label auto-merge{a,b}', undefined, []);
    expect(braces.commands.hand_back).toBe("solo automerge 7 --label 'auto-merge{a,b}'");
    expect(braces.commands.off_automerge).toBe(
      'gh api --method DELETE repos/{owner}/{repo}/issues/7/labels/auto-merge%7Ba%2Cb%7D',
    );
    expect(failedCheckSteps('7', 'label =automerge', undefined, []).commands.hand_back).toBe(
      "solo automerge 7 --label '=automerge'",
    );
  });

  test('an Enterprise host is named, and a label with a space is quoted', () => {
    const steps = failedCheckSteps(
      'https://git.example/o/r/pull/7',
      'label auto merge',
      undefined,
      [{ name: 'gate', link: 'https://git.example/o/r/actions/runs/11/job/1' }],
    );
    expect(steps.commands).toEqual({
      off_automerge:
        'gh api --hostname git.example --method DELETE repos/o/r/issues/7/labels/auto%20merge',
      rerun_failed: ['gh run rerun 11 --failed -R git.example/o/r'],
      hand_back: "solo automerge https://git.example/o/r/pull/7 --label 'auto merge'",
    });
  });
});
