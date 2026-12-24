import { idb } from '../src/core/storage';
import { VaultStore } from '../src/core/store';
import { endSession, loadSession } from './session';

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') void chrome.tabs.create({ url: chrome.runtime.getURL('popup.html?page') });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'lock') void endSession();
  if (alarm.name === 'clipboard') void clearClipboard();
});

chrome.idle.onStateChanged.addListener((state) => { if (state === 'locked') void endSession(); });

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message === 'clear-clipboard') void chrome.alarms.create('clipboard', { delayInMinutes: 0.5 });
  if (message === 'cleared' || (message === 'clear-clipboard' && sender.url?.endsWith('/clear.html'))) void chrome.offscreen.closeDocument();
  if (message === 'sync') { void syncNow().finally(() => reply(true)); return true; }
});

/** Finishes the upload even if the small window is already closed. */
async function syncNow() {
  const session = await loadSession();
  if (!session) return;
  const store = new VaultStore(idb, 1500, 'my-vault');
  await store.init();
  if (await store.resume(session)) await store.sync();
  store.close();
}

async function clearClipboard() {
  if (await chrome.offscreen.hasDocument()) return;
  await chrome.offscreen.createDocument({ url: 'clear.html', reasons: [chrome.offscreen.Reason.CLIPBOARD], justification: 'Clear a copied password' });
}
