// Windows only, loaded into every Node process the tests start (NODE_OPTIONS in tests/setup.ts).
// Node starts only .exe files from PATH without a shell, so a test's fake command there is a
// link to node.exe under the command's name. Started under that name, this runs the fake's sh
// script with the call's arguments and exits before Node reads them as its own. In any other
// Node process it does nothing.
const { existsSync, readFileSync } = require('node:fs');
const { relative } = require('node:path');
const { spawnSync } = require('node:child_process');

const config = process.execPath.replace(/\.exe$/i, '.fake.json');
if (config !== process.execPath && existsSync(config)) {
  const { script } = JSON.parse(readFileSync(config, 'utf8'));
  const args = process.argv.slice(1);
  // Node took the first argument for a script and made it absolute; put back what was typed.
  if (args[0]) args[0] = relative(process.cwd(), args[0]).replaceAll('\\', '/');
  // Git for Windows' sh rewrites a command line it is given (globs, braces, quotes), so the
  // arguments travel in the environment and sh rebuilds "$@" from them before running the script.
  const env = { ...process.env, FAKE_ARGC: String(args.length) };
  args.forEach((arg, i) => {
    env[`FAKE_ARG_${i + 1}`] = arg;
  });
  const rebuild =
    'i=1; set --; while [ "$i" -le "$FAKE_ARGC" ]; do eval "set -- \\"\\$@\\" \\"\\$FAKE_ARG_$i\\""; i=$((i + 1)); done; . "$0"';
  const ran = spawnSync('sh', ['-c', rebuild, script.replaceAll('\\', '/')], {
    stdio: 'inherit',
    env,
  });
  process.exit(ran.status ?? 1);
}
