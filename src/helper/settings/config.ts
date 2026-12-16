// Personal defaults, repository settings, then the local override. Tables merge one level.
// Repository settings live in .solo/. The old solo-workflow.toml files are found and reported, never read.
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parse } from 'smol-toml';
import { git, primaryCheckout } from '../git/git.ts';
import { PIN_KEYS, TIERS } from '../project/models.ts';
import { REVIEW_POLICIES } from '../review/review.ts';

export const LAYERS = ['.solo/config.toml', '.solo/config.local.toml'] as const;
export const MAIN_LOCAL = 'main worktree .solo/config.local.toml';
/** The settings files before .solo/ (0.49.0). Solo 0.50.0 stopped reading them. */
const OLD_LAYERS = ['solo-workflow.toml', 'solo-workflow.local.toml'] as const;
/** The file that holds the team's settings: packs declared there are the repo's own. */
export const REPO_LAYERS = new Set(['.solo/config.toml']);
export const MERGE_POLICIES = ['ask', 'when-green', 'never'] as const;
export const MERGE_METHODS = ['squash', 'merge', 'rebase'] as const;
/**
 * What merging into the base branch publishes, when the repo knows merges may publish. There is no
 * "none": a PR can add publishing, so that answer is checked and given merge by merge.
 */
const PUBLICATION_SETTINGS = ['unknown', 'automatic'] as const;
const WORKTREE_POLICIES = ['always', 'when-overlapping', 'never'] as const;
const REVIEW_EFFORTS = ['low', 'medium', 'high'] as const;
const DETAIL_LEVELS = ['short', 'full'] as const;
const COMMIT_STYLES = ['match', 'conventional'] as const;
const INTEGRATIONS = ['issue_tracker', 'task_board', 'ci'];
export const PERSONAL_KEYS = new Set([
  'worktrees',
  'review',
  'review_tier',
  'deep_review_tier',
  'review_model',
  'codex_review_model',
  'agy_review_model',
  'review_effort',
  'deep_review_rounds',
  'voice_guide',
  'plans_dir',
  'specs_dir',
  'detail',
  'commit_style',
  'packs',
]);

type Kind = 'string' | 'table' | 'list' | 'number' | 'packs';
export const KEYS: Record<string, Kind> = {
  base_branch: 'string',
  checks: 'table',
  merge: 'string',
  merge_method: 'string',
  publication_effect: 'string',
  required_checks: 'list',
  worktrees: 'string',
  protected_paths: 'list',
  review: 'string',
  review_tier: 'string',
  deep_review_tier: 'string',
  review_model: 'string',
  codex_review_model: 'string',
  agy_review_model: 'string',
  review_effort: 'string',
  deep_review_rounds: 'number',
  voice_guide: 'string',
  plans_dir: 'string',
  specs_dir: 'string',
  detail: 'string',
  commit_style: 'string',
  integrations: 'table',
  packs: 'packs',
};
/** Fields a [[packs]] entry may hold. */
const PACK_FIELDS = ['source', 'ref', 'path', 'pack'];
/**
 * The settings template version and the Solo release each key arrived in. A key added to the
 * template raises TEMPLATE_VERSION, and `solo config` lists it under new_settings for any file built
 * on an older version until someone answers it. Keys that predate the template are recorded at
 * 0.49.0, the release that introduced it.
 */
export const KEY_ARRIVALS: Record<string, { template: number; release: string }> = {
  base_branch: { template: 1, release: '0.49.0' },
  checks: { template: 1, release: '0.49.0' },
  merge: { template: 1, release: '0.49.0' },
  merge_method: { template: 1, release: '0.49.0' },
  required_checks: { template: 1, release: '0.49.0' },
  worktrees: { template: 1, release: '0.49.0' },
  protected_paths: { template: 1, release: '0.49.0' },
  review: { template: 1, release: '0.49.0' },
  review_model: { template: 1, release: '0.49.0' },
  codex_review_model: { template: 1, release: '0.49.0' },
  review_effort: { template: 1, release: '0.49.0' },
  deep_review_rounds: { template: 1, release: '0.49.0' },
  voice_guide: { template: 1, release: '0.49.0' },
  integrations: { template: 1, release: '0.49.0' },
  packs: { template: 1, release: '0.49.0' },
  plans_dir: { template: 1, release: '0.50.0' },
  detail: { template: 1, release: '0.52.0' },
  commit_style: { template: 1, release: '0.52.0' },
  review_tier: { template: 2, release: '0.61.0' },
  deep_review_tier: { template: 2, release: '0.61.0' },
  agy_review_model: { template: 2, release: '0.61.0' },
  publication_effect: { template: 3, release: '0.66.0' },
  specs_dir: { template: 4, release: '0.67.0' },
};
/** The current settings template version: the newest key's. */
export const TEMPLATE_VERSION = Math.max(...Object.values(KEY_ARRIVALS).map((a) => a.template));
const VERSION_LINE = /^#\s*solo-template-version:\s*(\d+)\s*$/;

/** The template version a settings file names in its version line, or undefined when it names none. */
export function templateVersionOf(text: string): number | undefined {
  for (const line of text.split('\n')) {
    const match = VERSION_LINE.exec(line);
    if (match) return Number(match[1]);
  }
  return undefined;
}

// What the skills do for a key nobody set. base_branch has no default: read it from the repo.
// The pins (review_model, codex_review_model, agy_review_model) have none: the tiers pick the model.
export const DEFAULTS = {
  merge: 'ask',
  merge_method: 'squash',
  publication_effect: 'unknown',
  worktrees: 'when-overlapping',
  review: 'auto',
  review_tier: 'standard',
  deep_review_tier: 'deep',
  review_effort: 'medium',
  deep_review_rounds: 3,
  detail: 'short',
  commit_style: 'match',
};
const CHOICES: Record<string, readonly string[]> = {
  merge: MERGE_POLICIES,
  merge_method: MERGE_METHODS,
  publication_effect: PUBLICATION_SETTINGS,
  worktrees: WORKTREE_POLICIES,
  review: REVIEW_POLICIES,
  review_tier: TIERS,
  deep_review_tier: TIERS,
  review_effort: REVIEW_EFFORTS,
  detail: DETAIL_LEVELS,
  commit_style: COMMIT_STYLES,
};

type Settings = {
  base_branch?: string;
  checks?: Record<string, string>;
  merge?: string;
  merge_method?: string;
  publication_effect?: string;
  required_checks?: string[];
  worktrees?: string;
  protected_paths?: string[];
  review?: string;
  review_tier?: string;
  deep_review_tier?: string;
  review_model?: string;
  codex_review_model?: string;
  agy_review_model?: string;
  review_effort?: string;
  deep_review_rounds?: number;
  voice_guide?: string;
  plans_dir?: string;
  specs_dir?: string;
  detail?: string;
  commit_style?: string;
  integrations?: Record<string, string>;
  packs?: DeclaredPack[];
};

type PackEntry = { source: string; ref?: string; path?: string; pack?: string | string[] };
/** A [[packs]] entry with the file and position that declared it, so errors can name it. */
export type DeclaredPack = PackEntry & { declared_in: string };

/** A git source: a URL, scp-style address or a path ending in .git. Anything else is a folder. */
export function isGitSource(source: string): boolean {
  return (
    /^(https?|ssh|git|file):\/\//.test(source) ||
    /^[\w.-]+@[\w.-]+:/.test(source) ||
    /\.git\/?$/.test(source)
  );
}

/** Why a [[packs]] entry can't be used, or undefined when it can. */
function packProblem(entry: unknown): string | undefined {
  if (kindOf(entry) !== 'table') return 'must be a table';
  const e = entry as Record<string, unknown>;
  const extra = Object.keys(e).filter((k) => !PACK_FIELDS.includes(k));
  if (extra.length) return `unknown field ${extra.map((k) => `'${k}'`).join(', ')}`;
  if (typeof e.source !== 'string' || !e.source.trim()) return "needs a 'source'";
  for (const k of ['ref', 'path'])
    if (k in e && (typeof e[k] !== 'string' || !(e[k] as string).trim()))
      return `'${k}' must be a nonempty string`;
  if (
    'pack' in e &&
    !(
      typeof e.pack === 'string' ||
      (Array.isArray(e.pack) && e.pack.length && e.pack.every((p) => typeof p === 'string'))
    )
  )
    return "'pack' must be an id or a list of ids";
  const git = isGitSource(e.source);
  if (git && !e.ref) return "a git source needs a 'ref' (a tag or a full commit sha)";
  if (!git && 'ref' in e) return "'ref' is only for a git source; a folder is read as it is";
  if (!git && 'path' in e) return "'path' is only for a git source; name the folder in 'source'";
  if (!git && (e.source.startsWith('/') || e.source.split('/').includes('..')))
    return "a folder 'source' is a path inside the repo or under ~/";
  if (
    'path' in e &&
    ((e.path as string).startsWith('/') || (e.path as string).split('/').includes('..'))
  )
    return "'path' is a folder inside the source repo";
  return undefined;
}

function kindOf(value: unknown): Kind | 'other' {
  if (typeof value === 'string') return 'string';
  if (typeof value === 'number') return 'number';
  if (Array.isArray(value)) return 'list';
  if (
    value &&
    typeof value === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value))
  ) {
    return 'table';
  }
  return 'other';
}

/** [key, message] for every key that is unknown or holds a value the skills can't use. */
export function settingProblems(
  data: Record<string, unknown>,
  name: string,
  personal: boolean,
  root: string,
): [string, string][] {
  const found: [string, string][] = [];
  for (const [key, value] of Object.entries(data)) {
    const kind = Object.hasOwn(KEYS, key) ? KEYS[key] : undefined;
    if (!kind) found.push([key, `${name}: unknown key '${key}'`]);
    else if (kind === 'packs') {
      // Each bad entry is named; the good ones still load.
      if (!Array.isArray(value)) found.push([key, `${name}: 'packs' must be [[packs]] tables`]);
      else
        value.forEach((entry, i) => {
          const home =
            REPO_LAYERS.has(name) &&
            typeof (entry as { source?: unknown })?.source === 'string' &&
            (entry as { source: string }).source.startsWith('~/');
          const why = home
            ? "a ~/ source belongs in a local or personal file, not the team's settings"
            : packProblem(entry);
          if (why) found.push([`${key}#${i}`, `${name}: packs[${i}] ${why}`]);
        });
    } else if (personal && !PERSONAL_KEYS.has(key)) {
      found.push([key, `${name}: '${key}' belongs in repository settings`]);
    } else if (kindOf(value) !== kind) found.push([key, `${name}: '${key}' must be a ${kind}`]);
    else if (CHOICES[key] && !CHOICES[key].includes(value as string)) {
      found.push([key, `${name}: '${key}' must be one of ${CHOICES[key].join(', ')}`]);
    } else if (
      key === 'checks' &&
      !Object.values(value as object).every((v) => typeof v === 'string')
    ) {
      found.push([key, `${name}: every [checks] entry must be a command string`]);
    } else if (
      key === 'integrations' &&
      !Object.entries(value as object).every(
        ([setting, service]) =>
          INTEGRATIONS.includes(setting) && typeof service === 'string' && service.trim(),
      )
    ) {
      found.push([
        key,
        `${name}: [integrations] accepts nonempty strings for ${INTEGRATIONS.join(', ')}`,
      ]);
    } else if (
      (key === 'plans_dir' || key === 'specs_dir') &&
      REPO_LAYERS.has(name) &&
      outsideRepo(root, value as string)
    ) {
      found.push([
        key,
        `${name}: a '${key}' outside the repo belongs in a local or personal file, not the team's settings`,
      ]);
    } else if (kind === 'number' && !(Number.isInteger(value) && (value as number) >= 1)) {
      found.push([key, `${name}: '${key}' must be a whole number of at least 1`]);
    } else if (kind === 'list' && !(value as unknown[]).every((v) => typeof v === 'string')) {
      found.push([key, `${name}: '${key}' must list strings`]);
    }
  }
  return found;
}

/** True when a `plans_dir` or `specs_dir` would land outside the checkout: `~`, an absolute, drive or UNC path, or `..` past the root. */
function outsideRepo(root: string, value: string): boolean {
  const path = value.replace(/\\/g, '/');
  if (path.startsWith('~') || isAbsolute(path) || /^[A-Za-z]:/.test(path)) return true;
  const rel = relative(root, resolve(root, path));
  return rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel);
}

function gitRoot(repo: string): string | undefined {
  try {
    return realpathSync(git(repo, ['rev-parse', '--show-toplevel']));
  } catch {
    return undefined;
  }
}

export function repoRoot(repo: string): string {
  return gitRoot(repo) ?? resolve(repo);
}

function present(path: string): boolean {
  return existsSync(path) || Boolean(lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink());
}

/**
 * True when the repo runs an Agentskills older than 2.28.0, the first to read `.solo/`: the
 * installed copy's version, else the lockfile's, else an exact pin (`2.27.0`, `#v2.27.0`). A
 * range such as `^2.27.0` or `>=2.20.0` says nothing on its own.
 */
function pinsOldAgentskills(root: string): boolean {
  const old = (version: string | undefined) => {
    const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version ?? '');
    if (!match) return undefined;
    const [major, minor] = [Number(match[1]), Number(match[2])];
    return major < 2 || (major === 2 && minor < 28);
  };
  const read = (file: string) => {
    try {
      return JSON.parse(readFileSync(join(root, file), 'utf8'));
    } catch {
      return undefined;
    }
  };
  const installed = old(read('node_modules/sidecut-agentskills/package.json')?.version);
  if (installed !== undefined) return installed;
  const locked = old(
    read('package-lock.json')?.packages?.['node_modules/sidecut-agentskills']?.version,
  );
  if (locked !== undefined) return locked;
  const pkg = read('package.json');
  const spec = String(
    pkg?.devDependencies?.['sidecut-agentskills'] ??
      pkg?.dependencies?.['sidecut-agentskills'] ??
      '',
  );
  return old(/#(v\d+\.\d+\.\d+)$/.exec(spec)?.[1] ?? spec) ?? false;
}

type NewSetting = {
  key: string;
  /** The file to save the answer in: .solo/config.toml, or the personal preferences file. */
  file: string;
  since: string;
  default: unknown;
  choices?: readonly string[];
};

/**
 * Keys newer than a file's template version that it doesn't set: the team's .solo/config.toml
 * and the personal preferences file (personal keys only). Each is asked once; answering raises
 * the file's version line.
 */
function newSettings(
  read: Map<string, { version: number; keys: Set<string> }>,
  preferences: string,
): NewSetting[] {
  const entry = (key: string, file: string): NewSetting => ({
    key,
    file,
    since: KEY_ARRIVALS[key]?.release as string,
    default: (DEFAULTS as Record<string, unknown>)[key] ?? '',
    ...(CHOICES[key] ? { choices: CHOICES[key] } : {}),
  });
  const out: NewSetting[] = [];
  const team = read.get(LAYERS[0]);
  if (team) {
    for (const [key, { template }] of Object.entries(KEY_ARRIVALS))
      if (template > team.version && !team.keys.has(key)) out.push(entry(key, LAYERS[0]));
  }
  const personal = read.get(preferences);
  if (personal) {
    for (const [key, { template }] of Object.entries(KEY_ARRIVALS))
      if (PERSONAL_KEYS.has(key) && template > personal.version && !personal.keys.has(key))
        out.push(entry(key, PERSONAL_FILE));
  }
  return out;
}

/** How settings name the personal preferences file. */
export const PERSONAL_FILE = '~/.config/solo/preferences.toml';

export type Loaded = {
  root: string;
  files: string[];
  user_preferences?: string;
  setup_needed: boolean;
  config: Settings;
  defaults: Partial<typeof DEFAULTS>;
  problems: string[];
  /** True when the old settings files are here and .solo/config.toml isn't: a move is due. */
  move_needed?: boolean;
  /** The file each set key's value came from. */
  sources?: Record<string, string>;
  /** Keys added to Solo since a settings file's template version that nobody has answered yet. */
  new_settings?: NewSetting[];
  /** Old settings files (solo-workflow.toml, solo-workflow.local.toml), which Solo no longer reads. */
  stale_files?: string[];
  hint?: string;
};

type LayerValue = { key: string; file: string; value: unknown };
const ACCEPTED = new WeakMap<Loaded, LayerValue[]>();

/**
 * The values each settings file set that `load` accepted, lowest layer first: what `solo config
 * --explain` lists as hidden by a higher layer. Packs aren't here; each entry names its own file.
 */
export function acceptedValues(loaded: Loaded): LayerValue[] {
  return ACCEPTED.get(loaded) ?? [];
}

/**
 * Settings from the files, the defaults used for keys they leave unset, and any problems.
 * `config` holds only what the files set; invalid keys are dropped and fall back to defaults.
 */
export function load(repo: string): Loaded {
  const gitRepo = gitRoot(repo);
  const root = gitRepo ?? resolve(repo);
  const preferences = join(homedir(), '.config', 'solo', 'preferences.toml');
  const merged: Record<string, unknown> = Object.create(null);
  const files: string[] = [];
  const found: string[] = [];
  let userPreferences: string | undefined;
  // The old files are never read, but a repo that still has them is told so, never left on defaults.
  const fresh = present(join(root, LAYERS[0]));
  const stale = OLD_LAYERS.filter((name) => present(join(root, name)));
  const moveNeeded = !fresh && stale.length > 0;
  if (moveNeeded) {
    found.push(
      `${stale.join(' and ')}: no longer read; settings now live in .solo/config.toml (move them with \`solo config --migrate\`)`,
    );
  }
  /** Each file read: its template version (1 with no version line) and the keys it sets. */
  const read = new Map<string, { version: number; keys: Set<string> }>();
  /** The file each merged key's value came from. */
  const sources: Record<string, string> = Object.create(null);
  /** Each value a file set that Solo accepted, in layer order. */
  const accepted: LayerValue[] = [];
  const primary = gitRepo && primaryCheckout(root);
  const inherited = MAIN_LOCAL;
  const choices = new Set([
    'review_tier',
    'deep_review_tier',
    'review_effort',
    ...Object.values(PIN_KEYS),
  ]);
  for (const name of [preferences, LAYERS[0], inherited, LAYERS[1]]) {
    const personal = name === preferences;
    const shared = name === inherited;
    if (shared && !primary) continue;
    const path = shared ? join(primary || root, LAYERS[1]) : personal ? name : join(root, name);
    if (!present(path)) continue;
    let data: Record<string, unknown>;
    try {
      const text = readFileSync(path, 'utf8');
      data = parse(text) as Record<string, unknown>;
      if (shared) {
        data = Object.fromEntries(Object.entries(data).filter(([key]) => choices.has(key)));
        if (!Object.keys(data).length) continue;
      }
      read.set(name, { version: templateVersionOf(text) ?? 1, keys: new Set(Object.keys(data)) });
    } catch (error) {
      found.push(`${name}: can't be read (${(error as Error).message})`);
      continue;
    }
    if (personal) userPreferences = name;
    else if (!shared) files.push(name);
    const issues = settingProblems(data, name, personal, root);
    found.push(...issues.map(([, message]) => message));
    const bad = new Set(issues.map(([key]) => key));
    for (const [key, value] of Object.entries(data)) {
      if (bad.has(key)) continue;
      // An empty plans_dir or specs_dir is the template's way of saying "the default": it never hides a lower layer's.
      // So does an empty pin: it says "no pin, the tier picks".
      if (
        (key === 'plans_dir' || key === 'specs_dir' || Object.values(PIN_KEYS).includes(key)) &&
        !(value as string).trim()
      )
        continue;
      const prior = merged[key];
      if (key === 'packs') {
        // Every layer adds packs; none removes another's. Each entry keeps where it was declared.
        const added = (value as PackEntry[])
          .map((entry, i) => ({ entry, i }))
          .filter(({ i }) => !bad.has(`packs#${i}`))
          .map(({ entry, i }) => ({ ...entry, declared_in: `${name} packs[${i}]` }));
        merged[key] = [...((prior as DeclaredPack[]) ?? []), ...added];
        continue;
      }
      sources[key] = personal ? PERSONAL_FILE : name;
      accepted.push({ key, file: personal ? PERSONAL_FILE : name, value });
      merged[key] =
        kindOf(value) === 'table' && kindOf(prior) === 'table'
          ? { ...(prior as object), ...(value as object) }
          : value;
    }
  }
  const defaults = Object.fromEntries(Object.entries(DEFAULTS).filter(([key]) => !(key in merged)));
  const setupNeeded = Boolean(gitRepo && !files.length && !userPreferences && !found.length);
  const result: Loaded = {
    root,
    files,
    setup_needed: setupNeeded,
    config: merged as Settings,
    defaults,
    problems: found,
  };
  if (Object.keys(sources).length) result.sources = { ...sources };
  ACCEPTED.set(result, accepted);
  const added = newSettings(read, preferences);
  if (added.length) result.new_settings = added;
  if (userPreferences) result.user_preferences = userPreferences;
  if (moveNeeded) result.move_needed = true;
  if (stale.length) result.stale_files = stale;
  if (setupNeeded) {
    result.hint = 'No Solo settings found. Offer setup through solo-setup before acting.';
  } else if (moveNeeded) {
    const files = stale.join(' and ');
    result.hint = pinsOldAgentskills(root)
      ? `Found ${files}, which Solo no longer reads: settings now live in .solo/config.toml, so none of its values apply. This repo pins sidecut-agentskills below 2.28.0, whose house-style check needs solo-workflow.toml (SOLO_REQUIRED). Say so plainly: move that pin to 2.28.0 or later, then the settings with \`solo config --migrate\` through solo-setup.`
      : `Found ${files}, which Solo no longer reads: settings now live in .solo/config.toml, so none of its values apply. Say so plainly and offer solo-setup, which moves them with \`solo config --migrate\`.`;
  } else if (stale.length) {
    result.hint = `${stale.join(' and ')} sit beside .solo/ and are no longer read; remove them once their values are in .solo/.`;
  }
  return result;
}
