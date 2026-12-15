// Finds names of retired Solo plugins, repositories, helper paths and skills in a project's
// instruction files, Codex marketplace file and hooks. Read-only. When Solo renames any of these,
// add the old name here so every project's next setup refresh reports it.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { git } from '../git/git.ts';
import { pluginRoot } from '../git/paths.ts';
import { load, repoRoot } from '../settings/config.ts';

/** Current Solo skills (0.67.0). */
const SOLO_SKILLS = [
  'solo',
  'solo-decide',
  'solo-research',
  'solo-plan',
  'solo-design-spec',
  'solo-delegate',
  'solo-build',
  'solo-debug',
  'solo-list-work',
  'solo-review-code',
  'solo-review-screens',
  'solo-test-product',
  'solo-test-plugin',
  'solo-ship',
  'solo-setup',
  'solo-update-context',
  'solo-shape-domain',
  'solo-prevent-mistake',
  'solo-write',
];

/**
 * The one-word names from 0.47.0 to 0.63, and what each is called from 0.64.0. Names that said
 * their job in one word kept it; solo-dogfood's plugin half and solo-qa's became solo-test-plugin.
 */
const ONE_WORD_NAMES: [string, string][] = [
  ['solo-status', 'solo-list-work'],
  ['solo-review', 'solo-review-code'],
  ['solo-design', 'solo-review-screens'],
  ['solo-qa', 'solo-test-product'],
  ['solo-dogfood', 'solo-test-plugin'],
  ['solo-context', 'solo-update-context'],
  ['solo-model', 'solo-shape-domain'],
  ['solo-retro', 'solo-prevent-mistake'],
];
const NOW = new Map(ONE_WORD_NAMES);
/** The name an older name's target goes by today. */
const latest = (name: string) => NOW.get(name) ?? name;

/** The verb-object names from 0.10 to 0.46, and what each is called from 0.47.0. */
const VERB_OBJECT_NAMES: [string, string][] = [
  ['solo-choose-approach', 'solo-decide'],
  ['solo-research-topic', 'solo-research'],
  ['solo-plan-change', 'solo-plan'],
  ['solo-build-change', 'solo-build'],
  ['solo-diagnose-problem', 'solo-debug'],
  ['solo-list-work', 'solo-status'],
  ['solo-review-code', 'solo-review'],
  ['solo-review-design', 'solo-design'],
  ['solo-test-behavior', 'solo-qa'],
  ['solo-deliver-change', 'solo-ship'],
  ['solo-configure-project', 'solo-setup'],
  ['solo-maintain-context', 'solo-context'],
  ['solo-prevent-mistake', 'solo-retro'],
  ['solo-compare-plugin', 'solo-dogfood'],
  ['solo-write-copy', 'solo-write'],
];

/** Old skill names and what to use now. No current name is a key. */
const SOLO_SKILL_ALIASES = new Map<string, string>(
  (
    [
      ...VERB_OBJECT_NAMES,
      // The Solo Workflow plugin's names: solo-workflow- and then the verb-object name's words.
      ...VERB_OBJECT_NAMES.map(([old, now]): [string, string] => [
        old.replace(/^solo-/, 'solo-workflow-'),
        now,
      ]),
      ['solo-workflow', 'solo'],
      ['solo-review-change', 'solo-review'],
      ['solo-workflow-review-change', 'solo-review'],
      ['solo-verify-change', 'solo-qa'],
      ['solo-workflow-verify-change', 'solo-qa'],
      ['solo-finish-change', 'solo-ship'],
      ['solo-workflow-finish-change', 'solo-ship'],
      ['solo-troubleshoot', 'solo-debug'],
      ['solo-design-review', 'solo-design'],
      ['solo-verify', 'solo-qa'],
      ['solo-finish', 'solo-ship'],
      ['solo-improve-workflow', 'solo-retro'],
      ['solo-workflow-improve-workflow', 'solo-retro'],
      ['solo-check-status', 'solo-status'],
      ['solo-workflow-check-status', 'solo-status'],
      // Retired in 0.45.0: Sidecut Agentskills reads every plugin's skill log.
      ['solo-show-usage', 'agentskills-show-usage'],
      ['solo-workflow-show-usage', 'agentskills-show-usage'],
      ...ONE_WORD_NAMES,
    ] as [string, string][]
  )
    // Several 0.64.0 names were verb-object names before 0.47.0; they are current again.
    .filter(([old]) => !SOLO_SKILLS.includes(old))
    .map(([old, now]): [string, string] => [old, latest(now)]),
);

// An alias whose key is a current name would report that name as retired (0.47.0 reused several).
for (const name of SOLO_SKILLS) {
  if (SOLO_SKILL_ALIASES.has(name)) throw new Error(`${name} is both a current skill and an alias`);
}

/** Earlier skill names with no `solo-` prefix, from before the 0.10 rename. */
const BARE_SKILLS: Record<string, string> = {
  dogfood: 'solo-test-plugin',
  'improve-workflow': 'solo-prevent-mistake',
  'design-review': 'solo-review-screens',
  troubleshoot: 'solo-debug',
  investigate: 'solo-debug',
  explore: 'solo-research',
  decide: 'solo-decide',
  research: 'solo-research',
  plan: 'solo-plan',
  build: 'solo-build',
  review: 'solo-review-code',
  verify: 'solo-test-product',
  finish: 'solo-ship',
  setup: 'solo-setup',
  status: 'solo-list-work',
};
/** Bare names that are ordinary words, so reported only when written as a skill. */
const COMMON_WORDS = new Set([
  'explore',
  'decide',
  'research',
  'plan',
  'build',
  'review',
  'verify',
  'finish',
  'setup',
  'status',
]);
const RETIRED_PLUGINS = ['sidecut-solo-workflow', 'solo-workflow'];
const RETIRED_DISPLAY = ['Sidecut Solo Workflow', 'Solo Workflow'];
// The helper's path before the plugin layout (0.49.0), and its source path before that.
const RETIRED_HELPERS = ['server/data/helper/solo', 'scripts/solo.ts'];
// The settings files before .solo/ (0.49.0), no longer read since 0.50.0.
const RETIRED_SETTINGS: [string, string][] = [
  ['solo-workflow.local.toml', '.solo/config.local.toml'],
  ['solo-workflow.toml', '.solo/config.toml'],
];
// `solo-workflow` stays current in these: the AGENTS.md marker block, the worktree owner file, and
// the task-record and log directories in Git's common directory and the state directory.
const CURRENT_AFTER = /^(?::start|:end|-owner| marker|\/(?:TASK|<task>|hand-offs\/))/;
const CURRENT_DIR = /(?:\.git\/|state\/|\)\/|_HOME\/|\$\{?[A-Z_]*STATE[A-Z_]*\}?\/)$/;

type Finding = { file: string; line: number; found: string; use: string };

function manifest() {
  const data = JSON.parse(readFileSync(join(pluginRoot, '.codex-plugin', 'plugin.json'), 'utf8'));
  const name = String(data.name);
  const repository = String(data.repository ?? '')
    .replace(/^https:\/\/github\.com\//, '')
    .replace(/\.git$/, '');
  const skills = readdirSync(join(pluginRoot, 'skills')).filter((entry) =>
    existsSync(join(pluginRoot, 'skills', entry, 'SKILL.md')),
  );
  const agentDir = join(pluginRoot, 'codex', 'agents');
  const agents = (existsSync(agentDir) ? readdirSync(agentDir) : [])
    .filter((entry) => entry.endsWith('.toml'))
    .map((entry) => entry.replace(/\.toml$/, ''));
  const owner = repository.split('/')[0] || 'SidecutStudio';
  return {
    name,
    repository,
    owner,
    helper: `plugins/${name}/scripts/solo`,
    skills,
    agents,
  };
}

/** Instruction files, the Codex marketplace file, hooks and Solo setup scripts, tracked or new. */
function candidates(root: string): string[] {
  let listed: string[];
  try {
    listed = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], false)
      .split('\0')
      .filter(Boolean);
  } catch {
    listed = ['AGENTS.md', 'CLAUDE.md', '.agents/plugins/marketplace.json'];
  }
  return [...new Set(listed)].filter((path) => {
    if (path.includes('node_modules/') || /(^|\/)CHANGELOG[^/]*$/i.test(path)) return false;
    // Solo's own bundled helper carries the retired-name tables.
    if (path.endsWith('/scripts/solo.mjs') || path.includes('/server/data/helper/')) return false;
    if (/^\.(agents|claude|codex)\//.test(path)) return true;
    if (path.endsWith('.md')) return true;
    return /solo/i.test(basename(path));
  });
}

/** A line that documents the move itself (`before 0.49.0`, `until 0.50.0`) keeps the old name. */
const TRANSITION = /\b(?:before|until|since)\s+(?:Solo\s+)?0\.(?:49|50)\.0\b/i;

function scan(text: string, current: ReturnType<typeof manifest>, legacy = false) {
  const known = new Set([...current.skills, ...current.agents]);
  const hits: { at: number; found: string; use: string }[] = [];
  const taken: [number, number][] = [];
  const add = (at: number, found: string, use: string) => {
    if (taken.some(([start, end]) => at < end && at + found.length > start)) return;
    taken.push([at, at + found.length]);
    hits.push({ at, found, use });
  };
  for (const [old, now] of SOLO_SKILL_ALIASES) {
    if (old === now || known.has(old) || RETIRED_PLUGINS.includes(old)) continue;
    for (const match of text.matchAll(new RegExp(`(?<![\\w/-])${old}(?![\\w-])`, 'g'))) {
      add(match.index, old, now);
    }
  }
  // Until the settings move out of solo-workflow.toml, the old names still name the real file.
  for (const [old, now] of legacy ? [] : RETIRED_SETTINGS) {
    for (const match of text.matchAll(
      new RegExp(`(?<![\\w./-])${old.replaceAll('.', '\\.')}`, 'g'),
    )) {
      const start = text.lastIndexOf('\n', match.index) + 1;
      const end = text.indexOf('\n', match.index);
      if (TRANSITION.test(text.slice(start, end < 0 ? undefined : end))) continue;
      add(match.index, old, now);
    }
  }
  for (const old of RETIRED_PLUGINS) {
    for (const match of text.matchAll(new RegExp(`(?<![\\w-])${old}(?![\\w-])`, 'g'))) {
      const after = text.slice(match.index + old.length);
      const before = text.slice(Math.max(0, match.index - 60), match.index);
      if (CURRENT_AFTER.test(after)) continue;
      // The settings file names are the settings scan's to report, or to leave while still read. A
      // glob of them (`solo-workflow*.toml`) only checks the old files are gone.
      if (/^\*?\.(?:local\.)?toml\b/.test(after)) continue;
      if (after.startsWith('/') && CURRENT_DIR.test(before)) continue;
      // OWNER/solo-workflow is the old repository when it is on GitHub or under Solo's own owner.
      const owner =
        /github\.com\/([\w.-]+)\/$/.exec(before)?.[1] ??
        new RegExp(`(?<![\\w./$-])(${current.owner})\\/$`).exec(before)?.[1];
      if (owner) {
        add(match.index - owner.length - 1, `${owner}/${old}`, current.repository);
      } else add(match.index, old, `${current.name} (plugin) or solo (router skill)`);
    }
  }
  for (const old of RETIRED_DISPLAY) {
    for (const match of text.matchAll(new RegExp(`\\b${old}\\b`, 'g'))) {
      add(match.index, old, 'Sidecut Solo');
    }
  }
  for (const old of RETIRED_HELPERS) {
    for (const match of text.matchAll(new RegExp(`(?<![\\w-])${old.replace('.', '\\.')}`, 'g'))) {
      add(match.index, old, current.helper);
    }
  }
  // A backticked bare name; an ordinary word or an unknown solo-* name counts only as
  // "the `name` skill".
  for (const match of text.matchAll(/`([a-z][a-z-]*[a-z])`( skill)?/g)) {
    const [, name = '', skill] = match;
    const old = BARE_SKILLS[name];
    if (old && (!COMMON_WORDS.has(name) || skill)) add(match.index, name, old);
    else if (skill && name.startsWith('solo-') && !known.has(name)) {
      add(match.index, name, 'a skill in this Solo version');
    }
  }
  return hits.map((hit) => ({
    line: text.slice(0, hit.at).split('\n').length,
    found: hit.found,
    use: hit.use,
  }));
}

export function retiredNames(repo: string) {
  const root = repoRoot(repo);
  const current = manifest();
  const files = candidates(root);
  const legacy = Boolean(load(root).move_needed);
  const findings: Finding[] = [];
  for (const file of files) {
    const path = join(root, file);
    let text: string;
    try {
      if (!statSync(path).isFile() || statSync(path).size > 1_000_000) continue;
      text = readFileSync(path, 'utf8');
    } catch {
      continue;
    }
    if (text.includes('\0')) continue;
    for (const hit of scan(text, current, legacy)) findings.push({ file, ...hit });
  }
  findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return {
    plugin: {
      name: current.name,
      repository: current.repository,
      helper: current.helper,
      skills: current.skills,
    },
    scanned: files.length,
    ...(legacy ? { move_needed: true } : {}),
    findings,
    note: findings.length
      ? 'These name a retired Solo plugin, repository, helper path or skill. Replace each with the current name.'
      : undefined,
  };
}
