/** Estimates guesses for a password a person typed. Loaded only when needed: the dictionary is large. */
let checker: Promise<(text: string) => number> | undefined;

const load = () => (checker ??= (async () => {
  const [{ ZxcvbnFactory }, common] = await Promise.all([import('@zxcvbn-ts/core'), import('@zxcvbn-ts/language-common')]);
  const zxcvbn = new ZxcvbnFactory({ dictionary: common.dictionary, graphs: common.adjacencyGraphs });
  return (text: string) => zxcvbn.check(text.slice(0, 64)).guessesLog10 * Math.log2(10);
})());

export async function passwordBits(text: string): Promise<number> {
  return text ? (await load())(text) : 0;
}

/** 0 very weak … 4 very strong. */
export const level = (bits: number): 0 | 1 | 2 | 3 | 4 =>
  bits < 28 ? 0 : bits < 40 ? 1 : bits < 56 ? 2 : bits < 64 ? 3 : 4;

/** Asks Have I Been Pwned using only the first 5 characters of the hash. */
export async function breachCount(password: string): Promise<number> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(password));
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  const response = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
    headers: { 'Add-Padding': 'true' }, credentials: 'omit', referrerPolicy: 'no-referrer',
  });
  if (!response.ok) throw new Error('breach-check');
  const line = (await response.text()).split('\n').find((l) => l.startsWith(hash.slice(5)));
  return line ? Number(line.split(':')[1]) : 0;
}
