// Writes .solo/config.toml from the plugin's commented template: a first write (--init), a move from
// the old solo-workflow.toml (--migrate) and a rebuild on a newer template (--refresh). Each keeps
// every value, every comment and every key Solo doesn't read, proves it before writing, and only
// reports what it would change unless asked to write.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parse, stringify } from 'smol-toml';
import { gitRun, WorkflowError } from './git.ts';
import { pluginRoot } from './paths.ts';

const SETTINGS_FILE = '.solo/config.toml';
const LOCAL_SETTINGS_FILE = '.solo/config.local.toml';
const OLD_SETTINGS_FILE = 'solo-workflow.toml';
const OLD_LOCAL_SETTINGS_FILE = 'solo-workflow.local.toml';
const LOCAL_IGNORE = '.solo/*.local.toml';
export const TEMPLATE_VERSION = 1;
const TABLES = ['checks', 'integrations'];
const VERSION_LINE = /^#\s*solo-template-version:\s*(\d+)\s*$/;
/** Commented lines of earlier template versions, which a rebuild may replace. None before 1. */
const PREVIOUS_TEMPLATE_LINES: string[] = [];
const UNREAD_NOTE =
  "# Solo doesn't read the keys below; they are kept as written. Fix their names or remove them.";
const AGENTS_START = '<!-- solo-workflow:start -->';
const AGENTS_END = '<!-- solo-workflow:end -->';

/** True when anything sits at `path`, a dangling symlink included, so a move never writes through it. */
function taken(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

export function templatePath(): string {
  return join(pluginRoot, 'assets', 'settings', 'config.template.toml');
}

function template(): string {
  return readFileSync(templatePath(), 'utf8');
}

/** The template version a settings file was built on, or undefined when it names none. */
function versionOf(text: string): number | undefined {
  for (const line of text.split('\n')) {
    const match = VERSION_LINE.exec(line);
    if (match) return Number(match[1]);
  }
  return undefined;
}

/** Old settings names in a comment become the new ones. */
export function renameInComment(text: string): string {
  return text
    .replaceAll(OLD_LOCAL_SETTINGS_FILE, LOCAL_SETTINGS_FILE)
    .replaceAll(OLD_SETTINGS_FILE, SETTINGS_FILE);
}

type Entry = { key: string; above: string[]; lines: string[] };
type Parts = {
  header: string[];
  keys: Map<string, Entry>;
  tables: Map<string, Entry>;
  /** A person's own commented key lines (`key` or `table.key`), written in place of the template's. */
  commented: Map<string, string[]>;
  tail: string[];
};

const isComment = (line: string) => /^\s*#/.test(line);
const isBlank = (line: string) => !line.trim();

/** How far a line moves the bracket depth, ignoring brackets in strings and comments. */
function depthChange(line: string): number {
  let depth = 0;
  let quote: string | undefined;
  for (let i = 0; i < line.length; i++) {
    const c = line[i] as string;
    if (quote) {
      if (c === '\\' && quote === '"') i++;
      else if (c === quote) quote = undefined;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '#') break;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
  }
  return depth;
}

/** The template's commented lines, and the keys it shows commented (`key` or `table.key`). */
function templateKeys(): { lines: Set<string>; keys: Set<string> } {
  const lines = new Set<string>(PREVIOUS_TEMPLATE_LINES);
  const keys = new Set<string>();
  let scope: string | undefined;
  for (const raw of template().split('\n')) {
    const line = raw.trim();
    if (!line) scope = undefined;
    if (!line.startsWith('#')) continue;
    lines.add(line);
    const table = /^#\s*\[(\[?)([a-z_]+)\]?\]$/.exec(line);
    if (table) scope = table[1] ? 'packs' : table[2];
    const key = /^#\s*([a-z_]+)\s*=/.exec(line)?.[1];
    if (key && scope !== 'packs') keys.add(scope ? `${scope}.${key}` : key);
  }
  return { lines, keys };
}

/** Where a line's own comment starts (a `#` outside strings), or -1. */
function commentAt(line: string): number {
  let quote: string | undefined;
  for (let i = 0; i < line.length; i++) {
    const c = line[i] as string;
    if (quote) {
      if (c === '\\' && quote === '"') i++;
      else if (c === quote) quote = undefined;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '#') return i;
  }
  return -1;
}

/**
 * Splits a settings file into the comments above each key or table, its own lines (kept as
 * written, inline comments included), the file's leading notes and its trailing ones. A file built
 * on a template loses only lines that are exactly the template's own text, which the rebuild writes
 * again; a commented key line the person wrote is kept and written in place of the template's.
 */
function split(text: string): Parts {
  const lines = text.replace(/\n+$/, '').split('\n');
  const fromTemplate = versionOf(text) !== undefined;
  const shown = templateKeys();
  const parts: Parts = {
    header: [],
    keys: new Map(),
    tables: new Map(),
    commented: new Map(),
    tail: [],
  };
  let groups: string[][] = [[]];
  let table: Entry | undefined;
  let commentedTable: string | undefined;
  const take = (): string[] => {
    const kept = groups.filter((group) => group.length);
    groups = [[]];
    if (!parts.keys.size && !parts.tables.size && kept.length > 1) {
      parts.header.push(...kept.slice(0, -1).flatMap((group) => [...group, '']));
      return kept.at(-1) ?? [];
    }
    return kept.flatMap((group, index) => (index ? ['', ...group] : group));
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    if (isBlank(line)) {
      commentedTable = undefined;
      if (table) table.lines.push(line);
      else if ((groups.at(-1) as string[]).length) groups.push([]);
      continue;
    }
    if (isComment(line)) {
      // The rebuild writes its own note above keys Solo doesn't read; an earlier one isn't kept twice.
      if (line.trim() === UNREAD_NOTE) continue;
      if (fromTemplate) {
        const trimmed = line.trim();
        const opened = /^#\s*\[(\[?)([a-z_]+)\]?\]\s*$/.exec(trimmed);
        if (opened) commentedTable = opened[1] ? 'packs' : opened[2];
        if (shown.lines.has(trimmed) || VERSION_LINE.test(trimmed)) continue;
        const key = /^#\s*([a-z_]+)\s*=/.exec(trimmed)?.[1];
        // Inside a table a commented line is the table's own, unless a commented header opened.
        const scoped =
          key && (commentedTable ? `${commentedTable}.${key}` : table ? undefined : key);
        if (scoped && shown.keys.has(scoped)) {
          // The comment written directly above someone's commented key goes with it.
          const above = table ? trailingComments(table) : (groups.at(-1) as string[]).splice(0);
          parts.commented.set(scoped, [...(parts.commented.get(scoped) ?? []), ...above, line]);
          continue;
        }
      }
      if (table) table.lines.push(line);
      else (groups.at(-1) as string[]).push(line);
      continue;
    }
    const header = /^\s*\[([A-Za-z0-9_-]+)\]\s*(#.*)?$/.exec(line);
    if (header) {
      if (table) trimTrailing(table);
      const name = header[1] as string;
      if (parts.tables.has(name)) throw new WorkflowError(`[${name}] appears twice`);
      // Comments directly above a table header belong to it, not to the table before it.
      const carried = table ? carryComments(table) : [];
      table = { key: name, above: [...take(), ...carried], lines: [line] };
      parts.tables.set(name, table);
      continue;
    }
    const arrayHeader = /^\s*\[\[([A-Za-z0-9_-]+)\]\]\s*(#.*)?$/.exec(line);
    if (arrayHeader) {
      if (arrayHeader[1] !== 'packs')
        throw new WorkflowError(`can't rebuild an array of tables: ${line}`);
      // Every [[packs]] entry is kept as written, together, as one block.
      if (table?.key === 'packs') {
        table.lines.push(line);
        continue;
      }
      if (parts.tables.has('packs')) throw new WorkflowError('keep the [[packs]] entries together');
      if (table) trimTrailing(table);
      const carried = table ? carryComments(table) : [];
      table = { key: 'packs', above: [...take(), ...carried], lines: [line] };
      parts.tables.set('packs', table);
      continue;
    }
    const assignment = /^\s*([A-Za-z0-9_-]+)\s*=/.exec(line);
    if (!assignment) throw new WorkflowError(`can't rebuild this line: ${line}`);
    if (/"""|'''/.test(line)) throw new WorkflowError(`can't rebuild a multi-line string: ${line}`);
    const own = [line];
    let depth = depthChange(line);
    while (depth > 0 && i + 1 < lines.length) {
      const next = lines[++i] as string;
      own.push(next);
      depth += depthChange(next);
    }
    if (table) table.lines.push(...own);
    else {
      const key = assignment[1] as string;
      if (parts.keys.has(key)) throw new WorkflowError(`'${key}' appears twice`);
      parts.keys.set(key, { key, above: take(), lines: own });
    }
  }
  if (table) {
    trimTrailing(table);
  }
  parts.tail = groups
    .filter((group) => group.length)
    .flatMap((group, index) => (index ? ['', ...group] : group));
  return parts;
}

function trimTrailing(entry: Entry) {
  while (entry.lines.length && isBlank(entry.lines.at(-1) as string)) entry.lines.pop();
}

/** The comment lines at the end of a table, directly above the next line, taken out of it. */
function trailingComments(table: Entry): string[] {
  const taken: string[] = [];
  let i = table.lines.length - 1;
  while (i > 0 && isComment(table.lines[i] as string)) taken.unshift(table.lines[i--] as string);
  table.lines.splice(i + 1);
  return taken;
}

/** A table's trailing comment block, after its last entry and a blank line, moves to the next one. */
function carryComments(table: Entry): string[] {
  trimTrailing(table);
  const carried: string[] = [];
  let i = table.lines.length - 1;
  while (i > 0 && isComment(table.lines[i] as string)) carried.unshift(table.lines[i--] as string);
  if (!carried.length || !isBlank(table.lines[i] ?? 'x')) return [];
  table.lines.splice(i);
  trimTrailing(table);
  return carried;
}

const comments = (lines: string[]) => lines.filter(isComment).map((line) => line.trim());

type Rebuilt = { text: string; unread: string[] };

/** A known table or [[packs]] given inline (`checks = { ... }`) becomes its block form. */
function blockForm(parts: Parts, data: Record<string, unknown>) {
  for (const key of [...TABLES, 'packs']) {
    const entry = parts.keys.get(key);
    if (!entry) continue;
    const notes = entry.lines.flatMap((line) => {
      if (isComment(line)) return [line.trim()];
      const at = commentAt(line);
      return at < 0 ? [] : [line.slice(at).trim()];
    });
    const lines = stringify({ [key]: data[key] })
      .trimEnd()
      .split('\n');
    parts.keys.delete(key);
    parts.tables.set(key, { key, above: [...entry.above, ...notes], lines });
  }
}

/**
 * The template with each key and table the source sets written in place of its commented line,
 * the comments above it kept, and keys Solo doesn't read kept as written and reported.
 */
function rebuild(source: string, known: Set<string>): Rebuilt {
  let data: Record<string, unknown>;
  try {
    data = parse(source) as Record<string, unknown>;
  } catch (error) {
    throw new WorkflowError(`can't read the settings: ${(error as Error).message}`);
  }
  const version = versionOf(source);
  if (version !== undefined && version > TEMPLATE_VERSION) {
    throw new WorkflowError(
      `the settings were written on template version ${version}, newer than this Solo's ${TEMPLATE_VERSION}; update Solo first`,
    );
  }
  const parts = split(source);
  blockForm(parts, data);
  const rename = (lines: string[]) =>
    lines.map((line) => (isComment(line) ? renameInComment(line) : line));
  const out: string[] = [];
  const lines = template().replace(/\n+$/, '').split('\n');
  const used = new Set<string>();
  const usedCommented = new Set<string>();
  let introDone = false;
  let introAt = 0;
  let scope: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    if (!introDone && isBlank(line)) {
      introDone = true;
      if (parts.header.length)
        out.push('', ...rename(parts.header).filter((l, n, all) => n < all.length - 1 || l));
      out.push(line);
      introAt = out.length;
      continue;
    }
    if (isBlank(line)) scope = undefined;
    const key = /^#\s*([a-z_]+)\s*=/.exec(line)?.[1];
    const tableName = /^#\s*\[([a-z_]+)\]$/.exec(line)?.[1];
    if (tableName) scope = tableName;
    if (/^#\s*\[\[packs\]\]$/.test(line.trim())) scope = 'packs';
    const scoped = key && scope !== 'packs' ? (scope ? `${scope}.${key}` : key) : undefined;
    const mine = scoped ? parts.commented.get(scoped) : undefined;
    if (/^#\s*\[\[packs\]\]$/.test(line.trim()) && parts.tables.has('packs')) {
      const entry = parts.tables.get('packs') as Entry;
      out.push(...rename(entry.above), ...entry.lines);
      used.add('packs');
      // Skip the rest of the template's commented example entries.
      while (
        i + 1 < lines.length &&
        (isBlank(lines[i + 1] as string) ||
          /^#\s*(\[\[packs\]\]|(source|ref|path|pack)\s*=)/.test((lines[i + 1] as string).trim()))
      )
        i++;
      continue;
    }
    if (!scope && key && known.has(key) && parts.keys.has(key)) {
      const entry = parts.keys.get(key) as Entry;
      out.push(...rename(entry.above), ...entry.lines, ...rename(mine ?? []));
      used.add(key);
      if (mine) usedCommented.add(scoped as string);
      continue;
    }
    if (mine) {
      // The person's own commented line takes the template's place.
      out.push(...rename(mine));
      usedCommented.add(scoped as string);
      continue;
    }
    if (tableName && parts.tables.has(tableName)) {
      const entry = parts.tables.get(tableName) as Entry;
      out.push(...rename(entry.above), ...entry.lines);
      used.add(tableName);
      // Skip the template's commented example entries for this table.
      while (i + 1 < lines.length && /^#\s*[a-z_]+\s*=/.test((lines[i + 1] as string).trim())) i++;
      continue;
    }
    out.push(line);
  }
  // Keys Solo doesn't read stay, as written: top-level ones before any table, tables at the end.
  const unreadKeys = [...parts.keys.keys()].filter((key) => !used.has(key));
  const unreadTables = [...parts.tables.keys()].filter((key) => !used.has(key));
  if (unreadKeys.length)
    out.splice(
      introAt,
      0,
      UNREAD_NOTE,
      ...unreadKeys.flatMap((key) => {
        const entry = parts.keys.get(key) as Entry;
        return [...rename(entry.above), ...entry.lines];
      }),
      '',
    );
  for (const key of unreadTables) {
    const entry = parts.tables.get(key) as Entry;
    out.push('', UNREAD_NOTE, ...rename(entry.above), ...entry.lines);
  }
  const leftover = [...parts.commented]
    .filter(([key]) => !usedCommented.has(key))
    .flatMap(([, own]) => own);
  if (parts.tail.length || leftover.length) out.push('', ...rename([...leftover, ...parts.tail]));
  const unread = [...unreadKeys, ...unreadTables];
  const text = `${out.join('\n').replace(/\n{3,}/g, '\n\n')}\n`;
  // Prove nothing was lost before anyone writes it.
  const expected = data;
  let got: unknown;
  try {
    got = parse(text);
  } catch (error) {
    throw new WorkflowError(`the rebuilt settings don't parse: ${(error as Error).message}`);
  }
  if (!isDeepStrictEqual(JSON.parse(JSON.stringify(got)), JSON.parse(JSON.stringify(expected)))) {
    throw new WorkflowError('the rebuilt settings would change a value; nothing was written');
  }
  const have = new Set(comments(text.split('\n')));
  const sourceComments = comments(
    rename([
      ...parts.header,
      ...[...parts.keys.values(), ...parts.tables.values()].flatMap((e) => [
        ...e.above,
        ...e.lines,
      ]),
      ...[...parts.commented.values()].flat(),
      ...parts.tail,
    ]),
  );
  const lost = sourceComments.filter((c) => !have.has(c));
  if (lost.length) {
    throw new WorkflowError(
      `the rebuilt settings would lose a comment: ${lost[0]}; nothing was written`,
    );
  }
  return { text, unread };
}

/** The template with the given answers uncommented in place: `key=<TOML value>` or `table.key=<value>`. */
function initial(answers: string[], known: Set<string>): Rebuilt {
  const top: string[] = [];
  const tables = new Map<string, string[]>();
  for (const answer of answers) {
    const match = /^([a-z_]+)(?:\.([A-Za-z0-9_-]+))?=(.*)$/s.exec(answer);
    if (!match) throw new WorkflowError(`--set takes key=<TOML value>, not ${answer}`);
    const [, key = '', sub, value = ''] = match;
    const line = `${sub ?? key} = ${value.trim()}`;
    try {
      parse(line);
    } catch {
      throw new WorkflowError(`--set ${answer}: the value isn't TOML (quote strings: key="value")`);
    }
    if (key === 'packs')
      throw new WorkflowError(
        '--set takes no packs: declare each one as a [[packs]] entry in .solo/config.toml after setup',
      );
    if (sub) {
      if (!TABLES.includes(key)) throw new WorkflowError(`--set ${answer}: [${key}] isn't a table`);
      tables.set(key, [...(tables.get(key) ?? []), line]);
    } else if (TABLES.includes(key) || !known.has(key)) {
      throw new WorkflowError(`--set ${answer}: unknown key '${key}'`);
    } else top.push(line);
  }
  const source = [
    ...top,
    ...[...tables].flatMap(([name, entries]) => [`[${name}]`, ...entries]),
  ].join('\n');
  return rebuild(`${source}\n`, known);
}

export type Change = {
  path: string;
  action: 'write' | 'move' | 'edit';
  from?: string;
  text: string;
};

/** A unified diff of each change, the way git shows one, for the user to read before a write. */
export function diffOf(root: string, changes: Change[]): string {
  const scratch = mkdtempSync(join(tmpdir(), 'solo-settings-'));
  try {
    const out: string[] = [];
    for (const [n, change] of changes.entries()) {
      const before = join(scratch, `a${n}`);
      const after = join(scratch, `b${n}`);
      const old = change.from ?? change.path;
      writeFileSync(
        before,
        existsSync(join(root, old)) ? readFileSync(join(root, old), 'utf8') : '',
      );
      writeFileSync(after, change.text);
      const run = spawnSync('git', ['diff', '--no-index', '--no-color', '--', before, after], {
        encoding: 'utf8',
      });
      const body = run.stdout
        .split('\n')
        .filter((line) => !/^(diff --git|index |--- |\+\+\+ )/.test(line))
        .join('\n');
      out.push(`--- ${old}\n+++ ${change.path}\n${body}`.trimEnd());
    }
    return `${out.join('\n')}\n`;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function withIgnore(root: string): Change | undefined {
  const path = join(root, '.gitignore');
  const text = existsSync(path) ? readFileSync(path, 'utf8') : '';
  if (text.split('\n').some((line) => line.trim() === LOCAL_IGNORE)) return undefined;
  const lines = text
    .replace(/\n+$/, '')
    .split('\n')
    .filter((line, i, all) => line || i < all.length - 1);
  // At the end, outside any block another tool keeps in step (such as a house-style template block).
  lines.push(LOCAL_IGNORE);
  return {
    path: '.gitignore',
    action: 'edit',
    text: `${lines.filter((l, i) => l || i).join('\n')}\n`,
  };
}

function withAgentsBlock(root: string): Change | undefined {
  const path = join(root, 'AGENTS.md');
  if (!existsSync(path)) return undefined;
  const text = readFileSync(path, 'utf8');
  const start = text.indexOf(AGENTS_START);
  const end = text.indexOf(AGENTS_END, start);
  if (start < 0 || end < 0) return undefined;
  const block = text.slice(start, end);
  const next = renameInComment(block);
  if (next === block) return undefined;
  return { path: 'AGENTS.md', action: 'edit', text: text.slice(0, start) + next + text.slice(end) };
}

export type Plan = { changes: Change[]; unread: string[]; notes: string[] };

/** What --migrate would do: move the old files into .solo/ and rebuild the shared one on the template. */
export function planMigrate(root: string, known: Set<string>): Plan {
  if (taken(join(root, SETTINGS_FILE))) {
    throw new WorkflowError(
      `${SETTINGS_FILE} already exists; use --refresh, and remove the old files by hand`,
    );
  }
  if (taken(join(root, LOCAL_SETTINGS_FILE)) && existsSync(join(root, OLD_LOCAL_SETTINGS_FILE))) {
    throw new WorkflowError(
      `${LOCAL_SETTINGS_FILE} already exists beside ${OLD_LOCAL_SETTINGS_FILE}; merge them by hand first`,
    );
  }
  const notes: string[] = [];
  const changes: Change[] = [];
  let unread: string[] = [];
  if (existsSync(join(root, OLD_SETTINGS_FILE))) {
    const rebuilt = rebuild(readFileSync(join(root, OLD_SETTINGS_FILE), 'utf8'), known);
    unread = rebuilt.unread;
    changes.push({
      path: SETTINGS_FILE,
      action: 'move',
      from: OLD_SETTINGS_FILE,
      text: rebuilt.text,
    });
  }
  if (existsSync(join(root, OLD_LOCAL_SETTINGS_FILE))) {
    const text = readFileSync(join(root, OLD_LOCAL_SETTINGS_FILE), 'utf8');
    const moved = text
      .split('\n')
      .map((line) => (isComment(line) ? renameInComment(line) : line))
      .join('\n');
    changes.push({
      path: LOCAL_SETTINGS_FILE,
      action: 'move',
      from: OLD_LOCAL_SETTINGS_FILE,
      text: moved,
    });
  }
  if (!changes.length)
    throw new WorkflowError(`no ${OLD_SETTINGS_FILE} or ${OLD_LOCAL_SETTINGS_FILE} to move`);
  for (const change of [withIgnore(root), withAgentsBlock(root)]) if (change) changes.push(change);
  if (unread.length)
    notes.push(`keys this Solo doesn't read, kept as written: ${unread.join(', ')}`);
  return { changes, unread, notes };
}

/** What --refresh would do: rebuild .solo/config.toml on the current template. */
export function planRefresh(root: string, known: Set<string>): Plan {
  const path = join(root, SETTINGS_FILE);
  if (!existsSync(path))
    throw new WorkflowError(`no ${SETTINGS_FILE}; run --migrate or --init first`);
  const text = readFileSync(path, 'utf8');
  const rebuilt = rebuild(text, known);
  const changes: Change[] =
    rebuilt.text === text ? [] : [{ path: SETTINGS_FILE, action: 'edit', text: rebuilt.text }];
  const ignore = withIgnore(root);
  if (ignore) changes.push(ignore);
  const notes = rebuilt.unread.length
    ? [`keys this Solo doesn't read, kept as written: ${rebuilt.unread.join(', ')}`]
    : [];
  if (!changes.length)
    notes.push(`${SETTINGS_FILE} is current (template version ${TEMPLATE_VERSION})`);
  return { changes, unread: rebuilt.unread, notes };
}

/** What --init would do: write .solo/config.toml from the template with the answers set. */
export function planInit(root: string, answers: string[], known: Set<string>): Plan {
  for (const name of [SETTINGS_FILE, OLD_SETTINGS_FILE]) {
    if (existsSync(join(root, name))) {
      throw new WorkflowError(
        `${name} already exists; use ${name === SETTINGS_FILE ? '--refresh' : '--migrate'}`,
      );
    }
  }
  const { text, unread } = initial(answers, known);
  const changes: Change[] = [{ path: SETTINGS_FILE, action: 'write', text }];
  const ignore = withIgnore(root);
  if (ignore) changes.push(ignore);
  const notes = unread.length
    ? [`keys this Solo doesn't read, kept as written: ${unread.join(', ')}`]
    : [];
  return { changes, unread, notes };
}

/** Applies a plan: a move goes through git mv when Git tracks the old file, so history follows. */
export function apply(root: string, plan: Plan) {
  for (const change of plan.changes) {
    const target = join(root, change.path);
    mkdirSync(dirname(target), { recursive: true });
    if (change.action === 'move' && change.from) {
      const tracked = gitRun(root, ['ls-files', '--error-unmatch', '--', change.from]).code === 0;
      if (tracked) {
        const moved = gitRun(root, ['mv', '--', change.from, change.path]);
        if (moved.code) throw new WorkflowError(`git mv ${change.from}: ${moved.stderr.trim()}`);
      } else rmSync(join(root, change.from));
    }
    writeFileSync(target, change.text);
  }
}
