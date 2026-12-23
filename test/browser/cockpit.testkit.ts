import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '../..');
/** The plugin folder that Squawk installs: this one, or the package that scripts/compat.mjs unpacked. */
export const pluginDir = process.env.PLUGIN_DIR ?? root;

/** One request that the receiver got. */
export interface Received { headers: IncomingHttpHeaders; body: Record<string, unknown> }

/** A webhook endpoint on this host. It answers 204 to each POST. */
async function startReceiver() {
  const received: Received[] = [];
  const server = createServer((request, response) => {
    let text = '';
    request.setEncoding('utf8').on('data', (chunk: string) => { text += chunk; }).on('end', () => {
      received.push({ headers: request.headers, body: JSON.parse(text) as Record<string, unknown> });
      response.writeHead(204).end();
    });
  });
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  return { received, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`, close: () => { server.closeAllConnections(); server.close(); } };
}

/** An agent that has a login and fails each turn, so that a task runs, ends and changes its status with no model. */
const FAILING_AGENT = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes('--version')) console.log('2.1.0 (Claude Code)');
else if (args[0] === 'auth') console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai' }));
else process.exit(1);
`;

/** The cockpit prints its address when it listens. Each wait of the start has a limit below the one of the test, so that a start that hangs still cleans up. */
function address(child: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = '';
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      const url = /cockpit → (http:\/\/127\.0\.0\.1:\d+)/.exec(output)?.[1];
      if (url) { clearTimeout(limit); resolve(url); }
    };
    child.stdout!.on('data', read);
    child.stderr!.on('data', read);
    const limit = setTimeout(() => { reject(new Error(`hsq serve printed no address in 30 seconds:\n${output}`)); }, 30_000);
    child.once('exit', code => { clearTimeout(limit); reject(new Error(`hsq serve ended with ${code}:\n${output}`)); });
  });
}

/**
 * The published Squawk of node_modules, installed again in a temporary folder, with an empty home, the
 * plugin installed from its folder, one project and one receiver.
 */
export async function startCockpit() {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'webhooks-browser-'));
  const [home, repo, squawk, agent] = ['home', 'shop', 'squawk', 'claude'].map(name => join(dir, name)) as [string, string, string, string];
  for (const folder of [home, repo, squawk]) mkdirSync(folder);
  const cleanups = [() => { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }];
  const close = async () => { for (const cleanup of cleanups.reverse()) await cleanup(); };
  try {
    const { version } = JSON.parse(readFileSync(join(root, 'node_modules/@hearsay-tools/squawk/package.json'), 'utf8')) as { version: string };
    writeFileSync(join(squawk, 'package.json'), '{ "private": true }');
    execFileSync('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', '--prefer-offline', `@hearsay-tools/squawk@${version}`], { cwd: squawk, stdio: 'pipe', timeout: 90_000 });
    // A Squawk before hearsay-tools/squawk#5749 has a bundled copy, which keeps the command and skips the plugin.
    rmSync(join(squawk, 'node_modules/@hearsay-tools/squawk/dist/features/webhooks'), { recursive: true, force: true });

    writeFileSync(agent, FAILING_AGENT);
    chmodSync(agent, 0o755);
    // Nothing of a Squawk that runs on this host, and no login of the user, reaches the cockpit.
    const env = {
      PATH: process.env.PATH, TMPDIR: tmpdir(), HOME: home, HSQ_HOME: home, CEZ_HOME: home, HSQ_CLAUDE_BIN: agent,
      GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com',
    };
    const hsq = join(squawk, 'node_modules/@hearsay-tools/squawk/dist/hsq.js');
    execFileSync(process.execPath, [hsq, 'plugins', 'install', pluginDir, '--yes'], { cwd: dir, env, stdio: 'pipe', timeout: 30_000 });
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo, env });
    execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'Start'], { cwd: repo, env });

    const receiver = await startReceiver();
    cleanups.push(receiver.close);
    const server = spawn(process.execPath, [hsq, 'serve', '--repo', repo, '--port', '0', '--no-open'], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const ended = new Promise(resolve => { server.once('exit', resolve); });
    cleanups.push(async () => {
      server.kill();
      const force = setTimeout(() => { server.kill('SIGKILL'); }, 10_000);
      await ended;
      clearTimeout(force);
    });
    const origin = await address(server);
    const get = async (path: string) => {
      const response = await fetch(`${origin}/api/v1${path}`, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`GET ${path} answered ${response.status}.`);
      return await response.json() as unknown;
    };
    const { projects } = await get('/projects') as { projects: Array<{ id: string }> };
    return { origin, project: projects[0]!.id, squawkVersion: version, receiver, get, close };
  } catch (error) {
    await close();
    throw error;
  }
}
export type Cockpit = Awaited<ReturnType<typeof startCockpit>>;
