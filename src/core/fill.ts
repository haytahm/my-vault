/*
 * These two functions are sent into the open page, so each must be complete on
 * its own: nothing from outside its body. Both stop unless the frame still
 * shows the address the person saw when they clicked.
 */

export interface FillRequest { username?: string; password?: string; otp?: string; fresh?: boolean }
export interface FillResult { username: boolean; password: boolean; otp: boolean }

export function fillPage(origin: string, request: FillRequest): FillResult {
  const done: FillResult = { username: false, password: false, otp: false };
  if (location.origin !== origin) return done;
  const inputs: HTMLInputElement[] = [];
  const collect = (root: Document | ShadowRoot) => {
    for (const element of root.querySelectorAll('*')) {
      if (element instanceof HTMLInputElement) inputs.push(element);
      if (element.shadowRoot) collect(element.shadowRoot);
    }
  };
  collect(document);
  // A page can hide a field to collect what is typed into it: only visible ones count.
  const usable = inputs.filter((e) => !e.disabled && !e.readOnly && e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    && e.getBoundingClientRect().width > 8 && e.getBoundingClientRect().height > 8);
  const write = (e: HTMLInputElement, value: string) => {
    e.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(e, value);
    e.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: value }));
    e.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  };
  const hint = (e: HTMLInputElement) => `${e.autocomplete} ${e.name} ${e.id} ${e.placeholder} ${e.getAttribute('aria-label') ?? ''}`.toLowerCase();
  const isOtp = (e: HTMLInputElement) => e.autocomplete === 'one-time-code' || /\b(otp|totp|2fa|mfa)\b|one.?time|verification.?code/.test(hint(e));
  const secrets = usable.filter((e) => e.type === 'password' && !isOtp(e));
  const texts = usable.filter((e) => ['text', 'email', 'tel'].includes(e.type) && !isOtp(e) && !/search|بحث/.test(hint(e)));

  let password: HTMLInputElement | undefined;
  if (request.fresh) {
    const named = secrets.filter((e) => e.autocomplete === 'new-password');
    const targets = named.length ? named : secrets.filter((e) => e.autocomplete !== 'current-password' && !e.value);
    if (request.password) for (const e of targets) { write(e, request.password); done.password = true; }
    password = targets[0];
  } else {
    password = secrets.find((e) => e.autocomplete === 'current-password') ?? secrets.find((e) => e.autocomplete !== 'new-password');
  }
  if (request.username) {
    const near = password ? texts.filter((e) => e.form === password!.form) : texts;
    const named = (list: HTMLInputElement[]) => list.find((e) => /\b(username|email|webauthn)\b/.test(e.autocomplete))
      ?? list.find((e) => e.type === 'email' || /user|e-?mail|login|account|identifier|phone|mobile|البريد|المستخدم|الهوية/.test(hint(e)));
    const before = password ? near.filter((e) => e.compareDocumentPosition(password!) & Node.DOCUMENT_POSITION_FOLLOWING).pop() : undefined;
    const target = named(near) ?? before ?? named(texts);
    if (target) { write(target, request.username); done.username = true; }
  }
  if (!request.fresh && password && request.password) { write(password, request.password); done.password = true; }
  const code = request.otp ? usable.find((e) => isOtp(e) && e.maxLength !== 1) : undefined;
  if (code) { write(code, request.otp!); done.otp = true; }
  return done;
}

/** Reads what the person typed, to save a new login. Runs only when they ask for it. */
export function readPage(origin: string): { username: string; password: string } | null {
  if (location.origin !== origin) return null;
  const all = [...document.querySelectorAll('input')].filter((e) => e.checkVisibility());
  const password = all.find((e) => e.type === 'password' && e.value);
  const texts = all.filter((e) => ['text', 'email', 'tel'].includes(e.type) && e.value && (!password || e.form === password.form));
  const username = texts.find((e) => e.type === 'email' || /user|mail|login/i.test(`${e.autocomplete} ${e.name} ${e.id}`)) ?? texts.at(-1);
  return password || username ? { username: username?.value ?? '', password: password?.value ?? '' } : null;
}
