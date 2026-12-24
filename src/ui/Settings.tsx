import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Cloud, Copy, Download, Fingerprint, KeyRound, MonitorSmartphone, RefreshCw, Trash2, Unplug, Upload } from 'lucide-react';
import qrcode from 'qrcode-generator';
import { parseImport, toCsv, withoutDuplicates } from '../core/transfer';
import { quickAvailable } from '../core/passkey';
import { Choice, Field, Modal, SecretInput, Switch } from './bits';
import { copy, download, errorText, setPrefs, store, t, time, toast, usePrefs, useRoute, useVault } from './env';
import { NewPassword, useNewPassword } from './Gate';
import { TargetFields, useTarget } from './Connect';

const today = () => new Date().toISOString().slice(0, 10);

/** Asks for the master password again before anything sensitive. */
function Confirm({ title, action, children, onDone, onClose }: { title: string; action: string; children?: ReactNode; onDone: (password: string) => Promise<unknown>; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await onDone(password); } catch (x) { setError(errorText(x)); setBusy(false); }
  };
  return (
    <Modal title={title} onClose={onClose}><form className="stack" onSubmit={submit}>{children}
      <Field label={t('كلمة المرور الرئيسية', 'Master password')} error={error}>{(id) => <SecretInput id={id} value={password} onValue={setPassword} autoComplete="current-password" autoFocus />}</Field>
      <button className="primary wide" disabled={busy || !password}>{busy ? t('لحظة…', 'One moment…') : action}</button></form></Modal>
  );
}

function Qr({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, 'L'); qr.addData(text); qr.make();
    const n = qr.getModuleCount(); let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return { size: n, path: d };
  }, [text]);
  return <svg className="qr" viewBox={`-3 -3 ${size + 6} ${size + 6}`} shapeRendering="crispEdges" role="img" aria-label={t('رمز الجهاز الجديد', 'New device code')}><path d={path} /></svg>;
}

type Ask = 'link' | 'csv' | 'quick' | 'join' | 'backup' | 'connect' | 'password' | null;

export function SettingsPage({ onRecovery }: { onRecovery: (key: string) => void }) {
  const { data, sync, quick } = useVault();
  const prefs = usePrefs();
  const [, section] = useRoute();
  const [ask, setAsk] = useState<Ask>(null);
  const [link, setLink] = useState('');
  const [canQuick, setCanQuick] = useState(false);
  const [backup, setBackup] = useState('');
  const importInput = useRef<HTMLInputElement>(null), backupInput = useRef<HTMLInputElement>(null);
  const close = () => { setAsk(null); setLink(''); };
  useEffect(() => { void quickAvailable().then(setCanQuick); }, []);
  useEffect(() => { if (section) document.getElementById(section)?.scrollIntoView(); }, [section]);
  const target = data.sync.target;
  const items = Object.values(data.items).filter((i) => !i.trashedAt);

  const importFile = async (file?: File) => {
    if (!file) return;
    try {
      const all = parseImport(await file.text());
      const fresh = withoutDuplicates(all, items);
      if (!fresh.length) return toast(t('كل ما في الملف موجود في خزنتك.', 'Everything in this file is already in your vault.'));
      if (!confirm(t(`إضافة ${fresh.length} عنصراً؟ (${all.length - fresh.length} مكرر لن يُضاف)`, `Add ${fresh.length} items? (${all.length - fresh.length} duplicates skipped)`))) return;
      await store.addItems(fresh);
      toast(t(`أُضيف ${fresh.length}. احذف ملف الاستيراد الآن، فهو غير مشفّر.`, `Added ${fresh.length}. Delete the import file now: it is not encrypted.`));
    } catch (e) { toast(errorText(e), { bad: true }); }
  };

  const status = !target ? t('هذا الجهاز فقط. لا توجد نسخة سحابية.', 'This device only. There is no cloud copy.')
    : sync.state === 'busy' ? t('تجري المزامنة…', 'Syncing…')
      : sync.state === 'needs-password' ? t('الخزنة السحابية لها كلمة مرور مختلفة.', 'The cloud vault has a different password.')
        : sync.state === 'error' ? errorText(new Error(sync.error))
          : sync.lastAt ? t(`متزامنة. آخر مرة ${time(sync.lastAt)}`, `In sync. Last at ${time(sync.lastAt)}`) : t('متصلة.', 'Connected.');

  return (
    <div className="page settings">
      <h1>{t('الإعدادات', 'Settings')}</h1>

      <section id="devices"><h2>{t('أجهزتي والمزامنة', 'My devices and sync')}</h2>
        <p className={`status ${sync.state}`}><Cloud />{status}</p>
        {target && <p className="hint"><bdi dir="ltr">{target.owner}/{target.repo}</bdi></p>}
        <div className="row">
          {!target && <button className="primary" onClick={() => setAsk('connect')}><Cloud />{t('ربط GitHub', 'Connect GitHub')}</button>}
          {target && sync.state === 'needs-password' && <button className="primary" onClick={() => setAsk('join')}>{t('إكمال المزامنة', 'Finish syncing')}</button>}
          {target && sync.state !== 'needs-password' && <button className="primary" onClick={() => setAsk('link')}><MonitorSmartphone />{t('إضافة جهاز جديد', 'Add a new device')}</button>}
          {target && <button disabled={sync.state === 'busy'} onClick={() => void store.sync()}><RefreshCw />{t('مزامنة الآن', 'Sync now')}</button>}
          {target && <button onClick={() => setAsk('connect')}>{t('تجديد رمز GitHub', 'Renew the GitHub token')}</button>}
          {target && <button className="danger" onClick={() => { if (confirm(t('إيقاف المزامنة على هذا الجهاز؟ لن تُحذف النسخة السحابية.', 'Stop syncing on this device? The cloud copy stays.'))) void store.disconnect().catch((e) => toast(errorText(e), { bad: true })); }}><Unplug />{t('فصل', 'Disconnect')}</button>}
        </div>
      </section>

      <section id="security"><h2>{t('الحماية', 'Protection')}</h2>
        <Switch label={t('فتح بالبصمة أو Windows Hello', 'Fingerprint or Windows Hello')} hint={canQuick ? t('كلمة المرور الرئيسية تبقى صالحة دائماً.', 'The master password always works too.') : t('غير متاح على هذا الجهاز.', 'Not available on this device.')}
          checked={quick} disabled={!canQuick && !quick} onChange={(on) => (on ? setAsk('quick') : void store.disableQuick())} />
        <div className="setting"><span>{t('القفل التلقائي', 'Lock automatically')}</span><Choice label={t('القفل التلقائي', 'Lock automatically')} value={prefs.lockAfter} onChange={(lockAfter) => setPrefs({ lockAfter })}
          options={[[1, t('دقيقة', '1 min')], [5, t('5 دقائق', '5 min')], [15, t('15 دقيقة', '15 min')], [60, t('ساعة', '1 hour')]]} /></div>
        <Switch label={t('قفل عند مغادرة الصفحة', 'Lock when I leave the page')} checked={prefs.lockHidden} onChange={(lockHidden) => setPrefs({ lockHidden })} />
        <div className="setting"><span>{t('مسح الحافظة بعد النسخ', 'Clear the clipboard after copying')}<small>{t('سجل الحافظة في ويندوز (Win+V) قد يحتفظ بنسخة. أوقفه من إعدادات ويندوز.', 'Windows clipboard history (Win+V) may keep a copy. Turn it off in Windows settings.')}</small></span>
          <Choice label={t('مسح الحافظة', 'Clear clipboard')} value={prefs.clearAfter} onChange={(clearAfter) => setPrefs({ clearAfter })} options={[[15, t('15 ث', '15 s')], [30, t('30 ث', '30 s')], [60, t('60 ث', '60 s')], [0, t('أبداً', 'Never')]]} /></div>
        <div className="row"><button onClick={() => setAsk('password')}><KeyRound />{t('تغيير كلمة المرور الرئيسية', 'Change the master password')}</button></div>
      </section>

      <section id="extension"><h2>{t('التعبئة التلقائية في Chrome وEdge', 'Autofill in Chrome and Edge')}</h2>
        <p>{t('إضافة للمتصفح تكتب اسم المستخدم وكلمة المرور بضغطة منك، وفقط في الموقع الذي حُفظت له. للكمبيوتر.', 'A browser extension that types your username and password when you click, only on the site they were saved for. For computers.')}</p>
        <div><a className="button" href="./extension.zip" download="my-vault-extension.zip"><Download />{t('تنزيل الإضافة', 'Download the extension')}</a></div>
        <details className="guide"><summary>{t('طريقة التثبيت والتحديث', 'How to install and update')}</summary>
          <ol>
            <li>{t('فك ضغط الملف في مجلد دائم لا تحذفه، مثل المستندات.', 'Unzip into a permanent folder that you will not delete, such as Documents.')}</li>
            <li>{t('افتح', 'Open')} <code dir="ltr">chrome://extensions</code> {t('أو', 'or')} <code dir="ltr">edge://extensions</code> {t('وفعّل «وضع المطور» (Developer mode).', 'and turn on Developer mode.')}</li>
            <li>{t('اضغط Load unpacked واختر المجلد.', 'Press Load unpacked and choose the folder.')}</li>
            <li>{t('ثبّت الأيقونة من قائمة الإضافات، ثم اربطها من «إضافة جهاز جديد» أعلاه.', 'Pin the icon from the extensions menu, then link it with “Add a new device” above.')}</li>
            <li>{t('للتحديث: نزّل الملف من جديد وفكّه في المجلد نفسه، ثم اضغط زر التحديث على بطاقة الإضافة. يبقى الربط كما هو.', 'To update: download again, unzip into the same folder, then press reload on the extension’s card. It stays linked.')}</li>
          </ol></details>
      </section>

      <section id="data"><h2>{t('بياناتي', 'My data')}</h2>
        <div className="action"><div><b>{t('استيراد', 'Import')}</b><p>{t('ملف CSV من Chrome أو Edge أو Firefox، أو JSON من Bitwarden. لا يُستبدل شيء موجود.', 'CSV from Chrome, Edge or Firefox, or JSON from Bitwarden. Nothing existing is replaced.')}</p></div>
          <button onClick={() => importInput.current!.click()}><Upload />{t('اختر ملفاً', 'Choose a file')}</button></div>
        <div className="action"><div><b>{t('نسخة احتياطية مشفّرة', 'Encrypted backup')}</b><p>{t('آمنة للحفظ على فلاش أو Drive. تُفتح بكلمة المرور الرئيسية الحالية.', 'Safe on a USB stick or Drive. Opens with the current master password.')}</p></div>
          <button onClick={() => void store.exportBackup().then((text) => download(`my-vault-${today()}.vault.json`, text, 'application/json'))}><Download />{t('تنزيل', 'Download')}</button></div>
        <div className="action"><div><b>{t('استعادة نسخة', 'Restore a backup')}</b><p>{t('تُدمج مع الموجود، والأحدث هو الذي يبقى.', 'Joined with what is here; the newest edit stays.')}</p></div>
          <button onClick={() => backupInput.current!.click()}><Upload />{t('اختر النسخة', 'Choose the backup')}</button></div>
        <div className="action"><div><b>{t('تصدير غير مشفّر (CSV)', 'Plain export (CSV)')}</b><p>{t('للانتقال إلى برنامج آخر فقط. أي شخص يفتح الملف يقرأ كل شيء.', 'Only for moving to another app. Anyone who opens the file can read everything.')}</p></div>
          <button className="danger" onClick={() => setAsk('csv')}>{t('تصدير', 'Export')}</button></div>
        <input ref={importInput} hidden type="file" accept=".csv,.json" data-testid="import" onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
        <input ref={backupInput} hidden type="file" accept=".json" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setBackup(await f.text()); setAsk('backup'); } }} />
      </section>

      <section id="look"><h2>{t('المظهر', 'Appearance')}</h2>
        <div className="setting"><span>{t('اللغة', 'Language')}</span><Choice label={t('اللغة', 'Language')} value={prefs.lang} onChange={(lang) => setPrefs({ lang })} options={[['ar', 'العربية'], ['en', 'English']]} /></div>
        <div className="setting"><span>{t('الألوان', 'Colours')}</span><Choice label={t('الألوان', 'Colours')} value={prefs.theme} onChange={(theme) => setPrefs({ theme })} options={[['dark', t('نيون', 'Neon')], ['light', t('فاتح', 'Light')], ['auto', t('حسب الجهاز', 'Device')]]} /></div>
      </section>

      <section id="leave"><h2>{t('ترك هذا الجهاز', 'Leaving this device')}</h2>
        <div className="action"><div><b>{t('مسح الخزنة من هذا الجهاز', 'Remove the vault from this device')}</b><p>{t('افعلها قبل بيع الجهاز القديم، بعد أن ترى كل شيء على الجديد.', 'Do this before selling an old device, once you see everything on the new one.')}</p></div>
          <button className="danger" onClick={() => {
            const safe = target && sync.state === 'idle' && sync.lastAt;
            if (confirm(safe ? t('مسح النسخة من هذا الجهاز؟ تبقى نسختك السحابية.', 'Remove the copy on this device? Your cloud copy stays.')
              : t('تحذير: لا توجد نسخة سحابية مؤكدة الآن. إن لم تكن لديك نسخة احتياطية فستفقد كل شيء. متابعة؟', 'Warning: there is no confirmed cloud copy right now. Without a backup you will lose everything. Continue?'))) void store.forgetDevice();
          }}><Trash2 />{t('مسح', 'Remove')}</button></div>
      </section>

      {ask === 'connect' && <ConnectDialog onClose={close} />}
      {ask === 'password' && <PasswordDialog onClose={close} onRecovery={onRecovery} />}
      {ask === 'quick' && <Confirm title={t('تفعيل البصمة', 'Turn on biometrics')} action={t('تفعيل', 'Turn on')} onClose={close} onDone={async (p) => { await store.enableQuick(p); close(); toast(t('فُعّل الفتح بالبصمة', 'Biometric unlock is on')); }}><Fingerprint className="big" /></Confirm>}
      {ask === 'join' && <Confirm title={t('إكمال المزامنة', 'Finish syncing')} action={t('دمج ومتابعة', 'Join and continue')} onClose={close} onDone={async (p) => { await store.joinCloud(p); close(); toast(t('اكتمل الدمج. افتح هذا الجهاز بكلمة المرور هذه من الآن.', 'Joined. This device now uses that password.')); }}>
        <p>{t('اكتب كلمة مرور الخزنة السحابية (الجديدة إن غيّرتها على جهاز آخر). تُدمج تعديلات هذا الجهاز معها.', 'Type the cloud vault’s password (the new one, if you changed it elsewhere). Edits here are joined with it.')}</p></Confirm>}
      {ask === 'backup' && <Confirm title={t('استعادة نسخة', 'Restore a backup')} action={t('دمج النسخة', 'Join the backup')} onClose={close} onDone={async (p) => { await store.openBackup(backup, p); close(); toast(t('دُمجت النسخة', 'Backup joined')); }}><p>{t('اكتب كلمة المرور التي كانت للخزنة وقت إنشاء النسخة.', 'Type the password the vault had when the backup was made.')}</p></Confirm>}
      {ask === 'csv' && <Confirm title={t('تصدير غير مشفّر', 'Plain export')} action={t('تصدير', 'Export')} onClose={close} onDone={async (p) => { await store.verify(p); download(`my-vault-${today()}.csv`, toCsv(items), 'text/csv'); close(); }}><p className="error">{t('الملف سيحتوي كل كلمات مرورك مقروءة. احذفه فور استخدامه.', 'The file will hold every password in readable form. Delete it right after use.')}</p></Confirm>}
      {ask === 'link' && (link ? (
        <Modal title={t('إضافة جهاز جديد', 'Add a new device')} onClose={close}>
          <div className="stack device-link">
            <p>{t('للجوال: صوّر الرمز بالكاميرا. لكمبيوتر جديد: انسخ الرابط وأرسله لنفسك وافتحه هناك. ثم اكتب كلمة المرور الرئيسية.', 'Phone: point the camera at the code. New computer: copy the link, send it to yourself and open it there. Then type the master password.')}</p>
            <Qr text={link} />
            <button className="primary wide" onClick={() => void copy(link, t('رابط الجهاز', 'Device link'))}><Copy />{t('نسخ الرابط', 'Copy the link')}</button>
            <p className="hint">{t('الرابط مقفل بكلمة المرور الرئيسية، لكن لا تنشره، واحذف الرسالة بعد الاستخدام.', 'The link is locked with your master password. Still, do not post it, and delete the message afterwards.')}</p>
          </div></Modal>
      ) : <Confirm title={t('إضافة جهاز جديد', 'Add a new device')} action={t('أنشئ الرابط', 'Create the link')} onClose={close} onDone={async (p) => setLink(`${location.origin}${location.pathname}#link=${await store.makeLink(p)}`)} />)}
    </div>
  );
}

function ConnectDialog({ onClose }: { onClose: () => void }) {
  const target = useTarget();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await store.connect(target.value); onClose(); toast(t('اتصلت الخزنة بـ GitHub', 'Vault connected to GitHub')); } catch (x) { setError(errorText(x)); setBusy(false); }
  };
  return <Modal title={t('ربط GitHub', 'Connect GitHub')} onClose={onClose}><form className="stack" onSubmit={submit}><TargetFields {...target} />
    {error && <p className="error" role="alert">{error}</p>}<button className="primary wide" disabled={busy || !target.ok}>{busy ? t('لحظة…', 'One moment…') : t('ربط ومزامنة', 'Connect and sync')}</button></form></Modal>;
}

function PasswordDialog({ onClose, onRecovery }: { onClose: () => void; onRecovery: (key: string) => void }) {
  const [current, setCurrent] = useState('');
  const next = useNewPassword();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { onRecovery(await store.changePassword(current, next.value)); onClose(); } catch (x) { setError(errorText(x)); setBusy(false); }
  };
  return <Modal title={t('تغيير كلمة المرور الرئيسية', 'Change the master password')} onClose={onClose}><form className="stack" onSubmit={submit}>
    <Field label={t('الحالية', 'Current')} error={error}>{(id) => <SecretInput id={id} value={current} onValue={setCurrent} autoComplete="current-password" />}</Field>
    <NewPassword {...next.fields} />
    <p className="hint">{t('ستحصل على مفتاح استرداد جديد، ويتوقف القديم. أجهزتك الأخرى ستطلب الكلمة الجديدة.', 'You get a new recovery key and the old one stops. Your other devices will ask for the new password.')}</p>
    <button className="primary wide" disabled={busy || !current || !next.ok}>{busy ? t('لحظة…', 'One moment…') : t('تغيير', 'Change')}</button></form></Modal>;
}
