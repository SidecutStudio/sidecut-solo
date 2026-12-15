// Keeps the engines in src/engines matching the release engines.json pins.
//   node scripts/engines.ts          checks, offline: the lock names engines.json's ref and items,
//                                    and every file under the target matches the lock, none extra
//   node scripts/engines.ts --lock   reads the pinned release from sidecut-engines (with the GitHub
//                                    CLI's sign-in) and writes the lock from it
// `npm run engines` installs and then locks, so the lock's hashes come from the release itself, not
// from what is on disk. sidecut-engines is private and the check job has no token for it, which is
// why the check reads the lock rather than the release.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

export interface EnginesConfig {
  registry: string;
  ref: string;
  target: string;
  items: string[];
}

export interface EnginesLock {
  ref: string;
  /** The items engines.json names, as it names them. */
  items: string[];
  /** Each installed file, by its path under the target with `/` separators, and its SHA-256. */
  files: Record<string, string>;
}

interface RegistryItem {
  name: string;
  registryDependencies?: string[] | null;
  files: { target: string; content: string }[];
}

const NAMESPACE = '@sidecut-engines/';
const TARGET_PREFIX = '~/src/engines/';
export const LOCK_NAME = 'engines.lock.json';

const sha256 = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** Every file under a folder, by its path from that folder with `/` separators. */
function filesUnder(root: string, dir = root): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(root, path);
    return [relative(root, path).split(/[\\/]/).join('/')];
  });
}

/** What's wrong between engines.json, its lock and the files in the target; empty when they agree. */
export function enginesProblems(root: string): string[] {
  const config = JSON.parse(readFileSync(join(root, 'engines.json'), 'utf8')) as EnginesConfig;
  const target = join(root, config.target);
  const lockPath = join(target, LOCK_NAME);
  if (!existsSync(lockPath))
    return [`${config.target}/${LOCK_NAME} is missing. Run npm run engines.`];
  const lock = JSON.parse(readFileSync(lockPath, 'utf8')) as EnginesLock;
  const problems: string[] = [];
  if (lock.ref !== config.ref || lock.items.join() !== config.items.join())
    problems.push(
      `engines.json pins ${config.ref} (${config.items.join(', ')}), but ${config.target} holds ${lock.ref} (${lock.items.join(', ')}). Run npm run engines.`,
    );
  const onDisk = new Set(filesUnder(target).filter((path) => path !== LOCK_NAME));
  for (const [path, hash] of Object.entries(lock.files)) {
    if (!onDisk.has(path)) problems.push(`${config.target}/${path} is missing.`);
    else if (sha256(readFileSync(join(target, path))) !== hash)
      problems.push(`${config.target}/${path} differs from sidecut-engines at ${lock.ref}.`);
    onDisk.delete(path);
  }
  for (const path of onDisk)
    problems.push(`${config.target}/${path} is not part of sidecut-engines at ${lock.ref}.`);
  return problems;
}

/** The lock for a release: every item engines.json names and what they depend on, each once. */
export function lockFrom(config: EnginesConfig, read: (name: string) => RegistryItem): EnginesLock {
  const files: Record<string, string> = {};
  const seen = new Set<string>();
  const visit = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    const item = read(name);
    for (const file of item.files) {
      if (!file.target.startsWith(TARGET_PREFIX))
        throw new Error(`${name} has a file outside ${TARGET_PREFIX}: ${file.target}`);
      files[file.target.slice(TARGET_PREFIX.length)] = sha256(file.content);
    }
    for (const dependency of item.registryDependencies ?? []) {
      if (!dependency.startsWith(NAMESPACE))
        throw new Error(`${name} depends on ${dependency}, which is not a ${NAMESPACE} item.`);
      visit(dependency.slice(NAMESPACE.length));
    }
  };
  for (const name of config.items) visit(name);
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
  return { ref: config.ref, items: config.items, files: sorted };
}

function readItem(config: EnginesConfig, name: string): RegistryItem {
  const url = new URL(config.registry.replace('{name}', encodeURIComponent(name)));
  if (url.host !== 'api.github.com') throw new Error('engines.json "registry" must be on GitHub.');
  url.searchParams.set('ref', config.ref);
  const text = execFileSync(
    'gh',
    [
      'api',
      '-H',
      'Accept: application/vnd.github.raw+json',
      `${url.pathname.slice(1)}${url.search}`,
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  return JSON.parse(text) as RegistryItem;
}

async function installFromRegistry(config: EnginesConfig) {
  const url = new URL(config.registry.replace('{name}', 'index'));
  if (url.host !== 'api.github.com') throw new Error('engines.json "registry" must be on GitHub.');
  const match = /^\/repos\/([^/]+\/[^/]+)\//.exec(url.pathname);
  if (!match) throw new Error('engines.json "registry" must point to a GitHub repository.');
  const script = execFileSync(
    'gh',
    [
      'api',
      '-H',
      'Accept: application/vnd.github.raw+json',
      `repos/${match[1]}/contents/scripts/install-engines.mjs?ref=${encodeURIComponent(config.ref)}`,
    ],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  await import(`data:text/javascript;base64,${Buffer.from(script).toString('base64')}`);
}

if (import.meta.main) {
  const root = process.cwd();
  if (process.argv.includes('--install')) {
    const config = JSON.parse(readFileSync('engines.json', 'utf8')) as EnginesConfig;
    await installFromRegistry(config);
  }
  if (process.argv.includes('--lock') || process.argv.includes('--install')) {
    const config = JSON.parse(readFileSync('engines.json', 'utf8')) as EnginesConfig;
    const lock = lockFrom(config, (name) => readItem(config, name));
    writeFileSync(join(config.target, LOCK_NAME), `${JSON.stringify(lock, null, 2)}\n`);
  }
  const problems = enginesProblems(root);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
}
