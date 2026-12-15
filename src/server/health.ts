import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function pluginHealth(
  root: string,
  running: { name: string; version: string },
  required: string[],
  runtimeIssue = '',
) {
  const issues: string[] = [];
  let installedVersion: string | null = null;
  try {
    const disk = JSON.parse(readFileSync(join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
    if (typeof disk.version === 'string') installedVersion = disk.version;
    if (disk.name !== running.name || installedVersion !== running.version)
      issues.push('The installed plugin differs from the running server.');
  } catch {
    issues.push('The manifest for this running version is missing or unreadable.');
  }
  for (const file of required) {
    try {
      const info = statSync(join(root, 'scripts', file));
      if (info.isFile() && info.size > 0) continue;
    } catch {}
    issues.push('Missing or empty plugin file ' + file + '.');
  }
  if (runtimeIssue) issues.push(runtimeIssue);
  return {
    name: running.name,
    runningVersion: running.version,
    installedVersion,
    healthy: issues.length === 0,
    issues,
    recovery: issues.length
      ? 'Reload plugins or restart this MCP session. If that fails, repair the installation.'
      : null,
  };
}
