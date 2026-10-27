import { useState, type ReactNode } from 'react';
import { Star } from '../pages/Login';
import type { NavConfig, NavSection, Session } from '../types';

const ICONS: Record<NavSection['icon'], ReactNode> = {
  bag: <><path d="M5 8h14l-1 12H6L5 8z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></>,
  people: <><circle cx="9" cy="8" r="3.2" /><path d="M3 20v-1a5.5 5.5 0 0 1 11 0v1" /><circle cx="17.5" cy="9" r="2.5" /><path d="M16.5 14.2A4.6 4.6 0 0 1 21 18.8V20" /></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
};

const initials = (name: string): string =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || 'U';

/** The sidebar and frame around a page. Sections collapse; the open/closed state
 *  is remembered per browser. */
export function Shell({ nav, active, onNavigate, session, onSignOut, children }: {
  nav: NavConfig; active: string; onNavigate: (path: string) => void; session: Session; onSignOut: () => void; children: ReactNode;
}) {
  const [closed, setClosed] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem('ns_nav_closed') ?? '[]') as string[]); } catch { return new Set(); }
  });
  const [open, setOpen] = useState(false);

  const flip = (id: string) => setClosed((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    try { localStorage.setItem('ns_nav_closed', JSON.stringify([...next])); } catch { /* storage unavailable */ }
    return next;
  });

  const [activeSection, activePage] = active.split('/');
  const section = nav.sections.find((s) => s.id === activeSection);
  const page = section?.pages.find((p) => p.id === activePage);

  return (
    <div className={`app ${open ? 'open' : ''}`}>
      <aside className="side">
        <div className="brand">
          <div className="logo" style={{ background: 'linear-gradient(135deg,#f3a5c3,#8ea0ff)' }}><Star /></div>
          <div><b>Northstar Metrics</b><span>Alyve Health</span></div>
        </div>
        <nav className="nav" aria-label="Dashboards">
          {nav.sections.map((s) => (
            <div key={s.id} className={`sec ${closed.has(s.id) ? 'closed' : ''} ${s.id === activeSection ? 'active' : ''}`}>
              <button type="button" className="sec-head" onClick={() => flip(s.id)} aria-expanded={!closed.has(s.id)}>
                <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[s.icon]}</svg>
                <span className="lbl">{s.label}</span>
                <svg className="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
              </button>
              <div className="items">
                {s.pages.map((p) => (
                  <button key={p.id} type="button" className={`item ${active === `${s.id}/${p.id}` ? 'on' : ''}`}
                    onClick={() => { onNavigate(`${s.id}/${p.id}`); setOpen(false); }}>{p.label}</button>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <div className="avatar">{initials(session.user.name)}</div>
          <div className="who"><b>{session.user.name}</b>{session.user.email}</div>
          <button type="button" className="signout" onClick={onSignOut}>Sign out</button>
        </div>
      </aside>
      <main className="main">
        <div className="topbar"><button type="button" aria-label="Menu" onClick={() => setOpen((o) => !o)}>☰</button><b>Northstar Metrics</b></div>
        {section && page && <div className="crumb">{section.label} / <b>{page.label}</b></div>}
        {children}
      </main>
    </div>
  );
}
