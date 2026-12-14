import { chmodSync, cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';

const target = resolve(process.argv[2] ?? 'dist/solo');
if (existsSync(target)) throw new Error('Choose an unused staging directory');
mkdirSync(target, { recursive: true });

// The helper resolves settings from the closest plugin root. Never let it
// walk up to a source checkout or another edition beside this install.
for (const file of [
  'scripts/solo.mjs',
  'scripts/solo.THIRD_PARTY_LICENSES.txt',
  '.codex-plugin/plugin.json',
  'assets/settings/config.template.toml',
  'LICENSE',
]) {
  cpSync(join('plugins/sidecut-solo', file), join(target, file));
}

const out = join(target, 'solo');
await build({
  entryPoints: ['src/cli.ts'],
  outfile: out,
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  banner: { js: '#!/usr/bin/env node' },
});
chmodSync(out, 0o755);
writeFileSync(join(target, 'solo.cmd'), '@echo off\r\nnode "%~dp0solo" %*\r\n');
