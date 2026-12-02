// Writes .solo/config.toml from the plugin's commented template: a first write (--init), a move from
// the old solo-workflow.toml (--migrate) and a rebuild on a newer template (--refresh). Each keeps
// every value and every comment written beside a key, proves it before writing, and only reports
// what it would change unless asked to write.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'smol-toml';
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
const AGENTS_START = '<!-- solo-workflow:start -->';
const AGENTS_END = '<!-- solo-workflow:end -->';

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

/** A template-shaped comment line, which a rebuild writes afresh rather than keeping. */
function templateShaped(line: string, current: Set<string>, keys: Set<string>): boolean {
  const text = line.trim();
  if (current.has(text) || VERSION_LINE.test(text) || /^# --- .+ ---$/.test(text)) return true;
  const key = /^#\s*([a-z_]+)\s*=/.exec(text)?.[1];
  if (key && keys.has(key)) return true;
  return new RegExp(`^#\\s*\\[(?:${TABLES.join('|')})\\]$`).test(text);
}

/**
 * Splits a settings file into the comments above each key or table, its own lines (kept as
 * written, inline comments included), the file's leading notes and its trailing ones. A file built
 * on a template loses the template's own commented lines, which the rebuild writes again.
 */
function split(text: string, keys: Set<string>): Parts {
  const lines = text.replace(/\n+$/, '').split('\n');
  const fromTemplate = versionOf(text) !== undefined;
  const current = new Set(
    template()
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('#')),
  );
  const parts: Parts = { header: [], keys: new Map(), tables: new Map(), tail: [] };
  let groups: string[][] = [[]];
  let table: Entry | undefined;
  let inCommentedTable = false;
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
      inCommentedTable = false;
      if (table) table.lines.push(line);
      else if ((groups.at(-1) as string[]).length) groups.push([]);
      continue;
    }
    if (isComment(line)) {
      if (fromTemplate) {
        if (/^#\s*\[[a-z_]+\]\s*$/.test(line.trim())) inCommentedTable = true;
        if (templateShaped(line, current, keys)) continue;
        if (inCommentedTable && /^#\s*[a-z_]+\s*=/.test(line.trim())) continue;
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

type Rebuilt = { text: string; dropped: string[] };

/**
 * The template with each key and table the source sets written in place of its commented line,
 * the comments above it kept, and keys the template no longer has dropped and reported.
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
  const parts = split(source, known);
  const rename = (lines: string[]) =>
    lines.map((line) => (isComment(line) ? renameInComment(line) : line));
  const out: string[] = [];
  const lines = template().replace(/\n+$/, '').split('\n');
  const used = new Set<string>();
  let introDone = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    if (!introDone && isBlank(line)) {
      introDone = true;
      if (parts.header.length)
        out.push('', ...rename(parts.header).filter((l, n, all) => n < all.length - 1 || l));
      out.push(line);
      continue;
    }
    const key = /^#\s*([a-z_]+)\s*=/.exec(line)?.[1];
    const tableName = /^#\s*\[([a-z_]+)\]$/.exec(line)?.[1];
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
    if (key && known.has(key) && parts.keys.has(key)) {
      const entry = parts.keys.get(key) as Entry;
      out.push(...rename(entry.above), ...entry.lines);
      used.add(key);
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
  const dropped = [...parts.keys.keys(), ...parts.tables.keys()].filter((key) => !used.has(key));
  if (parts.tail.length) out.push('', ...rename(parts.tail));
  const text = `${out.join('\n').replace(/\n{3,}/g, '\n\n')}\n`;
  // Prove nothing was lost before anyone writes it.
  const expected = Object.fromEntries(
    Object.entries(data).filter(([key]) => !dropped.includes(key)),
  );
  let got: unknown;
  try {
    got = parse(text);
  } catch (error) {
    throw new WorkflowError(`the rebuilt settings don't parse: ${(error as Error).message}`);
  }
  if (!isDeepStrictEqual(JSON.parse(JSON.stringify(got)), JSON.parse(JSON.stringify(expected)))) {
    throw new WorkflowError('the rebuilt settings would change a value; nothing was written');
  }
  const droppedComments = new Set(
    dropped.flatMap((key) => {
      const entry = parts.keys.get(key) ?? parts.tables.get(key);
      return entry ? comments(rename([...entry.above, ...entry.lines])) : [];
    }),
  );
  const have = new Set(comments(text.split('\n')));
  const sourceComments = comments(
    rename([
      ...parts.header,
      ...[...parts.keys.values(), ...parts.tables.values()].flatMap((e) => [
        ...e.above,
        ...e.lines,
      ]),
      ...parts.tail,
    ]),
  );
  const lost = sourceComments.filter((c) => !have.has(c) && !droppedComments.has(c));
  if (lost.length) {
    throw new WorkflowError(
      `the rebuilt settings would lose a comment: ${lost[0]}; nothing was written`,
    );
  }
  return { text, dropped };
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

export type Plan = { changes: Change[]; dropped: string[]; notes: string[] };

/** What --migrate would do: move the old files into .solo/ and rebuild the shared one on the template. */
export function planMigrate(root: string, known: Set<string>): Plan {
  if (existsSync(join(root, SETTINGS_FILE))) {
    throw new WorkflowError(
      `${SETTINGS_FILE} already exists; use --refresh, and remove the old files by hand`,
    );
  }
  const notes: string[] = [];
  const changes: Change[] = [];
  let dropped: string[] = [];
  if (existsSync(join(root, OLD_SETTINGS_FILE))) {
    const rebuilt = rebuild(readFileSync(join(root, OLD_SETTINGS_FILE), 'utf8'), known);
    dropped = rebuilt.dropped;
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
  if (dropped.length) notes.push(`dropped keys this Solo no longer reads: ${dropped.join(', ')}`);
  return { changes, dropped, notes };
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
  const notes = rebuilt.dropped.length
    ? [`dropped keys this Solo no longer reads: ${rebuilt.dropped.join(', ')}`]
    : [];
  if (!changes.length)
    notes.push(`${SETTINGS_FILE} is current (template version ${TEMPLATE_VERSION})`);
  return { changes, dropped: rebuilt.dropped, notes };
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
  const { text } = initial(answers, known);
  const changes: Change[] = [{ path: SETTINGS_FILE, action: 'write', text }];
  const ignore = withIgnore(root);
  if (ignore) changes.push(ignore);
  return { changes, dropped: [], notes: [] };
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
