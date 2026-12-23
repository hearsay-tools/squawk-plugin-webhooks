import { join } from 'node:path';
import { expect, it } from 'vitest';
import { bundleProblems, fileProblems, importProblem, manifestProblems, shippedImportProblem, specifiers } from '../scripts/check-package.mjs';

/** The rules of `npm run check:package`, against the installed Squawk. */
const root = join(import.meta.dirname, '..');
const squawk = join(root, 'node_modules/@hearsay-tools/squawk');
const dist = join(process.env.PLUGIN_DIR ?? root, 'dist');

it('finds every module that a source names, and a computed import', () => {
  expect(specifiers(`
    import setup, { type A } from './a.ts';
    import"side-effect";export*from"b";
    export type { C } from 'c';
    type D = import('d').D;
    // import 'a comment'
    /** import('another comment') */
    const e = await import("e");
  `)).toEqual(['./a.ts', 'side-effect', 'b', 'c', 'd', 'e']);
  expect(specifiers('await import(name)')).toEqual(['<computed>']);
});

it.each([
  ['@hearsay-tools/squawk/plugin', undefined],
  ['@hearsay-tools/squawk/plugin/contract/attention-constants', undefined],
  ['@hearsay-tools/squawk/plugin/runtime', 'imports the unstable Squawk entry @hearsay-tools/squawk/plugin/runtime'],
  ['@hearsay-tools/squawk/plugin/contract', 'imports the unstable Squawk entry @hearsay-tools/squawk/plugin/contract'],
  ['@hearsay-tools/squawk', 'imports the private Squawk entry @hearsay-tools/squawk'],
  ['@hearsay-tools/squawk/dist/runs/store.js', 'imports the private Squawk entry @hearsay-tools/squawk/dist/runs/store.js'],
  ['../node_modules/@hearsay-tools/squawk/dist/index.js', 'imports the private module ../node_modules/@hearsay-tools/squawk/dist/index.js'],
  ['@open-mercato/cezar-contract', 'imports the private module @open-mercato/cezar-contract'],
])('judges the import of %s in the source', (specifier, problem) => {
  expect(importProblem(specifier, squawk)).toBe(problem);
});

it.each([
  ['node:fs', 'index.js', undefined],
  ['./saved.js', 'index.js', undefined],
  ['@hearsay-tools/squawk/plugin/cli', 'index.js', undefined],
  ['react', 'components.mjs', undefined],
  ['./gone.js', 'index.js', 'imports the missing file ./gone.js'],
  ['../src/saved.ts', 'index.js', 'imports the missing file ../src/saved.ts'],
  ['zod', 'index.js', 'imports zod, which an install does not have'],
  ['react-dom', 'components.mjs', 'imports react-dom, which the cockpit does not supply'],
])('judges the import of %s in the shipped %s', (specifier, file, problem) => {
  expect(shippedImportProblem(specifier, join(dist, file), dist, squawk)).toBe(problem);
});

it('refuses a runtime dependency, a lifecycle script and a missing version range', () => {
  const engines = { squawk: '^1.0.0' };
  expect(manifestProblems({ engines, devDependencies: { '@hearsay-tools/squawk': '1.0.0' } })).toEqual([]);
  expect(manifestProblems({ dependencies: { '@hearsay-tools/squawk': '1.0.0' }, scripts: { prepare: 'x' } })).toEqual([
    'package.json has dependencies: {"@hearsay-tools/squawk":"1.0.0"}',
    'package.json has the lifecycle script prepare',
    'package.json has no engines.squawk',
  ]);
});

it('refuses a copy of Squawk in the package or in the browser module', () => {
  expect(fileProblems(['README.md', 'dist/index.js', 'dist/node_modules/@hearsay-tools/squawk/package.json'], ['dist/index.js', 'dist/components.css'])).toEqual([
    'the package ships dist/node_modules/@hearsay-tools/squawk/package.json',
    'the package does not ship dist/components.css',
  ]);
  const squawkFile = (path: string) => `node_modules/@hearsay-tools/squawk/dist/${path}`;
  expect(bundleProblems(['src/screen/components.tsx', 'src/constants.ts', squawkFile('contract/pure/attention-constants.js'), squawkFile('contract/index.js')]))
    .toEqual([`components.mjs contains ${squawkFile('contract/index.js')}`]);
});
