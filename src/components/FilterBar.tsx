import { useState } from 'react';
import { Seg } from './ui';
import { MultiSelect, type Option } from './MultiSelect';
import { fmtDate, fmtSlash } from '../dates';
import { PRESETS, type PresetId } from '../presets';
import type { Measure } from '../format';
import { COMPARES, compareOf, shiftRange, type CompareId, type Range } from '../windows';


export interface FilterField {
  id: string; label: string; searchable: boolean; allLabel: string; options: Option[]; selected: string[];
}

const plural = (word: string): string => {
  const w = word.toLowerCase();
  return w.endsWith('y') ? `${w.slice(0, -1)}ies` : `${w}s`;
};

/** The strip at the top of every dashboard. Dates are free: any start and end the
 *  user picks, with no limit from what the warehouse happens to hold. */
export function FilterBar({ range, preset, onPreset, onRange, measure, onMeasure, compare, onCompare, moneyLabel, countLabel, fields, onField, onReset, today = false }: {
  range: Range; preset: PresetId | null; onPreset: (p: PresetId) => void; onRange: (r: Range) => void;
  measure: Measure; onMeasure: (m: Measure) => void; compare: CompareId; onCompare: (c: CompareId) => void;
  moneyLabel: string; countLabel: string;
  fields: FilterField[]; onField: (id: string, next: string[]) => void; onReset: () => void;
  /** Offer the Today preset. */
  today?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`filters${open ? ' open' : ''}`}>
      <button type="button" className="ftoggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span>Filters</span>
        <small>{fmtDate(range.from)} – {fmtDate(range.to)} · {compareOf(compare).short} · {measure === 'money' ? moneyLabel : countLabel}</small>
        <i>{open ? '▴' : '▾'}</i>
      </button>
      <div className="fbar">
        <div className="fg">
          <label>Date range</label>
          <Seg value={(preset ?? '') as PresetId} options={PRESETS.filter((p) => today || p.id !== 'today').map((p) => ({ id: p.id, label: p.label }))} onChange={onPreset} label="Date range" />
        </div>
        <div className="fg">
          <label htmlFor="from">Custom dates</label>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input id="from" type="date" value={range.from} onChange={(e) => e.target.value && onRange({ from: e.target.value, to: range.to < e.target.value ? e.target.value : range.to })} />
            <span style={{ color: 'var(--mut)' }}>to</span>
            <input id="to" type="date" aria-label="To" value={range.to} onChange={(e) => e.target.value && onRange({ from: range.from > e.target.value ? e.target.value : range.from, to: e.target.value })} />
          </div>
        </div>
        <div className="fg">
          <label>Show</label>
          <Seg value={measure} options={[{ id: 'money', label: moneyLabel }, { id: 'count', label: countLabel }]} onChange={onMeasure} label="Measure" />
        </div>
        <div className="fg">
          <label>Compare with</label>
          <Seg value={compare} options={COMPARES.map((c) => {
            const other = shiftRange(range, c.id);
            return { id: c.id, label: c.short, title: `Current: ${fmtSlash(range.from)} – ${fmtSlash(range.to)} vs ${fmtSlash(other.from)} – ${fmtSlash(other.to)}` };
          })} onChange={onCompare} label="Compare with" />
        </div>
        <div className="break" />
        {fields.map((f) => (
          <div className="fg" key={f.id}>
            <label>{f.label}</label>
            <MultiSelect label={f.label} allLabel={f.allLabel} searchable={f.searchable} options={f.options} selected={f.selected} onChange={(next) => onField(f.id, next)} />
          </div>
        ))}
        <button type="button" className="reset" onClick={onReset}>Reset filters</button>
      </div>
      <div className="active-line">
        Showing <b>{fmtDate(range.from)} – {fmtDate(range.to)}</b> · {compareOf(compare).name.toLowerCase()}
        {fields.map((f) => ` · ${f.selected.length ? `${f.selected.length} ${f.selected.length > 1 ? plural(f.label) : f.label.toLowerCase()}` : `all ${plural(f.label)}`}`).join('')}
      </div>
    </div>
  );
}
