import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

// The bundle runs from the plugin's scripts/; the source runs from src/helper/ in the repo, beside
// plugins/sidecut-solo/.
function find(): string {
  let root = import.meta.dirname;
  for (;;) {
    if (existsSync(join(root, '.codex-plugin', 'plugin.json'))) return root;
    const repoPlugin = join(root, 'plugins', 'sidecut-solo');
    if (existsSync(join(repoPlugin, '.codex-plugin', 'plugin.json'))) return repoPlugin;
    const parent = dirname(root);
    if (parent === root) throw new Error('Solo plugin root not found');
    root = parent;
  }
}
export const pluginRoot = find();
/** The helper launcher, with forward slashes: sh reads a backslash as an escape, and they read the same in every shell. */
export const launcher = join(pluginRoot, 'scripts', 'solo').replaceAll('\\', '/');
