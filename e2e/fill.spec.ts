import { expect, test, type Page } from '@playwright/test';
import { fillPage, readPage, type FillRequest } from '../src/core/fill';

const LOGIN = { username: 'me@example.com', password: 'S3cret!pass' };
const ORIGIN = 'https://site.example';

async function show(page: Page, html: string) {
  await page.route('https://site.example/**', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html>${html}` }));
  await page.goto(ORIGIN);
}
const run = (page: Page, request: FillRequest = LOGIN, origin = ORIGIN) =>
  page.evaluate(`(${fillPage})(${JSON.stringify(origin)}, ${JSON.stringify(request)})`) as Promise<ReturnType<typeof fillPage>>;
const value = (page: Page, id: string) => page.locator(`#${id}`).inputValue();

test('fills a login form and tells the page about it', async ({ page }) => {
  await show(page, `<input id=search name=search><form><input id=u name=email><input id=p type=password></form><script>window.seen=[];for(const e of document.querySelectorAll('form input'))for(const k of ['input','change'])e.addEventListener(k,()=>seen.push(e.id+k))</script>`);
  expect(await run(page)).toEqual({ username: true, password: true, otp: false });
  expect([await value(page, 'u'), await value(page, 'p'), await value(page, 'search')]).toEqual([LOGIN.username, LOGIN.password, '']);
  expect(await page.evaluate('seen')).toEqual(['uinput', 'uchange', 'pinput', 'pchange']);
});

test('fills nothing if the page changed under the click', async ({ page }) => {
  await show(page, '<input id=u type=email><input id=p type=password>');
  expect(await run(page, LOGIN, 'https://bank.example')).toEqual({ username: false, password: false, otp: false });
  expect(await value(page, 'p')).toBe('');
});

test('ignores hidden traps', async ({ page }) => {
  await show(page, '<form><input id=a type=password style="opacity:0"><input id=b type=password style="width:1px;height:1px;padding:0;border:0"><input id=c type=password style="display:none"><div style="opacity:0"><input id=d type=password></div><input id=u type=email><input id=p type=password></form>');
  await run(page);
  for (const id of ['a', 'b', 'c', 'd']) expect(await value(page, id), id).toBe('');
  expect(await value(page, 'p')).toBe(LOGIN.password);
});

test('handles two-step pages, codes, shadow roots', async ({ page }) => {
  await show(page, '<form><input id=u autocomplete="username webauthn"></form><input id=o autocomplete=one-time-code><div id=h></div><script>h.attachShadow({mode:"open"}).innerHTML="<input id=s type=password>"</script>');
  expect(await run(page, { ...LOGIN, otp: '123456' })).toEqual({ username: true, password: true, otp: true });
  expect(await value(page, 'o')).toBe('123456');
  expect(await value(page, 's')).toBe(LOGIN.password);
});

test('keeps the saved password out of new-password fields, and a new one out of the old field', async ({ page }) => {
  await show(page, '<form><input id=old type=password autocomplete=current-password><input id=n1 type=password autocomplete=new-password><input id=n2 type=password autocomplete=new-password></form>');
  await run(page);
  expect([await value(page, 'old'), await value(page, 'n1')]).toEqual([LOGIN.password, '']);
  await run(page, { password: 'Fresh-1', fresh: true });
  expect([await value(page, 'old'), await value(page, 'n1'), await value(page, 'n2')]).toEqual([LOGIN.password, 'Fresh-1', 'Fresh-1']);
});

test('reads what was typed', async ({ page }) => {
  await show(page, '<form><input id=u name=login value=ali><input id=p type=password value=typed></form>');
  expect(await page.evaluate(`(${readPage})(${JSON.stringify(ORIGIN)})`)).toEqual({ username: 'ali', password: 'typed' });
  expect(await page.evaluate(`(${readPage})('https://other.example')`)).toBeNull();
});
