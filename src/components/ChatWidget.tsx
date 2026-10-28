/* Ask Northstar.

   The reply arrives whole — there is nothing to stream — but it is *presented*
   as arriving: the text is revealed word by word (chatStream.ts), and the
   artifacts (rows, charts, highlights, follow-up chips) mount once the words have
   landed, so each animation gets the eye to itself. Nothing fakes progress it
   doesn't have: the thinking indicator counts real elapsed time, Stop really
   drops the in-flight answer, and the reveal is skippable by a click. Under
   prefers-reduced-motion the whole thing renders instantly.

   Strict scoping is by transcript, as in Lighthouse: one conversation per
   dashboard and filter selection (chatScopeKey). The selection is read again when
   a message is sent, and the reply is filed under the selection it was asked
   from, so switching while an answer is in flight cannot drop it into the wrong
   conversation. In memory only: a reload starts every conversation over. */

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ArrowDown, Check, Copy, MessageCircle, RefreshCw, RotateCcw, Send, Sparkles, Square, X } from 'lucide-react';
import { askChat } from '../chat';
import { chatScopeKey, getChatScope, useChatScope, type ChatScope } from '../chatScope';
import { DASHBOARDS } from '../config/dashboards';
import { fmtDate } from '../dates';
import type { ChatMessage } from '../types';
import { ChatChartView } from './ChatChart';
import { tokenize, useReveal, type Tok } from './chatStream';

const STAGES = ['Reading your question', 'Querying the warehouse', 'Aggregating metrics', 'Composing the answer'];
const STAGE_MS = 1300;

export type Bubble = ChatMessage & { error?: boolean; id: number };

/** What the panel says it is answering about. */
function scopeLabel(scope: ChatScope): string {
  const config = DASHBOARDS[scope.dashboard];
  const picks = Object.entries(scope.selected).filter(([, v]) => v.length > 0)
    .map(([id, v]) => `${v.length} ${(config?.filters.find((f) => f.id === id)?.label ?? id).toLowerCase()}${v.length > 1 ? 's' : ''}`);
  return [config?.title ?? scope.dashboard, `${fmtDate(scope.range.from)} – ${fmtDate(scope.range.to)}`, ...picks].join(' · ');
}

function failure(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  if (message === 'NOT_AUTHORIZED') return 'You are not authorised to query this data. Ask an admin for the BI access permission.';
  return `I could not answer that: ${message.length > 220 ? `${message.slice(0, 220)}…` : message}`;
}

/* Bold-aware text. `upTo` caps how many words are rendered; the rest simply isn't
   in the DOM yet, which is what makes each word's animation fire once. */
function RichText({ toks, upTo, animate }: { toks: Tok[]; upTo: number; animate: boolean }) {
  return (
    <>
      {toks.slice(0, upTo).map((t, i) => (
        <span key={i} className={animate ? 'chat-tok' : undefined}>{t.bold ? <strong>{t.text}</strong> : t.text}</span>
      ))}
    </>
  );
}

/* Elapsed seconds, ticking, from this component's own mount — the moment the
   request went out. Its own component so the tick re-renders nothing else. */
function Elapsed() {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const t = setInterval(() => setSecs((performance.now() - start) / 1000), 100);
    return () => clearInterval(t);
  }, []);
  const stage = Math.min(STAGES.length - 1, Math.floor((secs * 1000) / STAGE_MS));
  return <><span className="chat-stage">{STAGES[stage]}…</span><span className="chat-secs">{secs.toFixed(1)}s</span></>;
}

function Thinking() {
  return (
    <div className="chat-bot chat-wide">
      <span className="sr">Generating answer…</span>
      <div aria-hidden="true" className="chat-think">
        <span className="chat-dots"><i /><i /><i /></span>
        <Elapsed />
      </div>
      <div aria-hidden="true" className="chat-skels"><div className="chat-skel" style={{ width: '92%' }} /><div className="chat-skel" style={{ width: '78%' }} /><div className="chat-skel" style={{ width: '55%' }} /></div>
    </div>
  );
}

const asPlainText = (m: Bubble): string => {
  const lines = [m.answer.replace(/\*\*/g, '')];
  m.rows?.forEach((r) => lines.push(`${r.label}: ${r.value}`));
  m.blocks?.forEach((b) => lines.push(`${b.title} — ${b.body}`));
  return lines.join('\n');
};

function AssistantBubble({ m, animate, onSuggest, onRetry, onDone }: {
  m: Bubble; animate: boolean; onSuggest: (q: string) => void; onRetry: (id: number) => void; onDone: () => void;
}) {
  const toks = useMemo(() => tokenize(m.answer), [m.answer]);
  const { upTo, done, skip } = useReveal(toks.length, animate, onDone);
  /* Whether this bubble *started* streaming, frozen at mount, so the last word's
     fade is not cut short when the reveal lands. */
  const [streamed] = useState(animate);
  const [copied, setCopied] = useState(false);

  const copy = () => {
    void navigator.clipboard?.writeText(asPlainText(m)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); });
  };
  const wide = m.charts?.length || m.rows?.length || m.blocks?.length;

  return (
    <div className={`chat-bot ${wide ? 'chat-wide' : ''} ${m.error ? 'chat-err' : ''}`}>
      {/* A click anywhere on a still-writing answer reveals the rest. */}
      <div className="chat-text" onClick={done ? undefined : skip} style={{ cursor: done ? 'auto' : 'pointer' }}>
        <span className="sr">{m.answer.replace(/\*\*/g, '')}</span>
        <span aria-hidden="true">
          <RichText toks={toks} upTo={upTo} animate={streamed} />
          {!done && <span className="chat-caret" />}
        </span>
      </div>

      {done && (
        <>
          {m.rows && m.rows.length > 0 && (
            <table className="chat-rows"><tbody>
              {m.rows.map((r, k) => (
                <tr key={k} className="chat-in" style={{ '--i': k } as CSSProperties}><td>{r.label}</td><td>{r.value}</td></tr>
              ))}
            </tbody></table>
          )}
          {m.charts?.map((c, k) => (
            <div key={k} className="chat-in" style={{ '--i': k, marginTop: 10 } as CSSProperties}>
              {c.title && <div className="chat-ctitle">{c.title}</div>}
              <ChatChartView chart={c} />
            </div>
          ))}
          {m.blocks?.map((b, k) => (
            <div key={k} className="chat-in chat-block" style={{ '--i': k } as CSSProperties}>
              <div className="chat-btitle">{b.title}</div>
              <div className="chat-bbody">{b.body}</div>
            </div>
          ))}
          {m.error && (
            <button type="button" onClick={() => onRetry(m.id)} className="chat-chip chat-retry"><RotateCcw size={11} />Try again</button>
          )}
          {m.suggestions && (
            <div className="chat-chips" style={{ marginTop: 10 }}>
              {m.suggestions.map((sug, k) => (
                <button type="button" key={sug} onClick={() => onSuggest(sug)} className="chat-chip chat-in" style={{ '--i': k } as CSSProperties}>{sug}</button>
              ))}
            </div>
          )}
          {!m.error && (
            <div className="chat-acts">
              <button type="button" onClick={copy} aria-label={copied ? 'Copied' : 'Copy answer'} title={copied ? 'Copied' : 'Copy answer'}>
                {copied ? <Check size={13} color="#3e9d73" /> : <Copy size={13} />}
              </button>
              <button type="button" onClick={() => onRetry(m.id)} aria-label="Regenerate" title="Regenerate"><RefreshCw size={13} /></button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function ChatWidget() {
  const live = useChatScope();
  /* While the page settles there is no scope to send; keep showing the last one
     (with sending paused) rather than flashing an empty panel. */
  const [lastScope, setLastScope] = useState<ChatScope | null>(live);
  if (live && live !== lastScope) setLastScope(live);
  const scope = live ?? lastScope;
  const key = scope ? chatScopeKey(scope) : '';
  const keyRef = useRef(key);
  useEffect(() => { keyRef.current = key; }, [key]);

  const [open, setOpen] = useState(false);
  const [transcripts, setTranscripts] = useState<Record<string, Bubble[]>>({});
  const messages = transcripts[key] ?? [];
  const [input, setInput] = useState('');
  /* Transcripts with a question in flight. Per transcript, so switching away
     mid-answer leaves the other conversation free to ask. */
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const busy = pending.has(key);
  /* The one reply allowed to stream. 0 while nothing is new, so a reopened panel
     shows its history at rest rather than replaying it. */
  const [streamId, setStreamId] = useState(0);
  const [atBottom, setAtBottom] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /* Per transcript, bumped by Stop and by a new send there, so a reply from an
     abandoned run is dropped on arrival. */
  const runRef = useRef<Record<string, number>>({});
  const idRef = useRef(0);

  const [shownKey, setShownKey] = useState(key);
  if (shownKey !== key) { setShownKey(key); setStreamId(0); setAtBottom(true); }

  const toBottom = () => { const el = scrollRef.current; if (el) el.scrollTop = el.scrollHeight; };

  /* Follow the conversation while the user is at the bottom, and stop the moment
     they scroll up to read. */
  useEffect(() => {
    const content = contentRef.current;
    if (!content || !open) return;
    const ro = new ResizeObserver(() => { if (atBottom) toBottom(); });
    ro.observe(content);
    return () => ro.disconnect();
  }, [open, atBottom]);

  useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus(), 120); }, [open]);

  if (!scope) return null;
  const label = scopeLabel(scope);

  const setPendingFor = (k: string, on: boolean) => setPending((p) => {
    const next = new Set(p);
    if (on) next.add(k); else next.delete(k);
    return next;
  });
  const append = (k: string, ...b: Bubble[]) => setTranscripts((t) => ({ ...t, [k]: [...(t[k] ?? []), ...b] }));

  const stop = () => {
    runRef.current[key] = (runRef.current[key] ?? 0) + 1;
    setPendingFor(key, false);
    setStreamId(0);
  };

  const send = async (text?: string) => {
    const q = (text ?? input).trim();
    /* The dashboard's selection as it is now, not as it was when the panel opened. */
    const asked = getChatScope();
    if (!q || !asked) return;
    const k = chatScopeKey(asked);
    if (pending.has(k)) return;
    const run = runRef.current[k] = (runRef.current[k] ?? 0) + 1;
    const current = () => runRef.current[k] === run;
    setInput('');
    setAtBottom(true);
    setStreamId(0);
    append(k, { role: 'user', answer: q, id: ++idRef.current });
    setPendingFor(k, true);

    const id = ++idRef.current;
    const push = (b: Omit<Bubble, 'id'>) => {
      append(k, { ...b, id });
      if (keyRef.current === k) setStreamId(id);
    };
    try {
      const res = await askChat(asked, q);
      if (!current()) return;
      push({ role: 'assistant', ...res });
    } catch (e) {
      if (!current()) return;
      push({ role: 'assistant', error: true, answer: failure(e) });
    } finally {
      if (current()) setPendingFor(k, false);
    }
  };

  /* Regenerate / retry: drop this reply and its question, then re-ask, so the new
     answer is the newest message and streams like any other. */
  const retry = (id: number) => {
    const i = messages.findIndex((m) => m.id === id);
    const q = i > 0 ? messages[i - 1]?.answer ?? '' : '';
    if (busy || !q || !live) return;
    setTranscripts((t) => ({ ...t, [key]: (t[key] ?? []).slice(0, i - 1) }));
    void send(q);
  };

  const suggestions = [
    'Snapshot', `Top ${DASHBOARDS[scope.dashboard]?.dim.plural ?? 'rows'}`, `${DASHBOARDS[scope.dashboard]?.words.money ?? 'Revenue'} vs last year`,
    `Fastest growing ${DASHBOARDS[scope.dashboard]?.dim.singular ?? 'row'}`, 'Monthly trend', 'Busiest day of the week',
  ];

  return (
    <>
      {!open && (
        <button type="button" onClick={() => setOpen(true)} className="chat-fab" aria-label="Ask Northstar" title="Ask Northstar"><MessageCircle size={24} /></button>
      )}

      {open && (
        <div className="chat-panel" role="dialog" aria-label="Ask Northstar">
          <div className="chat-head">
            <div className="chat-title"><Sparkles size={18} /><span>Ask Northstar</span></div>
            <button type="button" onClick={() => setOpen(false)} className="chat-close" aria-label="Close chat"><X size={14} /></button>
          </div>

          <div ref={scrollRef} className="chat-body" role="log" aria-live="polite"
            onScroll={(e) => { const el = e.currentTarget; setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 48); }}>
            <div ref={contentRef}>
              {messages.length === 0 && (
                <div className="chat-in">
                  <div className="chat-hello">Hi 👋 Ask me anything about <strong>{label}</strong>. I answer only from this selection's data and match the dashboard exactly.</div>
                  <div className="chat-chips">
                    {suggestions.map((sug, i) => (
                      <button type="button" key={sug} onClick={() => void send(sug)} className="chat-chip chat-in" style={{ '--i': i + 1 } as CSSProperties}>{sug}</button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m) => (
                <div key={m.id} className={`chat-line ${m.role === 'user' ? 'me' : ''}`}>
                  {m.role === 'user'
                    ? <div className="chat-user chat-in">{m.answer}</div>
                    : <AssistantBubble m={m} animate={m.id === streamId} onSuggest={(q) => void send(q)} onRetry={retry} onDone={() => setStreamId(0)} />}
                </div>
              ))}

              {busy && <Thinking />}
            </div>
          </div>

          {!atBottom && (
            <button type="button" className="chat-jump" onClick={() => { setAtBottom(true); toBottom(); }} aria-label="Scroll to latest"><ArrowDown size={12} /> Latest</button>
          )}

          <div className="chat-scope" title={label}>Asking about: <strong>{label}</strong>{!live && ' (updating…)'}</div>

          <div className="chat-input">
            <input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void send(); }}
              disabled={!live} placeholder={live ? 'Ask about sales, growth, trends…' : 'Loading…'} />
            {busy || streamId !== 0 ? (
              <button type="button" onClick={stop} className="chat-send stop" aria-label="Stop generating" title="Stop generating"><Square size={13} fill="#fff" /></button>
            ) : (
              <button type="button" onClick={() => void send()} disabled={!input.trim() || !live} className="chat-send" aria-label="Send"><Send size={15} /></button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
