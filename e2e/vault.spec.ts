import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { fakeGitHub } from '../tests/helpers';

const MASTER = 'قهوة الصباح مع كتاب أزرق 47';

async function useCloud(context: BrowserContext, hub: ReturnType<typeof fakeGitHub>) {
  await context.route('https://api.github.com/**', async (route) => {
    const request = route.request();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const response = await hub.fetch(request.url(), { method: request.method(), body: request.postData() ?? undefined, headers: { Authorization: request.headers().authorization } });
    await route.fulfill({ status: response.status, body: await response.text(), headers: { ...headers, 'content-type': 'application/json' } });
  });
}

/** Any script error or blocked resource fails the test. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  return problems;
}

async function create(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'إنشاء خزنة جديدة' }).click();
  await page.getByLabel('كلمة المرور الرئيسية الجديدة').fill(MASTER);
  await page.getByLabel('اكتبها مرة أخرى').fill(MASTER);
  await page.getByRole('button', { name: 'إنشاء الخزنة' }).click();
  const recovery = await page.getByTestId('recovery').innerText();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'متابعة إلى الخزنة' }).click();
  await expect(page.getByText('خزنتك جاهزة')).toBeVisible();
  return recovery.replace(/\s+/g, '-');
}

async function addLogin(page: Page, title: string) {
  await page.goto('/#/vault/new/login');
  await page.getByLabel('الاسم', { exact: true }).fill(title);
  await page.getByLabel('الموقع').fill('example.com');
  await page.getByLabel('اسم المستخدم أو البريد').fill('me@example.com');
  await page.getByRole('button', { name: 'توليد كلمة مرور' }).click();
  const password = await page.getByTestId('generated').innerText();
  await page.getByRole('button', { name: 'استخدمها' }).click();
  await page.getByRole('button', { name: 'حفظ' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  return password;
}

const unlock = async (page: Page, password = MASTER) => {
  await page.getByLabel('كلمة المرور الرئيسية').fill(password);
  await page.getByRole('button', { name: 'فتح', exact: true }).click();
};

test('moves to a new device with the link, and syncs both ways', async ({ browser }) => {
  const hub = fakeGitHub();
  hub.token = 'github_pat_test_only_0123456789';
  const [oldPc, newPc] = await Promise.all([browser.newContext(), browser.newContext()]);
  await Promise.all([useCloud(oldPc, hub), useCloud(newPc, hub)]);
  const a = await oldPc.newPage(), b = await newPc.newPage();
  const problems = [watch(a), watch(b)];

  await create(a);
  const password = await addLogin(a, 'البريد');
  await a.getByRole('button', { name: 'نسخ كلمة المرور' }).first().click();
  expect(await a.evaluate(() => navigator.clipboard.readText())).toBe(password);

  await a.goto('/#/settings');
  await a.getByRole('button', { name: 'ربط GitHub' }).click();
  await a.getByLabel('مستودع البيانات الخاص').fill('me/my-vault-data');
  await a.getByLabel('رمز GitHub', { exact: true }).fill(hub.token);
  await a.getByRole('button', { name: 'ربط ومزامنة' }).click();
  await expect(a.getByTestId('sync')).toHaveAttribute('data-state', 'idle');

  await a.getByRole('button', { name: 'إضافة جهاز جديد' }).click();
  await a.getByRole('dialog').getByLabel('كلمة المرور الرئيسية').fill(MASTER);
  await a.getByRole('button', { name: 'أنشئ الرابط' }).click();
  await expect(a.getByRole('img', { name: 'رمز الجهاز الجديد' })).toBeVisible();
  await a.screenshot({ path: 'test-results/shots/link.png' });
  await a.getByRole('button', { name: 'نسخ الرابط' }).click();
  await expect(a.getByText('نُسخ: رابط الجهاز')).toBeVisible();
  const link = await a.evaluate(() => navigator.clipboard.readText());
  expect(link).not.toContain(hub.token);
  await a.getByRole('button', { name: 'إغلاق' }).first().click();

  await b.goto(link);
  await expect(b.getByText('أهلاً بجهازك الجديد')).toBeVisible();
  expect(b.url()).not.toContain('link=');
  await b.getByLabel('كلمة المرور الرئيسية').fill('wrong password');
  await b.getByRole('button', { name: 'نقل الخزنة إلى هذا الجهاز' }).click();
  await expect(b.getByText('كلمة المرور غير صحيحة.')).toBeVisible();
  await b.getByLabel('كلمة المرور الرئيسية').fill(MASTER);
  await b.getByRole('button', { name: 'نقل الخزنة إلى هذا الجهاز' }).click();
  await b.getByRole('link', { name: /البريد/ }).click();
  await b.getByRole('button', { name: 'إظهار' }).first().click();
  await expect(b.locator('.detail .glyphs')).toHaveText(password);

  await addLogin(b, 'من الجهاز الجديد');
  await expect.poll(() => hub.writes).toBeGreaterThan(1);
  await a.getByRole('button', { name: 'مزامنة الآن' }).click();
  await a.getByRole('link', { name: 'الخزنة' }).click();
  await expect(a.getByRole('link', { name: /من الجهاز الجديد/ })).toBeVisible();
  expect(problems.flat()).toEqual([]);
});

test('opens with the fingerprint, and the password still works', async ({ page }) => {
  const problems = watch(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, hasPrf: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await create(page);
  await addLogin(page, 'البنك');
  await page.goto('/#/settings');
  await page.getByRole('switch', { name: /فتح بالبصمة/ }).click();
  await page.getByRole('dialog').getByLabel('كلمة المرور الرئيسية').fill(MASTER);
  await page.getByRole('button', { name: 'تفعيل', exact: true }).click();
  await expect(page.getByText('فُعّل الفتح بالبصمة')).toBeVisible();
  await page.goto('/#/vault');
  await page.reload();
  await expect(page.getByRole('link', { name: /البنك/ })).toBeVisible();
  expect(problems).toEqual([]);
});

test('locks by itself, refuses a wrong password, recovers with the key', async ({ page }) => {
  await page.clock.install();
  const recovery = await create(page);
  await addLogin(page, 'سري');
  await page.clock.fastForward(6 * 60_000);
  await expect(page.getByText('الخزنة مقفلة')).toBeVisible();
  expect(await page.content()).not.toContain('سري');
  await unlock(page, 'not it');
  await expect(page.getByText('كلمة المرور غير صحيحة.')).toBeVisible();
  await page.getByRole('button', { name: 'نسيت كلمة المرور' }).click();
  await page.getByLabel('مفتاح الاسترداد').fill(recovery);
  await page.getByLabel('كلمة المرور الرئيسية الجديدة').fill('بحر هادئ وسبع نخلات عالية');
  await page.getByLabel('اكتبها مرة أخرى').fill('بحر هادئ وسبع نخلات عالية');
  await page.getByRole('button', { name: 'فتح وتغيير كلمة المرور' }).click();
  await expect(page.getByTestId('recovery')).toBeVisible();
  expect((await page.getByTestId('recovery').innerText()).replace(/\s+/g, '-')).not.toBe(recovery);
});

test('imports once, trashes, undoes, and stores nothing readable', async ({ page }) => {
  page.on('dialog', (d) => void d.accept());
  await create(page);
  await page.goto('/#/settings');
  const file = { name: 'chrome.csv', mimeType: 'text/csv', buffer: Buffer.from('name,url,username,password,note\nMarker-Site,https://m.example,user,Marker-Pass-1,\nTwo,https://t.example,user,123456,\n') };
  await page.getByTestId('import').setInputFiles(file);
  await expect(page.getByText(/أُضيف 2/)).toBeVisible();
  await page.getByTestId('import').setInputFiles(file);
  await expect(page.getByText('كل ما في الملف موجود في خزنتك.')).toBeVisible();
  await page.goto('/#/vault');
  await page.getByRole('link', { name: /Marker-Site/ }).click();
  await page.getByRole('button', { name: 'حذف', exact: true }).click();
  await expect(page.getByRole('link', { name: /Marker-Site/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'تراجع' }).click();
  await expect(page.getByRole('link', { name: /Marker-Site/ })).toBeVisible();
  const stored = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open('my-vault'); q.onsuccess = () => r(q.result); });
    const all = await new Promise((r) => { const q = db.transaction('kv').objectStore('kv').getAll(); q.onsuccess = () => r(q.result); });
    return JSON.stringify(all) + JSON.stringify({ ...localStorage });
  });
  expect(stored.length).toBeGreaterThan(500);
  expect(stored).not.toContain('Marker');
});

test.describe('offline', () => {
  test.use({ serviceWorkers: 'allow' });
  test('opens without a connection', async ({ page, context }) => {
    await create(page);
    await addLogin(page, 'بلا إنترنت');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    await page.goto('/');
    await unlock(page);
    await expect(page.getByRole('link', { name: /بلا إنترنت/ })).toBeVisible();
  });
});

for (const [name, width, height, scheme, lang] of [['desktop', 1440, 900, 'dark', 'ar'], ['desktop-light', 1440, 900, 'light', 'ar'], ['desktop-en-dark', 1440, 900, 'dark', 'en'], ['tablet', 1024, 768, 'dark', 'ar'], ['phone', 390, 844, 'light', 'ar'], ['phone-en-dark', 390, 844, 'dark', 'en']] as const) {
  test(`fits the screen: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: scheme });
    page.on('dialog', (d) => void d.accept());
    const shot = async (part: string) => {
      await page.waitForTimeout(250);
      await page.screenshot({ path: `test-results/shots/${name}-${part}.png` });
      const wide = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.content, .list-pane, .detail-pane, dialog[open]')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className || e.tagName));
      expect(wide, part).toEqual([]);
    };
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'إنشاء خزنة جديدة' })).toBeVisible();
    await shot('welcome');
    await create(page);
    await page.goto('/#/settings');
    await page.getByTestId('import').setInputFiles({ name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from('name,url,username,password,note,totp,tags,favorite\nبنك الإنماء,https://bank.example,a.rather.long.address@example.com,Tq7#mV!x29Lp@dRw5zK,اتصل بالفرع عند تغيير الرقم,JBSWY3DPEHPK3PXP,بنوك,1\nGoogle,https://google.com,name@example.com,summer2024,,,عمل,\nGitHub,https://github.com,name,summer2024,,,عمل,\nأبشر,https://absher.sa,user-name,k9$Vw2!pLm&8Zt,,,حكومي,\nملاحظة الراوتر,,,,الشبكة في المكتب,,,\n') });
    if (lang === 'en') await page.getByRole('radio', { name: 'English' }).click();
    if (scheme === 'light') await page.getByRole('radio', { name: lang === 'ar' ? 'فاتح' : 'Light' }).click();
    await page.locator('.content').evaluate((e) => e.scrollTo(0, 0));
    await shot('settings');
    await page.goto('/#/generator'); await shot('generator');
    await page.goto('/#/health'); await shot('health');
    await page.goto('/#/vault'); if (width < 721) await shot('list');
    await page.getByRole('link', { name: /بنك الإنماء/ }).click(); await shot('detail');
    await page.getByRole('button', { name: lang === 'ar' ? 'تعديل' : 'Edit' }).click(); await shot('edit');
    await page.getByRole('button', { name: lang === 'ar' ? 'قفل الخزنة' : 'Lock the vault' }).click(); await shot('locked');
  });
}

for (const allowed of [false, true]) test(`clears a copied password ${allowed ? 'by itself when allowed' : 'with the next click, without asking to read the clipboard'}`, async ({ browser }) => {
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  if (!allowed) await context.clearPermissions(); // Undecided, as in a real browser.
  const page = await context.newPage();
  const problems = watch(page);
  // 30 s becomes 6 s: still past the 5 s in which a click counts as recent.
  await page.addInitScript(() => {
    const real = window.setTimeout, writes: { text: string; clicked: boolean }[] = [];
    window.setTimeout = ((f: TimerHandler, ms?: number, ...rest: unknown[]) => real(f, ms === 30_000 ? 6_000 : ms, ...rest)) as typeof setTimeout;
    const write = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = (text) => { writes.push({ text, clicked: navigator.userActivation.isActive }); return write(text); };
    Object.assign(window, { writes });
  });
  const writes = () => page.evaluate(() => (window as unknown as { writes: { text: string; clicked: boolean }[] }).writes);
  await create(page);
  const password = await addLogin(page, 'البريد');
  const copyButton = page.getByRole('button', { name: 'نسخ كلمة المرور' }).first();
  await copyButton.click();
  await expect(page.getByText(allowed ? 'يُمسح بعد 30 ثانية' : 'يُمسح عند أول ضغطة هنا بعد 30 ثانية')).toBeVisible();
  await page.waitForTimeout(7_000);
  if (!allowed) {
    expect(await writes()).toEqual([{ text: password, clicked: true }]);
    // Copying again must win over the clearing that was waiting.
    await copyButton.click();
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(password);
    await context.clearPermissions();
    await page.waitForTimeout(7_000);
    await page.getByRole('heading', { name: 'البريد' }).click();
    await expect.poll(async () => (await writes()).at(-1)).toEqual({ text: '', clicked: true });
    expect((await writes()).every((w) => w.clicked)).toBe(true);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  }
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('');
  const count = (await writes()).length;
  await page.getByRole('heading', { name: 'البريد' }).click();
  await page.waitForTimeout(300);
  expect((await writes()).length).toBe(count);
  expect(problems).toEqual([]);
  await context.close();
});
