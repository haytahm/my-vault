import { fromBase64, type Bytes } from './bytes';
import { assertKdfParams, runArgon2, type KdfParams } from './kdf';

/** Runs in a worker so the page stays smooth while the key is derived. */
export async function deriveKey(password: string, params: KdfParams): Promise<Bytes> {
  assertKdfParams(params);
  const salt = fromBase64(params.salt);
  if (typeof Worker === 'undefined') return runArgon2(password, salt, params);
  const worker = new Worker(new URL('./kdf.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<Bytes>((resolve, reject) => {
      worker.onmessage = (e) => (e.data.key ? resolve(e.data.key) : reject(new Error(e.data.error)));
      worker.onerror = () => reject(new Error('kdf-failed'));
      worker.postMessage({ password, salt, params });
    });
  } finally {
    worker.terminate();
  }
}
