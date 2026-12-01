import { useCallback, useEffect, useState } from 'react';
import { clearSession, loadSession, refreshUserSession } from './auth';
import ChatWidget from './components/ChatWidget';
import { Shell } from './components/Shell';
import { TipLayer } from './components/ui';
import { DASHBOARDS } from './config/dashboards';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { clearQueryCache } from './warehouse';
import type { NavConfig, Session } from './types';

const DEFAULT_PATH = 'd2c/sales';
const readPath = (): string => window.location.hash.replace(/^#\/?/, '') || DEFAULT_PATH;

type Boot = { kind: 'checking' } | { kind: 'anon'; notice?: string } | { kind: 'ready'; session: Session };

export default function App() {
  const [boot, setBoot] = useState<Boot>(() => (loadSession() ? { kind: 'checking' } : { kind: 'anon' }));
  const [nav, setNav] = useState<NavConfig | null>(null);
  const [path, setPath] = useState(readPath);

  /* A stored token is only a claim: get-user is what makes it a fact, and nothing
     else loads until it answers. A dead `?token=` link says so. */
  useEffect(() => {
    if (boot.kind !== 'checking') return;
    const via = loadSession()?.via;
    refreshUserSession()
      .then((session) => setBoot({ kind: 'ready', session }))
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : '';
        /* Keep the session when the failure was the network rather than auth. */
        const stored = loadSession();
        if (stored && msg !== 'AUTH_INVALID' && msg !== 'AUTH_STALE') { setBoot({ kind: 'ready', session: stored }); return; }
        clearSession();
        setBoot({ kind: 'anon', notice: via === 'url-token' ? 'That sign-in link has expired. Sign in below.' : undefined });
      });
  }, [boot.kind]);

  /* The nav config is a static file, fetched only for a validated user. */
  useEffect(() => {
    if (boot.kind !== 'ready' || nav) return;
    let cancelled = false;
    fetch('/config/nav.json').then((r) => r.json() as Promise<NavConfig>).then((n) => { if (!cancelled) setNav(n); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [boot.kind, nav]);

  useEffect(() => {
    const on = () => setPath(readPath());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const navigate = useCallback((p: string) => { window.location.hash = `/${p}`; }, []);
  const signOut = () => { clearSession(); clearQueryCache(); setBoot({ kind: 'anon' }); };

  if (boot.kind === 'checking') return <div className="login"><div className="login-card"><p style={{ margin: 0 }}>Checking your sign-in…</p></div></div>;
  if (boot.kind === 'anon') return <Login notice={boot.notice} onSignedIn={(session) => { clearQueryCache(); setBoot({ kind: 'ready', session }); }} />;
  if (!nav) return <div className="login"><div className="login-card"><p style={{ margin: 0 }}>Loading…</p></div></div>;

  const [sectionId, pageId] = path.split('/');
  const page = nav.sections.find((s) => s.id === sectionId)?.pages.find((p) => p.id === pageId);
  const fallback = nav.sections[0]?.pages[0];
  const dashboardId = page?.dashboard ?? fallback?.dashboard;
  const config = dashboardId ? DASHBOARDS[dashboardId] : undefined;
  const active = page ? `${sectionId}/${pageId}` : `${nav.sections[0]?.id}/${fallback?.id}`;

  return (
    <>
      <Shell nav={nav} active={active} onNavigate={navigate} session={boot.session} onSignOut={signOut}>
        {config ? (<Dashboard key={config.id} config={config} />) : <div className="dash"><div className="err">That page does not exist.</div></div>}
      </Shell>
      <TipLayer />
      <ChatWidget />
    </>
  );
}
