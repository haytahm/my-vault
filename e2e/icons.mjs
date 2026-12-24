// Draws the PNG icons from icon.svg: node e2e/icons.mjs
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
const browser = await chromium.launch({ channel: 'chrome' });
for (const size of [192, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${readFileSync('public/icon.svg', 'utf8')}`);
  await page.screenshot({ path: `public/icon-${size}.png` });
}
await browser.close();
