import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { IconButton } from './bits';
import { closeToast, t, useToasts } from './env';

export function Toasts() {
  const toasts = useToasts();
  const ref = useRef<HTMLDivElement>(null);
  // Shown again at each change, so messages sit above an open dialog.
  useEffect(() => { const e = ref.current!; if (e.matches(':popover-open')) e.hidePopover(); if (toasts.length) e.showPopover(); }, [toasts]);
  return (
    <div ref={ref} popover="manual" className="toasts" role="status" aria-live="polite">
      {toasts.map((x) => <div key={x.id} className={x.bad ? 'bad' : ''}><span>{x.text}</span>
        {x.undo && <button className="link" onClick={() => { x.undo!(); closeToast(x.id); }}>{t('تراجع', 'Undo')}</button>}
        <IconButton label={t('إغلاق', 'Close')} onClick={() => closeToast(x.id)}><X /></IconButton></div>)}
    </div>
  );
}
