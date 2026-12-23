import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const USAGE = `Runs the server, screen and browser tests with another Squawk, and with a packed plugin.

  npm run test:compat -- --squawk <version> [--plugin <package>]

  --squawk <version>   a version or tag of @hearsay-tools/squawk on npm, such as nightly
  --plugin <package>   the plugin to test in place of the local build: an npm package such as
                       @hearsay-tools/squawk-plugin-webhooks@1.0.0, or the path of a .tgz file

It replaces Squawk in node_modules. Run npm ci to go back to the version of the lockfile.`;

const root = resolve(import.meta.dirname, '..');
const run = (command, args, env = {}) => execFileSync(command, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });

/** Unpacks the package inside this folder, so that its Squawk imports find node_modules. */
function unpack(spec) {
  const folder = join(root, '.compat');
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder);
  execFileSync('npm', ['pack', spec, '--ignore-scripts', '--pack-destination', folder], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
  const [file] = readdirSync(folder);
  execFileSync('tar', ['-xzf', file], { cwd: folder });
  return join(folder, 'package');
}

const { values } = parseArgs({ options: { squawk: { type: 'string' }, plugin: { type: 'string' }, help: { type: 'boolean' } } });
if (values.help || !values.squawk) {
  console.log(USAGE);
  process.exit(values.help ? 0 : 64);
}
run('npm', ['install', '--no-save', '--no-audit', '--no-fund', '--ignore-scripts', `@hearsay-tools/squawk@${values.squawk}`]);
console.log(`Squawk ${JSON.parse(readFileSync(join(root, 'node_modules/@hearsay-tools/squawk/package.json'), 'utf8')).version}`);
const env = values.plugin ? { PLUGIN_DIR: unpack(values.plugin) } : {};
if (!values.plugin) run('npm', ['run', 'build']);
run('npx', ['vitest', 'run'], env);
run('npx', ['playwright', 'test'], env);
