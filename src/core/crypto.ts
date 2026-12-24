import { fromBase64, fromUtf8, randomBytes, toBase64, utf8, type Bytes } from './bytes';
import { deriveKey } from './derive';
import { KDF_DEFAULT, type KdfParams } from './kdf';
import { canonical } from './bytes';
import { isVaultData, type VaultData } from './model';

export interface Box { iv: string; ct: string }

/**
 * The only thing that is ever stored or uploaded.
 * A random data key encrypts the vault. The master password and the recovery
 * key each wrap that data key. A new data key is made whenever the master
 * password changes, so an old password never opens newer data.
 */
export interface Envelope {
  format: 'my-vault';
  v: 1;
  vaultId: string;
  keyId: string;
  keyRev: number;
  kdf: KdfParams;
  master: Box;
  recovery: Box;
  /** Changes at every write; lets open tabs notice each other. */
  stamp: string;
  data: Box;
}

export interface Session { vaultId: string; keyId: string; key: Bytes; header: Omit<Envelope, 'stamp' | 'data'> }

export class WrongPassword extends Error { constructor() { super('wrong-password'); } }

async function aesKey(raw: Bytes, usage: 'encrypt' | 'decrypt') {
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [usage]);
}

export async function seal(raw: Bytes, plain: Bytes, context: string): Promise<Box> {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8(context) }, await aesKey(raw, 'encrypt'), plain);
  return { iv: toBase64(iv), ct: toBase64(new Uint8Array(ct)) };
}

export async function open(raw: Bytes, box: Box, context: string): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(box.iv), additionalData: utf8(context) },
    await aesKey(raw, 'decrypt'), fromBase64(box.ct)));
}

const ctx = (e: Pick<Envelope, 'vaultId' | 'keyId' | 'keyRev'>, purpose: string) =>
  `my-vault|1|${e.vaultId}|${e.keyId}|${e.keyRev}|${purpose}`;

/* ---------- Recovery key: 160 random bits, easy to write on paper ---------- */

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function newRecoveryKey(): string {
  // 256 is a multiple of 32, so the remainder is unbiased.
  const chars = Array.from(randomBytes(32), (b) => CROCKFORD[b % 32]);
  return chars.join('').match(/.{4}/g)!.join('-');
}

export function normalizeRecoveryKey(text: string): string {
  return text.toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0').replace(/[^0-9A-Z]/g, '');
}

async function recoveryKek(recoveryKey: string, vaultId: string): Promise<Bytes> {
  const material = await crypto.subtle.importKey('raw', utf8(normalizeRecoveryKey(recoveryKey)), 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: utf8(vaultId), info: utf8('my-vault recovery') }, material, 256));
}

/* ---------- Sessions ---------- */

export async function createSession(password: string, recoveryKey: string, previous?: Session): Promise<Session> {
  const key = randomBytes(32);
  const base = {
    format: 'my-vault' as const, v: 1 as const,
    vaultId: previous?.vaultId ?? crypto.randomUUID(),
    keyId: crypto.randomUUID(),
    keyRev: (previous?.header.keyRev ?? 0) + 1,
    kdf: { ...KDF_DEFAULT, salt: toBase64(randomBytes(16)) },
  };
  const [kek, rek] = await Promise.all([deriveKey(password, base.kdf), recoveryKek(recoveryKey, base.vaultId)]);
  const header = {
    ...base,
    master: await seal(kek, key, ctx(base, 'master')),
    recovery: await seal(rek, key, ctx(base, 'recovery')),
  };
  return { vaultId: base.vaultId, keyId: base.keyId, key, header };
}

export function sessionFromKey(envelope: Envelope, key: Bytes): Session {
  const { stamp: _stamp, data: _data, ...header } = envelope;
  return { vaultId: envelope.vaultId, keyId: envelope.keyId, key, header };
}

export async function unlockWithPassword(envelope: Envelope, password: string): Promise<Session> {
  const kek = await deriveKey(password, envelope.kdf);
  try {
    return sessionFromKey(envelope, await open(kek, envelope.master, ctx(envelope, 'master')));
  } catch {
    throw new WrongPassword();
  }
}

export async function unlockWithRecovery(envelope: Envelope, recoveryKey: string): Promise<Session> {
  const kek = await recoveryKek(recoveryKey, envelope.vaultId);
  try {
    return sessionFromKey(envelope, await open(kek, envelope.recovery, ctx(envelope, 'recovery')));
  } catch {
    throw new WrongPassword();
  }
}

export async function sealVault(session: Session, data: VaultData): Promise<Envelope> {
  return {
    ...session.header,
    stamp: crypto.randomUUID(),
    data: await seal(session.key, utf8(canonical(data)), ctx(session.header, 'data')),
  };
}

export async function openVault(session: Session, envelope: Envelope): Promise<VaultData> {
  const data = JSON.parse(fromUtf8(await open(session.key, envelope.data, ctx(envelope, 'data'))));
  if (!isVaultData(data)) throw new Error('bad-file');
  return data;
}

export function parseEnvelope(text: string): Envelope {
  let e: Envelope;
  try { e = JSON.parse(text); } catch { throw new Error('bad-file'); }
  const box = (b?: Box) => typeof b?.iv === 'string' && typeof b?.ct === 'string';
  if (e?.format !== 'my-vault' || e.v !== 1 || !e.vaultId || !e.keyId || !Number.isInteger(e.keyRev) ||
      !e.kdf || !box(e.master) || !box(e.recovery) || !box(e.data)) throw new Error('bad-file');
  return e;
}

/* ---------- A secret protected by the master password alone (device link) ---------- */

export async function sealWithPassword(password: string, plain: string, context: string) {
  const kdf: KdfParams = { ...KDF_DEFAULT, salt: toBase64(randomBytes(16)) };
  return { kdf, box: await seal(await deriveKey(password, kdf), utf8(plain), context) };
}

export async function openWithPassword(password: string, sealed: { kdf: KdfParams; box: Box }, context: string) {
  const key = await deriveKey(password, sealed.kdf);
  try { return fromUtf8(await open(key, sealed.box, context)); } catch { throw new WrongPassword(); }
}
