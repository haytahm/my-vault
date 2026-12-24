import type { Storage } from '../src/core/storage';

export function memoryStorage(): Storage & { map: Map<string, unknown> } {
  const map = new Map<string, unknown>();
  return {
    map,
    get: async <T,>(k: string) => structuredClone(map.get(k)) as T | undefined,
    set: async (k, v) => { map.set(k, structuredClone(v)); },
    del: async (k) => { map.delete(k); },
  };
}

/** A small GitHub: same status codes and the same "sha" rule as the real contents API. */
export function fakeGitHub() {
  const hub = {
    file: null as null | { content: string; sha: string }, private: true, token: 'good', online: true, writes: 0,
    big: false, beforeWrite: undefined as undefined | (() => Promise<void>),
    async fetch(url: string, init: RequestInit = {}): Promise<Response> {
      if (!hub.online) throw new TypeError('offline');
      const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
      if ((init.headers as Record<string, string>).Authorization !== `Bearer ${hub.token}`) return json(401, {});
      if (url.includes('/git/blobs/')) return json(200, { content: hub.file!.content });
      if (!url.includes('/contents/')) return json(200, { private: hub.private, permissions: { push: true } });
      if (init.method === 'PUT') {
        const hook = hub.beforeWrite; hub.beforeWrite = undefined; await hook?.();
        const body = JSON.parse(init.body as string);
        if (hub.file && !body.sha) return json(422, {});
        if (hub.file && body.sha !== hub.file.sha) return json(409, {});
        hub.file = { content: body.content, sha: crypto.randomUUID() };
        hub.writes++;
        return json(200, {});
      }
      if (!hub.file) return json(404, {});
      return json(200, hub.big ? { encoding: 'none', content: '', sha: hub.file.sha } : { encoding: 'base64', ...hub.file });
    },
  };
  return hub;
}
