import { argon2id } from 'hash-wasm';
import type { Bytes } from './bytes';

export interface KdfParams {
  name: 'argon2id';
  /** Memory in KiB. */
  m: number;
  t: number;
  p: number;
  salt: string;
}

/** Above the OWASP minimum (19 MiB, 2 passes), and still under a second or two on a phone. */
export const KDF_DEFAULT = { name: 'argon2id', m: 65536, t: 3, p: 1 } as const;

/** Limits stop a tampered file from weakening the derivation or exhausting memory. */
export function assertKdfParams(params: KdfParams): void {
  const ok =
    params?.name === 'argon2id' &&
    Number.isInteger(params.m) && params.m >= 19456 && params.m <= 1048576 &&
    Number.isInteger(params.t) && params.t >= 2 && params.t <= 20 &&
    Number.isInteger(params.p) && params.p >= 1 && params.p <= 4 &&
    typeof params.salt === 'string' && params.salt.length >= 22;
  if (!ok) throw new Error('bad-file');
}

export async function runArgon2(password: string, salt: Bytes, params: Pick<KdfParams, 'm' | 't' | 'p'>): Promise<Bytes> {
  return (await argon2id({
    password: password.normalize('NFKC'),
    salt,
    memorySize: params.m,
    iterations: params.t,
    parallelism: params.p,
    hashLength: 32,
    outputType: 'binary',
  })) as Bytes;
}
