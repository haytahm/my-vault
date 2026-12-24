import { useEffect, useMemo, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { Item } from '../core/model';
import { breachCount, level, passwordBits } from '../core/strength';
import { Badge } from './Badge';
import { Dial } from './bits';
import { t, toast, useVault } from './env';

export function HealthPage() {
  const { data } = useVault();
  const logins = useMemo(() => Object.values(data.items).filter((i) => i.type === 'login' && i.password && !i.trashedAt), [data]);
  const [weak, setWeak] = useState<Item[]>([]);
  const [leaked, setLeaked] = useState<Map<string, number> | null>(null);
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    void Promise.all(logins.map(async (i) => [i, level(await passwordBits(i.password))] as const))
      .then((all) => live && setWeak(all.filter(([, l]) => l < 2).map(([i]) => i)));
    return () => { live = false; };
  }, [logins]);

  const uses = new Map<string, number>();
  for (const i of logins) uses.set(i.password, (uses.get(i.password) ?? 0) + 1);
  const reused = logins.filter((i) => uses.get(i.password)! > 1).sort((a, b) => (a.password < b.password ? -1 : 1));
  const exposed = logins.filter((i) => leaked?.get(i.password));
  const bad = new Set([...weak, ...reused, ...exposed].map((i) => i.id)).size;
  const score = logins.length ? (logins.length - bad) / logins.length : 1;

  const check = async () => {
    const found = new Map<string, number>(), all = [...uses.keys()];
    setProgress(0);
    try {
      for (let i = 0; i < all.length; i += 5) {
        await Promise.all(all.slice(i, i + 5).map(async (p) => found.set(p, await breachCount(p))));
        setProgress(Math.min(1, (i + 5) / all.length));
      }
      setLeaked(found);
    } catch { toast(t('تعذّر الفحص. تأكد من الاتصال وأعد المحاولة.', 'Check failed. Look at your connection and try again.'), { bad: true }); }
    setProgress(null);
  };

  return (
    <div className="page">
      <h1>{t('فحص الأمان', 'Security check')}</h1>
      <div className="health-top">
        <Dial value={score} tone={score > 0.9 ? 4 : score > 0.6 ? 2 : 0}><strong>{Math.round(score * 100)}%</strong></Dial>
        <div><h2>{bad ? t(`${bad} من ${logins.length} تحتاج تغييراً`, `${bad} of ${logins.length} need changing`) : logins.length ? t('كل كلمات مرورك بحالة جيدة', 'All your passwords look good') : t('لا توجد كلمات مرور بعد', 'No passwords yet')}</h2>
          <p>{t('فحص التسريبات يقارن كلماتك بقائمة Have I Been Pwned. تُرسل أول 5 خانات من بصمة الكلمة فقط، ولا تُرسل الكلمة نفسها.', 'The leak check compares with Have I Been Pwned. Only the first 5 characters of each hash are sent, never the password.')}</p>
          <button className="primary" disabled={progress !== null || !logins.length} onClick={() => void check()}><ShieldCheck />{progress === null ? t('افحص التسريبات', 'Check for leaks') : `${Math.round(progress * 100)}%`}</button>
          {leaked && !exposed.length && <p className="good">{t('لم تظهر أي كلمة في تسريب معروف.', 'None appeared in a known leak.')}</p>}</div>
      </div>
      <Group title={t('ظهرت في تسريب', 'Found in a leak')} hint={t('غيّرها اليوم.', 'Change these today.')} items={exposed} />
      <Group title={t('ضعيفة', 'Weak')} hint={t('سهلة التخمين.', 'Easy to guess.')} items={weak} />
      <Group title={t('مكررة', 'Reused')} hint={t('تسريب موقع واحد يفتح البقية.', 'One leaked site opens the others.')} items={reused} />
    </div>
  );
}

function Group({ title, hint, items }: { title: string; hint: string; items: Item[] }) {
  if (!items.length) return null;
  return (
    <section className="group"><h2>{title} <small>{items.length}</small></h2><p className="hint">{hint}</p>
      <ul className="items">{items.map((i) => <li key={i.id}><a href={`#/vault/${i.id}/edit`}><Badge item={i} /><span className="item-text"><strong dir="auto">{i.title}</strong><small dir="auto">{i.username}</small></span><span className="fix">{t('غيّرها', 'Change')}</span></a></li>)}</ul></section>
  );
}
