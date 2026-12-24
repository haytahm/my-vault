import { fillPage, readPage, type FillRequest, type FillResult } from '../src/core/fill';

export interface Page { id: number; url: string; origin: string; host: string }

/** `?tab=` lets the window be opened on its own for one tab; only the extension can open it. */
export async function openPage(wanted: number): Promise<Page | null> {
  const tab = wanted ? await chrome.tabs.get(wanted) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (!tab?.id || !tab.url || !/^https?:/.test(tab.url)) return null;
  const { origin, hostname } = new URL(tab.url);
  return { id: tab.id, url: tab.url, origin, host: hostname.replace(/^www\./, '') };
}

/** Every frame checks the address again for itself before it writes anything. */
export async function fill(page: Page, request: FillRequest): Promise<FillResult> {
  const results = await chrome.scripting.executeScript({ target: { tabId: page.id, allFrames: true }, func: fillPage, args: [page.origin, request] });
  const all = results.map((r) => r.result).filter((r) => !!r);
  return { username: all.some((r) => r.username), password: all.some((r) => r.password), otp: all.some((r) => r.otp) };
}

export async function readTyped(page: Page) {
  const results = await chrome.scripting.executeScript({ target: { tabId: page.id, allFrames: true }, func: readPage, args: [page.origin] });
  return results.map((r) => r.result).find((r) => !!r) ?? null;
}
