// Which changed files people would see: markup, components, styles, copy, images, fonts and the
// product's design rules. Review uses it to decide whether a change also gets a design review, so a
// visual change can't pass as code-only because nobody looked at its file list.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { git, gitRun } from '../git/git.ts';
import {
  type ReviewPolicy,
  reviewLevel,
  SCAN_SKIP_OPTION,
  SETTINGS_FILE,
  type SettingsPair,
} from './review.ts';

// The deep-review workflow keeps a copy of these patterns (it can't import); a test keeps them equal.
/** Paths that never reach a person: tests, CI, dependencies, build output, prose docs. */
const NOT_SEEN = [
  /(^|\/)(tests?|__tests__|e2e|fixtures|__snapshots__|node_modules|\.github)\//i,
  /^(dist|build|out)\//,
  /\.(test|spec)\.[^/]+$/i,
  /^docs\/(?!(.*\/)?DESIGN\.md$).*\.(md|rst|txt|png|jpe?g|gif|svg|webp)$/i,
  // Markdown nothing renders: agent instructions, pack rules, READMEs and docs, in assets/ or a
  // component folder too. DESIGN.md, and Markdown in folders a site or email renders, still count.
  /^(?!(.*\/)?(pages|public|static|content|copy|emails?|templates|locales?|i18n|translations|lang|messages|blog|posts)\/)(.*\/)?(?!DESIGN\.md$)[^/]+\.(md|rst)$/i,
  // Code generators' templates for code, settings or Markdown, such as a plugin scaffold's
  // README.md.tmpl or .gitignore.tmpl, outside folders people see; markup templates still count.
  /^(?!(.*\/)?(emails?|public|static|assets|content|copy|locales?|i18n|translations|lang|messages)\/)(.*\/)?[^/]*\.(md|ya?ml|json|toml|[cm]?[jt]s|sh)\.tmpl$/i,
  /^(?!(.*\/)?(emails?|public|static|assets|content|copy|locales?|i18n|translations|lang|messages)\/)(.*\/)?\.[^/.]+\.tmpl$/i,
  // A plugin's generator templates for code, settings or Markdown, as outside assets/ (markup
  // templates still count), and its schemas and data files. Plain Markdown in assets/, and the
  // settings it writes into people's repos (assets/settings/), still count.
  /^plugins\/[^/]+\/assets\/(?!settings\/)(.*\/)?[^/]*\.(md|ya?ml|json|toml|[cm]?[jt]s|sh)\.tmpl$/i,
  /^plugins\/[^/]+\/assets\/(?!settings\/)(.*\/)?\.[^/.]+\.tmpl$/i,
  /^plugins\/[^/]+\/assets\/(?!(templates|settings)\/)(.*\/)?[^/]*\.(ya?ml|json|toml|txt|[cm]?[jt]s|sh)$/i,
];

const SEEN: [string, RegExp[]][] = [
  ['design rules', [/(^|\/)DESIGN\.md$/, /(^|\/)components\.json$/i]],
  [
    'styles',
    [
      /\.(css|scss|sass|less|styl|pcss)$/i,
      /(^|\/)(tailwind|postcss)\.config\.[^/]+$/i,
      /(^|\/)(theme|tokens|design-tokens)\.[^/]+$/i,
    ],
  ],
  [
    'markup or components',
    [
      /\.(tsx|jsx|vue|svelte|astro|html?|mjml|hbs|handlebars|liquid|njk|erb|ejs|pug|twig|xib|storyboard)$/i,
      /(View|Screen)\.(swift|kt)$/,
      /(^|\/)res\/(layout|drawable|values|menu)[^/]*\/[^/]+\.xml$/,
    ],
  ],
  [
    'copy',
    [
      /(^|\/)(locales?|i18n|translations|lang|content)\//i,
      /(^|\/)(content|copy|strings)\.(json|ya?ml|[cm]?[jt]sx?)$/i,
      /(^|\/)messages(\.|\/[^/]+\.)(json|ya?ml)$/i,
      /\.(po|xliff|xcstrings|strings|arb|mdx)$/i,
    ],
  ],
  [
    'images, fonts and downloads',
    [
      /\.(png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|mp4|webm)$/i,
      /(^|\/)(public|static|assets)\/.+\.pdf$/i,
    ],
  ],
  [
    'screens and public files',
    [
      /(^|\/)(components|ui|pages|views|screens|layouts|templates|emails?|styles|public|static|assets)\//i,
    ],
  ],
];

/** Why a person would see this file, or null when they wouldn't. */
function seenBecause(path: string): string | null {
  if (NOT_SEEN.some((re) => re.test(path))) return null;
  return SEEN.find(([, res]) => res.some((re) => re.test(path)))?.[0] ?? null;
}

export function classify(paths: string[]) {
  const user_facing = [...new Set(paths)].sort().flatMap((path) => {
    const reason = seenBecause(path);
    return reason ? [{ path, reason }] : [];
  });
  return {
    changed: new Set(paths).size,
    user_facing,
    design_review: user_facing.length ? ('needed' as const) : ('not needed' as const),
  };
}

/**
 * The files changed since `base` (from where the branch left it), up to `head`, or up to the
 * working tree, untracked files included, when no head is given. A moved file counts by both its
 * old and new path, so a component moved out of the UI still shows.
 */
const BINARY_LINES = 50;

export function userFacing(
  dir: string,
  base: string,
  head?: string,
  policy?: ReviewPolicy,
  { direct = false }: { direct?: boolean } = {},
) {
  // Diff paths are relative to the top folder; untracked ones only list from where Git runs.
  const repo = git(dir, ['rev-parse', '--show-toplevel']);
  const baseSha = git(repo, ['rev-parse', '--verify', `${base}^{commit}`]);
  const lines = (out: string) => out.split('\0').filter(Boolean);
  // Added plus deleted lines.
  let binary = false;
  const changedLines = (range: string) =>
    git(repo, ['diff', '--numstat', '--no-renames', range], false)
      .split('\n')
      .reduce((sum, row) => {
        const [added, deleted] = row.split('\t');
        // numstat prints '-' for a binary file; count it as a mid-sized change, not as nothing,
        // and never as a small one.
        if (added === '-') {
          binary = true;
          return sum + BINARY_LINES;
        }
        return sum + (Number(added) || 0) + (Number(deleted) || 0);
      }, 0);
  /** A file's text at a commit, or null where it doesn't exist there. */
  const at = (rev: string, path: string) => {
    const out = gitRun(repo, ['show', `${rev}:${path}`]);
    return out.code ? null : out.stdout;
  };
  /** Each changed Solo settings file's text before and after, read for which keys it changes. */
  const settingsOf = (
    changed: string[],
    before: string,
    after: (path: string) => string | null,
  ): Record<string, SettingsPair> =>
    Object.fromEntries(
      changed.filter((p) => SETTINGS_FILE.test(p)).map((p) => [p, [at(before, p), after(p)]]),
    );
  // Only files whose changed lines set an exclude option, with enough context to see which tool
  // the line belongs to; the whole diff of a large change could overflow the spawn buffer.
  const diffOf = (range: string, files: string[], context: string) =>
    files.length
      ? git(
          repo,
          [
            'diff',
            context,
            '--no-renames',
            '--no-color',
            range,
            '--',
            ...files.map((f) => `:(literal)${f}`),
          ],
          false,
        )
      : '';
  const diffText = (range: string) =>
    diffOf(
      range,
      lines(
        git(
          repo,
          ['diff', '-z', '--name-only', '--no-renames', '-G', SCAN_SKIP_OPTION, range],
          false,
        ),
      ),
      '-U10',
    );
  let headLabel: string;
  let paths: string[];
  let changed: number;
  let diff: string;
  let settings: Record<string, SettingsPair>;
  if (head) {
    headLabel = git(repo, ['rev-parse', '--verify', `${head}^{commit}`]);
    // From the merge base, as a pull request shows it; `direct` compares base's tree itself.
    const range = `${baseSha}${direct ? '..' : '...'}${headLabel}`;
    paths = lines(git(repo, ['diff', '--name-only', '--no-renames', '-z', range], false));
    changed = changedLines(range);
    diff = diffText(range);
    const from = direct ? baseSha : git(repo, ['merge-base', baseSha, headLabel]);
    const tip = headLabel;
    settings = settingsOf(paths, from, (p) => at(tip, p));
  } else {
    headLabel = 'working tree';
    const from = git(repo, ['merge-base', baseSha, 'HEAD']);
    const untracked = lines(git(repo, ['ls-files', '--others', '--exclude-standard', '-z'], false));
    paths = [
      ...lines(git(repo, ['diff', '--name-only', '--no-renames', '-z', from], false)),
      ...untracked,
    ];
    const untrackedText = untracked.map((p) => {
      try {
        return { p, text: readFileSync(join(repo, p), 'utf8') };
      } catch {
        return { p, text: null };
      }
    });
    changed =
      changedLines(from) +
      untrackedText.reduce(
        (sum, { text }) => sum + (text === null ? 0 : text.split('\n').length),
        0,
      );
    // Untracked files read as all-added sections of the same diff.
    settings = settingsOf(paths, from, (p) => {
      try {
        return readFileSync(join(repo, p), 'utf8');
      } catch {
        return null;
      }
    });
    diff = [
      diffText(from),
      ...untrackedText.map(
        ({ p, text }) => `diff --git a/${p} b/${p}\n${(text ?? '').replace(/^/gm, '+')}`,
      ),
    ].join('\n');
  }
  return {
    base: baseSha,
    head: headLabel,
    ...classify(paths),
    review: reviewLevel(paths, changed, policy, diff, { settings, binary }),
  };
}
