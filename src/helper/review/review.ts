// How much review a change gets, from the files it touches and how many lines it changes, so the
// choice is the same every time. Review may raise the level after reading the diff, never lower it.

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
      /(^|\/)CODEOWNERS$/,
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
/** Markdown that steers an agent, or states the product's rules, is behavior, not prose. */
const INSTRUCTIONS = [
  /(^|\/)(skills|agents|references|rules|prompts|\.claude|\.codex|\.cursor)\/.*\.md$/,
  /(^|\/)(AGENTS|CLAUDE|GEMINI|SECURITY)\.md$/,
  /(^|\/)specification\.md$/i,
  /(^|\/)agents\/[^/]+\.toml$/,
];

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

/** `diff` is the change's unified diff with some context, read for scan steps' exclude lines. */
export function reviewLevel(
  paths: string[],
  lines: number,
  policy: ReviewPolicy = 'auto',
  diff = '',
) {
  const files = [...new Set(paths)];
  const reasons: string[] = [];
  for (const [why, res] of DEEP) {
    // A hook named session-context.mjs is about the agent's session, not a sign-in; hooks are
    // rated deep as delivery guards.
    const considered =
      why === SIGN_IN ? files.filter((p) => !HOOKS.some((re) => re.test(p))) : files;
    if (considered.some((p) => res.some((re) => re.test(p)))) reasons.push(why);
  }
  if (!reasons.includes('what a secret scan skips') && changesScanSkips(diff))
    reasons.push('what a secret scan skips');
  if (files.length > LARGE_FILES || lines > LARGE_LINES) reasons.push('a large change');
  let level: ReviewLevel;
  if (reasons.length || policy === 'deep') level = 'deep';
  else if (
    policy === 'light' ||
    files.every(
      (p) =>
        (LIGHT.some((re) => re.test(p)) ||
          (/(^|\/)package\.json$/.test(p) && files.some((f) => LOCKFILE.test(f)))) &&
        !INSTRUCTIONS.some((re) => re.test(p)),
    ) ||
    (lines <= SMALL_LINES &&
      files.length === 1 &&
      ![...INSTRUCTIONS, /(^|\/)package\.json$/].some((re) => re.test(files[0] ?? '')))
  ) {
    level = 'light';
  } else level = 'standard';
  if (!reasons.length)
    reasons.push(policy === 'auto' ? `${level} by its files and size` : `review = "${policy}"`);
  return { level, reasons, files: files.length, lines };
}
