import { fromBase64, fromUtf8, toBase64, utf8 } from './bytes';
import type { SyncTarget } from './model';

export const VAULT_PATH = 'vault.json';

export class SyncError extends Error {
  constructor(public code: 'offline' | 'token' | 'not-found' | 'public-repo' | 'read-only' | 'conflict' | 'rate' | 'github') { super(code); }
}

async function call(target: SyncTarget, path: string, init: RequestInit = {}): Promise<Response> {
  const base = `https://api.github.com/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}`;
  let response: Response;
  try {
    response = await fetch(base + path, {
      ...init, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: {
        Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
        Authorization: `Bearer ${target.token}`,
      },
    });
  } catch {
    throw new SyncError('offline');
  }
  if (response.status === 401) throw new SyncError('token');
  if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) throw new SyncError('rate');
  if (response.status === 403) throw new SyncError('read-only');
  return response;
}

/** Refuses a public repository, even though the file is encrypted. */
export async function checkRepository(target: SyncTarget): Promise<void> {
  const response = await call(target, '');
  if (response.status === 404) throw new SyncError('not-found');
  if (!response.ok) throw new SyncError('github');
  const repo = await response.json();
  if (!repo.private) throw new SyncError('public-repo');
  if (repo.permissions && !repo.permissions.push) throw new SyncError('read-only');
}

export async function readRemote(target: SyncTarget): Promise<{ text: string; sha: string } | null> {
  const response = await call(target, `/contents/${VAULT_PATH}`);
  if (response.status === 404) {
    await checkRepository(target); // tells "no vault yet" from "no access"
    return null;
  }
  if (!response.ok) throw new SyncError('github');
  const file = await response.json();
  let content: string = file.content;
  if (file.encoding !== 'base64' || !content) { // files over 1 MB come from the blob API
    const blob = await call(target, `/git/blobs/${file.sha}`);
    if (!blob.ok) throw new SyncError('github');
    content = (await blob.json()).content;
  }
  return { text: fromUtf8(fromBase64(content)), sha: file.sha };
}

/** `sha` is what we read; GitHub refuses the write if another device wrote since. */
export async function writeRemote(target: SyncTarget, text: string, sha?: string): Promise<void> {
  const response = await call(target, `/contents/${VAULT_PATH}`, {
    method: 'PUT',
    body: JSON.stringify({ message: 'Update vault', content: toBase64(utf8(text)), ...(sha ? { sha } : {}) }),
  });
  if (response.status === 409 || response.status === 422) throw new SyncError('conflict');
  if (response.status === 404) throw new SyncError('read-only');
  if (!response.ok) throw new SyncError('github');
}
