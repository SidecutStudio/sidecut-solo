import {
  cp,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
  writeFile as writeTestFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { PLUGIN, packageErrors } from './package-rules.ts';

// Claude Code's plugin-root variable, written so the linter doesn't read it as a template.
const ROOT = `$${'{'}CLAUDE_PLUGIN_ROOT}`;

async function copy() {
  const dir = await mkdtemp(join(tmpdir(), 'solo-pkg-'));
  await cp(PLUGIN, join(dir, 'p'), { recursive: true });
  return { root: join(dir, 'p'), done: () => rm(dir, { recursive: true, force: true }) };
}

describe('package', () => {
  test('current package is valid', async () => {
    expect(await packageErrors(PLUGIN)).toEqual([]);
  });

  // sidecut-version moves the Claude Code, Codex and Antigravity manifests; these two follow by hand.
  test('the neutral and Cursor manifests match the Claude Code manifest', async () => {
    const read = async (host: string) =>
      JSON.parse(await readFile(join(PLUGIN, host, 'plugin.json'), 'utf8'));
    const claude = await read('.claude-plugin');
    expect(await read('.plugin')).toEqual(claude);
    expect(await read('.cursor-plugin')).toEqual({
      ...claude,
      logo: 'assets/icon.png',
      skills: 'skills',
    });
  });

  test('test preload forces SIDECUT_SKILL_LOG off', () => {
    expect(process.env.SIDECUT_SKILL_LOG).toBe('0');
  });

  const breaks: [string, (root: string) => Promise<unknown>, string][] = [
    [
      'development-only eval',
      (r) => cp(join(r, 'README.md'), join(r, 'evals/prompt.md'), { recursive: true }),
      'development-only eval: evals/prompt.md',
    ],
    ['python file', (r) => writeFile(join(r, 'x.py'), ''), 'python file: x.py'],
    [
      'shared folder',
      (r) => cp(join(r, 'README.md'), join(r, 'shared/x.md'), { recursive: true }),
      'shared folder: shared/x.md',
    ],
    ['symlink', (r) => symlink('/tmp', join(r, 'escape')), 'symlink: escape'],
    [
      'manifest drift',
      async (r) => {
        const path = join(r, '.claude-plugin/plugin.json');
        const data = JSON.parse(await readFile(path, 'utf8'));
        await writeTestFile(path, JSON.stringify({ ...data, version: '9.9.9' }));
      },
      'manifests disagree on version',
    ],
    [
      'skill that runs the helper without the launcher path',
      async (r) => {
        const path = join(r, 'skills/solo-list-work/SKILL.md');
        const text = await readFile(path, 'utf8');
        const body = text.slice(text.indexOf('\n---\n'));
        await writeFile(
          path,
          text.slice(0, text.length - body.length) +
            body.replaceAll(`"${ROOT}/scripts/solo"`, '"PLUGIN_ROOT/scripts/solo"'),
        );
      },
      `solo-list-work: runs the helper without sh "${ROOT}/scripts/solo" in its body`,
    ],
    [
      'launcher guide that sends Claude Code to the variable',
      (r) =>
        writeFile(
          join(r, 'references/helper-launcher.md'),
          `# Helper launcher\n\n- **Claude Code:** use \`${ROOT}\`.\n`,
        ),
      'references/helper-launcher.md: sends Claude Code to CLAUDE_PLUGIN_ROOT in a shell',
    ],
    [
      'guide that names the variable',
      (r) =>
        writeFile(join(r, 'references/settings.md'), 'Run `$CLAUDE_PLUGIN_ROOT/scripts/solo`.\n'),
      'references/settings.md: names CLAUDE_PLUGIN_ROOT, which Claude Code fills in only in SKILL.md',
    ],
    [
      'broken link',
      (r) => writeFile(join(r, 'README.md'), 'See [x](skills/nope/SKILL.md).\n'),
      'README.md: broken link skills/nope/SKILL.md',
    ],
  ];
  for (const [name, breakIt, error] of breaks) {
    test(`rejects ${name}`, async () => {
      const { root, done } = await copy();
      try {
        await breakIt(root);
        expect(await packageErrors(root)).toContain(error);
      } finally {
        await done();
      }
    });
  }
});

// Every file that sends the agent to the user-input guide. Losing one of these pointers, or
// pointing one at a path the installed plugin doesn't have, fails here.
const USER_INPUT_POINTERS = [
  'skills/solo/SKILL.md',
  'skills/solo/references/helpers-and-hosts.md',
  'skills/solo-build/SKILL.md',
  'skills/solo-decide/SKILL.md',
  'skills/solo-shape-domain/SKILL.md',
  'skills/solo-design-spec/SKILL.md',
  'skills/solo-decide/references/bake-off.md',
  'skills/solo-decide/references/directions.md',
  'skills/solo-setup/SKILL.md',
  'skills/solo-setup/references/first-run.md',
  'skills/solo-debug/SKILL.md',
  'skills/solo-ship/SKILL.md',
  'skills/solo-update-context/SKILL.md',
  'skills/solo-plan/SKILL.md',
  'skills/solo-research/SKILL.md',
  'skills/solo-review-code/SKILL.md',
  'skills/solo-review-screens/SKILL.md',
  'skills/solo-test-product/SKILL.md',
  'skills/solo-write/SKILL.md',
  'references/hands-off.md',
];

test.each(USER_INPUT_POINTERS)('%s points to the packaged user-input guide', async (file) => {
  const text = await readFile(join(PLUGIN, file), 'utf8');
  // Skills name the guide from the plugin root; guides beside it in references/ link it directly.
  const pointer = file.startsWith('references/')
    ? '](user-input.md)'
    : '`references/user-input.md` from the loaded plugin root';
  expect(text).toContain(pointer);
});

test('the packaged user-input guide keeps both hosts, Antigravity turn ordering and the permission rule', async () => {
  const guidance = await readFile(join(PLUGIN, 'references/user-input.md'), 'utf8');
  expect(guidance).toContain('AskUserQuestion');
  expect(guidance).toContain('request_user_input');
  expect(guidance).toContain('ask_question');
  expect(guidance).toContain('completed chat turn first');
  expect(guidance).toContain('cannot satisfy a separate plan approval');
});

test.each(['references/hands-off.md', 'skills/solo-ship/SKILL.md'])(
  '%s passes a file outside the plugin layout only when the CHANGELOG names its path',
  async (file) => {
    const text = await readFile(join(PLUGIN, file), 'utf8');
    expect(text).toContain('report every file outside it');
    expect(text).toContain('only when the CHANGELOG names that exact path as kept');
    expect(text).not.toMatch(/kept for one release/);
  },
);

test('every file naming the user-input guide is in the pointer list', async () => {
  const { readdir } = await import('node:fs/promises');
  const files = (await readdir(PLUGIN, { recursive: true }))
    .map((f) => f.replaceAll('\\', '/'))
    .filter(
      (f) => f.endsWith('.md') && !f.endsWith('user-input.md') && !f.endsWith('CHANGELOG.md'),
    );
  const naming: string[] = [];
  for (const f of files)
    if ((await readFile(join(PLUGIN, f), 'utf8')).includes('user-input.md')) naming.push(f);
  expect(naming.sort()).toEqual([...USER_INPUT_POINTERS].sort());
});

test('frontmatter that is not valid YAML is rejected', async () => {
  const { root, done } = await copy();
  try {
    await writeFile(
      join(root, 'skills/solo-plan/SKILL.md'),
      '---\nname: solo-plan\ndescription: >-\nnot indented\n---\n# Plan\n',
    );
    expect(await packageErrors(root)).toContain('solo-plan: missing frontmatter');
  } finally {
    await done();
  }
});

test('read-only preapprovals cannot include an unmentioned command', async () => {
  const { root, done } = await copy();
  try {
    const path = join(root, 'skills/solo-plan/SKILL.md');
    const text = await readFile(path, 'utf8');
    await writeFile(
      path,
      text.replace(
        'allowed-tools:\n',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: the skill text carries this placeholder literally.
        'allowed-tools:\n  - Bash(sh "${CLAUDE_PLUGIN_ROOT}/scripts/solo" merge *)\n',
      ),
    );
    expect(
      (await packageErrors(root)).some((error) =>
        error.startsWith('solo-plan: allowed-tools must be '),
      ),
    ).toBe(true);
  } finally {
    await done();
  }
});
