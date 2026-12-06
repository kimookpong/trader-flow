import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface MenuItem {
  label: string;
  hint?: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}

/**
 * One button for the header's tools: search at the top, then the actions.
 * Opens on click or "/" (straight into search); closes on Escape, a click
 * outside, or after picking something.
 */
export function Menu({ search, items }: { search: (close: () => void) => ReactNode; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';
      if (e.key === '/' && !typing && !open) { e.preventDefault(); setOpen(true); }
      else if (e.key === 'Escape' && open) setOpen(false);
    };
    const outside = (e: PointerEvent) => { if (open && !root.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', outside);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', outside); };
  }, [open]);

  return (
    <div className="menu" ref={root}>
      <button className={`btn menubtn${open ? ' on' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)} title="ค้นหาและเครื่องมือ (กด / เพื่อค้นหา)">
        <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        <span>เมนู</span>
      </button>
      {open && (
        <div className="menupanel" role="menu">
          {search(close)}
          <div className="menuitems">
            {items.map(it => (
              <button key={it.label} role="menuitem" className="menuitem" disabled={it.disabled} onClick={() => { close(); it.onClick(); }}>
                <i aria-hidden="true">{it.icon}</i>
                <span><b>{it.label}</b>{it.hint && <em>{it.hint}</em>}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
