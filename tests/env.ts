// Environment helpers that hold on every platform the tests run on.
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, linkSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { vi } from 'vitest';

/** HOME for a spawned process. Windows reads the home folder from USERPROFILE, so both move. */
export function homeEnv(home: string): { HOME: string; USERPROFILE: string } {
  return { HOME: home, USERPROFILE: home };
}

/** Points this test's home folder at `home`, as `os.homedir()` reads it on every platform. */
export function stubHome(home: string): void {
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
}

/** PATH with `bin` first, joined with the platform's separator. */
export function pathWith(bin: string, rest = process.env.PATH ?? ''): string {
  return rest ? `${bin}${delimiter}${rest}` : bin;
}

/**
 * Makes `name` in `bin` a command that runs the sh script `body` with its arguments. Elsewhere it
 * is the script itself; on Windows, where Node starts only .exe files from PATH, it is node.exe
 * linked as `name.exe`, which tests/probes/windows-shim.cjs turns into a run of the script.
 */
export function fakeCommand(bin: string, name: string, body: string): void {
  if (process.platform !== 'win32') {
    writeFileSync(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
    return;
  }
  const script = join(bin, `${name}.sh`);
  writeFileSync(script, body);
  writeFileSync(join(bin, `${name}.fake.json`), JSON.stringify({ script }));
  try {
    linkSync(process.execPath, join(bin, `${name}.exe`));
  } catch {
    copyFileSync(process.execPath, join(bin, `${name}.exe`));
  }
}

/** Puts `node` in `bin`: a symlink elsewhere, a hard link on Windows, where symlinks need admin. */
export function linkNode(bin: string): void {
  if (process.platform === 'win32') linkSync(process.execPath, join(bin, 'node.exe'));
  else symlinkSync(process.execPath, join(bin, 'node'));
}

/**
 * The sh that starts a launcher, and the PATH holding the basic tools a launcher calls (dirname,
 * tr) and nothing else. On Windows both come from Git for Windows, found through `where`.
 */
export const SH = process.platform === 'win32' ? where('sh') : '/bin/sh';
export const SYSTEM_PATH =
  process.platform === 'win32' ? dirname(where('dirname')) : '/usr/bin:/bin';

function where(name: string): string {
  const found = spawnSync('where', [name], { encoding: 'utf8' }).stdout.split(/\r?\n/)[0];
  if (!found) throw new Error(`The tests need Git for Windows: no ${name} on PATH.`);
  return found;
}

/** The NODE_OPTIONS entry that loads the Windows fake-command shim. */
export const WINDOWS_SHIM = `--require "${join(import.meta.dirname, 'probes', 'windows-shim.cjs').replaceAll('\\', '/')}"`;
