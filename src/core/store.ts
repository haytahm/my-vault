import { fromBase64Url, fromBase64, fromUtf8, toBase64, toBase64Url, utf8, type Bytes } from './bytes';
import {
  createSession, newRecoveryKey, open, openVault, openWithPassword, parseEnvelope, seal, sealVault, sealWithPassword,
  sessionFromKey, unlockWithPassword, unlockWithRecovery, WrongPassword, type Box, type Envelope, type Session,
} from './crypto';
import { checkRepository, readRemote, SyncError, writeRemote } from './github';
import { editItem, emptyVault, mergeVaults, sameVault, TRASH_DAYS, type Item, type SyncTarget, type VaultData } from './model';
import { createQuick, readQuick, type QuickHandle } from './passkey';
import type { Storage } from './storage';

export interface SyncStatus {
  state: 'off' | 'idle' | 'busy' | 'error' | 'needs-password';
  error?: string;
  lastAt?: number;
}

export interface Snapshot {
  phase: 'loading' | 'welcome' | 'locked' | 'unlocked';
  data: VaultData;
  sync: SyncStatus;
  quick: boolean;
}

/** `oldKeys`: keys replaced here that the cloud copy may still use, sealed by the current key. */
interface LocalRecord { envelope: Envelope; oldKeys?: Box }
interface OldKey { keyId: string; key: string }
interface QuickRecord { handle: QuickHandle; keyId: string; box: Box }

const LINK = 'my-vault|1|link';
const DAY = 86_400_000;

export class VaultStore {
  private snap: Snapshot = { phase: 'loading', data: emptyVault(), sync: { state: 'off' }, quick: false };
  private listeners = new Set<() => void>();
  private session?: Session;
  private oldKeys: OldKey[] = [];
  private stamp?: string;
  private queue: Promise<unknown> = Promise.resolve();
  private syncing?: Promise<void>;
  private again = false;
  private timer?: ReturnType<typeof setTimeout>;
  private channel?: BroadcastChannel;

  constructor(private storage: Storage, private syncDelay = 1500, channelName?: string) {
    if (channelName && typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(channelName);
      this.channel.onmessage = () => void this.refreshFromDisk();
    }
  }

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  get = () => this.snap;
  private set(patch: Partial<Snapshot>) { this.snap = { ...this.snap, ...patch }; this.listeners.forEach((l) => l()); }

  /* ---------- Local copy ---------- */

  private record = () => this.storage.get<LocalRecord>('vault');

  async init() {
    const [record, quick] = await Promise.all([this.record(), this.storage.get<QuickRecord>('quick')]);
    this.set({ phase: record ? 'locked' : 'welcome', quick: !!quick && quick.keyId === record?.envelope.keyId });
  }

  /** One writer at a time, across tabs too. */
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = () => (typeof navigator !== 'undefined' && navigator.locks
      ? navigator.locks.request('my-vault-write', work) as Promise<T> : work());
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => {});
    return result;
  }

  private commit(session: Session, change: (data: VaultData) => VaultData): Promise<void> {
    return this.exclusive(async () => {
      if (this.session !== session) throw new Error('locked');
      let current = this.snap.data;
      const disk = await this.record();
      if (disk && disk.envelope.stamp !== this.stamp) {
        if (disk.envelope.keyId !== session.keyId) { this.lock(); throw new Error('locked'); }
        current = mergeVaults(current, await openVault(session, disk.envelope));
      }
      await this.write(session, change(current));
    });
  }

  private async write(session: Session, data: VaultData) {
    const envelope = await sealVault(session, data);
    const oldKeys = this.oldKeys.length
      ? await seal(session.key, utf8(JSON.stringify(this.oldKeys)), `my-vault|1|${session.keyId}|old-keys`) : undefined;
    await this.storage.set('vault', { envelope, oldKeys } satisfies LocalRecord);
    this.stamp = envelope.stamp;
    if (this.session === session) this.set({ data });
    this.channel?.postMessage('changed');
  }

  private async refreshFromDisk() {
    const session = this.session;
    const disk = await this.record();
    if (!session) return this.snap.phase === 'unlocked' ? undefined : this.init();
    if (!disk || disk.envelope.keyId !== session.keyId) return this.lock();
    if (disk.envelope.stamp === this.stamp) return;
    const data = await openVault(session, disk.envelope);
    if (this.session !== session) return;
    this.stamp = disk.envelope.stamp;
    this.set({ data: mergeVaults(this.snap.data, data) });
  }

  private async begin(session: Session, record: LocalRecord) {
    let data = await openVault(session, record.envelope);
    this.oldKeys = record.oldKeys
      ? JSON.parse(fromUtf8(await open(session.key, record.oldKeys, `my-vault|1|${session.keyId}|old-keys`))) : [];
    const expired = Object.values(data.items).filter((i) => i.trashedAt && Date.now() - i.trashedAt > TRASH_DAYS * DAY);
    if (expired.length) data = this.without(data, expired.map((i) => i.id));
    this.session = session;
    this.stamp = record.envelope.stamp;
    this.set({ phase: 'unlocked', data, sync: { state: data.sync.target ? 'idle' : 'off' } });
    if (expired.length) await this.commit(session, () => data);
    this.scheduleSync(0);
  }

  private need(): Session {
    if (!this.session) throw new Error('locked');
    return this.session;
  }

  /* ---------- Open and close ---------- */

  async create(password: string): Promise<string> {
    if (await this.record()) throw new Error('exists');
    const recovery = newRecoveryKey();
    const session = await createSession(password, recovery);
    this.session = session;
    this.oldKeys = [];
    await this.write(session, emptyVault());
    this.set({ phase: 'unlocked', sync: { state: 'off' }, quick: false });
    return recovery;
  }

  async unlock(password: string) {
    const record = await this.record();
    if (!record) return this.init();
    await this.begin(await unlockWithPassword(record.envelope, password), record);
  }

  /** For the browser extension, whose window closes often: it keeps the key in the browser's memory only. */
  exportKey(): { keyId: string; key: string } {
    const session = this.need();
    return { keyId: session.keyId, key: toBase64(session.key) };
  }

  async resume(saved: { keyId: string; key: string }): Promise<boolean> {
    const record = await this.record();
    if (!record || record.envelope.keyId !== saved.keyId) return false;
    await this.begin(sessionFromKey(record.envelope, fromBase64(saved.key)), record);
    return true;
  }

  /** The recovery key opens the vault and always sets a new master password. */
  async recover(recoveryKey: string, newPassword: string): Promise<string> {
    const record = (await this.record())!;
    await this.begin(await unlockWithRecovery(record.envelope, recoveryKey), record);
    return this.rekey(newPassword);
  }

  lock = () => {
    clearTimeout(this.timer);
    this.session?.key.fill(0);
    this.session = undefined;
    this.oldKeys = [];
    this.stamp = undefined;
    this.set({ phase: 'locked', data: emptyVault(), sync: { state: 'off' } });
    void this.init();
  };

  /** Lets go of the key and the channel without telling anyone the vault was locked. */
  close() { this.lock(); this.channel?.close(); }

  async verify(password: string) {
    await unlockWithPassword((await this.record())!.envelope, password);
  }

  async changePassword(current: string, next: string): Promise<string> {
    await this.verify(current);
    return this.rekey(next);
  }

  private async rekey(password: string): Promise<string> {
    const old = this.need();
    if (this.snap.data.sync.target) await this.sync();
    if (this.snap.sync.state === 'needs-password') throw new Error('needs-password');
    const recovery = newRecoveryKey();
    const next = await createSession(password, recovery, old);
    await this.exclusive(async () => {
      if (this.session !== old) throw new Error('locked');
      if (this.snap.data.sync.target) this.oldKeys = [...this.oldKeys, { keyId: old.keyId, key: toBase64(old.key) }];
      this.session = next;
      await this.write(next, this.snap.data);
    });
    await this.disableQuick();
    if (this.snap.data.sync.target) await this.sync();
    return recovery;
  }

  /** Removes this device's copy only; the cloud copy stays. */
  async forgetDevice() {
    this.lock();
    await this.queue;
    await Promise.all([this.storage.del('vault'), this.storage.del('quick')]);
    await this.init();
  }

  /* ---------- Items ---------- */

  async saveItem(item: Item) {
    await this.change((d) => ({ ...d, items: { ...d.items, [item.id]: editItem(d.items[item.id], item) } }));
  }

  async patchItem(id: string, patch: Partial<Item>) {
    await this.change((d) => (d.items[id]
      ? { ...d, items: { ...d.items, [id]: editItem(d.items[id], { ...d.items[id], ...patch }) } } : d));
  }

  async addItems(items: Item[]) {
    await this.change((d) => ({ ...d, items: { ...d.items, ...Object.fromEntries(items.map((i) => [i.id, i])) } }));
  }

  private without(d: VaultData, ids: string[]): VaultData {
    const items = { ...d.items }, tombstones = { ...d.tombstones };
    for (const id of ids) {
      tombstones[id] = Math.max(Date.now(), items[id]?.updatedAt ?? 0);
      delete items[id];
    }
    return { ...d, items, tombstones };
  }

  deleteForever = (ids: string[]) => this.change((d) => this.without(d, ids));

  private async change(change: (d: VaultData) => VaultData) {
    await this.commit(this.need(), change);
    this.scheduleSync();
  }

  /* ---------- Cloud ---------- */

  scheduleSync(delay = this.syncDelay) {
    if (!this.snap.data.sync.target) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync(), delay);
  }

  /** Never throws; the result is in `sync`. A call made while busy runs once more afterwards. */
  sync(): Promise<void> {
    clearTimeout(this.timer);
    if (this.syncing) { this.again = true; return this.syncing; }
    this.syncing = (async () => {
      try {
        do { this.again = false; await this.syncOnce(); } while (this.again && this.session);
      } finally {
        this.syncing = undefined; // in the same step as the last check, so no request is lost
      }
    })();
    return this.syncing;
  }

  private async syncOnce() {
    const session = this.session, target = this.snap.data.sync.target;
    if (!session || !target) return;
    this.set({ sync: { ...this.snap.sync, state: 'busy', error: undefined } });
    try {
      for (let attempt = 0; ; attempt++) {
        const remote = await readRemote(target);
        if (this.session !== session) return;
        let cloud: VaultData | undefined, stale = true;
        if (remote) {
          const envelope = parseEnvelope(remote.text);
          const old = this.oldKeys.find((k) => k.keyId === envelope.keyId);
          if (envelope.keyId === session.keyId) { cloud = await openVault(session, envelope); stale = false; }
          else if (old) cloud = await openVault(sessionFromKey(envelope, fromBase64(old.key)), envelope);
          else { this.set({ sync: { ...this.snap.sync, state: 'needs-password' } }); return; }
          const merged = mergeVaults(this.snap.data, cloud);
          if (!sameVault(merged, this.snap.data)) await this.commit(session, (d) => mergeVaults(d, cloud!));
        }
        if (cloud && !stale && sameVault(cloud, this.snap.data)) break;
        try {
          await writeRemote(target, JSON.stringify(await sealVault(session, this.snap.data)), remote?.sha);
          break;
        } catch (error) {
          if (!(error instanceof SyncError && error.code === 'conflict') || attempt >= 4) throw error;
          await new Promise((r) => setTimeout(r, 200 * 2 ** attempt * (0.5 + Math.random())));
        }
      }
      if (this.session !== session) return;
      if (this.oldKeys.length) { this.oldKeys = []; await this.commit(session, (d) => d); }
      this.set({ sync: { state: 'idle', lastAt: Date.now() } });
    } catch (error) {
      if (this.session !== session) return;
      this.set({ sync: { ...this.snap.sync, state: 'error', error: error instanceof SyncError ? error.code : 'github' } });
    }
  }

  async connect(target: SyncTarget) {
    await checkRepository(target);
    await this.commit(this.need(), (d) => ({ ...d, sync: { target, updatedAt: Math.max(Date.now(), d.sync.updatedAt + 1) } }));
    await this.sync();
  }

  async disconnect() {
    clearTimeout(this.timer);
    await this.commit(this.need(), (d) => ({ ...d, sync: { target: null, updatedAt: Math.max(Date.now(), d.sync.updatedAt + 1) } }));
    this.set({ sync: { state: 'off' } });
  }

  /** The cloud copy uses another master password: open it, join both, continue with its password. */
  async joinCloud(password: string) {
    const session = this.need();
    const remote = await readRemote(this.snap.data.sync.target!);
    if (!remote) return this.sync();
    const envelope = parseEnvelope(remote.text);
    const next = await unlockWithPassword(envelope, password);
    await this.adopt(session, next, await openVault(next, envelope));
  }

  private async adopt(from: Session, next: Session, incoming: VaultData) {
    await this.exclusive(async () => {
      if (this.session !== from) throw new Error('locked');
      const target = this.snap.data.sync;
      this.session = next;
      this.oldKeys = [];
      const merged = mergeVaults(this.snap.data, incoming);
      await this.write(next, merged.sync.target ? merged : { ...merged, sync: { ...target, updatedAt: merged.sync.updatedAt + 1 } });
    });
    await this.disableQuick();
    await this.sync();
  }

  /* ---------- Moving to another device ---------- */

  async openCloud(target: SyncTarget, password: string) {
    await checkRepository(target);
    const remote = await readRemote(target);
    if (!remote) throw new Error('empty-cloud');
    await this.openBackup(remote.text, password);
    // The person just typed a working token; the one inside the vault may be older.
    const saved = this.snap.data.sync.target;
    if (saved?.token !== target.token || saved.repo !== target.repo || saved.owner !== target.owner) await this.connect(target);
  }

  /** On an empty device: restore. On an open vault: join the backup into it. */
  async openBackup(text: string, password: string) {
    const envelope = parseEnvelope(text);
    const next = await unlockWithPassword(envelope, password);
    if (this.session) {
      const incoming = await openVault(next, envelope);
      await this.change((d) => ({ ...mergeVaults(d, incoming), sync: d.sync }));
      return;
    }
    if (await this.record()) throw new Error('exists');
    await openVault(next, envelope); // proves the file is whole before it is stored
    const record: LocalRecord = { envelope };
    await this.storage.set('vault', record);
    await this.begin(next, record);
  }

  async exportBackup(): Promise<string> {
    return JSON.stringify(await sealVault(this.need(), this.snap.data), null, 1);
  }

  /** A link that carries the repository access, locked with the master password. */
  async makeLink(password: string): Promise<string> {
    await this.verify(password);
    const target = this.snap.data.sync.target;
    if (!target) throw new Error('no-sync');
    return toBase64Url(utf8(JSON.stringify(await sealWithPassword(password, JSON.stringify(target), LINK))));
  }

  async openLink(link: string, password: string) {
    let sealed;
    try { sealed = JSON.parse(fromUtf8(fromBase64Url(link))); } catch { throw new Error('bad-link'); }
    const target = JSON.parse(await openWithPassword(password, sealed, LINK)) as SyncTarget;
    await this.openCloud(target, password);
  }

  /* ---------- Fingerprint, face, Windows Hello ---------- */

  async enableQuick(password: string) {
    await this.verify(password);
    const session = this.need();
    const { handle, key } = await createQuick();
    const box = await seal(key, session.key, `my-vault|1|${session.keyId}|quick`);
    await this.storage.set('quick', { handle, keyId: session.keyId, box } satisfies QuickRecord);
    this.set({ quick: true });
  }

  async disableQuick() {
    await this.storage.del('quick');
    this.set({ quick: false });
  }

  async quickUnlock() {
    const [record, quick] = await Promise.all([this.record(), this.storage.get<QuickRecord>('quick')]);
    if (!record || !quick || quick.keyId !== record.envelope.keyId) throw new WrongPassword();
    const key: Bytes = await open(await readQuick(quick.handle), quick.box, `my-vault|1|${quick.keyId}|quick`);
    await this.begin(sessionFromKey(record.envelope, key), record);
  }
}
