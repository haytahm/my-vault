import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight, Cloud, Copy, FileKey, Fingerprint, KeyRound, Plus, Printer } from 'lucide-react';
import { generatePhrase, PHRASE_DEFAULT } from '../core/generator';
import { level } from '../core/strength';
import { Dial, Field, IconButton, Meter, SecretInput, useBits } from './bits';
import { copy, errorText, setPrefs, store, t, usePrefs, useVault } from './env';
import { TargetFields, useTarget } from './Connect';

export function NewPassword({ value, onValue, repeat, onRepeat }: { value: string; onValue: (v: string) => void; repeat: string; onRepeat: (v: string) => void }) {
  return (
    <>
      <Field label={t('كلمة المرور الرئيسية الجديدة', 'New master password')}
        hint={<>{t('الوحيدة التي ستحفظها. جملة طويلة أفضل من رموز معقّدة.', 'The only one you will remember. A long phrase beats odd symbols.')}{' '}
          <button type="button" className="link" onClick={() => { const p = generatePhrase({ ...PHRASE_DEFAULT, words: 5 }); onValue(p); onRepeat(''); void copy(p, t('العبارة المقترحة', 'Suggested phrase'), true); }}>{t('اقترح عبارة', 'Suggest a phrase')}</button></>}>
        {(id) => <SecretInput id={id} value={value} onValue={onValue} autoComplete="new-password" autoFocus />}
      </Field>
      <Meter password={value} />
      <Field label={t('اكتبها مرة أخرى', 'Type it again')} error={repeat && repeat !== value ? t('الكلمتان غير متطابقتين.', 'The two do not match.') : undefined}>
        {(id) => <SecretInput id={id} value={repeat} onValue={onRepeat} autoComplete="new-password" />}
      </Field>
    </>
  );
}

export function useNewPassword() {
  const [value, onValue] = useState('');
  const [repeat, onRepeat] = useState('');
  const strong = level(useBits(value)) >= 2 && value.length >= 10;
  return { fields: { value, onValue, repeat, onRepeat }, value, ok: strong && value === repeat };
}

export function RecoveryKey({ value, onDone }: { value: string; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  return (
    <div className="stack recovery">
      <h1>{t('مفتاح الاسترداد', 'Recovery key')}</h1>
      <p>{t('إن نسيت كلمة المرور الرئيسية، فهذا هو الطريق الوحيد للعودة. اطبعه أو اكتبه على ورقة واحفظه بعيداً عن الجهاز.', 'If you forget the master password, this is the only way back. Print it or write it down, and keep it away from this device.')}</p>
      <output className="recovery-key mono" dir="ltr" data-testid="recovery">{value.split('-').map((part, i) => <span key={i}>{part}</span>)}</output>
      <div className="row no-print">
        <button type="button" onClick={() => print()}><Printer />{t('طباعة', 'Print')}</button>
        <button type="button" onClick={() => void copy(value, t('مفتاح الاسترداد', 'Recovery key'), true)}><Copy />{t('نسخ', 'Copy')}</button>
      </div>
      <label className="check no-print"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />{t('حفظته في مكان آمن خارج هذا الجهاز', 'I saved it somewhere safe, off this device')}</label>
      <button type="button" className="primary wide no-print" disabled={!saved} onClick={onDone}>{t('متابعة إلى الخزنة', 'Continue to the vault')}</button>
    </div>
  );
}

type View = 'home' | 'create' | 'cloud' | 'backup' | 'link' | 'recover';

export function Gate({ link, onLinkUsed, onRecovery }: { link: string; onLinkUsed: () => void; onRecovery: (key: string) => void }) {
  const { phase, quick } = useVault();
  const { lang } = usePrefs();
  const [view, setView] = useState<View>(link && phase === 'welcome' ? 'link' : 'home');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [recovery, setRecovery] = useState('');
  const [file, setFile] = useState('');
  const next = useNewPassword();
  const target = useTarget();
  const open = (v: View) => { setView(v); setError(''); setPassword(''); };

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await work(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const submit = (work: () => Promise<unknown>) => (e: FormEvent) => { e.preventDefault(); if (!busy) void run(work); };
  const quickOpen = () => run(() => store.quickUnlock());
  useEffect(() => { if (phase === 'locked' && quick && document.hasFocus()) void quickOpen(); }, [phase, quick]);

  const master = (label = t('كلمة المرور الرئيسية', 'Master password')) => (
    <Field label={label} error={error}>{(id) => <SecretInput id={id} value={password} onValue={setPassword} autoComplete="current-password" autoFocus />}</Field>
  );
  const button = (text: string, ready: boolean) => <button className="primary wide" disabled={busy || !ready}>{busy ? t('لحظة…', 'One moment…') : text}</button>;

  let body: ReactNode;
  if (phase === 'locked' && view !== 'recover') {
    body = (
      <form className="stack" onSubmit={submit(() => store.unlock(password))}>
        <h1>{t('الخزنة مقفلة', 'Your vault is locked')}</h1>
        {master()}
        {button(t('فتح', 'Unlock'), !!password)}
        {quick && <button type="button" className="wide" disabled={busy} onClick={() => void quickOpen()}><Fingerprint />{t('فتح بالبصمة أو Windows Hello', 'Use fingerprint or Windows Hello')}</button>}
        {error && <p className="hint">{t('هل غيّرتها على جهاز آخر؟ افتح هنا بالقديمة مرة واحدة، ثم ستُطلب الجديدة.', 'Changed it on another device? Open here with the old one once; the new one is asked for next.')}</p>}
        <button type="button" className="link" onClick={() => open('recover')}>{t('نسيت كلمة المرور', 'I forgot the password')}</button>
      </form>
    );
  } else if (view === 'recover') {
    body = (
      <form className="stack" onSubmit={submit(async () => onRecovery(await store.recover(recovery, next.value)))}>
        <Back onClick={() => open('home')} title={t('فتح بمفتاح الاسترداد', 'Open with the recovery key')} />
        <Field label={t('مفتاح الاسترداد', 'Recovery key')} error={error && t('المفتاح غير صحيح. تأكد من الأحرف.', 'That key is not correct. Check the characters.')}>
          {(id) => <textarea id={id} dir="ltr" className="mono" rows={2} value={recovery} onChange={(e) => setRecovery(e.target.value)} />}
        </Field>
        <NewPassword {...next.fields} />
        {button(t('فتح وتغيير كلمة المرور', 'Open and change the password'), next.ok && !!recovery)}
      </form>
    );
  } else if (view === 'create') {
    body = (
      <form className="stack" onSubmit={submit(async () => { onRecovery(await store.create(next.value)); void navigator.storage?.persist?.(); })}>
        <Back onClick={() => open('home')} title={t('خزنة جديدة', 'New vault')} />
        <NewPassword {...next.fields} />
        {error && <p className="error" role="alert">{error}</p>}
        {button(t('إنشاء الخزنة', 'Create the vault'), next.ok)}
      </form>
    );
  } else if (view === 'cloud') {
    body = (
      <form className="stack" onSubmit={submit(() => store.openCloud(target.value, password))}>
        <Back onClick={() => open('home')} title={t('خزنتي على GitHub', 'My vault on GitHub')} />
        <TargetFields {...target} />
        {master()}
        {button(t('جلب الخزنة وفتحها', 'Fetch and open'), target.ok && !!password)}
      </form>
    );
  } else if (view === 'backup') {
    body = (
      <form className="stack" onSubmit={submit(() => store.openBackup(file, password))}>
        <Back onClick={() => open('home')} title={t('من نسخة احتياطية', 'From a backup file')} />
        <Field label={t('ملف النسخة المشفّرة', 'Encrypted backup file')}>
          {(id) => <input id={id} type="file" accept=".json,application/json" onChange={async (e) => setFile(await e.target.files?.[0]?.text() ?? '')} />}
        </Field>
        {master()}
        {button(t('استعادة وفتح', 'Restore and open'), !!file && !!password)}
      </form>
    );
  } else if (view === 'link') {
    body = (
      <form className="stack" onSubmit={submit(async () => { await store.openLink(link, password); onLinkUsed(); })}>
        <h1>{t('أهلاً بجهازك الجديد', 'Welcome to your new device')}</h1>
        <p>{t('الرابط جاهز. اكتب كلمة المرور الرئيسية لتصل خزنتك إلى هنا.', 'The link is ready. Type your master password to bring your vault here.')}</p>
        {master()}
        {button(t('نقل الخزنة إلى هذا الجهاز', 'Bring my vault here'), !!password)}
        <button type="button" className="link" onClick={() => { onLinkUsed(); open('home'); }}>{t('طريقة أخرى', 'Another way')}</button>
      </form>
    );
  } else {
    body = (
      <div className="stack">
        <h1>{t('خزنتي', 'My Vault')}</h1>
        <p>{t('كلمات مرورك مشفّرة على جهازك، ولا يفتحها غيرك.', 'Your passwords, encrypted on your device. Only you can open them.')}</p>
        <button className="primary wide" onClick={() => open('create')}><Plus />{t('إنشاء خزنة جديدة', 'Create a new vault')}</button>
        <h2 className="divider">{t('عندي خزنة على جهاز آخر', 'I have a vault on another device')}</h2>
        <button className="wide" onClick={() => open('cloud')}><Cloud />{t('جلبها من GitHub', 'Fetch it from GitHub')}</button>
        <button className="wide" onClick={() => open('backup')}><FileKey />{t('فتح نسخة احتياطية', 'Open a backup file')}</button>
      </div>
    );
  }

  return (
    <main className="gate">
      <div className="gate-dial"><Dial value={busy ? 0.3 : phase === 'locked' ? 0 : 1} spin={busy}><KeyRound /></Dial></div>
      <section className="gate-panel">{body}</section>
      <button className="link gate-lang" onClick={() => setPrefs({ lang: lang === 'ar' ? 'en' : 'ar' })}>{lang === 'ar' ? 'English' : 'العربية'}</button>
    </main>
  );
}

function Back({ onClick, title }: { onClick: () => void; title: string }) {
  return <div className="back"><IconButton label={t('رجوع', 'Back')} onClick={onClick}><ArrowRight className="flip" /></IconButton><h1>{title}</h1></div>;
}
