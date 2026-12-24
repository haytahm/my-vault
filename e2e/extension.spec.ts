import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import { newItem } from '../src/core/model';
import { VaultStore } from '../src/core/store';
import { fakeGitHub, memoryStorage } from '../tests/helpers';

const MASTER = 'extension test 41 lanterns';
const PASSWORD = 'Neon#Blue-7291';

test('links, fills only the right site, saves back, and locks', async () => {
  const hub = fakeGitHub();
  const token = (hub.token = 'test-token-0123456789012345');
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (c) => { body += c; }).on('end', async () => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, x-github-api-version', 'access-control-allow-methods': '*' };
      if (request.method === 'OPTIONS') return response.writeHead(204, headers).end();
      const answer = await hub.fetch(`https://api.github.com${request.url}`, { method: request.method, body: body || undefined, headers: { Authorization: request.headers.authorization ?? '' } });
      response.writeHead(answer.status, headers).end(await answer.text());
    });
  }).listen(0);
  const cloud = `http://localhost:${(server.address() as AddressInfo).port}`;

  // The person's first device, run here directly.
  const realFetch = globalThis.fetch;
  globalThis.fetch = hub.fetch as typeof fetch;
  const pc = new VaultStore(memoryStorage(), 1e8);
  await pc.init(); await pc.create(MASTER);
  await pc.addItems([
    newItem('login', { title: 'بنكي', url: 'https://bank.example', username: 'me@bank.example', password: PASSWORD, favorite: true, totp: 'JBSWY3DPEHPK3PXP' }),
    newItem('login', { title: 'بنكي للأعمال', url: 'https://business.bank.example', username: 'work', password: 'other' }),
    newItem('login', { title: 'متجر', url: 'https://shop.example', username: 'buyer', password: 'shop-pass' })]);
  await pc.connect({ owner: 'me', repo: 'data', token });
  const link = `https://app.example/#link=${await pc.makeLink(MASTER)}`;

  // A copy that talks to the test cloud. A test cannot press the toolbar icon, which is what
  // gives access to the open page, so this copy alone gets that access from its manifest.
  const folder = mkdtempSync(join(tmpdir(), 'my-vault-ext-'));
  const profile = mkdtempSync(join(tmpdir(), 'my-vault-profile-'));
  cpSync('dist-ext', folder, { recursive: true });
  const manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'));
  expect(manifest.host_permissions).toBeUndefined();
  expect(manifest.content_scripts).toBeUndefined();
  manifest.host_permissions = ['https://*/*'];
  manifest.content_security_policy.extension_pages = manifest.content_security_policy.extension_pages.replace('https://api.github.com', cloud);
  writeFileSync(join(folder, 'manifest.json'), JSON.stringify(manifest));
  for (const name of [...readdirSync(join(folder, 'assets')).map((f) => join('assets', f)), 'background.js'].filter((f) => f.endsWith('.js'))) {
    const path = join(folder, name);
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll('https://api.github.com', cloud));
  }

  const context = await chromium.launchPersistentContext(profile, { channel: process.env.CI ? 'chromium' : 'msedge', viewport: { width: 900, height: 760 }, args: [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`] });
  try {
    const form = '<!doctype html><form><input id=u name=email type=email><input id=p type=password></form>';
    for (const site of ['bank.example', 'bank.example.evil.test', 'new.example']) await context.route(`https://${site}/**`, (r) => r.fulfill({ contentType: 'text/html', body: form }));
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const base = worker.url().replace('background.js', 'popup.html');
    const tabId = (url: string) => worker.evaluate(async (u) => (await chrome.tabs.query({ url: `${u}/*` }))[0].id, url);
    const popupFor = async (url: string) => { const p = await context.newPage(); await p.goto(`${base}?tab=${await tabId(url)}`); return p; };
    const [bank, fake, fresh] = await Promise.all(['https://bank.example', 'https://bank.example.evil.test', 'https://new.example'].map(async (url) => { const p = await context.newPage(); await p.goto(url); return p; }));

    const popup = await popupFor('https://bank.example');
    const problems: string[] = [];
    popup.on('pageerror', (e) => problems.push(e.message));
    popup.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
    await popup.screenshot({ path: 'test-results/shots/ext-setup.png' });
    await popup.getByLabel('رابط الجهاز').fill(link);
    await popup.getByLabel('كلمة المرور الرئيسية').fill(MASTER);
    await popup.getByRole('button', { name: 'ربط', exact: true }).click();
    await expect(popup.getByRole('button', { name: 'تعبئة بنكي', exact: true })).toBeVisible();
    await expect(popup.getByRole('button', { name: 'تعبئة بنكي للأعمال' })).toBeVisible();
    await expect(popup.getByText('متجر')).toHaveCount(0);
    await popup.screenshot({ path: 'test-results/shots/ext-list.png' });
    await popup.getByRole('button', { name: 'تعبئة بنكي', exact: true }).click();
    await expect(bank.locator('#p')).toHaveValue(PASSWORD);
    await expect(bank.locator('#u')).toHaveValue('me@bank.example');
    // Copying, then the background clears the clipboard (its timer is brought forward here).
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://bank.example' });
    const clipboard = async () => { await bank.bringToFront(); return bank.evaluate(() => navigator.clipboard.readText()); };
    await popup.bringToFront();
    await popup.getByRole('button', { name: 'نسخ كلمة مرور بنكي', exact: true }).click();
    await expect.poll(clipboard).toBe(PASSWORD);
    await expect.poll(() => worker.evaluate(async () => !!(await chrome.alarms.get('clipboard')))).toBe(true);
    await worker.evaluate(() => chrome.alarms.create('clipboard', { when: Date.now() + 200 }));
    await expect.poll(clipboard, { timeout: 15_000 }).not.toContain(PASSWORD);
    await popup.bringToFront();
    await popup.getByLabel('بحث').fill('متجر');
    await expect(popup.getByRole('button', { name: 'تعبئة متجر' })).toBeDisabled();
    await popup.close();

    // Opened again without the password; a look-alike address is offered nothing.
    const trap = await popupFor('https://bank.example.evil.test');
    await expect(trap.getByText(/لا يوجد حساب محفوظ لهذا العنوان/)).toBeVisible();
    await expect(trap.getByRole('button', { name: /^تعبئة/ })).toHaveCount(0);
    await trap.screenshot({ path: 'test-results/shots/ext-trap.png' });
    await expect(fake.locator('#p')).toHaveValue('');
    await trap.close();

    // A new login made on the page reaches the cloud even though the window closes at once.
    const add = await popupFor('https://new.example');
    await add.getByRole('button', { name: 'احفظ حساباً لهذا الموقع' }).click();
    await add.getByLabel('اسم المستخدم أو البريد').fill('ali@new.example');
    await add.getByRole('button', { name: 'توليد كلمة مرور' }).click();
    await add.screenshot({ path: 'test-results/shots/ext-add.png' });
    await add.getByRole('button', { name: 'حفظ وكتابتها في الصفحة' }).click();
    await expect(fresh.locator('#p')).not.toHaveValue('');
    await add.close();
    const made = await fresh.locator('#p').inputValue();
    await expect.poll(async () => { await pc.sync(); return Object.values(pc.get().data.items).find((i) => i.title === 'new.example')?.password; }).toBe(made);

    // Only encrypted data on disk, and locking forgets the key.
    const locked = await popupFor('https://bank.example');
    await locked.getByRole('button', { name: 'المولّد' }).click();
    await locked.screenshot({ path: 'test-results/shots/ext-generator.png' });
    await locked.getByRole('button', { name: 'رجوع' }).click();
    await locked.getByRole('button', { name: 'قفل' }).click();
    await expect(locked.getByText('الخزنة مقفلة')).toBeVisible();
    expect(await worker.evaluate(() => chrome.storage.session.get())).toEqual({});
    expect(await locked.content()).not.toContain('me@bank.example');
    expect(problems).toEqual([]);
  } finally {
    await context.close();
    globalThis.fetch = realFetch;
    server.close();
    pc.lock();
    for (const path of [folder, profile]) rmSync(path, { recursive: true, force: true, maxRetries: 5 });
  }
});
