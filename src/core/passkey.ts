import { fromBase64, randomBytes, toBase64, utf8, type Bytes } from './bytes';

/**
 * Fingerprint, face or Windows Hello unlock with the WebAuthn PRF extension.
 * The device's security chip returns a secret only after it recognises the
 * person; that secret decrypts the data key. This is not a simple yes/no gate.
 */
export interface QuickHandle { credentialId: string; salt: string }

export async function quickAvailable(): Promise<boolean> {
  try { return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
}

async function toKey(prf: BufferSource): Promise<Bytes> {
  const material = await crypto.subtle.importKey('raw', prf, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: utf8('my-vault quick unlock') }, material, 256));
}

export async function createQuick(): Promise<{ handle: QuickHandle; key: Bytes }> {
  const salt = randomBytes(32);
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32), rp: { name: 'My Vault' },
      user: { id: randomBytes(16), name: 'my-vault', displayName: 'My Vault' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      extensions: { prf: { eval: { first: salt } } },
    },
  })) as PublicKeyCredential;
  const prf = credential.getClientExtensionResults().prf;
  if (!prf?.enabled && !prf?.results) throw new Error('quick-unsupported');
  const handle = { credentialId: toBase64(new Uint8Array(credential.rawId)), salt: toBase64(salt) };
  return { handle, key: prf.results?.first ? await toKey(prf.results.first) : await readQuick(handle) };
}

export async function readQuick(handle: QuickHandle): Promise<Bytes> {
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32), userVerification: 'required',
      allowCredentials: [{ type: 'public-key', id: fromBase64(handle.credentialId), transports: ['internal'] }],
      extensions: { prf: { eval: { first: fromBase64(handle.salt) } } },
    },
  })) as PublicKeyCredential;
  const first = assertion.getClientExtensionResults().prf?.results?.first;
  if (!first) throw new Error('quick-unsupported');
  return toKey(first);
}
