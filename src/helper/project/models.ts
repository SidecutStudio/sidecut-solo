// Reviewer models. Settings name a tier (fast, standard or deep); this table maps each tier to a
// model on each host, and the helper resolves Codex and Antigravity families against the host's
// live list at run time, so a retired model never sits in anyone's settings. A pin
// (review_model, codex_review_model, agy_review_model) wins only while the host still lists it.
// Sources: Claude Code's model aliases (code.claude.com/docs/en/model-config), Codex's models
// page (developers.openai.com/codex/models) and Antigravity's (antigravity.google/docs/models).
import { spawn, WorkflowError } from '../git/git.ts';

export const HOSTS = ['claude', 'codex', 'agy'] as const;
export const TIERS = ['fast', 'standard', 'deep'] as const;
type Host = (typeof HOSTS)[number];
type Tier = (typeof TIERS)[number];
const EFFORTS = ['low', 'medium', 'high', 'xhigh'];

type Family = { family: string; known: string };
/**
 * Each tier's effort, its Claude Code alias (which always resolves to the newest model), and the
 * model family on Codex and Antigravity with the last name seen there, used only when the host's
 * list can't be read.
 */
export const TIER_TABLE: Record<
  Tier,
  { effort: string; claude: string; codex: Family; agy: Family }
> = {
  fast: {
    effort: 'medium',
    claude: 'haiku',
    codex: { family: 'luna', known: 'gpt-6-luna' },
    agy: { family: 'hydrogen', known: 'gemini-4-hydrogen-medium' },
  },
  standard: {
    effort: 'medium',
    claude: 'sonnet',
    codex: { family: 'sol', known: 'gpt-6.2-sol' },
    agy: { family: 'neon', known: 'gemini-4-neon-medium' },
  },
  deep: {
    effort: 'high',
    claude: 'opus',
    codex: { family: 'astra', known: 'gpt-6.2-astra' },
    agy: { family: 'carbon', known: 'gemini-4-carbon-high' },
  },
};

/** The setting that pins each host's reviewer model. */
export const PIN_KEYS: Record<Host, string> = {
  claude: 'review_model',
  codex: 'codex_review_model',
  agy: 'agy_review_model',
};
const CLAUDE_ALIASES = new Set(['haiku', 'sonnet', 'opus', 'best', 'fable']);
const LIST_COMMANDS: Record<'codex' | 'agy', string[]> = {
  codex: ['codex', 'debug', 'models'],
  agy: ['agy', 'models'],
};

/** A listed model; `hidden` ones (Codex's `visibility: "hide"`) can be pinned but never picked by a tier. */
type Listed = { id: string; efforts?: string[]; hidden?: boolean };
export type HostList = { models?: Listed[]; error?: string };
export type Lister = (host: 'codex' | 'agy') => HostList;

/** `codex debug models`: JSON with a `models` array of `{ slug, supported_reasoning_levels }`. */
export function parseCodexModels(text: string): Listed[] {
  const data = JSON.parse(text) as { models?: unknown };
  if (!Array.isArray(data.models)) throw new Error('no models array');
  return data.models.flatMap((entry) => {
    const model = entry as {
      slug?: unknown;
      supported_reasoning_levels?: unknown;
      visibility?: unknown;
    };
    if (typeof model.slug !== 'string') return [];
    const levels = Array.isArray(model.supported_reasoning_levels)
      ? model.supported_reasoning_levels
          .map((level) => (level as { effort?: unknown }).effort)
          .filter((effort): effort is string => typeof effort === 'string')
      : undefined;
    return [
      {
        id: model.slug,
        ...(levels ? { efforts: levels } : {}),
        ...(model.visibility === 'hide' ? { hidden: true } : {}),
      },
    ];
  });
}

/** `agy models`: one `id<TAB>name` line per model, after a progress line. */
export function parseAgyModels(text: string): Listed[] {
  return text
    .split('\n')
    .map((line) => line.split('\t')[0]?.trim() ?? '')
    .filter((id, i, lines) => /^[a-z0-9][a-z0-9.-]*$/.test(id) && lines.indexOf(id) === i)
    .map((id) => ({ id }));
}

/** Runs the host's own list command; a missing CLI, failure or unreadable output is an error, never an empty list. */
function readHostList(host: 'codex' | 'agy'): HostList {
  const argv = LIST_COMMANDS[host];
  let run: ReturnType<typeof spawn>;
  try {
    // npm installs a .cmd shim on Windows, which only a shell runs; the arguments are fixed words.
    run = spawn(
      process.platform === 'win32' ? ['cmd.exe', '/d', '/s', '/c', argv.join(' ')] : argv,
      undefined,
      undefined,
      60_000,
    );
  } catch (error) {
    return { error: (error as Error).message };
  }
  const command = argv.join(' ');
  if (run.code)
    return { error: `\`${command}\` exited ${run.code}: ${run.stderr.trim().split('\n')[0]}` };
  try {
    const models = host === 'codex' ? parseCodexModels(run.stdout) : parseAgyModels(run.stdout);
    return models.length ? { models } : { error: `\`${command}\` listed no models` };
  } catch (error) {
    return { error: `can't read \`${command}\`: ${(error as Error).message}` };
  }
}

type Resolved = {
  model: string;
  effort: string;
  /** Where the name came from: a pin, the tier table matched against the live list, or the table's last known name. */
  from: 'pin' | 'tier' | 'last-known';
  /** listed: in the host's live list; alias: a Claude Code alias, always the newest; unverified: not checked against a list. */
  check: 'listed' | 'alias' | 'unverified';
  warning?: string;
};

/** Version parts compared as numbers, so 6.2 > 6.1 > 6 > 5.6. */
function newer(a: string, b: string): number {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** The wanted effort if offered, else the nearest lower one, else the nearest higher one. */
function closestEffort(wanted: string, offered: string[]): string | undefined {
  if (offered.includes(wanted)) return wanted;
  const at = EFFORTS.indexOf(wanted);
  const ranked = EFFORTS.map((effort, i) => ({ effort, d: i <= at ? at - i : 10 + i - at }))
    .filter(({ effort }) => offered.includes(effort))
    .sort((p, q) => p.d - q.d);
  return ranked[0]?.effort;
}

const command = (host: 'codex' | 'agy') => `\`${LIST_COMMANDS[host].join(' ')}\``;

/** The newest listed model of the tier's family on Codex or Antigravity, at the effort closest to the one asked for. */
function fromFamily(host: 'codex' | 'agy', tier: Tier, effort: string, list: HostList): Resolved {
  const { family, known } = TIER_TABLE[tier][host];
  if (!list.models) {
    return {
      model: known,
      effort,
      from: 'last-known',
      check: 'unverified',
      warning: `couldn't read ${command(host)} (${list.error}); using the last known ${tier} model, unverified`,
    };
  }
  const pattern =
    host === 'codex'
      ? new RegExp(`^gpt-(\\d+(?:\\.\\d+)*)-${family}$`)
      : new RegExp(`^gemini-(\\d+(?:\\.\\d+)*)-${family}-(${EFFORTS.join('|')})$`);
  const matches = list.models.flatMap((m) => {
    const hit = m.hidden ? null : pattern.exec(m.id);
    return hit ? [{ ...m, version: hit[1] as string, effort: hit[2] }] : [];
  });
  if (!matches.length) {
    return {
      model: known,
      effort,
      from: 'last-known',
      check: 'unverified',
      warning: `${command(host)} lists no ${family} model; using the last known ${tier} model, unverified`,
    };
  }
  const version = matches.map((m) => m.version).sort((a, b) => newer(b, a))[0] as string;
  const newest = matches.filter((m) => m.version === version);
  if (host === 'codex') {
    const model = newest[0] as Listed;
    const chosen = model.efforts ? closestEffort(effort, model.efforts) : effort;
    return {
      model: model.id,
      effort: chosen ?? effort,
      from: 'tier',
      check: 'listed',
      ...(chosen && chosen !== effort
        ? { warning: `${model.id} doesn't offer ${effort} effort; using ${chosen}` }
        : {}),
    };
  }
  // Antigravity names the effort in the model id.
  const chosen = closestEffort(
    effort,
    newest.map((m) => m.effort as string),
  ) as string;
  const model = newest.find((m) => m.effort === chosen) as Listed;
  return {
    model: model.id,
    effort: chosen,
    from: 'tier',
    check: 'listed',
    ...(chosen !== effort
      ? { warning: `${family} doesn't offer ${effort} effort; using ${chosen}` }
      : {}),
  };
}

/** The tier's model on one host. */
function resolveTier(host: Host, tier: Tier, effort: string, lister: Lister): Resolved {
  if (host === 'claude')
    return { model: TIER_TABLE[tier].claude, effort, from: 'tier', check: 'alias' };
  return fromFamily(host, tier, effort, lister(host));
}

/** A pin the host's live list no longer has. */
export type StalePin = {
  key: string;
  value: string;
  host: Host;
  /** The settings file the pin is in. */
  file: string;
  reason: string;
  fix: string;
};

/** A pinned model, or undefined with the reason when the host no longer lists it. */
function resolvePin(
  host: Host,
  pin: string,
  effort: string,
  lister: Lister,
): { resolved?: Resolved; stale?: string } {
  if (host === 'claude') {
    return CLAUDE_ALIASES.has(pin)
      ? { resolved: { model: pin, effort, from: 'pin', check: 'alias' } }
      : {
          resolved: {
            model: pin,
            effort,
            from: 'pin',
            check: 'unverified',
            warning: "Claude Code has no model list, so this pin can't be checked",
          },
        };
  }
  const list = lister(host);
  const own = host === 'agy' ? new RegExp(`-(${EFFORTS.join('|')})$`).exec(pin)?.[1] : undefined;
  if (!list.models) {
    return {
      resolved: {
        model: pin,
        effort: own ?? effort,
        from: 'pin',
        check: 'unverified',
        warning: `couldn't read ${command(host)} (${list.error}); using the pin unverified`,
      },
    };
  }
  if (!list.models.some((m) => m.id === pin))
    return { stale: `${command(host)} no longer lists ${pin}` };
  return { resolved: { model: pin, effort: own ?? effort, from: 'pin', check: 'listed' } };
}

type ModelSettings = {
  review_tier?: string;
  deep_review_tier?: string;
  review_effort?: string;
  review_model?: string;
  codex_review_model?: string;
  agy_review_model?: string;
};

const pinOf = (settings: ModelSettings, host: Host) =>
  (settings[PIN_KEYS[host] as keyof ModelSettings] ?? '').trim();

/** One lister per run: each host's list is read once, and only when something needs it. */
export function cachedLister(read: Lister = readHostList): Lister {
  const seen = new Map<string, HostList>();
  return (host) => {
    if (!seen.has(host)) seen.set(host, read(host));
    return seen.get(host) as HostList;
  };
}

/** The one-line way to clear a pin from the file that sets it. */
function dropPin(key: string, file = '.solo/config.toml'): string {
  if (file === '.solo/config.toml') return `solo config --answer '${key}=""' --write`;
  if (file.endsWith('preferences.toml'))
    return `solo config --personal --answer '${key}=""' --write`;
  return `remove ${key} from ${file}`;
}

/** Pins whose host no longer lists them, each with the one-line fix. Claude pins can't be checked. */
export function stalePins(
  settings: ModelSettings,
  lister: Lister,
  sources: Record<string, string> = {},
): StalePin[] {
  const tier = (settings.review_tier ?? 'standard') as Tier;
  const effort = settings.review_effort ?? TIER_TABLE[tier].effort;
  return HOSTS.flatMap((host) => {
    const pin = pinOf(settings, host);
    if (!pin) return [];
    const { stale } = resolvePin(host, pin, effort, lister);
    if (!stale) return [];
    const key = PIN_KEYS[host];
    const use = resolveTier(host, tier, effort, lister).model;
    return [
      {
        key,
        value: pin,
        host,
        reason: stale,
        file: sources[key] ?? '.solo/config.toml',
        fix: `drop the pin so the ${tier} tier picks ${use}: ${dropPin(key, sources[key])}`,
      },
    ];
  });
}

/**
 * The reviewer model for each host and role. `review` uses review_tier, the pins and review_effort;
 * `deep_review` uses deep_review_tier at its own effort. `tier` resolves one tier alone, no pins.
 */
export function models(
  settings: ModelSettings,
  options: { host?: string; tier?: string },
  lister: Lister,
): Record<string, Record<string, unknown>> {
  if (options.host && !(HOSTS as readonly string[]).includes(options.host))
    throw new WorkflowError(`models: --host is one of ${HOSTS.join(', ')}`);
  if (options.tier && !(TIERS as readonly string[]).includes(options.tier))
    throw new WorkflowError(`models: --tier is one of ${TIERS.join(', ')}`);
  const hosts = options.host ? [options.host as Host] : [...HOSTS];
  const role = (tier: Tier, effort: string, pins: boolean) => {
    const out: Record<string, unknown> = { tier };
    for (const host of hosts) {
      const pin = pins ? pinOf(settings, host) : '';
      const pinned = pin ? resolvePin(host, pin, effort, lister) : undefined;
      const resolved = pinned?.resolved ?? resolveTier(host, tier, effort, lister);
      out[host] = pinned?.stale
        ? {
            ...resolved,
            warning: [
              `${PIN_KEYS[host]} is stale: ${pinned.stale}; using the ${tier} tier instead`,
              resolved.warning,
            ]
              .filter(Boolean)
              .join('; '),
          }
        : resolved;
    }
    return out;
  };
  if (options.tier) {
    const tier = options.tier as Tier;
    return { [tier]: role(tier, TIER_TABLE[tier].effort, false) };
  }
  const reviewTier = (settings.review_tier ?? 'standard') as Tier;
  const deepTier = (settings.deep_review_tier ?? 'deep') as Tier;
  return {
    review: role(reviewTier, settings.review_effort ?? TIER_TABLE[reviewTier].effort, true),
    deep_review: role(deepTier, TIER_TABLE[deepTier].effort, false),
  };
}
