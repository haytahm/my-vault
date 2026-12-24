import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, CreditCard, Dices, ExternalLink, Globe, KeyRound, Pencil, Plus, RotateCcw, Search, Star, StickyNote, Trash2 } from 'lucide-react';
import { newItem, TRASH_DAYS, type Item, type ItemType } from '../core/model';
import { parseTotp, totpCode } from '../core/totp';
import { CopyButton, Field, Glyphs, IconButton, Meter, Modal, SecretInput } from './bits';
import { copy, date, errorText, go, store, t, toast, useRoute, useVault } from './env';
import { Generator } from './Generator';

export const typeName = (type: ItemType) => ({ login: t('حساب', 'Login'), card: t('بطاقة', 'Card'), note: t('ملاحظة آمنة', 'Secure note') })[type];
export const TypeIcon = ({ type }: { type: ItemType }) => (type === 'login' ? <Globe /> : type === 'card' ? <CreditCard /> : <StickyNote />);

export const safeUrl = (text: string): string | undefined => {
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch { return undefined; }
};

const fold = (s: string) => s.toLocaleLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
const act = (work: Promise<unknown>) => void work.catch((e) => toast(errorText(e), { bad: true }));

function moveToTrash(item: Item) {
  act(store.patchItem(item.id, { trashedAt: Date.now() }).then(() => {
    go('vault');
    toast(t(`نُقل «${item.title}» إلى المحذوفات`, `Moved “${item.title}” to trash`), { undo: () => act(store.patchItem(item.id, { trashedAt: undefined })) });
  }));
}

type Filter = 'all' | 'favorite' | 'trash' | ItemType | `#${string}`;

export function VaultPage() {
  const { data } = useVault();
  const [, id, extra] = useRoute();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const items = useMemo(() => Object.values(data.items), [data]);
  const live = items.filter((i) => !i.trashedAt);
  const tags = [...new Set(live.flatMap((i) => i.tags))].sort((a, b) => a.localeCompare(b));

  const shown = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return items
      .filter((i) => (filter === 'trash' ? i.trashedAt : !i.trashedAt) && (filter === 'all' || filter === 'trash' || (filter === 'favorite' ? i.favorite : filter[0] === '#' ? i.tags.includes(filter.slice(1)) : i.type === filter)))
      .filter((i) => { const text = fold([i.title, i.username, i.url, ...i.tags, i.type === 'note' ? i.notes : ''].join(' ')); return words.every((w) => text.includes(w)); })
      .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title, ['ar', 'en']));
  }, [items, filter, query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest?.('input, textarea, dialog');
      if ((e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) { e.preventDefault(); search.current?.focus(); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const creating = id === 'new' ? ((['login', 'card', 'note'] as const).find((x) => x === extra) ?? 'login') : undefined;
  const selected = id && !creating ? data.items[id] : undefined;
  const count = (f: Filter) => (f === 'all' ? live : f === 'trash' ? items.filter((i) => i.trashedAt) : f === 'favorite' ? live.filter((i) => i.favorite) : live.filter((i) => i.type === f)).length;
  const filters: [Filter, string][] = [
    ['all', t('الكل', 'All')], ['favorite', t('المفضلة', 'Favourites')], ['login', t('الحسابات', 'Logins')],
    ['card', t('البطاقات', 'Cards')], ['note', t('الملاحظات', 'Notes')], ['trash', t('المحذوفات', 'Trash')],
  ];

  return (
    <div className={`vault ${selected || creating ? 'has-detail' : ''}`}>
      <section className="list-pane" aria-label={t('العناصر', 'Items')}>
        <div className="list-head">
          <div className="search"><Search />
            <input ref={search} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('ابحث في الخزنة', 'Search the vault')} aria-label={t('بحث', 'Search')}
              onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) go(`vault/${shown[0].id}`); }} />
            <kbd>Ctrl K</kbd></div>
          <button className="primary" onClick={() => go(`vault/new/${filter === 'card' || filter === 'note' ? filter : 'login'}`)}><Plus />{t('إضافة', 'Add')}</button>
        </div>
        <div className="filters">
          {filters.filter(([f]) => f === 'all' || count(f) > 0 || f === filter).map(([f, text]) => <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{text} <small>{count(f)}</small></button>)}
          {tags.map((tag) => <button key={tag} aria-pressed={filter === `#${tag}`} onClick={() => setFilter(filter === `#${tag}` ? 'all' : `#${tag}`)}>#{tag}</button>)}
        </div>
        {filter === 'trash' && shown.length > 0 && (
          <div className="trash-bar"><p>{t(`تُحذف نهائياً بعد ${TRASH_DAYS} يوماً.`, `Deleted for good after ${TRASH_DAYS} days.`)}</p>
            <button className="danger" onClick={() => { if (confirm(t('حذف كل المحذوفات نهائياً؟ لا يمكن التراجع.', 'Delete everything in the trash for good? This cannot be undone.'))) act(store.deleteForever(items.filter((i) => i.trashedAt).map((i) => i.id))); }}>{t('إفراغ', 'Empty')}</button></div>
        )}
        <ul className="items">
          {shown.map((item) => (
            <li key={item.id} className={item.id === id ? 'selected' : ''}>
              <a href={`#/vault/${item.id}`} aria-current={item.id === id}>
                <Badge item={item} />
                <span className="item-text"><strong dir="auto">{item.title || t('بدون اسم', 'Untitled')}</strong><small dir="auto">{subtitle(item)}</small></span>
                {item.favorite && <Star className="starred" aria-label={t('مفضلة', 'Favourite')} />}
              </a>
              {item.type === 'login' && item.password && !item.trashedAt && <CopyButton text={item.password} what={t('كلمة المرور', 'password')} secret />}
            </li>
          ))}
        </ul>
        {!shown.length && (
          <div className="empty">
            {live.length === 0 && filter === 'all' && !query ? (
              <><KeyRound /><h2>{t('خزنتك جاهزة', 'Your vault is ready')}</h2>
                <p>{t('أضف أول حساب، أو انقل كلمات المرور المحفوظة في متصفحك دفعة واحدة.', 'Add your first login, or bring over the passwords saved in your browser.')}</p>
                <button className="primary" onClick={() => go('vault/new/login')}><Plus />{t('إضافة حساب', 'Add a login')}</button>
                <button onClick={() => go('settings/data')}>{t('استيراد من المتصفح أو Bitwarden', 'Import from a browser or Bitwarden')}</button></>
            ) : <><Search /><h2>{t('لا توجد نتائج', 'Nothing found')}</h2><button onClick={() => { setQuery(''); setFilter('all'); }}>{t('عرض الكل', 'Show all')}</button></>}
          </div>
        )}
      </section>
      <section className="detail-pane" aria-label={t('التفاصيل', 'Details')}>
        {creating ? <Editor key={`new-${creating}`} item={newItem(creating)} isNew />
          : selected ? (extra === 'edit' ? <Editor key={`edit-${id}`} item={selected} /> : <Detail key={id} item={selected} />)
            : <div className="empty quiet"><KeyRound /><p>{t('اختر عنصراً لعرضه', 'Choose an item to see it')}</p></div>}
      </section>
    </div>
  );
}

const subtitle = (i: Item) => (i.type === 'card' ? `•••• ${i.card?.number.replace(/\s/g, '').slice(-4) ?? ''}` : i.type === 'note' ? typeName('note') : i.username || i.url);

export function Badge({ item }: { item: Item }) {
  const hue = [...item.title].reduce((h, c) => (h * 31 + c.codePointAt(0)!) % 360, 7);
  const letter = [...item.title.trim()][0]?.toLocaleUpperCase();
  return <span className="badge" style={{ '--hue': hue } as React.CSSProperties} aria-hidden="true">{item.type === 'login' && letter ? letter : <TypeIcon type={item.type} />}</span>;
}

function Row({ label, value, secret, glyphs, multiline }: { label: string; value: string; secret?: boolean; glyphs?: boolean; multiline?: boolean }) {
  const [show, setShow] = useState(!secret);
  if (!value) return null;
  return (
    <div className="data-row">
      <div><span className="label">{label}</span>
        <div className={`value ${multiline ? 'multiline' : ''}`}>{show ? (glyphs ? <Glyphs text={value} /> : <bdi>{value}</bdi>) : <span aria-label={t('مخفي', 'Hidden')}>••••••••••••</span>}</div></div>
      <div className="row-actions">
        {secret && <button type="button" className="link" onClick={() => setShow(!show)}>{show ? t('إخفاء', 'Hide') : t('إظهار', 'Show')}</button>}
        <CopyButton text={value} what={label} secret={secret} />
      </div>
    </div>
  );
}

function Code({ secret }: { secret: string }) {
  const [state, setState] = useState<{ code: string; left: number; period: number } | null>(null);
  useEffect(() => {
    let live = true;
    const tick = async () => {
      try {
        const totp = parseTotp(secret), now = Date.now();
        const code = await totpCode(totp, now);
        if (live) setState({ code, left: totp.period - (Math.floor(now / 1000) % totp.period), period: totp.period });
      } catch { if (live) setState(null); }
    };
    void tick();
    const timer = setInterval(tick, 1000);
    return () => { live = false; clearInterval(timer); };
  }, [secret]);
  if (!state) return null;
  const half = state.code.length / 2;
  return (
    <div className="data-row">
      <div><span className="label">{t('رمز التحقق', 'Verification code')}</span>
        <div className="value code mono" dir="ltr">{state.code.slice(0, half)} {state.code.slice(half)}</div></div>
      <div className="row-actions"><span className={`left ${state.left <= 5 ? 'soon' : ''}`}>{state.left}</span>
        <CopyButton text={state.code} what={t('رمز التحقق', 'Verification code')} secret /></div>
    </div>
  );
}

function Detail({ item }: { item: Item }) {
  const [history, setHistory] = useState(false);
  const url = safeUrl(item.url);
  return (
    <article className="detail">
      <header className="detail-head">
        <IconButton className="mobile-only" label={t('رجوع', 'Back')} onClick={() => go('vault')}><ArrowRight className="flip" /></IconButton>
        <Badge item={item} />
        <div className="detail-title"><h1 dir="auto">{item.title || t('بدون اسم', 'Untitled')}</h1><small>{typeName(item.type)}</small></div>
        {!item.trashedAt && <>
          <IconButton label={t('المفضلة', 'Favourite')} pressed={item.favorite} className={item.favorite ? 'starred' : ''} onClick={() => act(store.patchItem(item.id, { favorite: !item.favorite }))}><Star /></IconButton>
          <button onClick={() => go(`vault/${item.id}/edit`)}><Pencil />{t('تعديل', 'Edit')}</button></>}
      </header>
      {item.trashedAt && (
        <div className="trash-bar"><p>{t('هذا العنصر في المحذوفات.', 'This item is in the trash.')}</p>
          <button onClick={() => act(store.patchItem(item.id, { trashedAt: undefined }))}><RotateCcw />{t('استعادة', 'Restore')}</button>
          <button className="danger" onClick={() => { if (confirm(t('حذفه نهائياً؟ لا يمكن التراجع.', 'Delete it for good? This cannot be undone.'))) act(store.deleteForever([item.id]).then(() => go('vault'))); }}>{t('حذف نهائي', 'Delete for good')}</button></div>
      )}
      {url && item.password && !item.trashedAt && (
        <button className="primary wide" onClick={() => { void copy(item.password, t('كلمة المرور', 'Password'), true); window.open(url, '_blank', 'noopener,noreferrer'); }}>
          <ExternalLink />{t('افتح الموقع وانسخ كلمة المرور', 'Open the site and copy the password')}</button>
      )}
      <div className="data">
        <Row label={t('اسم المستخدم', 'Username')} value={item.username} />
        <Row label={t('كلمة المرور', 'Password')} value={item.password} secret glyphs />
        {item.totp && <Code secret={item.totp} />}
        {item.card && <>
          <Row label={t('رقم البطاقة', 'Card number')} value={item.card.number} secret glyphs />
          <Row label={t('الاسم على البطاقة', 'Name on card')} value={item.card.holder} />
          <Row label={t('الانتهاء', 'Expiry')} value={item.card.expiry} />
          <Row label={t('رمز الأمان', 'Security code')} value={item.card.cvv} secret glyphs /></>}
        <Row label={t('الموقع', 'Website')} value={item.url} />
        <Row label={item.type === 'note' ? t('النص', 'Text') : t('ملاحظات', 'Notes')} value={item.notes} multiline />
      </div>
      {item.type === 'login' && <Meter password={item.password} />}
      <footer className="detail-foot">
        {item.tags.length > 0 && <p>{item.tags.map((x) => <span className="tag" key={x}>#{x}</span>)}</p>}
        <p>{t('آخر تعديل', 'Last edited')} {date(item.updatedAt)}</p>
        <div className="row">
          {item.history.length > 0 && <button className="link" onClick={() => setHistory(true)}>{t('كلمات المرور السابقة', 'Previous passwords')} ({item.history.length})</button>}
          {!item.trashedAt && <button className="link danger" onClick={() => moveToTrash(item)}><Trash2 />{t('حذف', 'Delete')}</button>}
        </div>
      </footer>
      {history && <Modal title={t('كلمات المرور السابقة', 'Previous passwords')} onClose={() => setHistory(false)}>
        <div className="data">{item.history.map((h) => <Row key={h.at + h.password} label={date(h.at)} value={h.password} secret glyphs />)}</div></Modal>}
    </article>
  );
}

function Editor({ item, isNew }: { item: Item; isNew?: boolean }) {
  const [draft, setDraft] = useState(item);
  const [tags, setTags] = useState(item.tags.join(t('، ', ', ')));
  const [generating, setGenerating] = useState(false);
  const [errors, setErrors] = useState<{ title?: string; totp?: string }>({});
  const set = (patch: Partial<Item>) => setDraft((d) => ({ ...d, ...patch }));
  const setCard = (patch: Partial<NonNullable<Item['card']>>) => set({ card: { ...draft.card!, ...patch } });
  const dirty = JSON.stringify(draft) !== JSON.stringify(item) || tags !== item.tags.join(t('، ', ', '));
  const close = () => { if (!dirty || confirm(t('تجاهل ما كتبته؟', 'Discard your changes?'))) go(isNew ? 'vault' : `vault/${item.id}`); };

  const save = (e: FormEvent) => {
    e.preventDefault();
    const found: typeof errors = {};
    const url = safeUrl(draft.url);
    const title = draft.title.trim() || (draft.type === 'login' && url && draft.url ? new URL(url).hostname.replace(/^www\./, '') : '');
    if (!title) found.title = t('اكتب اسماً لتجده لاحقاً.', 'Give it a name so you can find it.');
    if (draft.totp.trim()) try { parseTotp(draft.totp); } catch { found.totp = t('المفتاح غير صالح. الصق مفتاح الإعداد أو رابط otpauth كاملاً.', 'Not a valid key. Paste the setup key or the full otpauth link.'); }
    setErrors(found);
    if (Object.keys(found).length) return;
    const saved = { ...draft, title, totp: draft.totp.trim(), tags: [...new Set(tags.split(/[،,]/).map((x) => x.trim()).filter(Boolean))] };
    act(store.saveItem(saved).then(() => { toast(t('حُفظ', 'Saved')); go(`vault/${saved.id}`); }));
  };

  return (
    <form className="detail editor" onSubmit={save}>
      <header className="detail-head">
        <IconButton label={t('رجوع', 'Back')} onClick={close}><ArrowRight className="flip" /></IconButton>
        <div className="detail-title"><h1>{isNew ? t('إضافة عنصر', 'Add an item') : t('تعديل', 'Edit')}</h1></div>
        <button className="primary">{t('حفظ', 'Save')}</button>
      </header>
      {isNew && <div className="choice" role="radiogroup" aria-label={t('النوع', 'Kind')}>{(['login', 'card', 'note'] as const).map((x) => <button type="button" role="radio" aria-checked={x === item.type} key={x} onClick={() => location.replace(`#/vault/new/${x}`)}>{typeName(x)}</button>)}</div>}
      <Field label={t('الاسم', 'Name')} error={errors.title}>{(id) => <input id={id} dir="auto" value={draft.title} onChange={(e) => set({ title: e.target.value })} autoFocus={isNew} autoComplete="off" />}</Field>
      {draft.type === 'login' && <>
        <Field label={t('الموقع', 'Website')}>{(id) => <input id={id} dir="ltr" inputMode="url" placeholder="example.com" value={draft.url} onChange={(e) => set({ url: e.target.value })} autoComplete="off" />}</Field>
        <Field label={t('اسم المستخدم أو البريد', 'Username or email')}>{(id) => <input id={id} dir="ltr" value={draft.username} onChange={(e) => set({ username: e.target.value })} autoComplete="off" autoCapitalize="off" />}</Field>
        <Field label={t('كلمة المرور', 'Password')}>{(id) => <SecretInput id={id} value={draft.password} onValue={(password) => set({ password })} autoComplete="new-password"
          extra={<IconButton label={t('توليد كلمة مرور', 'Generate a password')} onClick={() => setGenerating(true)}><Dices /></IconButton>} />}</Field>
        <Meter password={draft.password} />
        <Field label={t('مفتاح التحقق بخطوتين (اختياري)', 'Two-step key (optional)')} error={errors.totp}>{(id) => <SecretInput id={id} value={draft.totp} onValue={(totp) => set({ totp })} autoComplete="off" />}</Field>
      </>}
      {draft.card && <>
        <Field label={t('رقم البطاقة', 'Card number')}>{(id) => <SecretInput id={id} inputMode="numeric" value={draft.card!.number} onValue={(number) => setCard({ number })} autoComplete="off" />}</Field>
        <Field label={t('الاسم على البطاقة', 'Name on card')}>{(id) => <input id={id} dir="auto" value={draft.card!.holder} onChange={(e) => setCard({ holder: e.target.value })} autoComplete="off" />}</Field>
        <div className="two">
          <Field label={t('الانتهاء', 'Expiry')}>{(id) => <input id={id} dir="ltr" placeholder="MM/YY" value={draft.card!.expiry} onChange={(e) => setCard({ expiry: e.target.value })} autoComplete="off" />}</Field>
          <Field label={t('رمز الأمان', 'Security code')}>{(id) => <SecretInput id={id} inputMode="numeric" value={draft.card!.cvv} onValue={(cvv) => setCard({ cvv })} autoComplete="off" />}</Field>
        </div></>}
      <Field label={draft.type === 'note' ? t('النص', 'Text') : t('ملاحظات', 'Notes')}>{(id) => <textarea id={id} dir="auto" rows={draft.type === 'note' ? 10 : 3} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} />}</Field>
      <Field label={t('وسوم', 'Tags')} hint={t('افصل بينها بفاصلة، مثل: عمل، بنوك', 'Separate with commas, such as: work, banks')}>{(id) => <input id={id} dir="auto" value={tags} onChange={(e) => setTags(e.target.value)} autoComplete="off" />}</Field>
      {generating && <Modal title={t('توليد كلمة مرور', 'Generate a password')} onClose={() => setGenerating(false)}><Generator onUse={(password) => { set({ password }); setGenerating(false); }} /></Modal>}
    </form>
  );
}
