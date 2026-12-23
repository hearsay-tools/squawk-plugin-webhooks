import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { pluginDir, startCockpit, type Cockpit } from './cockpit.testkit.ts';

/** The installed plugin in a published Squawk: settings, task option, deliveries, badge and dialog. Each test uses what the one before it left. */
test.describe.configure({ mode: 'serial' });

const TOKEN = 'browser-test-token';
let cockpit: Cockpit;
let taskPath: string;
test.beforeAll(async () => {
  test.setTimeout(180_000);
  cockpit = await startCockpit();
});
test.afterAll(async () => { await cockpit?.close(); });

const open = (page: Page, path: string) => page.goto(`${cockpit.origin}/p/${cockpit.project}${path}`);
const events = () => cockpit.receiver.received.map(({ body }) => body.event);
const badge = (page: Page) => page.locator('[data-slot="run-title-row"] [data-slot="notifying-status"]');
const dialog = (page: Page) => page.locator('[data-slot="handoff-dialog"]');

interface Health {
  capabilities: Record<string, unknown>;
  plugins: { loaded: Array<{ name: string; source: string; version?: string }>; failed: unknown[] };
}

test('Squawk loads Webhooks from the installed plugin and skips no plugin', async () => {
  const { capabilities, plugins } = await cockpit.get('/health') as Health;
  const { version } = JSON.parse(readFileSync(join(pluginDir, 'package.json'), 'utf8')) as { version: string };
  expect(plugins.failed).toEqual([]);
  expect(plugins.loaded.filter(({ name }) => name.includes('webhooks'))).toEqual([
    expect.objectContaining({ name: 'squawk-plugin-webhooks', source: 'installed', version }),
  ]);
  expect(capabilities.webhooks).toBe(true);
});

test('the settings field saves a webhook, sends a test and never shows the token', async ({ page }) => {
  await open(page, '/settings');
  await page.getByRole('button', { name: 'Add webhook' }).click();
  const form = page.getByRole('form', { name: 'New webhook' });
  await form.getByLabel('Name').fill('Team bot');
  await form.getByLabel('URL').fill(cockpit.receiver.url);
  await form.getByLabel('Token').fill(TOKEN);
  await form.getByRole('button', { name: 'Create' }).click();

  const card = page.locator('[data-slot="webhook-card"]');
  await expect(card).toContainText('Team bot');
  await card.getByRole('button', { name: 'Send test' }).click();
  await expect(card.getByRole('status')).toHaveText('Delivered (HTTP 204).');
  expect(events()).toEqual(['task.test']);

  await page.reload();
  await card.locator('[data-action="webhook-toggle"]').click();
  await expect(card.getByLabel('Token')).toHaveAttribute('placeholder', /^Token set/);
  await expect(card.getByLabel('Token')).toHaveValue('');
  expect(await page.content()).not.toContain(TOKEN);
});

test('a task that starts with the option on delivers its status and shows the badge', async ({ page }) => {
  cockpit.receiver.received.length = 0;
  await open(page, '/new');
  await page.getByRole('textbox', { name: 'Describe a task for the agent' }).fill('Say hello');
  await page.getByRole('switch', { name: 'Worktree' }).click();
  await page.getByRole('switch', { name: 'Notify webhook' }).click();
  await page.getByRole('button', { name: 'Start task' }).click();
  await page.waitForURL(/\/tasks\/[0-9a-f-]{36}/);
  taskPath = new URL(page.url()).pathname.replace(`/p/${cockpit.project}`, '');
  await expect(badge(page)).toHaveAttribute('aria-label', 'Notifying Team bot');
  await expect(page.locator('[data-slot="task-row-notify"]')).toBeVisible();

  await expect.poll(events).toEqual(['task.subscribed', 'task.status']);
  const runId = taskPath.split('/')[2]!;
  const url = `${cockpit.origin}/p/${cockpit.project}${taskPath}`;
  expect(cockpit.receiver.received[1]).toMatchObject({
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: { event: 'task.status', state: 'failed', status: 'failed', seq: 2, projectId: cockpit.project, runId, url, webhook: { name: 'Team bot' }, task: { id: runId, notify: true } },
  });
});

test('the dialog hands a task off with a note after the deliveries stopped', async ({ page }) => {
  cockpit.receiver.received.length = 0;
  await open(page, taskPath);
  const menu = page.locator('[data-slot="run-title-row"]').getByRole('button', { name: 'Run actions' });
  await menu.click();
  await page.getByRole('menuitem', { name: 'Stop notifying' }).click();
  await expect(badge(page)).toHaveCount(0);

  await menu.click();
  await page.getByRole('menuitem', { name: 'Hand off to webhook…' }).click();
  await expect(dialog(page)).toContainText('Team bot will start receiving');
  await dialog(page).getByLabel('Note').fill('Take over from here');
  await dialog(page).getByRole('button', { name: 'Hand off' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(badge(page)).toHaveAttribute('aria-label', 'Notifying Team bot');
  await expect(page.locator('[data-icon="handoff"]').filter({ hasText: 'Take over from here' })).toContainText('Handed off to webhook');
  await expect.poll(events).toEqual(['task.subscribed']);
  expect(cockpit.receiver.received[0]!.body.message).toBe('Take over from here');
});

test('the dialog and the settings field fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page, taskPath);
  await page.locator('[data-slot="mobile-top-bar"]').getByRole('button', { name: 'Run actions' }).click();
  await page.getByText('Send a note…').click();
  const send = dialog(page).getByRole('button', { name: 'Send note' });
  await expect(send).toBeInViewport({ ratio: 1 });
  expect((await send.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await open(page, '/settings');
  await page.locator('[data-action="webhook-toggle"]').click();
  await expect(page.getByLabel('URL')).toHaveValue(cockpit.receiver.url);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
