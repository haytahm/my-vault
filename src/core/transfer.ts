import { newItem, type Item } from './model';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const input = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && input[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some(Boolean));
}

const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

/** Chrome, Edge, Firefox, Bitwarden, 1Password, LastPass and this app's own CSV. */
function fromCsv(text: string): Item[] {
  const [head, ...rows] = parseCsv(text);
  if (!head) throw new Error('bad-import');
  const names = head.map((h) => h.trim().toLowerCase());
  const find = (...keys: string[]) => keys.map((k) => names.indexOf(k)).find((i) => i >= 0) ?? -1;
  const col = {
    title: find('name', 'title'), url: find('url', 'login_uri', 'website', 'urls'),
    username: find('username', 'login_username', 'user name', 'email'), password: find('password', 'login_password'),
    notes: find('note', 'notes', 'extra'), totp: find('totp', 'login_totp', 'otpauth', 'otp'),
    favorite: find('favorite', 'fav'), folder: find('folder', 'grouping', 'tags'),
  };
  if (col.password < 0) throw new Error('bad-import');
  return rows.map((r) => {
    const at = (i: number) => (i >= 0 ? (r[i] ?? '') : '');
    const isNote = !at(col.password) && !at(col.username) && !at(col.totp) && !!at(col.notes);
    return newItem(isNote ? 'note' : 'login', {
      title: at(col.title) || hostOf(at(col.url)) || at(col.username), url: at(col.url), username: at(col.username),
      password: at(col.password), notes: at(col.notes), totp: at(col.totp),
      favorite: /^(1|true)$/i.test(at(col.favorite)), tags: at(col.folder).split(/[;,]/).map((t) => t.trim()).filter(Boolean),
    });
  });
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function fromBitwardenJson(json: any): Item[] {
  if (json?.encrypted) throw new Error('encrypted-import');
  if (!Array.isArray(json?.items)) throw new Error('bad-import');
  const folders = new Map<string, string>((json.folders ?? []).map((f: any) => [f.id, f.name]));
  return json.items.filter((i: any) => i && !i.deletedDate).map((i: any) => {
    const extra = (i.fields ?? []).map((f: any) => `${f.name ?? ''}: ${f.value ?? ''}`);
    // Identities have no form of their own here: keep their values as text.
    if (i.type === 4) for (const [k, v] of Object.entries(i.identity ?? {})) if (v) extra.push(`${k}: ${v}`);
    const uris: string[] = (i.login?.uris ?? []).map((u: any) => u.uri).filter(Boolean);
    extra.push(...uris.slice(1));
    const common = {
      title: i.name ?? '', notes: [i.notes, ...extra].filter(Boolean).join('\n'), favorite: !!i.favorite,
      tags: folders.has(i.folderId) ? [folders.get(i.folderId)!] : [],
    };
    if (i.type === 1) return newItem('login', {
      ...common, url: uris[0] ?? '', username: i.login?.username ?? '', password: i.login?.password ?? '', totp: i.login?.totp ?? '',
    });
    if (i.type === 3) return newItem('card', {
      ...common, card: {
        number: i.card?.number ?? '', holder: i.card?.cardholderName ?? '', cvv: i.card?.code ?? '',
        expiry: [i.card?.expMonth, i.card?.expYear].filter(Boolean).join('/'),
      },
    });
    return newItem('note', common);
  });
}

export function parseImport(text: string): Item[] {
  const trimmed = text.replace(/^\uFEFF/, '').trimStart();
  if (trimmed.startsWith('{')) {
    let json; try { json = JSON.parse(trimmed); } catch { throw new Error('bad-import'); }
    return fromBitwardenJson(json);
  }
  return fromCsv(text);
}

const same = (a: Item, b: Item) => (['type', 'title', 'username', 'password', 'url', 'notes'] as const).every((k) => a[k] === b[k])
  && a.card?.number === b.card?.number;

/** Importing the same file twice adds nothing the second time. */
export function withoutDuplicates(incoming: Item[], existing: Item[]): Item[] {
  const kept: Item[] = [];
  for (const item of incoming) if (![...existing, ...kept].some((x) => same(x, item))) kept.push(item);
  return kept;
}

export function toCsv(items: Item[]): string {
  const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const rows = items.map((i) => [i.title, i.url, i.username, i.password,
    i.card ? [`${i.card.holder} ${i.card.number} ${i.card.expiry} ${i.card.cvv}`, i.notes].filter(Boolean).join('\n') : i.notes,
    i.totp, i.favorite ? '1' : '', i.tags.join(';')].map(cell).join(','));
  return '\uFEFF' + ['name,url,username,password,note,totp,favorite,tags', ...rows].join('\r\n');
}
