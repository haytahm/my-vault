import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

describe('safety', () => {
  it('refuses a public repository and reports a bad token', async () => {
    const a = await device(); await a.create('m');
    hub.private = false;
    await expect(a.connect(target)).rejects.toThrow('public-repo');
    hub.private = true;
    await expect(a.connect({ ...target, token: 'bad' })).rejects.toThrow('token');
    expect(hub.file).toBeNull();
  });

  it('restores a backup on an empty device, with the cloud connection inside', async () => {
    const { a } = await pair();
    const c = await device();
    const backup = await a.exportBackup();
    await expect(c.openBackup(backup, 'wrong')).rejects.toThrow('wrong-password');
    expect(c.get().phase).toBe('welcome');
    await c.openBackup(backup, 'master');
    await c.sync();
    expect(titles(c)).toEqual(['Mail']);
    expect(c.get().sync.state).toBe('idle');
  });

  it('recovers with the recovery key, which then stops working', async () => {
    const storage = memoryStorage();
    const a = await device(storage);
    const recovery = await a.create('forgotten');
    await a.saveItem(newItem('note', { title: 'Kept' }));
    a.lock();
    expect(a.get().data.items).toEqual({});
    const fresh = await a.recover(recovery, 'remembered');
    a.lock();
    await expect(a.unlock('forgotten')).rejects.toThrow('wrong-password');
    await expect(a.recover(recovery, 'x')).rejects.toThrow('wrong-password');
    await a.unlock('remembered');
    expect(titles(a)).toEqual(['Kept']);
    expect(fresh).not.toBe(recovery);
    expect(JSON.stringify([...storage.map])).not.toContain('Kept');
  });

  it('joins edits from two tabs on the same device', async () => {
    const storage = memoryStorage();
    const one = await device(storage); await one.create('m');
    const two = await device(storage); await two.unlock('m');
    await one.saveItem(newItem('note', { title: '1' }));
    await two.saveItem(newItem('note', { title: '2' }));
    await one.saveItem(newItem('note', { title: '3' }));
    expect(titles(one)).toEqual(['1', '2', '3']);
  });
});
