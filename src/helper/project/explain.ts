// Every setting with the value Solo uses, where that value came from, its default and what it does.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  acceptedValues,
  DEFAULTS,
  KEYS,
  LAYERS,
  type Loaded,
  MAIN_LOCAL,
  PERSONAL_FILE,
} from '../settings/config.ts';
import { templatePath } from '../settings/settings-file.ts';

/** Where a setting's value comes from, lowest layer first. */
type Source = 'personal' | 'repo' | 'local' | 'default' | 'unset';

type Explained = {
  key: string;
  value?: unknown;
  source: Source;
  /** The file the value came from, when one did. */
  file?: string;
  default?: unknown;
  meaning: string;
  /** Values a higher layer hides, so a repo value over a personal one stays visible. */
  overrides?: { source: Source; file: string; value: unknown }[];
};

const LAYER_SOURCES: [Source, string][] = [
  ['personal', PERSONAL_FILE],
  ['repo', LAYERS[0]],
  ['local', MAIN_LOCAL],
  ['local', LAYERS[1]],
];

/**
 * Each key's one-line meaning, read from the settings template: the comment after a commented key,
 * or the section heading above a commented table such as [checks].
 */
export function meanings(text = readFileSync(templatePath(), 'utf8')): Record<string, string> {
  const found: Record<string, string> = Object.create(null);
  let heading = '';
  for (const line of text.split('\n')) {
    const section = /^#\s*---\s*(.+?)\s*---\s*$/.exec(line);
    if (section) heading = section[1] as string;
    const key = /^#\s([a-z_]+)\s=\s.*?\s#\s(.+)$/.exec(line);
    if (key && !((key[1] as string) in found)) found[key[1] as string] = key[2] as string;
    const table = /^#\s\[\[?([a-z_]+)\]\]?\s*$/.exec(line);
    if (table && !((table[1] as string) in found)) found[table[1] as string] = heading;
  }
  return found;
}

/**
 * Every setting Solo reads: the value in use, whether it came from the repo, a local or personal
 * file or the default, the default, its meaning, and any lower-layer value it hides. Problems and
 * dropped values stay in `solo config`'s own output.
 */
export function explainSettings(loaded: Loaded) {
  const meaning = meanings();
  const layers = acceptedValues(loaded);
  const personalPath = join(homedir(), '.config', 'solo', 'preferences.toml');
  const sourceOf = (file: string): Source =>
    LAYER_SOURCES.find(([, name]) => name === file)?.[0] ?? 'unset';
  const settings: Explained[] = Object.keys(KEYS).map((key) => {
    const fallback = (DEFAULTS as Record<string, unknown>)[key];
    const packs =
      key === 'packs'
        ? ((loaded.config as { packs?: { declared_in?: string }[] }).packs ?? [])
        : [];
    // A pack entry says where it was declared; the last one names the highest layer that adds packs.
    const declared = packs.at(-1)?.declared_in?.replace(/ packs\[\d+\]$/, '');
    const file = loaded.sources?.[key] ?? (declared === personalPath ? PERSONAL_FILE : declared);
    const set = key in loaded.config;
    const row: Explained = {
      key,
      ...(set ? { value: (loaded.config as Record<string, unknown>)[key] } : {}),
      source: file ? sourceOf(file) : fallback !== undefined ? 'default' : 'unset',
      ...(file ? { file } : {}),
      ...(fallback !== undefined ? { default: fallback } : {}),
      meaning: meaning[key] ?? '',
    };
    if (!set && fallback !== undefined) row.value = fallback;
    // Tables merge and packs add up, so only a single value can hide another, from a lower layer.
    const all = layers.filter((layer) => layer.key === key);
    const winner = all.findIndex((layer) => layer.file === file);
    const hidden = (winner > 0 ? all.slice(0, winner) : []).map((layer) => ({
      source: sourceOf(layer.file),
      file: layer.file,
      value: layer.value,
    }));
    if (file && KEYS[key] !== 'table' && KEYS[key] !== 'packs' && hidden.length)
      row.overrides = hidden;
    return row;
  });
  return { settings };
}
