import { runArgon2 } from './kdf';

self.onmessage = async (event: MessageEvent) => {
  const { password, salt, params } = event.data;
  try {
    self.postMessage({ key: await runArgon2(password, salt, params) });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
