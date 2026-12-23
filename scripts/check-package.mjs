import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { bundleScreens, COCKPIT_MODULES } from './build.mjs';

const SQUAWK = '@hearsay-tools/squawk';
/** The repository name of Squawk's internal packages. */
const INTERNAL = '@open-mercato/';
const read = file => readFileSync(file, 'utf8');
const files = (dir, pattern) => readdirSync(dir, { recursive: true }).filter(name => pattern.test(name)).sort().map(name => join(dir, name));

/** Every module that a source names: in an import, an export, a type, a dynamic import, `require` or `resolve`. */
export function specifiers(source) {
  const code = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  const found = [...code.matchAll(/(?:\bfrom|\bimport|\b(?:import|require|resolve|mock)\s*\()\s*(['"`])([^'"`\n]+)\1/g)].map(match => match[2]);
  if (/\b(?:import|require)\s*\(\s*(?!['"`])/.test(code)) found.push('<computed>');
  return [...new Set(found)];
}

/** `stable`, `unstable`, or undefined for a path that Squawk does not export. The declarations state it. */
export function entryStability(specifier, squawkRoot) {
  const target = JSON.parse(read(join(squawkRoot, 'package.json'))).exports[specifier.replace(SQUAWK, '.')];
  if (!target) return undefined;
  const declarations = join(squawkRoot, typeof target === 'string' ? target.replace(/\.js$/, '.d.ts') : target.types);
  return existsSync(declarations) ? /^\/\*\* @stability (stable|unstable) \*\//.exec(read(declarations))?.[1] : undefined;
}

/** Why a file of the plugin or of its tests may not import `specifier`, or undefined. */
export function importProblem(specifier, squawkRoot) {
  if (specifier === '<computed>') return 'has a computed import';
  if (specifier === SQUAWK || specifier.startsWith(`${SQUAWK}/`)) {
    const stability = entryStability(specifier, squawkRoot);
    return stability === 'stable' ? undefined : `imports the ${stability ?? 'private'} Squawk entry ${specifier}`;
  }
  return specifier.startsWith(INTERNAL) || specifier.includes('node_modules') ? `imports the private module ${specifier}` : undefined;
}

/** Why a shipped module may not import `specifier`: an install has only the package, Node and Squawk. */
export function shippedImportProblem(specifier, file, dist, squawkRoot) {
  if (specifier.startsWith('.')) {
    const target = resolve(dirname(file), specifier);
    return target.startsWith(dist + sep) && existsSync(target) ? undefined : `imports the missing file ${specifier}`;
  }
  if (file.endsWith('.mjs')) return COCKPIT_MODULES.includes(specifier) ? undefined : `imports ${specifier}, which the cockpit does not supply`;
  if (specifier.startsWith('node:')) return undefined;
  return specifier.startsWith(`${SQUAWK}/`) ? importProblem(specifier, squawkRoot) : `imports ${specifier}, which an install does not have`;
}

/** What Squawk refuses in a package.json, or what would break an install. */
export function manifestProblems(manifest) {
  const problems = ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies']
    .filter(key => manifest[key] && Object.keys(manifest[key]).length > 0)
    .map(key => `package.json has ${key}: ${JSON.stringify(manifest[key])}`);
  for (const script of ['preinstall', 'install', 'postinstall', 'prepare', 'prepublish', 'prepublishOnly', 'prepack', 'postpack']) {
    if (manifest.scripts?.[script]) problems.push(`package.json has the lifecycle script ${script}`);
  }
  if (!manifest.engines?.squawk) problems.push('package.json has no engines.squawk');
  return problems;
}

/** The files of the package outside its known set, a copy of Squawk included. */
export function fileProblems(paths, required) {
  const allowed = /^(?:LICENSE|README\.md|package\.json|dist\/[\w-]+\.(?:js|mjs|css))$/;
  return [
    ...paths.filter(path => !allowed.test(path)).map(path => `the package ships ${path}`),
    ...required.filter(path => !paths.includes(path)).map(path => `the package does not ship ${path}`),
  ];
}

/** The source files in the browser module that are neither a screen nor its constants. */
export function bundleProblems(inputs) {
  const allowed = /^(?:src\/screen\/[\w-]+\.tsx?|src\/constants\.ts|node_modules\/@hearsay-tools\/squawk\/dist\/contract\/pure\/[\w-]+\.js)$/;
  return inputs.filter(input => !allowed.test(input)).map(input => `components.mjs contains ${input}`);
}

async function problems(root) {
  const squawk = join(root, 'node_modules', SQUAWK);
  const dist = join(root, 'dist');
  const manifest = JSON.parse(read(join(root, 'package.json')));
  const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: root, encoding: 'utf8' }));
  const name = file => relative(root, file);
  const checkImports = (list, problemOf) => list.flatMap(file =>
    specifiers(read(file)).map(specifier => problemOf(specifier, file)).filter(Boolean).map(problem => `${name(file)} ${problem}`));
  return [
    ...manifestProblems(manifest),
    ...fileProblems(pack.files.map(file => file.path), ['LICENSE', 'README.md', 'package.json', 'dist/index.js', 'dist/components.mjs', 'dist/components.css']),
    ...checkImports([...files(join(root, 'src'), /\.tsx?$/), ...files(join(root, 'test'), /(?<!check-package\.test)\.tsx?$/)], specifier => importProblem(specifier, squawk)),
    ...checkImports(files(dist, /\.m?js$/), (specifier, file) => shippedImportProblem(specifier, file, dist, squawk)),
    ...bundleProblems((await bundleScreens()).inputs),
  ];
}

if (import.meta.main) {
  const found = await problems(resolve(import.meta.dirname, '..'));
  for (const problem of found) console.error(problem);
  if (found.length > 0) process.exit(1);
  console.log('The package has stable Squawk imports only, no runtime dependency and no copy of Squawk.');
}
