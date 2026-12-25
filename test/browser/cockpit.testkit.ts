import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { startPluginTestCockpit } from '@hearsay-tools/squawk/plugin/test';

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

/** The installed Squawk with this plugin, and one receiver. */
export async function startCockpit() {
  const receiver = await startReceiver();
  try {
    const cockpit = await startPluginTestCockpit();
    return { ...cockpit, receiver, close: async () => { receiver.close(); await cockpit.close(); } };
  } catch (error) {
    receiver.close();
    throw error;
  }
}
export type Cockpit = Awaited<ReturnType<typeof startCockpit>>;
