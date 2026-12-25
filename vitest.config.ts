import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

/** The tests run the built modules, the files that a user installs. `npm test` builds them first. `hsq plugins compat --plugin` sets another plugin folder. */
const plugin = join(process.env.HSQ_PLUGIN_DIR ?? import.meta.dirname, 'dist');

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias: { plugin } },
        test: { name: 'server', environment: 'node', include: ['test/**/*.test.ts'], testTimeout: 30_000 },
      },
      {
        resolve: { alias: { plugin } },
        test: {
          name: 'screen', environment: 'jsdom', include: ['test/**/*.test.tsx'],
          // Node and Vitest resolve react-router to different files. Inlined, the test kit shares the copy of the tests.
          server: { deps: { inline: [/\/node_modules\/@hearsay-tools\/squawk\//] } },
        },
      },
    ],
  },
});
