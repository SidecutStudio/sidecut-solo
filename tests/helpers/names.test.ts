import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { cli, makeRepo } from './fixture.ts';

type Finding = { file: string; line: number; found: string; use: string };

function write(repo: string, path: string, text: string) {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
}

function findings(repo: string): Finding[] {
  return JSON.parse(cli(['--repo', repo, 'retired-names']).stdout).findings;
}

describe('retired-names', () => {
  test('reports the old plugin, repository, helper and skill names a renamed Solo left behind', () => {
    const { repo } = makeRepo();
    // The stale files a project kept after Solo Workflow became Sidecut Solo.
    write(
      repo,
      '.agents/plugins/marketplace.json',
      JSON.stringify(
        {
          name: 'solo-workflow',
          plugins: [
            {
              name: 'solo-workflow',
              source: {
                url: 'https://github.com/SidecutStudio/solo-workflow.git',
                path: './plugins/solo-workflow',
              },
            },
          ],
        },
        null,
        2,
      ),
    );
    write(
      repo,
      '.claude/hooks/session-start.sh',
      "grep -q '\"solo-workflow@' installed_plugins.json\n" +
        'echo "run bun $HOME/solo-workflow/plugins/solo-workflow/scripts/solo.ts --repo ."\n',
    );
    write(
      repo,
      'docs/agent-tooling.md',
      'Use `dogfood` only when asked.\n' +
        'A problem only this repo has goes through `improve-workflow`.\n' +
        'Run the `solo-workflow-review-change` skill, then `solo-choose-approach`.\n' +
        'Use `solo-verify-change`, `solo-review-change` and `solo-finish-change`.\n',
    );
    write(
      repo,
      'docs/paths.md',
      'See .claude/solo-workflow notes and docs/solo-workflow.md, then the `solo-unknown` skill.\n' +
        'Read https://github.com/SidecutStudio/solo-workflow/blob/main/README.md and ~/.claude/plugins/cache/solo-workflow/x/.\n',
    );
    const found = findings(repo);
    const at = (file: string) =>
      found.filter((row) => row.file === file).map((row) => [row.line, row.found, row.use]);

    expect(at('.agents/plugins/marketplace.json')).toEqual([
      [2, 'solo-workflow', 'sidecut-solo (plugin) or solo (router skill)'],
      [5, 'solo-workflow', 'sidecut-solo (plugin) or solo (router skill)'],
      [7, 'SidecutStudio/solo-workflow', 'SidecutStudio/sidecut-solo'],
      [8, 'solo-workflow', 'sidecut-solo (plugin) or solo (router skill)'],
    ]);
    expect(at('.claude/hooks/session-start.sh').map(([line, name]) => [line, name])).toEqual([
      [1, 'solo-workflow'],
      [2, 'solo-workflow'],
      [2, 'solo-workflow'],
      [2, 'scripts/solo.ts'],
    ]);
    expect(at('.claude/hooks/session-start.sh')[3]?.[2]).toBe('plugins/sidecut-solo/scripts/solo');
    expect(at('docs/paths.md')).toEqual([
      [1, 'solo-workflow', 'sidecut-solo (plugin) or solo (router skill)'],
      [1, 'solo-workflow', 'sidecut-solo (plugin) or solo (router skill)'],
      [1, 'solo-unknown', 'a skill in this Solo version'],
      [2, 'SidecutStudio/solo-workflow', 'SidecutStudio/sidecut-solo'],
      [2, 'solo-workflow', 'sidecut-solo (plugin) or solo (router skill)'],
    ]);
    expect(at('docs/agent-tooling.md')).toEqual([
      [1, 'dogfood', 'solo-test-plugin'],
      [2, 'improve-workflow', 'solo-prevent-mistake'],
      [3, 'solo-choose-approach', 'solo-decide'],
      [3, 'solo-workflow-review-change', 'solo-review-code'],
      [4, 'solo-review-change', 'solo-review-code'],
      [4, 'solo-verify-change', 'solo-test-product'],
      [4, 'solo-finish-change', 'solo-ship'],
    ]);
  });

  test('reports each older skill name with its 0.64.0 name and leaves the current names alone', () => {
    const { repo } = makeRepo();
    const map: [string, string][] = [
      // The verb-object names before 0.47.0 that aren't current again.
      ['solo-plan-change', 'solo-plan'],
      ['solo-build-change', 'solo-build'],
      ['solo-diagnose-problem', 'solo-debug'],
      ['solo-research-topic', 'solo-research'],
      ['solo-choose-approach', 'solo-decide'],
      ['solo-test-behavior', 'solo-test-product'],
      ['solo-review-design', 'solo-review-screens'],
      ['solo-write-copy', 'solo-write'],
      ['solo-deliver-change', 'solo-ship'],
      ['solo-configure-project', 'solo-setup'],
      ['solo-maintain-context', 'solo-update-context'],
      ['solo-compare-plugin', 'solo-test-plugin'],
      // The one-word names from 0.47.0 to 0.63.
      ['solo-status', 'solo-list-work'],
      ['solo-review', 'solo-review-code'],
      ['solo-design', 'solo-review-screens'],
      ['solo-qa', 'solo-test-product'],
      ['solo-dogfood', 'solo-test-plugin'],
      ['solo-context', 'solo-update-context'],
      ['solo-model', 'solo-shape-domain'],
      ['solo-retro', 'solo-prevent-mistake'],
      ['solo-show-usage', 'agentskills-show-usage'],
    ];
    write(repo, 'AGENTS.md', `${map.map(([old]) => `Use \`${old}\`.`).join('\n')}\n`);
    const current = [
      'solo-list-work',
      'solo-review-code',
      'solo-review-screens',
      'solo-test-product',
      'solo-test-plugin',
      'solo-update-context',
      'solo-shape-domain',
      'solo-prevent-mistake',
      'solo-build',
      'solo-ship',
    ];
    write(
      repo,
      'CLAUDE.md',
      `${current.map((now) => `Use \`${now}\` or /sidecut-solo:${now}.`).join('\n')}\n`,
    );
    const found = findings(repo);
    expect(
      found.filter((row) => row.file === 'AGENTS.md').map((row) => [row.found, row.use]),
    ).toEqual(map);
    expect(found.filter((row) => row.file === 'CLAUDE.md')).toEqual([]);
  });

  test('reports every retired helper path, and not the current launcher or bundle', () => {
    const { repo } = makeRepo();
    write(
      repo,
      'docs/helper.md',
      'Run server/data/helper/solo.mjs first.\n' +
        'Then sh scripts/solo inventory.\n' +
        'Or scripts/solo.\n' +
        'The bundle is scripts/solo.mjs.\n' +
        'A project folder scripts/solo/build.sh is its own.\n',
    );
    const found = findings(repo)
      .filter((row) => row.file === 'docs/helper.md')
      .map((row) => [row.line, row.found]);
    expect(found).toEqual([[1, 'server/data/helper/solo']]);
  });

  test('reports the settings files before .solo/ with their new names', () => {
    const { repo } = makeRepo();
    write(
      repo,
      'AGENTS.md',
      [
        '<!-- solo-workflow:start -->',
        'Follow `solo-workflow.toml`. Use the relevant Solo skill, or `solo` to route the request.',
        '<!-- solo-workflow:end -->',
        'Keep overrides in `solo-workflow.local.toml`.',
        '',
      ].join('\n'),
    );
    write(repo, 'docs/moving.md', 'Before 0.49.0, settings lived in `solo-workflow.toml`.\n');
    write(repo, 'docs/notes.md', 'Solo 0.49.0 reads `solo-workflow.toml`.\n');
    // Still on the old file: the old names are right until the move.
    write(repo, 'solo-workflow.toml', 'merge = "ask"\n');
    expect(findings(repo)).toEqual([]);
    // Moved: the names left behind are reported, and a line about the move itself is not.
    write(repo, '.solo/config.toml', 'merge = "ask"\n');
    expect(findings(repo)).toEqual([
      { file: 'AGENTS.md', line: 2, found: 'solo-workflow.toml', use: '.solo/config.toml' },
      {
        file: 'AGENTS.md',
        line: 4,
        found: 'solo-workflow.local.toml',
        use: '.solo/config.local.toml',
      },
      { file: 'docs/notes.md', line: 1, found: 'solo-workflow.toml', use: '.solo/config.toml' },
    ]);
  });

  test('leaves current names, settings files and ordinary words alone', () => {
    const { repo } = makeRepo();
    write(
      repo,
      'AGENTS.md',
      [
        '<!-- solo-workflow:start -->',
        '## Sidecut Solo',
        '',
        'Follow `.solo/config.toml`. Use the relevant Solo skill, or `solo` to route the request.',
        'Keep overrides in `.solo/config.local.toml`; task records live in `.git/solo-workflow/`.',
        'Use `solo-review-code`, with the `solo-reviewer` profile, then run `build` and `review`.',
        'The task queue picks up the `solo-ready` label; each skill writes `solo-workflow-owner`.',
        'Records live in $(git rev-parse --git-common-dir)/solo-workflow/ and $XDG_STATE_HOME/solo-workflow/.',
        'Task records live under solo-workflow/TASK in .git/solo-workflow/ and ~/.local/state/solo-workflow/.',
        'Replace only the existing solo-workflow marker block.',
        'A grader checks no `solo-workflow*.toml` file was written.',
        '<!-- solo-workflow:end -->',
        '',
      ].join('\n'),
    );
    write(repo, 'CHANGELOG.md', 'Renamed from Solo Workflow (`solo-workflow`).\n');
    write(repo, 'src/app.ts', '// Solo Workflow is not an instruction file\nexport {};\n');
    const result = JSON.parse(cli(['--repo', repo, 'retired-names']).stdout);
    expect(result.findings).toEqual([]);
    expect(result.note).toBeUndefined();
    expect(result.plugin).toMatchObject({
      name: 'sidecut-solo',
      repository: 'SidecutStudio/sidecut-solo',
      helper: 'plugins/sidecut-solo/scripts/solo',
    });
    expect(result.plugin.skills).toContain('solo-setup');
  });
});
