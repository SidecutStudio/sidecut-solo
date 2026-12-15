import { accessSync, constants, readFileSync, realpathSync, statSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join } from 'node:path';

// Inspect installed metadata only. Never start an executable supplied by a project.
function version(path: string, name: string) {
  const cellar = path.match(/\/Cellar\/agent-browser\/([\d._]+)\//);
  if (name === 'agent-browser' && cellar) return cellar[1];
  let directory = dirname(path);
  for (let i = 0; i < 4; i++) {
    try {
      const file = join(directory, 'package.json');
      const info = statSync(file);
      if (info.isFile() && info.size < 256000) {
        const pkg = JSON.parse(readFileSync(file, 'utf8'));
        if (
          pkg.name === (name === 'playwright-cli' ? '@playwright/cli' : name) &&
          typeof pkg.version === 'string' &&
          /^\d+\.\d+\.\d+[-+.\w]*$/.test(pkg.version)
        )
          return pkg.version;
      }
    } catch {}
    directory = dirname(directory);
  }
  return null;
}
export function browserCapabilities(search = process.env.PATH ?? '') {
  const directories = search.split(delimiter).filter((dir) => isAbsolute(dir));
  const drivers = ['agent-browser', 'playwright-cli'].map((name) => {
    for (const directory of directories) {
      for (const suffix of process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : ['']) {
        try {
          const path = realpathSync(join(directory, name + suffix));
          if (!statSync(path).isFile()) continue;
          accessSync(path, constants.X_OK);
          return { name, available: true, version: version(path, name), path };
        } catch {}
      }
    }
    return { name, available: false, version: null, path: null };
  });
  return {
    drivers,
    launchVerified: false,
    next: drivers.some((d) => d.available)
      ? 'Confirm the selected driver can open the intended browser before a walkthrough.'
      : 'No supported driver found on the absolute PATH. Check the host installation.',
  };
}
