// Bundles src/capture/capture-styles.ts with the design-capture engine installed from engines.json
// under src/engines/ into plugins/sidecut-solo/scripts/capture-styles.cjs.
// Playwright stays external: the script resolves playwright-core or playwright at runtime from the
// caller's project or PLAYWRIGHT_PATH. `--check` fails when the committed bundle differs.

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildSync } from 'esbuild';
import { packagesOf } from './bundled-packages.ts';

const outPath = join('plugins', 'sidecut-solo', 'scripts', 'capture-styles.cjs');
const check = process.argv.includes('--check');

function licence(name: string, dir: string): string {
  const files = readdirSync(dir)
    .filter((file) => /^(licen[cs]e|copying)/i.test(file) && statSync(join(dir, file)).isFile())
    .sort();
  if (files.length > 0)
    return files.map((file) => readFileSync(join(dir, file), 'utf8').trim()).join('\n\n');
  const named = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).license;
  if (typeof named !== 'string')
    throw new Error(`${name} has neither a licence file nor a license field.`);
  return `Licensed under ${named}.`;
}

// Not minified, so a reader sees what runs. The functions the collector hands to page.evaluate run
// in Chromium as written, so nothing may rename or wrap them (no keepNames).
const built = buildSync({
  entryPoints: [join('src', 'capture', 'capture-styles.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['playwright-core', 'playwright'],
  legalComments: 'none',
  outfile: outPath,
  write: false,
  metafile: true,
});

const output = built.outputFiles?.[0];
if (!output || !built.metafile) throw new Error(`esbuild wrote nothing for ${outPath}.`);

const packages = packagesOf(Object.keys(built.metafile.inputs));
for (const forbidden of ['playwright-core', 'playwright']) {
  if (packages.has(forbidden))
    throw new Error(`capture-styles.ts would bundle ${forbidden}; it must stay external.`);
}

const notices = [...packages]
  .map(([pkg, dir]) => {
    const { version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    return `${pkg}@${version}\n\n${licence(pkg, dir)}`;
  })
  .join('\n\n---\n\n');

const head = [
  '// Built from src/capture/capture-styles.ts by scripts/build-capture.ts; edit the source, not this file.',
  ...(notices
    ? [`/*\nBundled packages and their licences:\n\n${notices.replaceAll('*/', '* /')}\n*/`]
    : []),
  '',
].join('\n');

const contents = Buffer.concat([Buffer.from(head), Buffer.from(output.contents)]);
if (check) {
  if (!existsSync(outPath) || !readFileSync(outPath).equals(contents))
    throw new Error(`${outPath} is stale; run npm run build and commit it.`);
} else {
  writeFileSync(outPath, contents);
}
