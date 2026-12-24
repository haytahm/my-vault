import { canonical } from './bytes';

export type ItemType = 'login' | 'card' | 'note';

export interface Item {
  id: string;
  type: ItemType;
  title: string;
  username: string;
  password: string;
  url: string;
  totp: string;
  notes: string;
  tags: string[];
  favorite: boolean;
  card?: { number: string; holder: string; expiry: string; cvv: string };
  history: { password: string; at: number }[];
  createdAt: number;
  updatedAt: number;
  trashedAt?: number;
}

export interface SyncTarget { owner: string; repo: string; token: string }

export interface VaultData {
  v: 1;
  items: Record<string, Item>;
  /** Items deleted for good, so another device does not bring them back. */
  tombstones: Record<string, number>;
  sync: { target: SyncTarget | null; updatedAt: number };
}

export const HISTORY_LIMIT = 20;
export const TRASH_DAYS = 30;

export const emptyVault = (): VaultData => ({ v: 1, items: {}, tombstones: {}, sync: { target: null, updatedAt: 0 } });

export const isVaultData = (d: unknown): d is VaultData => {
  const x = d as VaultData;
  return x?.v === 1 && !!x.items && typeof x.items === 'object' && !!x.tombstones && !!x.sync;
};

export function newItem(type: ItemType, patch: Partial<Item> = {}): Item {
  const now = Date.now();
  return {
    id: crypto.randomUUID(), type, title: '', username: '', password: '', url: '', totp: '', notes: '',
    tags: [], favorite: false, history: [], createdAt: now, updatedAt: now,
    ...(type === 'card' ? { card: { number: '', holder: '', expiry: '', cvv: '' } } : {}),
    ...patch,
  };
}

function cleanHistory(entries: Item['history'], current: string): Item['history'] {
  const latest = new Map<string, number>();
  for (const { password, at } of entries) {
    if (password && password !== current) latest.set(password, Math.max(at, latest.get(password) ?? 0));
  }
  return [...latest].map(([password, at]) => ({ password, at }))
    .sort((a, b) => b.at - a.at || (a.password < b.password ? -1 : 1)).slice(0, HISTORY_LIMIT);
}

/** Applies an edit; the replaced password is kept in the item's history. */
export function editItem(previous: Item | undefined, next: Item): Item {
  if (!previous) return next;
  const updatedAt = Math.max(Date.now(), previous.updatedAt + 1);
  const history = previous.password !== next.password
    ? [...previous.history, { password: previous.password, at: updatedAt }] : previous.history;
  return { ...next, updatedAt, history: cleanHistory(history, next.password) };
}

function mergeItem(a: Item, b: Item): Item {
  const [win, lose] = a.updatedAt > b.updatedAt || (a.updatedAt === b.updatedAt && canonical(a) >= canonical(b))
    ? [a, b] : [b, a];
  // The later edit wins, but the other side's password is never thrown away.
  return {
    ...win,
    history: cleanHistory([...win.history, ...lose.history, { password: lose.password, at: lose.updatedAt }], win.password),
  };
}

/** Same result whichever device runs it and in whichever order. */
export function mergeVaults(a: VaultData, b: VaultData): VaultData {
  const tombstones: Record<string, number> = { ...a.tombstones };
  for (const [id, at] of Object.entries(b.tombstones)) tombstones[id] = Math.max(at, tombstones[id] ?? 0);
  const items: Record<string, Item> = {};
  for (const id of new Set([...Object.keys(a.items), ...Object.keys(b.items)])) {
    const x = a.items[id], y = b.items[id];
    const item = x && y ? mergeItem(x, y) : (x ?? y);
    if ((tombstones[id] ?? 0) < item.updatedAt) items[id] = item;
  }
  const [s, t] = [a.sync, b.sync];
  const sync = s.updatedAt > t.updatedAt || (s.updatedAt === t.updatedAt && canonical(s) >= canonical(t)) ? s : t;
  return { v: 1, items, tombstones, sync };
}

export const sameVault = (a: VaultData, b: VaultData) => canonical(a) === canonical(b);
