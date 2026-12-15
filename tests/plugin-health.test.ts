import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { pluginHealth } from '../src/server/health.ts';

test('detects changed, incomplete and removed installs without starting a replacement', () => {
  const root = mkdtempSync(join(tmpdir(), 'solo-health-'));
  const running = { name: 'demo', version: '1' };
  const check = () => pluginHealth(root, running, ['solo.mjs']);
  try {
    mkdirSync(join(root, '.claude-plugin'));
    mkdirSync(join(root, 'scripts'));
    const manifest = join(root, '.claude-plugin', 'plugin.json');
    writeFileSync(manifest, JSON.stringify(running));
    expect(check().issues[0]).toContain('solo.mjs');
    writeFileSync(join(root, 'scripts', 'solo.mjs'), 'throw Error()');
    expect(check().healthy).toBe(true);
    writeFileSync(manifest, JSON.stringify({ ...running, version: '2' }));
    expect(check()).toMatchObject({ healthy: false, installedVersion: '2', runningVersion: '1' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  expect(check().recovery).toContain('Reload');
});
