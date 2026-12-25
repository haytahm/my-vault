import { useSyncExternalStore } from 'react';
import { idb } from '../core/storage';
import { VaultStore } from '../core/store';

export const store = new VaultStore(idb, 1500, 'my-vault');
export const useVault = () => useSyncExternalStore(store.subscribe, store.get);

/* ---------- Preferences of this device (nothing secret) ---------- */

export interface Prefs { lang: 'ar' | 'en'; theme: 'auto' | 'light' | 'dark'; lockAfter: number; clearAfter: number; lockHidden: boolean; look?: number }
const DEFAULTS: Prefs = { lang: 'ar', theme: 'dark', lockAfter: 5, clearAfter: 30, lockHidden: false, look: 2 };
let prefs: Prefs = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem('my-vault-prefs') ?? '{}');
    if (saved.look !== 2) delete saved.theme; // the neon look is shown once to everyone, then the choice is kept
    return { ...DEFAULTS, ...saved, look: 2 };
  } catch { return DEFAULTS; }
})();
const prefListeners = new Set<() => void>();

function applyPrefs() {
  const root = document.documentElement;
  root.lang = prefs.lang;
  root.dir = prefs.lang === 'ar' ? 'rtl' : 'ltr';
  root.dataset.theme = prefs.theme;
  document.title = t('خزنتي', 'My Vault');
}
export const getPrefs = () => prefs;
export function setPrefs(patch: Partial<Prefs>) {
  prefs = { ...prefs, ...patch };
  localStorage.setItem('my-vault-prefs', JSON.stringify(prefs));
  applyPrefs();
  prefListeners.forEach((l) => l());
}
export const usePrefs = () => useSyncExternalStore((l) => { prefListeners.add(l); return () => prefListeners.delete(l); }, getPrefs);

/** Both languages sit side by side where they are used. */
export function t(ar: string, en: string): string { return prefs.lang === 'ar' ? ar : en; }
export const date = (at: number) => new Date(at).toLocaleDateString(prefs.lang === 'ar' ? 'ar-u-ca-gregory-nu-latn' : 'en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
export const time = (at: number) => new Date(at).toLocaleTimeString(prefs.lang === 'ar' ? 'ar-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
applyPrefs();

/* ---------- Pages, so the phone's back button works ---------- */

const onHash = (l: () => void) => { addEventListener('hashchange', l); return () => removeEventListener('hashchange', l); };
export const useRoute = () => useSyncExternalStore(onHash, () => location.hash).replace(/^#\/?/, '').split('/');
export const go = (path: string) => { location.hash = `/${path}`; };

/* ---------- Messages ---------- */

export interface Toast { id: number; text: string; bad?: boolean; undo?: () => void }
let toasts: Toast[] = [];
const toastListeners = new Set<() => void>();
const setToasts = (next: Toast[]) => { toasts = next; toastListeners.forEach((l) => l()); };
export const useToasts = () => useSyncExternalStore((l) => { toastListeners.add(l); return () => toastListeners.delete(l); }, () => toasts);
export const closeToast = (id: number) => setToasts(toasts.filter((x) => x.id !== id));
export const clearToasts = () => setToasts([]);
export function toast(text: string, options: { bad?: boolean; undo?: () => void } = {}) {
  const id = Date.now() + Math.random();
  setToasts([...toasts.slice(-2), { id, text, ...options }]);
  setTimeout(() => closeToast(id), options.undo ? 7000 : 3500);
}

export function errorText(error: unknown): string {
  const code = error instanceof Error ? error.message : String(error);
  const known: Record<string, [string, string]> = {
    'wrong-password': ['كلمة المرور غير صحيحة.', 'That password is not correct.'],
    'bad-file': ['هذا الملف ليس نسخة صالحة من خزنتك.', 'This file is not a valid copy of your vault.'],
    'bad-link': ['رابط الجهاز ناقص أو تالف. أنشئ رابطاً جديداً من جهازك الآخر.', 'The device link is incomplete. Make a new one on your other device.'],
    'empty-cloud': ['لا توجد خزنة في هذا المستودع بعد.', 'There is no vault in this repository yet.'],
    exists: ['توجد خزنة على هذا الجهاز بالفعل.', 'This device already has a vault.'],
    'needs-password': ['تغيّرت كلمة المرور على جهاز آخر. أكمل المزامنة من الإعدادات أولاً.', 'The password changed on another device. Finish syncing in Settings first.'],
    'quick-unsupported': ['هذا الجهاز أو المتصفح لا يدعم الفتح بالبصمة بهذه الطريقة الآمنة.', 'This device or browser does not support secure biometric unlock.'],
    'bad-import': ['لم نتعرّف على الملف. استخدم ملف CSV من المتصفح، أو JSON غير مشفّر من Bitwarden.', 'File not recognised. Use a browser CSV or an unencrypted Bitwarden JSON.'],
    'encrypted-import': ['هذا تصدير مشفّر من Bitwarden. صدّره بصيغة JSON غير المشفّرة.', 'This Bitwarden export is encrypted. Export it as plain JSON.'],
    offline: ['لا يوجد اتصال. كل شيء محفوظ على هذا الجهاز وسيُرفع لاحقاً.', 'No connection. Everything is saved here and will upload later.'],
    token: ['رمز GitHub غير صحيح أو انتهت مدته. أنشئ رمزاً جديداً.', 'The GitHub token is wrong or expired. Create a new one.'],
    'not-found': ['لم نجد المستودع، أو أن الرمز لا يملك صلاحية عليه.', 'Repository not found, or the token has no access to it.'],
    'public-repo': ['هذا المستودع عام. استخدم مستودعاً خاصاً.', 'This repository is public. Use a private one.'],
    'read-only': ['الرمز لا يسمح بالكتابة. فعّل Contents: Read and write.', 'The token cannot write. Enable Contents: Read and write.'],
    rate: ['طلبات كثيرة إلى GitHub. ستُعاد المحاولة لاحقاً.', 'Too many GitHub requests. We will try again later.'],
    conflict: ['جهاز آخر يكتب الآن. أعد المزامنة بعد لحظات.', 'Another device is writing now. Sync again in a moment.'],
    github: ['تعذّرت قراءة المزامنة من GitHub.', 'GitHub sync could not be read.'],
  };
  if (error instanceof Error && error.name === 'NotAllowedError') return t('أُلغي التحقق بالبصمة.', 'Biometric check was cancelled.');
  return t(...(known[code] ?? ['حدث خطأ غير متوقع. أعد المحاولة.', 'Something went wrong. Try again.']));
}

/* ---------- Clipboard ---------- */

/** Without this permission, writing without a click makes the browser ask to *read* the clipboard. */
const mayWriteAnytime = () => navigator.permissions.query({ name: 'clipboard-read' as PermissionName }).then((p) => p.state === 'granted', () => false);

let cancelClear = () => {};
/** Clears after `seconds`: at once where the browser allows it, otherwise with the next click or key here. */
function clearLater(seconds: number) {
  cancelClear();
  const stop = new AbortController();
  const { signal } = stop;
  const attempt = async () => {
    if (!navigator.userActivation?.isActive && !(await mayWriteAnytime())) return;
    if (signal.aborted) return;
    await navigator.clipboard.writeText('').then(() => stop.abort(), () => {});
  };
  const timer = setTimeout(() => {
    for (const event of ['pointerup', 'keyup', 'focus']) addEventListener(event, () => void attempt(), { signal, capture: true });
    void attempt();
  }, seconds * 1000);
  cancelClear = () => { clearTimeout(timer); stop.abort(); };
}

export async function copy(text: string, what: string, secret = false) {
  cancelClear();
  try { await navigator.clipboard.writeText(text); } catch { return toast(t('تعذّر النسخ.', 'Could not copy.'), { bad: true }); }
  const seconds = prefs.clearAfter;
  if (!secret || !seconds) return toast(t(`نُسخ: ${what}`, `Copied: ${what}`));
  clearLater(seconds);
  toast(await mayWriteAnytime()
    ? t(`نُسخ: ${what}. يُمسح بعد ${seconds} ثانية`, `Copied: ${what}. Clears in ${seconds} s`)
    : t(`نُسخ: ${what}. يُمسح عند أول ضغطة هنا بعد ${seconds} ثانية`, `Copied: ${what}. Clears with your first click here after ${seconds} s`));
}

export function download(name: string, text: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
