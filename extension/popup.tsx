import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, Copy, Dices, ExternalLink, KeyRound, Lock, Plus, RefreshCw, Search, Settings, ShieldAlert, TimerReset, Zap } from 'lucide-react';
import '@fontsource-variable/readex-pro/index.css';
import '@fontsource-variable/jetbrains-mono/index.css';
import '../src/ui/style.css';
import './popup.css';
import { generateRandom, RANDOM_DEFAULT } from '../src/core/generator';
import { matchSite } from '../src/core/match';
import { newItem, type Item } from '../src/core/model';
import { parseTotp, totpCode } from '../src/core/totp';
import { Badge } from '../src/ui/Badge';
import { Choice, Dial, Field, IconButton, Meter, SecretInput } from '../src/ui/bits';
import { errorText, setPrefs, store, t, toast, usePrefs, useVault } from '../src/ui/env';
import { Generator } from '../src/ui/Generator';
import { Toasts } from '../src/ui/Toasts';
import { fill, openPage, readTyped, type Page } from './page';
import { endSession, keepSession, loadSession, lockMinutes } from './session';

const SITE = 'https://haytahm.github.io/my-vault/';
const params = new URLSearchParams(location.search);
const inWindow = params.has('page') || params.has('tab');
if (inWindow) document.body.classList.add('as-page');

async function copy(text: string, what: string, secret = true) {
  await navigator.clipboard.writeText(text);
  if (secret) void chrome.runtime.sendMessage('clear-clipboard');
  toast(secret ? t(`نُسخ: ${what}. يُمسح بعد 30 ثانية`, `Copied: ${what}. Clears in 30 s`) : t(`نُسخ: ${what}`, `Copied: ${what}`));
}
const guard = (work: Promise<unknown>) => void work.catch((e) => toast(errorText(e), { bad: true }));

function App() {
  const { phase, sync } = useVault();
  usePrefs();
  const [ready, setReady] = useState(false);
  const [page, setPage] = useState<Page | null>(null);

  useEffect(() => {
    void (async () => {
      const [saved, open] = await Promise.all([loadSession(), openPage(Number(params.get('tab'))).catch(() => null), store.init()]);
      setPage(open);
      if (saved && !(await store.resume(saved).catch(() => false))) await endSession();
      setReady(true);
    })();
    const onSession = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session' && changes.session && !changes.session.newValue && store.get().phase === 'unlocked') store.lock();
    };
    chrome.storage.onChanged.addListener(onSession);
    return () => chrome.storage.onChanged.removeListener(onSession);
  }, []);
  useEffect(() => { if (ready && phase === 'unlocked') void keepSession(store.exportKey()); }, [ready, phase]);

  let body: ReactNode = null;
  if (ready && phase === 'welcome') body = <Setup />;
  else if (ready && phase === 'locked') body = <Unlock />;
  else if (ready && phase === 'unlocked') body = sync.state === 'needs-password' ? <Join /> : <Main page={page} />;
  return <>{body}<Toasts /></>;
}

function useForm(work: () => Promise<unknown>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await work(); } catch (x) { setError(errorText(x)); } finally { setBusy(false); }
  };
  return { busy, error, submit };
}

function Frame({ title, text, busy, children }: { title: string; text?: string; busy: boolean; children: ReactNode }) {
  return <div className="p-gate"><div className="gate-dial"><Dial value={busy ? 0.3 : 1} spin={busy}><KeyRound /></Dial></div><h1>{title}</h1>{text && <p>{text}</p>}{children}</div>;
}

function Setup() {
  const [link, setLink] = useState('');
  const [password, setPassword] = useState('');
  const code = link.trim().match(/(?:#link=|^)([\w-]{100,})$/)?.[1];
  const form = useForm(() => store.openLink(code!, password));
  return (
    <Frame busy={form.busy} title={t('اربط الإضافة بخزنتك', 'Link this extension to your vault')} text={t('في برنامج خزنتي: الإعدادات ← إضافة جهاز جديد ← نسخ الرابط.', 'In My Vault: Settings, Add a new device, Copy the link.')}>
      <form className="stack" onSubmit={form.submit}>
        <Field label={t('رابط الجهاز', 'Device link')} error={link && !code ? t('الرابط ناقص. انسخه كاملاً.', 'The link is incomplete. Copy all of it.') : undefined}>{(id) => <input id={id} dir="ltr" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…#link=…" autoComplete="off" />}</Field>
        <Field label={t('كلمة المرور الرئيسية', 'Master password')} error={form.error}>{(id) => <SecretInput id={id} value={password} onValue={setPassword} autoComplete="off" />}</Field>
        <button className="primary wide" disabled={form.busy || !code || !password}>{form.busy ? t('لحظة…', 'One moment…') : t('ربط', 'Link')}</button>
        <button type="button" className="link" onClick={() => void chrome.tabs.create({ url: `${SITE}#/settings/devices` })}>{t('افتح برنامج خزنتي', 'Open My Vault')}</button>
      </form>
    </Frame>
  );
}

function Unlock() {
  const [password, setPassword] = useState('');
  const form = useForm(() => store.unlock(password));
  return (
    <Frame busy={form.busy} title={t('الخزنة مقفلة', 'Your vault is locked')}>
      <form className="stack" onSubmit={form.submit}>
        <Field label={t('كلمة المرور الرئيسية', 'Master password')} error={form.error}>{(id) => <SecretInput id={id} value={password} onValue={setPassword} autoComplete="off" autoFocus />}</Field>
        <button className="primary wide" disabled={form.busy || !password}>{form.busy ? t('لحظة…', 'One moment…') : t('فتح', 'Unlock')}</button>
      </form>
    </Frame>
  );
}

function Join() {
  const [password, setPassword] = useState('');
  const form = useForm(async () => { await store.joinCloud(password); await keepSession(store.exportKey()); });
  return (
    <Frame busy={form.busy} title={t('تغيّرت كلمة المرور', 'The password changed')} text={t('غيّرتها على جهاز آخر. اكتب الجديدة لتكمل المزامنة.', 'You changed it on another device. Type the new one to keep syncing.')}>
      <form className="stack" onSubmit={form.submit}>
        <Field label={t('كلمة المرور الجديدة', 'New password')} error={form.error}>{(id) => <SecretInput id={id} value={password} onValue={setPassword} autoComplete="off" autoFocus />}</Field>
        <button className="primary wide" disabled={form.busy || !password}>{t('متابعة', 'Continue')}</button>
      </form>
    </Frame>
  );
}

function Main({ page }: { page: Page | null }) {
  const { data, sync } = useVault();
  const [view, setView] = useState<'list' | 'add' | 'generate' | 'options'>('list');
  const [query, setQuery] = useState('');
  const logins = useMemo(() => Object.values(data.items).filter((i) => i.type === 'login' && !i.trashedAt), [data]);
  const here = useMemo(() => (page ? logins.map((item) => ({ item, fit: matchSite(item.url, page.url) })).filter((x) => x.fit)
    .sort((a, b) => b.fit - a.fit || Number(b.item.favorite) - Number(a.item.favorite) || a.item.title.localeCompare(b.item.title)).map((x) => x.item) : []), [logins, page]);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? logins.filter((i) => words.every((w) => `${i.title} ${i.username} ${i.url} ${i.tags.join(' ')}`.toLowerCase().includes(w))).slice(0, 30) : [];

  const use = async (item: Item) => {
    const otp = item.totp ? await totpCode(parseTotp(item.totp)).catch(() => undefined) : undefined;
    const done = await fill(page!, { username: item.username, password: item.password, otp });
    if (!done.username && !done.password && !done.otp) return toast(t('لم نجد حقول دخول في هذه الصفحة. انسخ البيانات من الأزرار.', 'No login fields on this page. Use the copy buttons.'), { bad: true });
    if (inWindow) toast(t('عُبّئت البيانات', 'Filled in')); else window.close();
  };
  const useGenerated = async (password: string) => {
    await copy(password, t('كلمة المرور', 'Password'));
    if (page && !(await fill(page, { password, fresh: true })).password) toast(t('نُسخت فقط. لا يوجد حقل كلمة مرور جديدة هنا.', 'Copied only. There is no new password field here.'));
  };

  if (view === 'add') return <Add page={page} onDone={() => setView('list')} />;
  if (view === 'options') return <Options onBack={() => setView('list')} />;
  if (view === 'generate') return (
    <div className="p-view stack"><Head title={t('المولّد', 'Generator')} onBack={() => setView('list')} />
      <Generator useText={page ? t('انسخها واكتبها هنا', 'Copy and type here') : t('نسخ', 'Copy')} onUse={(password) => guard(useGenerated(password))} /></div>
  );

  const row = (item: Item, first: boolean, fillable: boolean) => (
    <li key={item.id}>
      <button className="p-item" disabled={!fillable} onClick={() => guard(use(item))} autoFocus={first && fillable} aria-label={`${t('تعبئة', 'Fill')} ${item.title}`}>
        <Badge item={item} /><span className="item-text"><strong dir="auto">{item.title}</strong><small dir="auto">{item.username}</small></span>
        {fillable && <span className="fill-tag"><Zap />{t('تعبئة', 'Fill')}</span>}</button>
      {item.totp && <IconButton label={t('نسخ رمز التحقق', 'Copy the verification code')} onClick={() => guard(totpCode(parseTotp(item.totp)).then((code) => copy(code, t('رمز التحقق', 'Verification code'))))}><TimerReset /></IconButton>}
      <IconButton label={t(`نسخ كلمة مرور ${item.title}`, `Copy the password for ${item.title}`)} onClick={() => guard(copy(item.password, t('كلمة المرور', 'Password')))}><Copy /></IconButton>
    </li>
  );

  return (
    <div className="p-view p-main">
      <header className="p-top"><div className="search"><Search /><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('ابحث في الخزنة', 'Search the vault')} aria-label={t('بحث', 'Search')} /></div>
        <IconButton label={t('مزامنة', 'Sync')} onClick={() => void store.sync()}><RefreshCw className={sync.state === 'busy' ? 'turning' : ''} /></IconButton></header>
      {sync.state === 'error' && <p className="error" role="alert">{errorText(new Error(sync.error))}</p>}
      <section className="p-list">
        {words.length > 0 && <>{found.length ? <ul>{found.map((i) => row(i, false, here.includes(i)))}</ul> : <p className="hint">{t('لا توجد نتائج.', 'Nothing found.')}</p>}
          {page && found.some((i) => !here.includes(i)) && <p className="hint">{t('التعبئة متاحة فقط لما حُفظ لهذا الموقع.', 'Only logins saved for this site can be filled in.')}</p>}</>}
        {!words.length && page && <><h2 className="p-host"><bdi dir="ltr">{page.host}</bdi></h2>
          {here.length ? <ul>{here.map((i, n) => row(i, n === 0, true))}</ul> : (
            <div className="p-none"><ShieldAlert /><p>{t('لا يوجد حساب محفوظ لهذا العنوان. إن كنت تتوقع حساباً هنا فتأكد من العنوان، فقد تكون الصفحة مزيفة.', 'Nothing is saved for this address. If you expected a login here, check the address: the page may be fake.')}</p>
              <button className="primary" onClick={() => setView('add')}><Plus />{t('احفظ حساباً لهذا الموقع', 'Save a login for this site')}</button></div>)}</>}
        {!words.length && !page && <div className="p-none"><Zap /><p>{t('الإضافة جاهزة. افتح صفحة دخول لأي موقع، ثم اضغط أيقونة خزنتي أو Ctrl+Shift+L.', 'Ready. Open any sign-in page, then press the My Vault icon or Ctrl+Shift+L.')}</p></div>}
      </section>
      <footer className="p-bar">
        <button onClick={() => setView('add')}><Plus /><span>{t('إضافة', 'Add')}</span></button>
        <button onClick={() => setView('generate')}><Dices /><span>{t('المولّد', 'Generator')}</span></button>
        <button onClick={() => void chrome.tabs.create({ url: SITE })}><ExternalLink /><span>{t('الخزنة', 'Vault')}</span></button>
        <button onClick={() => setView('options')}><Settings /><span>{t('الإعدادات', 'Settings')}</span></button>
        <button onClick={() => void endSession()}><Lock /><span>{t('قفل', 'Lock')}</span></button>
      </footer>
    </div>
  );
}

function Head({ title, onBack }: { title: string; onBack: () => void }) {
  return <div className="back"><IconButton label={t('رجوع', 'Back')} onClick={onBack}><ArrowRight className="flip" /></IconButton><h1>{title}</h1></div>;
}

function Add({ page, onDone }: { page: Page | null; onDone: () => void }) {
  const [draft, setDraft] = useState({ title: page?.host ?? '', url: page?.origin ?? '', username: '', password: '' });
  const [generated, setGenerated] = useState(false);
  const set = (patch: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...patch }));
  useEffect(() => { if (page) void readTyped(page).then((seen) => seen && set(seen)).catch(() => {}); }, [page]);
  const form = useForm(async () => {
    await store.saveItem(newItem('login', { ...draft, title: draft.title.trim() || draft.url }));
    void chrome.runtime.sendMessage('sync');
    if (page && generated) await fill(page, { username: draft.username, password: draft.password, fresh: true }).catch(() => {});
    toast(t('حُفظ في خزنتك', 'Saved to your vault'));
    onDone();
  });
  return (
    <form className="p-view stack" onSubmit={form.submit}>
      <Head title={t('حساب جديد', 'New login')} onBack={onDone} />
      <Field label={t('الاسم', 'Name')}>{(id) => <input id={id} dir="auto" value={draft.title} onChange={(e) => set({ title: e.target.value })} />}</Field>
      <Field label={t('الموقع', 'Website')}>{(id) => <input id={id} dir="ltr" value={draft.url} onChange={(e) => set({ url: e.target.value })} />}</Field>
      <Field label={t('اسم المستخدم أو البريد', 'Username or email')}>{(id) => <input id={id} dir="ltr" value={draft.username} onChange={(e) => set({ username: e.target.value })} autoComplete="off" />}</Field>
      <Field label={t('كلمة المرور', 'Password')} error={form.error}>{(id) => <SecretInput id={id} value={draft.password} onValue={(password) => { set({ password }); setGenerated(false); }} autoComplete="off"
        extra={<IconButton label={t('توليد كلمة مرور', 'Generate a password')} onClick={() => { set({ password: generateRandom(RANDOM_DEFAULT) }); setGenerated(true); }}><Dices /></IconButton>} />}</Field>
      <Meter password={draft.password} />
      <button className="primary wide" disabled={form.busy || !draft.password || !(draft.title || draft.url)}>{generated && page ? t('حفظ وكتابتها في الصفحة', 'Save and type into the page') : t('حفظ', 'Save')}</button>
    </form>
  );
}

function Options({ onBack }: { onBack: () => void }) {
  const prefs = usePrefs();
  const [minutes, setMinutes] = useState(60);
  const [latest, setLatest] = useState('');
  const version = chrome.runtime.getManifest().version;
  useEffect(() => {
    void lockMinutes().then(setMinutes);
    void fetch(`${SITE}extension.json`, { cache: 'no-store', credentials: 'omit' }).then((r) => r.json()).then((x) => setLatest(String(x.version))).catch(() => {});
  }, []);
  const changeMinutes = (m: number) => { setMinutes(m); void chrome.storage.local.set({ lockMinutes: m }).then(() => keepSession(store.exportKey())); };
  return (
    <div className="p-view stack"><Head title={t('الإعدادات', 'Settings')} onBack={onBack} />
      <div className="field"><b>{t('القفل بعد آخر استخدام', 'Lock after last use')}</b><Choice label={t('القفل بعد آخر استخدام', 'Lock after last use')} value={minutes} onChange={changeMinutes} options={[[15, t('15 دقيقة', '15 min')], [60, t('ساعة', '1 hour')], [240, t('4 ساعات', '4 hours')]]} />
        <p className="hint">{t('تُقفل أيضاً عند قفل ويندوز أو إغلاق المتصفح.', 'Also locks when Windows locks or the browser closes.')}</p></div>
      <div className="field"><b>{t('اللغة', 'Language')}</b><Choice label={t('اللغة', 'Language')} value={prefs.lang} onChange={(lang) => setPrefs({ lang })} options={[['ar', 'العربية'], ['en', 'English']]} /></div>
      <div className="field"><b>{t('الألوان', 'Colours')}</b><Choice label={t('الألوان', 'Colours')} value={prefs.theme} onChange={(theme) => setPrefs({ theme })} options={[['dark', t('نيون', 'Neon')], ['light', t('فاتح', 'Light')], ['auto', t('حسب الجهاز', 'Device')]]} /></div>
      <p className="hint">{t('الإصدار', 'Version')} <bdi dir="ltr">{version}</bdi>{latest === version && ` · ${t('الأحدث', 'up to date')}`}</p>
      {latest && latest !== version && <button className="primary" onClick={() => void chrome.tabs.create({ url: `${SITE}#/settings/extension` })}>{t(`تحديث متاح: ${latest}`, `Update available: ${latest}`)}</button>}
      <button className="danger" onClick={() => { if (confirm(t('إلغاء ربط الإضافة بخزنتك؟ تبقى الخزنة على أجهزتك الأخرى.', 'Unlink this extension? The vault stays on your other devices.'))) void endSession().then(() => store.forgetDevice()); }}>{t('إلغاء الربط', 'Unlink')}</button>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
