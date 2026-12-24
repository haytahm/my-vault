import type { Bytes } from './bytes';

export interface Totp { secret: Bytes; algorithm: 'SHA-1' | 'SHA-256' | 'SHA-512'; digits: number; period: number }

function fromBase32(text: string): Bytes {
  const clean = text.toUpperCase().replace(/[\s=-]/g, '');
  if (!/^[A-Z2-7]{8,}$/.test(clean)) throw new Error('bad-totp');
  const out: number[] = [];
  let bits = 0, value = 0;
  for (const c of clean) {
    value = ((value << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c)) & 0xfff;
    bits += 5;
    if (bits >= 8) { bits -= 8; out.push((value >> bits) & 0xff); }
  }
  return new Uint8Array(out);
}

/** Accepts the plain setup key or a full otpauth:// address. */
export function parseTotp(text: string): Totp {
  const input = text.trim();
  if (!/^otpauth:/i.test(input)) return { secret: fromBase32(input), algorithm: 'SHA-1', digits: 6, period: 30 };
  const query = new URLSearchParams(input.split('?')[1] ?? '');
  const algorithm = ({ SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' } as const)[(query.get('algorithm') ?? 'SHA1').toUpperCase().replace('-', '')];
  const digits = Number(query.get('digits') ?? 6), period = Number(query.get('period') ?? 30);
  if (!/^otpauth:\/\/totp\//i.test(input) || !algorithm || !(digits >= 6 && digits <= 8) || !(period >= 10 && period <= 300)) throw new Error('bad-totp');
  return { secret: fromBase32(query.get('secret') ?? ''), algorithm, digits, period };
}

export async function totpCode(totp: Totp, now = Date.now()): Promise<string> {
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(Math.floor(now / 1000 / totp.period)));
  const key = await crypto.subtle.importKey('raw', totp.secret, { name: 'HMAC', hash: totp.algorithm }, false, ['sign']);
  const mac = new DataView(await crypto.subtle.sign('HMAC', key, counter.buffer));
  const offset = mac.getUint8(mac.byteLength - 1) & 0xf;
  return String((mac.getUint32(offset) & 0x7fffffff) % 10 ** totp.digits).padStart(totp.digits, '0');
}
