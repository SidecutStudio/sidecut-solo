import { describe, expect, test } from 'vitest';
import { changesScanSkips, type ReviewLevel, reviewLevel } from '../../src/helper/review/review.ts';

describe('review level', () => {
  const cases: [string, string[], number, ReviewLevel][] = [
    ['a dependency bump', ['package.json', 'package-lock.json'], 400, 'light'],
    ['a README and CHANGELOG edit', ['README.md', 'CHANGELOG.md'], 120, 'light'],
    ['a one-line fix', ['src/lib/format.ts'], 4, 'light'],
    [
      'an ordinary feature',
      ['src/lib/format.ts', 'src/lib/parse.ts', 'tests/format.test.ts'],
      180,
      'standard',
    ],
    ['a skill rewrite', ['plugins/x/skills/do-thing/SKILL.md'], 60, 'standard'],
    ['an AGENTS.md rule change', ['AGENTS.md', 'README.md'], 40, 'standard'],
    [
      'a React hooks folder',
      ['src/hooks/useThing.ts', 'src/hooks/useOther.ts', 'src/a.ts'],
      90,
      'standard',
    ],
    ['design tokens', ['src/styles/tokens.css', 'src/a.tsx', 'src/b.tsx'], 90, 'standard'],
    [
      'an example settings file',
      ['docs/examples/solo-workflow.toml', 'src/a.ts', 'src/b.ts'],
      60,
      'standard',
    ],
    [
      'a generated agent profile',
      ['.codex/agents/x-reviewer.toml', 'src/a.ts', 'src/b.ts'],
      60,
      'standard',
    ],
    ['host settings', ['.claude/settings.json'], 2, 'deep'],
    ['a sign-in change', ['src/auth/session.ts'], 6, 'deep'],
    ['an authentication helper', ['src/lib/authentication.ts'], 8, 'deep'],
    ['an authorization check', ['src/authorization.ts'], 8, 'deep'],
    ['a sign-in page', ['app/signin/page.tsx'], 8, 'deep'],
    ['token code', ['src/jwt.ts'], 8, 'deep'],
    ['an env file', ['.env.production'], 1, 'deep'],
    ['encryption', ['src/crypto.ts'], 8, 'deep'],
    ['a Codex agent profile', ['.codex/agents/x-reviewer.toml'], 4, 'standard'],
    ['a root hooks script', ['hooks/pre-commit.sh'], 3, 'deep'],
    ['code owners', ['.github/CODEOWNERS'], 2, 'deep'],
    ['an author page', ['src/author.ts', 'src/a.ts'], 40, 'standard'],
    ['a skill reference', ['plugins/x/skills/y/references/rules.md'], 6, 'standard'],
    ['a spec', ['plugins/x/server/data/specification.md'], 6, 'standard'],
    ['a package.json scripts edit', ['package.json'], 4, 'standard'],
    ['a small fix in two files', ['src/a.ts', 'src/b.ts'], 8, 'standard'],
    ['a payments page', ['app/billing/page.tsx', 'app/a.tsx', 'app/b.tsx'], 50, 'deep'],
    ['a migration', ['supabase/migrations/0007_add.sql'], 12, 'deep'],
    ['a CI workflow', ['.github/workflows/check.yml'], 3, 'deep'],
    ['a plugin hook', ['plugins/x/hooks/pre-tool-use-guard.mjs'], 2, 'deep'],
    ['the merge policy', ['solo-workflow.toml'], 1, 'deep'],
    ['a large rewrite', Array.from({ length: 41 }, (_, i) => `src/f${i}.ts`), 900, 'deep'],
    ['a TruffleHog exclude file', ['.github/trufflehog-exclude.txt'], 5, 'deep'],
    ['a gitleaks allow list', ['.gitleaks.toml'], 2, 'deep'],
    ['a gitleaks ignore file', ['.gitleaksignore'], 1, 'deep'],
    ['a detect-secrets baseline', ['.secrets.baseline'], 4, 'deep'],
    ['a TruffleHog ignore file', ['.trufflehogignore'], 1, 'deep'],
    ['code named after a scanner', ['src/gitleaks-parser.ts'], 4, 'light'],
    ['docs named after a scanner', ['docs/trufflehog-guide.md'], 4, 'light'],
    ['many changed lines', ['src/a.ts', 'src/b.ts', 'src/c.ts'], 1600, 'deep'],
  ];
  for (const [name, paths, lines, level] of cases) {
    test(name, () => expect(reviewLevel(paths, lines).level).toBe(level));
  }

  test('deep areas are named in the reasons', () => {
    expect(reviewLevel(['src/auth/a.ts', 'db/schema.sql'], 10).reasons).toEqual([
      'sign-in, accounts or secrets',
      'stored data',
    ]);
  });

  test('a hook is a delivery guard in any plugin folder, and its session in a name is no sign-in', () => {
    expect(reviewLevel(['marketplace/lab/hooks/lib/session-context.mjs'], 4).reasons).toEqual([
      'delivery and its guards',
    ]);
    expect(reviewLevel(['plugins/x/hooks/session-start.mjs'], 4).reasons).toEqual([
      'delivery and its guards',
    ]);
    expect(reviewLevel(['.claude/hooks/check.sh'], 4).level).toBe('deep');
    // A React hook about sessions is app code: still sign-in, and never a delivery guard.
    expect(reviewLevel(['src/hooks/session.ts'], 4).reasons).toEqual([
      'sign-in, accounts or secrets',
    ]);
  });

  test('review = "deep" makes every change deep', () => {
    expect(reviewLevel(['README.md'], 2, 'deep').level).toBe('deep');
  });

  test('review = "light" keeps standard changes same-agent but never lowers a deep area', () => {
    expect(reviewLevel(['src/a.ts', 'src/b.ts', 'src/c.ts'], 200, 'light').level).toBe('light');
    expect(reviewLevel(['src/auth/a.ts'], 2, 'light').level).toBe('deep');
  });

  describe('a change to what a secret scan skips', () => {
    const section = (path: string, body: string) => `diff --git a/${path} b/${path}\n${body}`;
    const scanStep = section(
      '.github/actions/check/action.yml',
      [
        '@@ -10,6 +10,6 @@ runs:',
        '     - name: Scan for secrets',
        '       uses: trufflesecurity/trufflehog@6c05c4a00b91aa542267d8e32a8254774799d68d',
        '       with:',
        '-        exclude-paths: .github/trufflehog-exclude.txt',
        '+        exclude-paths: .github/scan-skip.txt',
      ].join('\n'),
    );

    test('names the reason for an exclude or allow file', () => {
      expect(reviewLevel(['.github/trufflehog-exclude.txt'], 5).reasons).toEqual([
        'what a secret scan skips',
      ]);
    });

    test("an edit to a scan step's exclude-paths is deep, outside workflows too", () => {
      const paths = ['.github/actions/check/action.yml'];
      expect(reviewLevel(paths, 2).level).toBe('light');
      expect(reviewLevel(paths, 2, 'auto', scanStep)).toEqual({
        level: 'deep',
        reasons: ['what a secret scan skips'],
        files: 1,
        lines: 2,
      });
      expect(reviewLevel(paths, 2, 'light', scanStep).level).toBe('deep');
    });

    test('a workflow diff that changes exclude-paths names the secret scan as well', () => {
      const diff = scanStep.replaceAll(
        '.github/actions/check/action.yml',
        '.github/workflows/check.yml',
      );
      expect(reviewLevel(['.github/workflows/check.yml'], 2, 'auto', diff).reasons).toEqual([
        'delivery and its guards',
        'what a secret scan skips',
      ]);
    });

    test('ordinary small edits keep their level', () => {
      const bump = section(
        '.github/actions/check/action.yml',
        [
          '@@ -4,4 +4,4 @@ runs:',
          '     - uses: actions/setup-node@v4',
          '       with:',
          '-        node-version: 22',
          '+        node-version: 24',
        ].join('\n'),
      );
      expect(reviewLevel(['.github/actions/check/action.yml'], 2, 'auto', bump).level).toBe(
        'light',
      );
      // A workflow is deep for delivery anyway; an unrelated edit doesn't add the secrets reason.
      expect(
        reviewLevel(
          ['.github/workflows/check.yml'],
          2,
          'auto',
          bump.replaceAll('actions/check/action', 'workflows/check'),
        ).reasons,
      ).toEqual(['delivery and its guards']);
      // Another tool's exclude option, with no secret scanner in sight.
      const links = section(
        '.github/actions/links/action.yml',
        [
          '@@ -3,3 +3,3 @@',
          '     - uses: lycheeverse/lychee-action@v2',
          '-      exclude-paths: a',
          '+      exclude-paths: b',
        ].join('\n'),
      );
      expect(changesScanSkips(links)).toBe(false);
      expect(changesScanSkips(`${links}\n${scanStep}`)).toBe(true);
    });
  });
});
