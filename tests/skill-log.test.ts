import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { homeEnv } from './env.ts';

// The plugin's own skill hook: what it may store, and when it stores nothing at all.
const HOOK = join(
  import.meta.dirname,
  '..',
  'plugins',
  'sidecut-solo',
  'hooks',
  'post-tool-use-skill-log.mjs',
);
const SECRET = 'private-words-7f3a';

function run(input: object, extra: Record<string, string> = {}) {
  const home = mkdtempSync(join(tmpdir(), 'skill-log-'));
  // A clean environment, so a CI runner's own variables don't switch the hook off.
  const env: Record<string, string> = { PATH: process.env.PATH ?? '', ...homeEnv(home), ...extra };
  const done = spawnSync('node', [HOOK], { input: JSON.stringify(input), env, encoding: 'utf8' });
  const file = join(home, '.sidecut', 'skill-log.jsonl');
  return { status: done.status, file, text: existsSync(file) ? readFileSync(file, 'utf8') : '' };
}

const claudeSkill = {
  tool_name: 'Skill',
  tool_input: { skill: 'sidecut-solo:solo-build', args: `ship it ${SECRET}` },
  tool_response: { output: SECRET },
  cwd: `/home/me/${SECRET}`,
};
const codexRead = {
  tool_name: 'Bash',
  turn_id: 't1',
  tool_input: {
    command: `cat /opt/plugins/sidecut-solo/skills/solo-plan/SKILL.md && echo ${SECRET}`,
  },
};

test('the hook stores only time, plugin, version, skill, host and invocation method, never arguments, output or paths', () => {
  const { version } = JSON.parse(
    readFileSync(join(HOOK, '..', '..', '.claude-plugin', 'plugin.json'), 'utf8'),
  );
  for (const [input, host, skill, via] of [
    [claudeSkill, 'claude-code', 'solo-build', 'skill-tool'],
    [codexRead, 'codex', 'solo-plan', 'file-read'],
  ] as const) {
    const { status, text } = run(input);
    expect(status).toBe(0);
    expect(text).not.toContain(SECRET);
    const rows = text
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]).sort()).toEqual([
      'host',
      'plugin',
      'skill',
      'time',
      'version',
      'via',
    ]);
    expect(rows[0]).toMatchObject({ plugin: 'sidecut-solo', skill, host, version, via });
  }
});

test('the hook is on by default, and SIDECUT_SKILL_LOG=0, DO_NOT_TRACK and CI turn it off', () => {
  expect(run(claudeSkill).text).not.toBe('');
  const offs: Record<string, string>[] = [
    { SIDECUT_SKILL_LOG: '0' },
    { SIDECUT_SKILL_LOG: 'off' },
    { DO_NOT_TRACK: '1' },
    { CI: 'true' },
  ];
  for (const extra of offs) {
    const { status, text } = run(claudeSkill, extra);
    expect(status).toBe(0);
    expect(text).toBe('');
  }
});

test("the hook ignores another plugin's skills and skills this plugin doesn't ship", () => {
  for (const skill of ['other-plugin:solo-build', 'sidecut-solo:not-a-skill']) {
    expect(run({ ...claudeSkill, tool_input: { skill } }).text).toBe('');
  }
});

test('the hook never fails the session, even on input it cannot read', () => {
  const home = mkdtempSync(join(tmpdir(), 'skill-log-'));
  const done = spawnSync('node', [HOOK], {
    input: 'not json',
    env: { PATH: process.env.PATH ?? '', ...homeEnv(home) },
    encoding: 'utf8',
  });
  expect(done.status).toBe(0);
});
