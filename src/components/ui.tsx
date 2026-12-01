import { useEffect, useRef, type ReactNode } from 'react';
import { pct } from '../format';

/** Hover help for anything carrying `data-tip`. One layer for the whole app. */
export function TipLayer() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const over = (e: MouseEvent) => {
      const t = (e.target as Element | null)?.closest<HTMLElement>('[data-tip]');
      if (!t) { el.classList.remove('show'); return; }
      el.textContent = t.dataset.tip ?? '';
      el.classList.add('show');
      const r = t.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      el.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8)}px`;
      const above = r.top - h - 8;
      el.style.top = `${above < 8 ? r.bottom + 8 : above}px`;
    };
    const hide = () => el.classList.remove('show');
    document.addEventListener('mouseover', over);
    document.addEventListener('scroll', hide, true);
    return () => {
      document.removeEventListener('mouseover', over);
      document.removeEventListener('scroll', hide, true);
    };
  }, []);
  return <div id="tip" ref={ref} />;
}

export function Card({ title, tip, note, actions, children, className }: {
  title: string; tip?: string; note?: string; actions?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={`card ${className ?? ''}`}>
      <div className="hd">
        <div>
          <h3 data-tip={tip}>{title}</h3>
          {note && <div className="note">{note}</div>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: {
  value: T; options: { id: T; label: string; title?: string }[]; onChange: (v: T) => void; label?: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" title={o.title} className={o.id === value ? 'on' : ''} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

/** A coloured change pill: green up, red down, grey when nothing to compare. */
export function Change({ now, before, caption }: { now: number; before: number; caption?: string }) {
  const p = pct(now, before);
  if (p === null) return <><span className="chg z">–</span>{caption && <small>{caption}</small>}</>;
  const tone = Math.abs(p) < 0.05 ? 'z' : p >= 0 ? 'p' : 'n';
  return (
    <>
      <span className={`chg ${tone}`}>{tone === 'z' ? '' : p >= 0 ? '▲ ' : '▼ '}{Math.abs(p).toFixed(1)}%</span>
      {caption && <small>{caption}</small>}
    </>
  );
}

/** Text with **bold** spans, as the takeaways are written. */
export function Rich({ text }: { text: string }) {
  return <>{text.split('**').map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))}</>;
}

export function Skeleton({ height = 120, failed = false }: { height?: number; failed?: boolean }) {
  if (failed) return <div className="empty" style={{ minHeight: Math.min(height, 120) }}>Could not load this section.</div>;
  return <div className="skeleton" style={{ height }} />;
}
