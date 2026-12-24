import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Copy, Eye, EyeOff, X } from 'lucide-react';
import { level, passwordBits } from '../core/strength';
import { copy, t } from './env';

/** The vault dial: 48 ticks that light up with strength, and turn while a key is derived. */
export function Dial({ value = 0, tone = 4, spin, children }: { value?: number; tone?: number; spin?: boolean; children?: ReactNode }) {
  const ticks = 48;
  return (
    <div className={`dial tone-${tone} ${spin ? 'spin' : ''}`}>
      <svg viewBox="0 0 200 200" aria-hidden="true">
        {Array.from({ length: ticks }, (_, i) => {
          const a = (i / ticks) * 2 * Math.PI, inner = i % 4 ? 88 : 83;
          return <line key={i} className={i / ticks < value ? 'on' : ''}
            x1={100 + inner * Math.sin(a)} y1={100 - inner * Math.cos(a)} x2={100 + 96 * Math.sin(a)} y2={100 - 96 * Math.cos(a)} />;
        })}
      </svg>
      <div className="dial-face">{children}</div>
    </div>
  );
}

export const LEVELS = () => [t('ضعيفة جداً', 'Very weak'), t('ضعيفة', 'Weak'), t('مقبولة', 'Fair'), t('قوية', 'Strong'), t('قوية جداً', 'Very strong')];

export function useBits(password: string): number {
  const [bits, setBits] = useState(0);
  useEffect(() => {
    let live = true;
    void passwordBits(password).then((b) => live && setBits(b));
    return () => { live = false; };
  }, [password]);
  return password ? bits : 0;
}

export function Meter({ password }: { password: string }) {
  const bits = useBits(password);
  if (!password) return null;
  const l = level(bits);
  return (
    <div className={`meter tone-${l}`} role="status">
      <span>{[0, 1, 2, 3, 4].map((i) => <i key={i} className={i <= l ? 'on' : ''} />)}</span>
      <b>{LEVELS()[l]}</b>
    </div>
  );
}

/** Digits and symbols get their own colour, so a password can be read aloud or typed. */
export function Glyphs({ text }: { text: string }) {
  return (
    <bdi dir="ltr" className="glyphs">
      {[...text].map((c, i) => <span key={i} className={/\d/.test(c) ? 'digit' : /\p{L}/u.test(c) ? '' : 'symbol'}>{c}</span>)}
    </bdi>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {error ? <p className="error" role="alert">{error}</p> : hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function SecretInput({ value, onValue, extra, ...rest }: { value: string; onValue: (v: string) => void; extra?: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value'>) {
  const [show, setShow] = useState(false);
  return (
    <div className="with-buttons">
      <input {...rest} dir="ltr" className="mono" type={show ? 'text' : 'password'} value={value} onChange={(e) => onValue(e.target.value)}
        autoCapitalize="off" autoCorrect="off" spellCheck={false} />
      <IconButton label={show ? t('إخفاء', 'Hide') : t('إظهار', 'Show')} onClick={() => setShow(!show)}>{show ? <EyeOff /> : <Eye />}</IconButton>
      {extra}
    </div>
  );
}

export function IconButton({ label, onClick, children, className = '', pressed }: { label: string; onClick: () => void; children: ReactNode; className?: string; pressed?: boolean }) {
  return <button type="button" className={`icon ${className}`} aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}>{children}</button>;
}

export function CopyButton({ text, what, secret }: { text: string; what: string; secret?: boolean }) {
  return <IconButton label={t(`نسخ ${what}`, `Copy ${what}`)} onClick={() => void copy(text, what, secret)}><Copy /></IconButton>;
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal">
        <header><h2>{title}</h2><IconButton label={t('إغلاق', 'Close')} onClick={onClose}><X /></IconButton></header>
        {children}
      </div>
    </dialog>
  );
}

export function Switch({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="switch"><span>{label}{hint && <small>{hint}</small>}</span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /></label>
  );
}

export function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="choice" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => <button type="button" key={v} role="radio" aria-checked={v === value} onClick={() => onChange(v)}>{text}</button>)}
    </div>
  );
}
