/** The open vault's key lives in the browser's memory (never on disk) until the lock time. */
export interface Saved { keyId: string; key: string; until: number }

export async function loadSession(): Promise<Saved | undefined> {
  const session = (await chrome.storage.session.get('session')).session as Saved | undefined;
  if (session && session.until > Date.now()) return session;
  if (session) await endSession();
  return undefined;
}

export const endSession = () => chrome.storage.session.remove('session');

export async function lockMinutes(): Promise<number> {
  return ((await chrome.storage.local.get('lockMinutes')).lockMinutes as number | undefined) ?? 60;
}

/** Each use starts the lock time again. */
export async function keepSession(key: { keyId: string; key: string }) {
  const minutes = await lockMinutes();
  await chrome.storage.session.set({ session: { ...key, until: Date.now() + minutes * 60_000 } satisfies Saved });
  await chrome.alarms.create('lock', { delayInMinutes: minutes });
}
