import { useEffect, useRef, useState } from 'react';
import { CloudAlert, CloudCheck, CloudOff, Dices, KeyRound, Lock, RefreshCw, Settings, ShieldCheck, X } from 'lucide-react';
import { clearToasts, closeToast, getPrefs, go, store, t, toast, usePrefs, useRoute, useToasts, useVault } from './env';
import { Gate, RecoveryKey } from './Gate';
import { Dial, IconButton } from './bits';
import { VaultPage } from './Vault';
import { Generator } from './Generator';
import { HealthPage } from './Health';
import { SettingsPage } from './Settings';

/** The link leaves the address bar and the history at once. */
const firstLink = (() => {
  const match = location.hash.match(/^#link=([\w-]+)$/);
  if (match) history.replaceState(null, '', location.pathname);
  return match?.[1] ?? '';
})();

function useAutoLock(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let last = Date.now();
    const touch = () => { check(); last = Date.now(); };
    const check = () => { if (Date.now() - last > getPrefs().lockAfter * 60_000) store.lock(); };
    const hidden = () => { if (document.hidden && getPrefs().lockHidden) store.lock(); else check(); };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    events.forEach((e) => addEventListener(e, touch, { passive: true }));
    document.addEventListener('visibilitychange', hidden);
    const timer = setInterval(check, 5000);
    return () => { events.forEach((e) => removeEventListener(e, touch)); document.removeEventListener('visibilitychange', hidden); clearInterval(timer); };
  }, [on]);
}

export function App() {
  const { phase, sync } = useVault();
  usePrefs();
  const [page = 'vault'] = useRoute();
  const [link, setLink] = useState(firstLink);
  const [recovery, setRecovery] = useState('');
  useAutoLock(phase === 'unlocked' && !recovery);

  useEffect(() => { void store.init(); }, []);
  useEffect(() => { if (phase === 'locked') clearToasts(); }, [phase]); // a message may name an item
  useEffect(() => {
    if (phase === 'locked' && link) { setLink(''); toast(t('هذا الجهاز فيه خزنة بالفعل، فلم يُستخدم الرابط.', 'This device already has a vault, so the link was not used.')); }
  }, [phase, link]);
  useEffect(() => {
    if (phase !== 'unlocked') return;
    const refresh = () => { if (!document.hidden) store.scheduleSync(0); };
    addEventListener('online', refresh); document.addEventListener('visibilitychange', refresh);
    const timer = setInterval(refresh, 120_000);
    return () => { removeEventListener('online', refresh); document.removeEventListener('visibilitychange', refresh); clearInterval(timer); };
  }, [phase]);

  if (recovery) return <><main className="gate"><section className="gate-panel"><RecoveryKey value={recovery} onDone={() => { setRecovery(''); go('vault'); }} /></section></main><Toasts /></>;
  if (phase === 'loading') return null;
  if (phase !== 'unlocked') return <><Gate key={phase} link={link} onLinkUsed={() => setLink('')} onRecovery={setRecovery} /><Toasts /></>;

  const pages = [
    ['vault', t('الخزنة', 'Vault'), <KeyRound key="i" />], ['generator', t('المولّد', 'Generator'), <Dices key="i" />],
    ['health', t('الأمان', 'Security'), <ShieldCheck key="i" />], ['settings', t('الإعدادات', 'Settings'), <Settings key="i" />],
  ] as const;
  const current = pages.some(([p]) => p === page) ? page : 'vault';
  const syncView = {
    off: [<CloudOff key="i" />, t('غير متصلة', 'Not connected')], idle: [<CloudCheck key="i" />, t('متزامنة', 'In sync')], busy: [<RefreshCw key="i" className="turning" />, t('تتزامن…', 'Syncing…')],
    error: [<CloudAlert key="i" />, t('لم تتزامن', 'Not synced')], 'needs-password': [<CloudAlert key="i" />, t('تحتاج كلمة المرور', 'Needs password')],
  }[sync.state];

  return (
    <div className="shell">
      <nav aria-label={t('الأقسام', 'Sections')}>
        <div className="brand"><Dial value={1}><KeyRound /></Dial><b>{t('خزنتي', 'My Vault')}</b></div>
        {pages.map(([p, text, icon]) => <a key={p} href={`#/${p}`} aria-current={current === p ? 'page' : undefined}>{icon}<span>{text}</span></a>)}
        <div className="nav-end">
          <a href="#/settings/devices" className={`sync-chip ${sync.state}`} data-testid="sync" data-state={sync.state}>{syncView[0]}<span>{syncView[1]}</span></a>
          <button onClick={store.lock} aria-label={t('قفل الخزنة', 'Lock the vault')}><Lock /><span>{t('قفل', 'Lock')}</span></button>
        </div>
      </nav>
      <main className="content">
        {current === 'vault' && <VaultPage />}
        {current === 'generator' && <div className="page"><h1>{t('مولّد كلمات المرور', 'Password generator')}</h1><Generator /></div>}
        {current === 'health' && <HealthPage />}
        {current === 'settings' && <SettingsPage onRecovery={setRecovery} />}
      </main>
      <Toasts />
    </div>
  );
}

function Toasts() {
  const toasts = useToasts();
  const ref = useRef<HTMLDivElement>(null);
  // Shown again at each change, so messages sit above an open dialog.
  useEffect(() => { const e = ref.current!; if (e.matches(':popover-open')) e.hidePopover(); if (toasts.length) e.showPopover(); }, [toasts]);
  return (
    <div ref={ref} popover="manual" className="toasts" role="status" aria-live="polite">
      {toasts.map((x) => <div key={x.id} className={x.bad ? 'bad' : ''}><span>{x.text}</span>
        {x.undo && <button className="link" onClick={() => { x.undo!(); closeToast(x.id); }}>{t('تراجع', 'Undo')}</button>}
        <IconButton label={t('إغلاق', 'Close')} onClick={() => closeToast(x.id)}><X /></IconButton></div>)}
    </div>
  );
}
