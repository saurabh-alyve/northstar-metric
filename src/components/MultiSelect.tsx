import { useEffect, useRef, useState } from 'react';
import { inr } from '../format';

export interface Option { name: string; weight?: number; color?: string }

const SHOWN = 80;

/** A multi-select dropdown. Nothing ticked means "all", which is how the whole
 *  dashboard reads an empty filter. Long lists are searchable and capped. */
export function MultiSelect({ options, selected, onChange, allLabel, searchable, label }: {
  options: Option[]; selected: string[]; onChange: (next: string[]) => void;
  allLabel: string; searchable: boolean; label: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  /* Keep the panel on screen: nudge it left if it would run off the right edge. */
  useEffect(() => {
    if (!open || !panel.current) return;
    const r = panel.current.getBoundingClientRect();
    const over = r.right - (window.innerWidth - 12);
    setShift(over > 0 ? -over : 0);
  }, [open]);

  const picked = new Set(selected);
  const q = query.trim().toLowerCase();
  const matches = options.filter((o) => o.name.toLowerCase().includes(q))
    .sort((a, b) => Number(picked.has(b.name)) - Number(picked.has(a.name)) || (b.weight ?? 0) - (a.weight ?? 0));
  const toggle = (name: string) => onChange(picked.has(name) ? selected.filter((s) => s !== name) : [...selected, name]);
  const summary = selected.length === 0 ? allLabel : selected.length <= 2 ? selected.join(', ') : `${selected.length} selected`;

  return (
    <div className="dd" ref={root}>
      <button type="button" className="dd-btn" aria-label={label} aria-expanded={open} onClick={() => setOpen((o) => !o)}>{summary}</button>
      {open && (
        <div ref={panel} className={`dd-panel ${searchable ? 'wide' : ''}`} style={{ left: shift }}>
          {searchable && (
            <input className="dd-search" autoFocus placeholder={`Search ${label.toLowerCase()}…`} value={query} onChange={(e) => setQuery(e.target.value)} />
          )}
          <div className="dd-acts">
            <span>{selected.length ? `${selected.length} selected` : 'Showing all'}</span>
            <button type="button" onClick={() => onChange([])}>Clear selection</button>
          </div>
          <div className="dd-list">
            {matches.slice(0, SHOWN).map((o) => (
              <label key={o.name} className="opt">
                <input type="checkbox" checked={picked.has(o.name)} onChange={() => toggle(o.name)} />
                {o.color && <span className="sw" style={{ background: o.color }} />}
                <span className="l" title={o.name}>{o.name}</span>
                {o.weight !== undefined && <span className="w">{inr(o.weight, 1)}</span>}
              </label>
            ))}
            {matches.length > SHOWN && <div className="empty" style={{ padding: 8, fontSize: 12 }}>Showing top {SHOWN}: type to search</div>}
            {matches.length === 0 && <div className="empty" style={{ padding: 12 }}>No matches</div>}
          </div>
        </div>
      )}
    </div>
  );
}
