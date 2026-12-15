// How much review a change gets, from the files it touches and how many lines it changes, so the
// choice is the same every time. Review may raise the level after reading the diff, never lower it.
import { parse } from 'smol-toml';

export const REVIEW_POLICIES = ['auto', 'deep', 'light'] as const;
export type ReviewPolicy = (typeof REVIEW_POLICIES)[number];
export type ReviewLevel = 'light' | 'standard' | 'deep';

/** Hook scripts and their settings: in a plugin folder at any depth, or the host's own folders. */
const HOOKS = [
  /(^|\/)(plugins|marketplaces?)\/(.+\/)?hooks\//,
  /(^|\/)(\.husky|\.githooks|\.claude\/hooks|\.codex\/hooks)\//,
  /^hooks\//,
  /(^|\/)hooks\/hooks\.json$/,
];
const SIGN_IN = 'sign-in, accounts or secrets';

/** Areas where a missed defect costs money, data, access or a bad release. */
const DEEP: [string, RegExp[]][] = [
  [
    SIGN_IN,
    [
      /(^|[/_.-])(auth|authn|authz|authenticat\w*|authori[sz]\w*|oauth|oidc|saml|sso|log-?in|log-?out|sign-?in|sign-?up|session|password|passkey|mfa|otp|secret|credential|permission|rbac|acl|crypto|encrypt\w*|decrypt\w*)s?([/_.-]|$)/i,
      // Token code, not design tokens: only source files.
      /(^|[/_.-])(jwt|api-?keys?|tokens?)([/_.-][^/]*)?\.(ts|tsx|js|jsx|mjs|cjs|py|go|rb|rs|java|kt|swift|php)$/i,
      /(^|\/)\.env(\.[^/]+)?$/,
    ],
  ],
  [
    // A scanner's exclude or allow list decides which leaks go unreported, however small the edit.
    'what a secret scan skips',
    [
      // Settings and lists only: a scanner's name on code or docs, such as gitleaks-parser.ts, isn't one.
      /(^|\/)\.?(trufflehog|gitleaks|ggshield|gitguardian)[^/]*\.(txt|ya?ml|toml|json|ini|cfg|conf)$/i,
      /(^|\/)\.(gitleaksignore|trufflehogignore|talismanrc|secrets\.baseline)$/,
    ],
  ],
  [
    'payments or billing',
    [
      /(^|[/_.-])(pay|payment|billing|invoice|checkout|stripe|subscription|price|pricing|refund|wallet)s?([/_.-]|$)/i,
    ],
  ],
  [
    'stored data',
    [
      /(^|\/)(migrations?|schema|prisma|drizzle|supabase|db|database)\//i,
      /\.sql$/i,
      /(^|\/)schema\.(prisma|ts|sql|graphql)$/i,
    ],
  ],
  [
    'delivery and its guards',
    [
      /(^|\/)\.github\/workflows\//,
      ...HOOKS,
      /^(\.claude\/settings(\.local)?\.json|\.codex\/(config\.toml|hooks\.json))$/,
      /(^|\/)(release|deploy|publish)[^/]*\.[^/]+$/i,
      /^(\.solo\/config|solo-workflow)\.toml$/,
      // Local settings override the committed ones wherever they're tracked.
      /^\.solo\/config\.local\.toml$/,
      /(^|\/)CODEOWNERS$/,
      // Solo's own guard code and the bundles built from it.
      /^src\/helper\/(review|delivery)\//,
      /^src\/helper\/(solo\.ts|settings\/|git\/)/,
      // The task record keeps merge permission (liveGate), models.ts picks the reviewer model, and
      // the MCP server holds the tools that change Git.
      /^src\/helper\/(task\/state|project\/models)\.ts$/,
      /^src\/server\/index\.ts$/,
      /^plugins\/sidecut-solo\/scripts\/(workflows\/review-change\.js|solo)$/,
      /^plugins\/sidecut-solo\/scripts\/(solo|server)\.mjs$/,
      /(^|\/)(lefthook\.ya?ml|vercel\.json|wrangler\.(toml|jsonc?)|netlify\.toml|fly\.toml|Dockerfile)$/i,
    ],
  ],
];

/** Files whose changes rarely hide a behavior defect: prose, lockfiles, images. A package.json
 * counts only beside a lockfile, the shape of a dependency bump. */
const LIGHT = [
  /\.(md|mdx|rst|txt)$/i,
  /(^|\/)(LICENSE|NOTICE)$/,
  /(^|\/)(bun\.lockb?|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|poetry\.lock|uv\.lock|Gemfile\.lock|go\.sum)$/,
  /\.(png|jpe?g|gif|svg|webp|avif|ico)$/i,
];
const LOCKFILE = LIGHT[2] as RegExp;
/** Markdown a plugin or host loads as an agent's prompt (skills, agent and command files, the
 * references skills read), and the product's written contract: behavior, not prose. */
const AGENT_PROMPTS = [
  /(^|\/)(skills|agents|references|prompts|commands|\.claude|\.codex|\.cursor)\/.*\.md$/,
  /(^|\/)(SECURITY|specification)\.md$/i,
  /(^|\/)agents\/[^/]+\.toml$/,
];
/** A repo's instruction files and a pack's rules: they steer every agent working in the repo, so
 * they are standard at any size, like an agent's prompt. */
const INSTRUCTIONS = [/(^|\/)(AGENTS|CLAUDE|GEMINI)\.md$/, /(^|\/)packs\/(.+\/)?rules\/.+\.md$/];

/** Solo's settings files: deep for what their delivery and guard keys decide. */
export const SETTINGS_FILE = /^(\.solo\/config|solo-workflow)\.toml$/;
/** Settings keys that change no merge, check or review guard: writing, plans, integrations and the
 * packs Solo reads (a pack is checked against the diff, never a gate). */
const NON_GUARD_KEYS = new Set(['voice_guide', 'plans_dir', 'specs_dir', 'detail', 'commit_style']);
const NON_GUARD_TABLES = new Set(['packs', 'integrations']);

/** A settings file's text before and after the change; null where the file doesn't exist. */
export type SettingsPair = [before: string | null, after: string | null];

/** Parsed settings without the keys that guard nothing, keys sorted, as comparable text. */
function guardText(text: string | null) {
  const parsed = text === null ? {} : (parse(text) as Record<string, unknown>);
  for (const key of [...NON_GUARD_KEYS, ...NON_GUARD_TABLES]) delete parsed[key];
  const sorted = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(sorted)
      : value && typeof value === 'object' && !(value instanceof Date)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, sorted((value as Record<string, unknown>)[key])]),
          )
        : value instanceof Date
          ? value.toISOString()
          : value;
  return JSON.stringify(sorted(parsed));
}

/**
 * Whether the settings file's parsed values, before and after, differ only in keys that guard
 * nothing. Read with the parser Solo reads its settings with, so a multi-line string or a moved
 * table header can't hide a guard key. Without both texts, or when either side doesn't parse, the
 * file counts as a guard change.
 */
function settingsGuardsUnchanged(path: string, settings: Record<string, SettingsPair>) {
  const pair = settings[path];
  if (!pair) return false;
  try {
    return guardText(pair[0]) === guardText(pair[1]);
  } catch {
    return false;
  }
}

/** An option that sets what a scan step leaves out, such as TruffleHog's `exclude-paths`, as a
 * POSIX extended regex for `git diff -G`. */
export const SCAN_SKIP_OPTION = 'exclude[-_](paths|globs|detectors)';
const SCAN_SKIP_LINE = new RegExp(`^[+-](?![+-]).*${SCAN_SKIP_OPTION}`, 'im');
/** A secret scanner named near that line, so other tools' exclude options don't count. */
const SCANNER =
  /trufflehog|gitleaks|ggshield|detect-secrets|talisman|scan-secrets|secret[-_ ]?scan/i;

/** Whether a unified diff changes what a secret scan step skips, judged per file section. */
export function changesScanSkips(diff: string) {
  return diff
    .split(/^diff --git /m)
    .some((section) => SCAN_SKIP_LINE.test(section) && SCANNER.test(section));
}

const LARGE_FILES = 40;
const LARGE_LINES = 1500;
const SMALL_LINES = 10;
const SMALL_FILES = 2;

/** The sections of `diff` for `path`, as a diff of their own. */
function sectionsOf(path: string, diff: string) {
  return diff
    .split(/^diff --git /m)
    .filter((part) => part.startsWith(`a/${path} b/${path}\n`))
    .map((part) => `diff --git ${part}`)
    .join('\n');
}

/** The deep areas `files` touch, judged by path, for scan steps by `diff`, and for Solo's settings
 * by their text before and after. */
function deepReasons(files: string[], diff: string, settings: Record<string, SettingsPair>) {
  const reasons: string[] = [];
  for (const [why, res] of DEEP) {
    // A hook named session-context.mjs is about the agent's session, not a sign-in; hooks are
    // rated deep as delivery guards. A settings file whose diff moves only non-guard keys, such
    // as a pack's ref, guards no delivery.
    const considered =
      why === SIGN_IN
        ? files.filter((p) => !HOOKS.some((re) => re.test(p)))
        : files.filter((p) => !(SETTINGS_FILE.test(p) && settingsGuardsUnchanged(p, settings)));
    if (considered.some((p) => res.some((re) => re.test(p)))) reasons.push(why);
  }
  if (!reasons.includes('what a secret scan skips') && changesScanSkips(diff))
    reasons.push('what a secret scan skips');
  return reasons;
}

/** Prose, a lockfile, an image, or a package.json beside a lockfile; never an agent's prompt. */
const isProse = (path: string, files: string[]) =>
  (LIGHT.some((re) => re.test(path)) ||
    (/(^|\/)package\.json$/.test(path) && files.some((f) => LOCKFILE.test(f)))) &&
  ![...AGENT_PROMPTS, ...INSTRUCTIONS].some((re) => re.test(path));

const RANK: Record<ReviewLevel, number> = { light: 1, standard: 2, deep: 3 };
export type ReviewArea = { level: ReviewLevel; files: { path: string; reason: string }[] };

/**
 * Each changed file under the level it alone calls for, with the reason, so a review can brief
 * its deep tier on just the files that need it. The change's own level is the highest area's:
 * a review setting, a small change or a large one moves files between areas, never below it.
 */
function reviewAreas(
  files: string[],
  diff: string,
  settings: Record<string, SettingsPair>,
  level: ReviewLevel,
  policy: ReviewPolicy,
): ReviewArea[] {
  const own = files.map((path) => {
    const deep = deepReasons([path], sectionsOf(path, diff), settings);
    if (deep.length) return { path, level: 'deep' as ReviewLevel, reason: deep.join(', ') };
    if (isProse(path, files))
      return {
        path,
        level: 'light' as ReviewLevel,
        reason: 'docs, lockfiles or images',
      };
    const reason = AGENT_PROMPTS.some((re) => re.test(path))
      ? 'an agent prompt or specification'
      : INSTRUCTIONS.some((re) => re.test(path))
        ? "the repo's instructions or a pack's rules"
        : /(^|\/)package\.json$/.test(path)
          ? 'a package manifest'
          : 'code or settings';
    return { path, level: 'standard' as ReviewLevel, reason };
  });
  const set = (from: (f: (typeof own)[number]) => boolean, to: ReviewLevel, reason: string) => {
    for (const file of own)
      if (from(file)) Object.assign(file, { level: to, reason: `${file.reason}; ${reason}` });
  };
  if (policy === 'deep') set((f) => f.level !== 'deep', 'deep', 'review = "deep"');
  else if (level === 'light') {
    // A review setting of light, or a small change: what isn't deep is light.
    const reason = policy === 'light' ? 'review = "light"' : 'part of a small change';
    set((f) => f.level === 'standard', 'light', reason);
  } else if (policy === 'light') set((f) => f.level === 'standard', 'light', 'review = "light"');
  if (level === 'deep' && !own.some((f) => f.level === 'deep')) {
    // Only its size calls for deep: the riskiest of its files take the deep tier.
    const top = Math.max(...own.map((f) => RANK[f.level]));
    set((f) => RANK[f.level] === top, 'deep', 'part of a large change');
  }
  return (['deep', 'standard', 'light'] as const).flatMap((name) => {
    const list = own
      .filter((f) => f.level === name)
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
      .map(({ path, reason }) => ({ path, reason }));
    return list.length ? [{ level: name, files: list }] : [];
  });
}

/** `diff` is the change's unified diff with some context, read for scan steps' exclude lines.
 * `settings` holds each changed Solo settings file's text before and after, read for which keys
 * it changes. `binary` says a binary file changed: its line count means nothing, so the change is
 * never small. */
export function reviewLevel(
  paths: string[],
  lines: number,
  policy: ReviewPolicy = 'auto',
  diff = '',
  {
    settings = {},
    binary = false,
  }: { settings?: Record<string, SettingsPair>; binary?: boolean } = {},
) {
  const files = [...new Set(paths)];
  const reasons = deepReasons(files, diff, settings);
  if (files.length > LARGE_FILES || lines > LARGE_LINES) reasons.push('a large change');
  const prose = files.every((p) => isProse(p, files));
  // A few lines in a few files, none of them binary, an agent's prompt or a package manifest (a
  // dependency or script edit), and none of them the repo's instructions or a pack's rules. A deep
  // area stays deep however small.
  const small =
    !binary &&
    lines <= SMALL_LINES &&
    files.length <= SMALL_FILES &&
    !files.some((p) =>
      [...AGENT_PROMPTS, ...INSTRUCTIONS, /(^|\/)package\.json$/].some((re) => re.test(p)),
    );
  let level: ReviewLevel;
  if (reasons.length || policy === 'deep') level = 'deep';
  else if (policy === 'light' || prose || small) level = 'light';
  else level = 'standard';
  if (!reasons.length) {
    if (policy !== 'auto') reasons.push(`review = "${policy}"`);
    else if (prose) reasons.push('only docs, lockfiles or images');
    else if (small)
      reasons.push(
        `a small change (${lines} line${lines === 1 ? '' : 's'} in ${files.length} file${files.length === 1 ? '' : 's'})`,
      );
    else reasons.push('code, settings, instructions or agent prompts past a small change');
  }
  const areas = reviewAreas(files, diff, settings, level, policy);
  return { level, reasons, files: files.length, lines, areas };
}
