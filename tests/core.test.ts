import { describe, expect, it } from 'vitest';
import { canonical } from '../src/core/bytes';
import { createSession, newRecoveryKey, openVault, parseEnvelope, sealVault, unlockWithPassword, unlockWithRecovery, WrongPassword } from '../src/core/crypto';
import { generatePhrase, generateRandom, PHRASE_DEFAULT, RANDOM_DEFAULT, randomInt } from '../src/core/generator';
import { editItem, emptyVault, mergeVaults, newItem, type VaultData } from '../src/core/model';
import { level, passwordBits } from '../src/core/strength';
import { parseTotp, totpCode } from '../src/core/totp';
import { parseImport, toCsv, withoutDuplicates } from '../src/core/transfer';

const vaultWith = (...items: ReturnType<typeof newItem>[]): VaultData => ({ ...emptyVault(), items: Object.fromEntries(items.map((i) => [i.id, i])) });

describe('encryption', () => {
  it('opens with the password and the recovery key, and with nothing else', async () => {
    const recovery = newRecoveryKey();
    const session = await createSession('كلمة سر طويلة', recovery);
    const data = vaultWith(newItem('login', { title: 'SECRET-TITLE', password: 'SECRET-PASS' }));
    const envelope = await sealVault(session, data);
    const text = JSON.stringify(envelope);
    expect(text).not.toContain('SECRET');
    const parsed = parseEnvelope(text);
    expect(await openVault(await unlockWithPassword(parsed, 'كلمة سر طويلة'), parsed)).toEqual(data);
    expect(await openVault(await unlockWithRecovery(parsed, recovery.toLowerCase().replace(/-/g, ' ')), parsed)).toEqual(data);
    await expect(unlockWithPassword(parsed, 'كلمة سر طويله')).rejects.toBeInstanceOf(WrongPassword);
    await expect(unlockWithRecovery(parsed, newRecoveryKey())).rejects.toBeInstanceOf(WrongPassword);
  });

  it('refuses changed or weakened files', async () => {
    const session = await createSession('pass', newRecoveryKey());
    const envelope = await sealVault(session, emptyVault());
    const flipped = { ...envelope, data: { ...envelope.data, ct: (envelope.data.ct[0] === 'A' ? 'B' : 'A') + envelope.data.ct.slice(1) } };
    await expect(openVault(session, flipped)).rejects.toThrow();
    await expect(openVault(session, { ...envelope, vaultId: 'other' })).rejects.toThrow();
    await expect(unlockWithPassword({ ...envelope, kdf: { ...envelope.kdf, m: 8 } }, 'pass')).rejects.toThrow('bad-file');
    expect(() => parseEnvelope('{"a":1}')).toThrow('bad-file');
  });

  it('never reuses a nonce', async () => {
    const session = await createSession('pass', newRecoveryKey());
    const ivs = await Promise.all(Array.from({ length: 50 }, async () => (await sealVault(session, emptyVault())).data.iv));
    expect(new Set(ivs).size).toBe(50);
  });
});

describe('merge', () => {
  it('gives the same result in either order and keeps the losing password', () => {
    const base = newItem('login', { title: 'Mail', password: 'one', updatedAt: 1 });
    const a = vaultWith({ ...base, password: 'from-a', updatedAt: 10 });
    const b = vaultWith({ ...base, password: 'from-b', updatedAt: 20 });
    const ab = mergeVaults(a, b);
    expect(canonical(ab)).toBe(canonical(mergeVaults(b, a)));
    expect(canonical(mergeVaults(ab, a))).toBe(canonical(ab));
    expect(ab.items[base.id].password).toBe('from-b');
    expect(ab.items[base.id].history.map((h) => h.password)).toContain('from-a');
  });

  it('keeps a deletion, unless the item was edited later', () => {
    const item = newItem('login', { updatedAt: 10 });
    const gone = { ...emptyVault(), tombstones: { [item.id]: 15 } };
    expect(mergeVaults(vaultWith(item), gone).items).toEqual({});
    expect(mergeVaults(vaultWith({ ...item, updatedAt: 20 }), gone).items[item.id]).toBeTruthy();
  });

  it('records the old password on edit', () => {
    const item = newItem('login', { password: 'old' });
    const next = editItem(item, { ...item, password: 'new' });
    expect(next.history[0].password).toBe('old');
    expect(next.updatedAt).toBeGreaterThan(item.updatedAt);
  });
});

describe('generator', () => {
  it('follows the options', () => {
    for (let i = 0; i < 300; i++) {
      const p = generateRandom({ ...RANDOM_DEFAULT, length: 8 });
      expect(p).toHaveLength(8);
      expect(p).toMatch(/[A-Z]/); expect(p).toMatch(/[a-z]/); expect(p).toMatch(/\d/); expect(p).toMatch(/[^A-Za-z0-9]/);
      expect(p).not.toMatch(/[Il1O0o]/);
    }
    expect(generatePhrase(PHRASE_DEFAULT).split('-')).toHaveLength(6);
  });

  it('is evenly spread (chi-square, 9 degrees of freedom)', () => {
    const counts = Array(10).fill(0), n = 50000;
    for (let i = 0; i < n; i++) counts[randomInt(10)]++;
    expect(counts.reduce((s, c) => s + (c - n / 10) ** 2 / (n / 10), 0)).toBeLessThan(40);
  });

  it('knows weak from strong', async () => {
    expect(level(await passwordBits('password123'))).toBeLessThan(2);
    expect(level(await passwordBits(generateRandom(RANDOM_DEFAULT)))).toBe(4);
  });
});

describe('one-time codes', () => {
  it('matches the RFC 6238 examples', async () => {
    const uri = (secret: string, alg: string) => parseTotp(`otpauth://totp/x?secret=${secret}&digits=8&algorithm=${alg}`);
    const s1 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    expect(await totpCode(uri(s1, 'SHA1'), 59_000)).toBe('94287082');
    expect(await totpCode(uri(s1, 'SHA1'), 1_111_111_109_000)).toBe('07081804');
    expect(await totpCode(uri('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA', 'SHA256'), 59_000)).toBe('46119246');
    expect(() => parseTotp('hello!')).toThrow('bad-totp');
  });
});

describe('import and export', () => {
  it('reads a Chrome file with commas, quotes and new lines', () => {
    const items = parseImport('name,url,username,password,note\r\n"A, B",https://a.com,me,"p""1,2","line1\nline2"\r\n');
    expect(items[0]).toMatchObject({ title: 'A, B', password: 'p"1,2', notes: 'line1\nline2', type: 'login' });
  });

  it('reads a Bitwarden file and refuses an encrypted one', () => {
    const items = parseImport(JSON.stringify({ folders: [{ id: 'f', name: 'Work' }], items: [
      { type: 1, name: 'Site', folderId: 'f', login: { username: 'u', password: 'p', totp: 'T', uris: [{ uri: 'https://x' }, { uri: 'https://y' }] } },
      { type: 3, name: 'Visa', card: { number: '4111', expMonth: '1', expYear: '2030' } }, { type: 2, name: 'N', notes: 'hi' }] }));
    expect(items.map((i) => i.type)).toEqual(['login', 'card', 'note']);
    expect(items[0]).toMatchObject({ tags: ['Work'], url: 'https://x', notes: 'https://y' });
    expect(() => parseImport('{"encrypted":true}')).toThrow('encrypted-import');
    expect(() => parseImport('hello')).toThrow('bad-import');
  });

  it('round-trips its own CSV and skips duplicates', () => {
    const item = newItem('login', { title: 'عربي', username: 'u', password: 'a"b,c\n', tags: ['x', 'y'], favorite: true });
    const [back] = parseImport(toCsv([item]));
    expect(back).toMatchObject({ title: 'عربي', password: 'a"b,c\n', tags: ['x', 'y'], favorite: true });
    expect(withoutDuplicates([back, back], [item])).toEqual([]);
  });
});
