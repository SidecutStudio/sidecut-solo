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
    ['a GEMINI.md or nested CLAUDE.md edit', ['GEMINI.md', '.claude/CLAUDE.md'], 40, 'standard'],
    ['a plugin command', ['plugins/x/commands/ship.md'], 40, 'standard'],
    [
      'docs, a README and a CHANGELOG',
      ['docs/setup.md', 'README.md', 'CHANGELOG.md'],
      400,
      'light',
    ],
    ['instruction files and docs', ['AGENTS.md', 'CLAUDE.md', 'docs/setup.md'], 120, 'standard'],
    [
      "a pack's README and rules",
      [
        'plugins/house/assets/packs/house-rules/README.md',
        'plugins/house/assets/packs/house-rules/rules/naming.md',
      ],
      80,
      'standard',
    ],
    ["a pack's README alone", ['plugins/house/assets/packs/house-rules/README.md'], 80, 'light'],
    ['a port and the rule line naming it', ['vite.config.ts', 'AGENTS.md'], 3, 'standard'],
    ['a one-line AGENTS.md edit', ['AGENTS.md'], 1, 'standard'],
    ['a one-line CLAUDE.md or GEMINI.md edit', ['.claude/CLAUDE.md', 'GEMINI.md'], 2, 'standard'],
    ['a one-line pack rule', ['packs/house/rules/naming.md'], 1, 'standard'],
    ['a one-line plugin command', ['plugins/x/commands/ship.md'], 1, 'standard'],
    ['a small fix beside a README line', ['vite.config.ts', 'README.md'], 3, 'light'],
    ['a small fix in three files', ['src/a.ts', 'src/b.ts', 'src/c.ts'], 8, 'standard'],
    ['a small edit with package.json', ['package.json', 'src/a.ts'], 4, 'standard'],
    ['a small skill edit beside docs', ['plugins/x/skills/y/SKILL.md', 'README.md'], 3, 'standard'],
    ['a security policy', ['SECURITY.md'], 30, 'standard'],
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
    ['a small fix in two files', ['src/a.ts', 'src/b.ts'], 8, 'light'],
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

  test('the reason says why a change is light or standard', () => {
    expect(reviewLevel(['README.md'], 40).reasons).toEqual(['only docs, lockfiles or images']);
    expect(reviewLevel(['vite.config.ts', 'README.md'], 3).reasons).toEqual([
      'a small change (3 lines in 2 files)',
    ]);
    expect(reviewLevel(['src/a.ts', 'src/b.ts'], 80).reasons).toEqual([
      'code, settings, instructions or agent prompts past a small change',
    ]);
  });

  describe("which keys a change to Solo's settings moves", () => {
    const path = '.solo/config.toml';
    const level = (before: string | null, after: string | null, files = [path], lines = 2) =>
      reviewLevel(files, lines, 'auto', '', { settings: { [path]: [before, after] } });
    const base = [
      'base_branch = "main"',
      'required_checks = ["check"]',
      '',
      '[[packs]]',
      'source = "https://example.com/acme/rules.git"',
      'ref = "v0.30.5"',
      'path = "packs"',
      '',
    ].join('\n');

    test('a pack ref bump guards nothing, so the guard keys stay deep', () => {
      const moved = base.replace('v0.30.5', 'v0.30.6');
      expect(level(base, moved)).toMatchObject({
        level: 'light',
        reasons: ['a small change (2 lines in 1 file)'],
      });
      // Beside code past a small change it is an ordinary standard change.
      expect(level(base, moved, [path, 'src/a.ts', 'src/b.ts'], 60).level).toBe('standard');
    });

    test('a guard key, a check command or an unparsable file keeps the file deep', () => {
      for (const after of [
        base.replace('["check"]', '[]'),
        `merge = "when-green"\n${base}`,
        `review_tier = "fast"\n${base}`,
        `${base}[checks]\ncheck = "true"\n`,
        `protected_paths = ["build/**"]\n${base}`,
        `${base}oops = \n`,
      ])
        expect(level(base, after)).toMatchObject({
          level: 'deep',
          reasons: ['delivery and its guards'],
        });
      // A new or removed file with guard keys is a guard change; with no texts to read, so is any.
      expect(level(null, base).level).toBe('deep');
      expect(level(base, null).level).toBe('deep');
      expect(reviewLevel([path], 2).level).toBe('deep');
    });

    test('writing settings, integrations and comments guard nothing', () => {
      const before = `commit_style = "match"\n${base}[integrations]\nissue_tracker = "Linear"\n`;
      const after = `# a note\ncommit_style = "conventional"\n${base}[integrations]\nissue_tracker = "Linear (team X)"\n`;
      expect(level(before, after, [path], 5).level).toBe('light');
    });

    test('a multi-line string or a moved table header that hides guard keys is deep', () => {
      const guards = 'voice_guide = "VOICE.md"\nmerge = "never"\nreview = "deep"\n';
      // The settings would fall back to defaults: merge and review vanish into voice_guide.
      for (const quote of ["'''", '"""'])
        expect(
          level(guards, `voice_guide = ${quote}\nmerge = "never"\nreview = "deep"\n# ${quote}\n`)
            .level,
        ).toBe('deep');
      // An [integrations] header above the guard keys moves them into a table that guards nothing.
      expect(level(guards, `[integrations]\n${guards}`).level).toBe('deep');
    });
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
      expect(reviewLevel(paths, 2, 'auto', scanStep)).toMatchObject({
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

  describe('areas: each file under the level it alone calls for', () => {
    const levels = (areas: { level: string; files: { path: string }[] }[]) =>
      Object.fromEntries(areas.map((a) => [a.level, a.files.map((f) => f.path)]));

    test('a mixed diff splits guard code, skills and release notes', () => {
      // The shape of a change that hardens delivery guards, restructures a skill and bumps the
      // version: deep only for the guard code, standard for the skill, light for the rest.
      const paths = [
        'src/helper/review/review.ts',
        'src/helper/review/surface.ts',
        'src/helper/delivery/requires.ts',
        'src/helper/project/packs.ts',
        'plugins/sidecut-solo/scripts/solo.mjs',
        'plugins/solo/hooks/lib/turn-guard.mjs',
        'marketplace/solo/plugins/solo/hooks/lib/turn-guard.mjs',
        'plugins/solo/skills/solo-ship/SKILL.md',
        'plugins/solo/skills/solo-ship/references/cleanup.md',
        'docs/specification.md',
        'tests/helpers/review.test.ts',
        'CHANGELOG.md',
        'plugins/solo/CHANGELOG.md',
        'AGENTS.md',
        'package.json',
        'package-lock.json',
      ];
      const out = reviewLevel(paths, 2600);
      expect(out.level).toBe('deep');
      expect(out.reasons).toEqual(['delivery and its guards', 'a large change']);
      expect(levels(out.areas)).toEqual({
        deep: [
          'marketplace/solo/plugins/solo/hooks/lib/turn-guard.mjs',
          'plugins/sidecut-solo/scripts/solo.mjs',
          'plugins/solo/hooks/lib/turn-guard.mjs',
          'src/helper/delivery/requires.ts',
          'src/helper/review/review.ts',
          'src/helper/review/surface.ts',
        ],
        standard: [
          'AGENTS.md',
          'docs/specification.md',
          'plugins/solo/skills/solo-ship/SKILL.md',
          'plugins/solo/skills/solo-ship/references/cleanup.md',
          'src/helper/project/packs.ts',
          'tests/helpers/review.test.ts',
        ],
        light: ['CHANGELOG.md', 'package-lock.json', 'package.json', 'plugins/solo/CHANGELOG.md'],
      });
      const reasons = Object.fromEntries(
        out.areas.flatMap((a) => a.files.map((f) => [f.path, f.reason])),
      );
      expect(reasons['plugins/solo/hooks/lib/turn-guard.mjs']).toBe('delivery and its guards');
      expect(reasons['plugins/solo/skills/solo-ship/SKILL.md']).toBe(
        'an agent prompt or specification',
      );
      expect(reasons['src/helper/review/review.ts']).toBe('delivery and its guards');
      expect(reasons['src/helper/project/packs.ts']).toBe('code or settings');
      expect(reasons['AGENTS.md']).toBe("the repo's instructions or a pack's rules");
      expect(reasons['CHANGELOG.md']).toBe('docs, lockfiles or images');
    });

    test("the change's level is always its highest area's", () => {
      const scanStep = [
        'diff --git a/ci/scan.yml b/ci/scan.yml',
        '@@ -1,2 +1,2 @@',
        ' uses: trufflesecurity/trufflehog@v3',
        '-  exclude-paths: a',
        '+  exclude-paths: b',
      ].join('\n');
      const cases: [string[], number, 'auto' | 'deep' | 'light', string][] = [
        [['README.md'], 4, 'auto', ''],
        [['src/a.ts'], 4, 'auto', ''],
        [['src/a.ts', 'src/b.ts', 'src/c.ts'], 60, 'auto', ''],
        [['src/a.ts', '.github/workflows/ci.yml', 'README.md'], 60, 'auto', ''],
        [['src/a.ts', 'README.md'], 60, 'deep', ''],
        [['src/a.ts', 'src/b.ts', 'src/c.ts', '.husky/pre-push'], 60, 'light', ''],
        [['src/a.ts', 'ci/scan.yml'], 60, 'auto', scanStep],
        [['src/a.ts', 'README.md'], 2000, 'auto', ''],
        [['README.md', 'docs/a.md'], 2000, 'auto', ''],
      ];
      const rank = { light: 1, standard: 2, deep: 3 } as const;
      for (const [paths, lines, policy, diff] of cases) {
        const out = reviewLevel(paths, lines, policy, diff);
        const top = Math.max(...out.areas.map((a) => rank[a.level]));
        expect({ paths, level: rank[out.level] }).toEqual({ paths, level: top as 1 | 2 | 3 });
        expect(out.areas.flatMap((a) => a.files.map((f) => f.path)).sort()).toEqual(
          [...new Set(paths)].sort(),
        );
      }
    });

    test('a binary file or a deep-by-path file is never a small change', () => {
      expect(reviewLevel(['src/a.ts'], 4, 'auto', '', { binary: true }).level).toBe('standard');
      for (const path of [
        'src/helper/solo.ts',
        'src/helper/settings/settings-file.ts',
        'src/helper/git/git.ts',
        'src/helper/git/paths.ts',
        'src/helper/task/state.ts',
        'src/helper/project/models.ts',
        'src/server/index.ts',
        'plugins/sidecut-solo/scripts/workflows/review-change.js',
        'plugins/sidecut-solo/scripts/solo',
        '.solo/config.local.toml',
        'plugins/x/hooks/guard.mjs',
        '.husky/pre-push',
      ]) {
        const out = reviewLevel([path], 1);
        expect(out.level).toBe('deep');
        expect(out.areas).toEqual([
          { level: 'deep', files: [{ path, reason: 'delivery and its guards' }] },
        ]);
      }
    });

    test('the rest of the helper and server is code, not a deep area', () => {
      for (const path of [
        'src/helper/task/execution.ts',
        'src/helper/project/packs.ts',
        'src/helper/project/docs.ts',
        'src/server/page.ts',
      ])
        expect(reviewLevel([path, 'src/b.ts'], 60).level).toBe('standard');
    });

    test('the setting, a small change and a large one move files between areas', () => {
      expect(levels(reviewLevel(['src/a.ts', 'README.md'], 4).areas)).toEqual({
        light: ['README.md', 'src/a.ts'],
      });
      expect(levels(reviewLevel(['src/a.ts', 'AGENTS.md'], 4).areas)).toEqual({
        standard: ['AGENTS.md', 'src/a.ts'],
      });
      expect(reviewLevel(['src/a.ts'], 4).areas[0]?.files[0]?.reason).toBe(
        'code or settings; part of a small change',
      );
      expect(levels(reviewLevel(['src/a.ts', 'README.md'], 60, 'deep').areas)).toEqual({
        deep: ['README.md', 'src/a.ts'],
      });
      expect(
        levels(
          reviewLevel(['src/a.ts', 'src/b.ts', 'src/c.ts', '.husky/pre-push'], 60, 'light').areas,
        ),
      ).toEqual({ deep: ['.husky/pre-push'], light: ['src/a.ts', 'src/b.ts', 'src/c.ts'] });
      // Only its size makes it deep: its riskiest files take the deep tier, prose stays light.
      const large = reviewLevel(['src/a.ts', 'README.md'], 2000).areas;
      expect(levels(large)).toEqual({ deep: ['src/a.ts'], light: ['README.md'] });
      expect(large[0]?.files[0]?.reason).toBe('code or settings; part of a large change');
      expect(levels(reviewLevel(['README.md', 'docs/a.md'], 2000).areas)).toEqual({
        deep: ['README.md', 'docs/a.md'],
      });
    });

    test("a settings file's area follows the keys it changes, and a scan step's its diff", () => {
      const path = '.solo/config.toml';
      const pack = (ref: string) => `[[packs]]\nref = "${ref}"\n`;
      const packRef = { settings: { [path]: [pack('v1'), pack('v2')] as [string, string] } };
      const guard = {
        settings: { [path]: ['merge = "ask"\n', 'merge = "when-green"\n'] as [string, string] },
      };
      const files = [path, 'src/a.ts', 'src/b.ts'];
      expect(levels(reviewLevel(files, 60, 'auto', '', packRef).areas)).toEqual({
        standard: [path, 'src/a.ts', 'src/b.ts'],
      });
      expect(levels(reviewLevel(files, 60, 'auto', '', guard).areas)).toEqual({
        deep: [path],
        standard: ['src/a.ts', 'src/b.ts'],
      });
    });
  });
});
