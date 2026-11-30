import { describe, expect, test } from 'vitest';
import { noSectionLeft } from '../../plugins/sidecut-solo/server/src/helper/lib/delivery.ts';
import { mergeTreeFailure } from '../../plugins/sidecut-solo/server/src/helper/lib/git.ts';

describe('delete-merged config cleanup', () => {
  test('a branch with no config section is not a cleanup error', () => {
    expect(noSectionLeft(0, '')).toBe(true);
    expect(noSectionLeft(5, '')).toBe(true);
    expect(noSectionLeft(128, 'fatal: no such section: branch.feature/multiply')).toBe(true);
  });
  test('any other failure is still reported', () => {
    expect(noSectionLeft(128, 'fatal: could not lock config file .git/config')).toBe(false);
  });
});

describe('merge-tree failure message', () => {
  test('a refused temporary file names the sandbox, not the Git version', () => {
    const message = mergeTreeFailure(
      'error: unable to create temporary file: Operation not permitted\nfatal: failure to merge\n',
    );
    expect(message).toContain("couldn't write Git's temporary objects");
    expect(message).not.toContain('needs Git with merge-tree');
  });
  test('an unknown option still points at the Git version', () => {
    expect(mergeTreeFailure("error: unknown option `write-tree'")).toContain('Git 2.38 or newer');
  });
});
