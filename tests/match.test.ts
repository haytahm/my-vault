import { expect, it } from 'vitest';
import { matchSite } from '../src/core/match';

it.each([
  ['https://bank.com', 'https://bank.com/login?x=1', 2],
  ['bank.com', 'https://www.bank.com/', 2],
  ['https://accounts.google.com', 'https://mail.google.com/', 1],
  ['https://a.gov.sa', 'https://b.gov.sa/', 0],
  ['https://me.github.io', 'https://evil.github.io/', 0],
  ['https://bank.com', 'https://bank.com.evil.net/', 0],
  ['https://bank.com', 'https://evilbank.com/', 0],
  ['https://bank.com', 'https://evil.net/https://bank.com', 0],
  ['https://bank.com', 'https://bank.com@evil.net/', 0],
  ['https://bank.com', 'http://bank.com/', 0],
  ['https://apple.com', 'https://аpple.com/', 0],
  ['http://localhost:3000', 'http://localhost:4000/', 0],
  ['http://localhost:3000', 'http://localhost:3000/', 2],
  ['http://192.168.1.1', 'http://192.168.1.2/', 0],
  ['', 'https://bank.com', 0],
  ['bank.com', 'chrome://settings', 0],
  ['javascript:alert(1)', 'https://bank.com', 0],
])('%s on %s is %i', (saved, page, fit) => expect(matchSite(saved, page)).toBe(fit));
