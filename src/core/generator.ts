import { wordlist } from '@scure/bip39/wordlists/english.js';

export interface RandomOptions { length: number; upper: boolean; lower: boolean; digits: boolean; symbols: boolean; clear: boolean }
export interface PhraseOptions { words: number; separator: string; capitalize: boolean; number: boolean }

export const RANDOM_DEFAULT: RandomOptions = { length: 20, upper: true, lower: true, digits: true, symbols: true, clear: true };
export const PHRASE_DEFAULT: PhraseOptions = { words: 6, separator: '-', capitalize: true, number: true };

const SETS = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', lower: 'abcdefghijklmnopqrstuvwxyz',
  digits: '0123456789', symbols: '!@#$%^&*()-_=+[]{};:,.?',
};
const LOOKALIKE = /[Il1O0o]/g;

/** Uniform integer in [0, max): values past the last full range are thrown away. */
export function randomInt(max: number): number {
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer); while (buffer[0] >= limit);
  return buffer[0] % max;
}

function activeSets(o: RandomOptions): string[] {
  const sets = (['upper', 'lower', 'digits', 'symbols'] as const).filter((k) => o[k])
    .map((k) => (o.clear ? SETS[k].replace(LOOKALIKE, '') : SETS[k]));
  return sets.length ? sets : [SETS.lower];
}

export function generateRandom(o: RandomOptions): string {
  const sets = activeSets(o);
  const all = sets.join('');
  // Draw whole candidates until each chosen kind appears: no position is special.
  for (;;) {
    const text = Array.from({ length: o.length }, () => all[randomInt(all.length)]).join('');
    if (o.length < sets.length || sets.every((set) => [...text].some((c) => set.includes(c)))) return text;
  }
}

export function generatePhrase(o: PhraseOptions): string {
  const words = Array.from({ length: o.words }, () => {
    const word = wordlist[randomInt(wordlist.length)];
    return o.capitalize ? word[0].toUpperCase() + word.slice(1) : word;
  });
  if (o.number) words[randomInt(words.length)] += randomInt(10);
  return words.join(o.separator);
}

export const randomBits = (o: RandomOptions) => o.length * Math.log2(activeSets(o).join('').length);
export const phraseBits = (o: PhraseOptions) =>
  o.words * Math.log2(wordlist.length) + (o.number ? Math.log2(10 * o.words) : 0);
