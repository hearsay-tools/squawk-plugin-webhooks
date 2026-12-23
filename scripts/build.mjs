import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { build, transform } from 'esbuild';
import { compile } from 'tailwindcss';

const root = resolve(import.meta.dirname, '..');
const screens = join(root, 'src/screen');
const read = file => readFileSync(file, 'utf8');

/** The cockpit import map has these four modules and no other. */
export const COCKPIT_MODULES = ['react', 'react/jsx-runtime', 'react-router', '@hearsay-tools/squawk/cockpit-kit'];

/** The settings field and the dialog as one browser module, with the list of the files in it. */
export async function bundleScreens() {
  const { metafile, outputFiles } = await build({
    absWorkingDir: root, entryPoints: ['src/screen/components.tsx'], write: false, metafile: true, bundle: true, minify: true,
    platform: 'browser', format: 'esm', target: 'es2022', jsx: 'automatic', external: COCKPIT_MODULES,
  });
  return { code: outputFiles[0].text, inputs: Object.keys(metafile.inputs) };
}

/** Every word of the screen source that can be a class name. */
function candidates() {
  const words = new Set();
  for (const name of readdirSync(screens).sort()) {
    const source = read(join(screens, name));
    // Split on each quote on its own: quotes inside a class name are significant.
    for (const delimiter of [/[\s"]+/, /[\s']+/, /[\s`]+/]) {
      for (const word of source.split(delimiter)) if (word) words.add(word);
    }
  }
  return [...words];
}

/** The utility classes of the screens. The scope keeps them off the rest of the cockpit. */
export async function compileStyles() {
  const theme = [read(fileURLToPath(import.meta.resolve('tailwindcss/theme.css'))), read(join(import.meta.dirname, 'cockpit-theme.css'))]
    .join('\n').replace(/@theme[^{}]*\{/g, '@theme reference {');
  const compiler = await compile(`${theme}\n@layer utilities { @tailwind utilities; }`);
  const { code } = await transform(compiler.build(candidates()), { loader: 'css', minify: true, legalComments: 'none' });
  if (code.includes(':root')) throw new Error('The screens cannot redefine the tokens of the cockpit.');
  return `@scope ([data-slot="plugin-screen-host"], [data-slot="plugin-component-host"]){${code.trim()}}`;
}

if (import.meta.main) {
  const dist = join(root, 'dist');
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist);
  execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.build.json'], { cwd: root, stdio: 'inherit' });
  writeFileSync(join(dist, 'components.mjs'), (await bundleScreens()).code);
  writeFileSync(join(dist, 'components.css'), await compileStyles());
}
