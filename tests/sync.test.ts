import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromBase64, fromUtf8 } from '../src/core/bytes';
import { newItem } from '../src/core/model';
import { VaultStore } from '../src/core/store';
import { fakeGitHub, memoryStorage } from './helpers';

const target = { owner: 'me', repo: 'data', token: 'good' };
let hub: ReturnType<typeof fakeGitHub>;
beforeEach(() => { hub = fakeGitHub(); vi.stubGlobal('fetch', hub.fetch); });

// Close every device after its test, so no late sync reaches the next test's cloud.
const open: VaultStore[] = [];
afterEach(async () => { for (const s of open.splice(0)) { await s.sync(); s.lock(); } });

const device = async (storage = memoryStorage()) => { const s = new VaultStore(storage, 1e8); open.push(s); await s.init(); return s; };
const titles = (s: VaultStore) => Object.values(s.get().data.items).map((i) => i.title).sort();

async function pair() {
  const a = await device();
  await a.create('master');
  await a.saveItem(newItem('login', { title: 'Mail', password: 'pw-1' }));
  await a.connect(target);
  const b = await device();
  await b.openLink(await a.makeLink('master'), 'master');
  await b.sync();
  return { a, b };
}

describe('two devices', () => {
  it('moves everything with the link and the master password only', async () => {
    const { b } = await pair();
    expect(titles(b)).toEqual(['Mail']);
    expect(b.get().data.sync.target).toEqual(target);
    const stored = fromUtf8(fromBase64(hub.file!.content));
    for (const secret of ['Mail', 'pw-1', 'good']) expect(stored).not.toContain(`"${secret}`);
  });

  it('loses nothing when both edit offline', async () => {
    const { a, b } = await pair();
    hub.online = false;
    const id = Object.keys(a.get().data.items)[0];
    await a.patchItem(id, { password: 'from-a' });
    await new Promise((r) => setTimeout(r, 5));
    await b.patchItem(id, { password: 'from-b' });
    await a.saveItem(newItem('note', { title: 'A only' }));
    await b.saveItem(newItem('note', { title: 'B only' }));
    await a.sync();
    expect(a.get().sync).toMatchObject({ state: 'error', error: 'offline' });
    hub.online = true;
    await a.sync(); await b.sync(); await a.sync();
    expect(titles(a)).toEqual(['A only', 'B only', 'Mail']);
    expect(a.get().data).toEqual(b.get().data);
    expect(a.get().data.items[id].password).toBe('from-b');
    expect(a.get().data.items[id].history.map((h) => h.password)).toContain('from-a');
  });

  it('handles another device writing at the same moment', async () => {
    const { a, b } = await pair();
    await a.saveItem(newItem('note', { title: 'A' }));
    await b.saveItem(newItem('note', { title: 'B' }));
    hub.beforeWrite = () => b.sync();
    await a.sync(); await b.sync();
    expect(titles(a)).toEqual(['A', 'B', 'Mail']);
    expect(titles(b)).toEqual(['A', 'B', 'Mail']);
  });

  it('does not write when nothing changed', async () => {
    const { a, b } = await pair();
    const before = hub.writes;
    await a.sync(); await b.sync();
    expect(hub.writes).toBe(before);
  });

  it('asks the other device for the new master password, and joins its edits', async () => {
    const { a, b } = await pair();
    await b.saveItem(newItem('note', { title: 'B offline' }));
    await a.changePassword('master', 'new-master');
    await b.sync();
    expect(b.get().sync.state).toBe('needs-password');
    await expect(b.joinCloud('master')).rejects.toThrow('wrong-password');
    await b.joinCloud('new-master');
    await a.sync();
    expect(titles(a)).toEqual(['B offline', 'Mail']);
    b.lock();
    await expect(b.unlock('master')).rejects.toThrow('wrong-password');
    await b.unlock('new-master');
  });

  it('changes the password offline and still joins the cloud later', async () => {
    const storage = memoryStorage();
    const a = await device(storage);
    await a.create('master'); await a.connect(target);
    const b = await device();
    await b.openCloud(target, 'master');
    await b.saveItem(newItem('note', { title: 'B' })); await b.sync();
    hub.online = false;
    await a.changePassword('master', 'next');
    const reopened = await device(storage);
    await reopened.unlock('next');
    hub.online = true;
    await reopened.sync();
    expect(reopened.get().sync.state).toBe('idle');
    expect(titles(reopened)).toEqual(['B']);
  });

  it('deletes for good on both', async () => {
    const { a, b } = await pair();
    await a.deleteForever(Object.keys(a.get().data.items));
    await a.sync(); await b.sync();
    expect(titles(b)).toEqual([]);
  });

  it('reads files over 1 MB', async () => {
    const { b } = await pair();
    hub.big = true;
    await b.sync();
    expect(b.get().sync.state).toBe('idle');
  });
});
