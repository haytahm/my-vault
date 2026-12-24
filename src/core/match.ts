import { parse } from 'tldts';

const read = (text: string) => {
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : undefined;
  } catch { return undefined; }
};
const bare = (host: string) => host.replace(/^www\./, '');

/**
 * How well a saved address fits the open page: 2 same host, 1 same owner, 0 no.
 * The owner is found with the Public Suffix List, private suffixes included, so
 * "a.github.io" never fits "b.github.io", and "bank.com.evil.net" never fits "bank.com".
 */
export function matchSite(saved: string, page: string): 0 | 1 | 2 {
  const s = read(saved.trim()), p = read(page);
  if (!s || !p || !saved.trim()) return 0;
  // A password saved for a secure page is never offered to an insecure one.
  if (s.protocol === 'https:' && p.protocol !== 'https:') return 0;
  if (bare(s.hostname) === bare(p.hostname)) {
    const named = !!parse(p.hostname, { allowPrivateDomains: true }).domain;
    return named || s.port === p.port ? 2 : 0; // on localhost or an IP, each port is another program
  }
  const options = { allowPrivateDomains: true };
  const owner = parse(s.hostname, options).domain;
  return owner && owner === parse(p.hostname, options).domain ? 1 : 0;
}
