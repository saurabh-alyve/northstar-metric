/* Streaming reveal for a reply that arrived all at once.

   A reply arrives whole — there is no token stream to consume — but a
   60-word answer that appears in one frame reads worse than one that
   arrives: the eye gets no entry point, and the charts pop in with it so
   everything competes at once. So the text is revealed word by word at a fixed
   pace, and the artifacts wait for it to land.

   Bold is parsed *before* tokenising, not after: splitting the raw string would
   sooner or later cut a `**marker**` in half and flash literal asterisks as the
   reveal crossed it. */

import { useCallback, useEffect, useRef, useState } from 'react';
/* The one JS-driven animation that has to ask about reduced motion; every other
   animation is CSS and is covered by the media query in styles.css. */
const prefersReduced = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface Tok {
  /** A word plus the whitespace around it, so gaps don't cost a tick. */
  text: string;
  bold: boolean;
}

export function tokenize(text: string): Tok[] {
  return String(text).split(/(\*\*[^*]+\*\*)/g).flatMap((part) => {
    const bold = part.startsWith('**') && part.endsWith('**');
    const body = bold ? part.slice(2, -2) : part;
    return (body.match(/\s*\S+\s*|\s+/g) ?? []).map((t) => ({ text: t, bold }));
  });
}

/** Per word. Roughly a fast reader's pace. */
const TOK_MS = 24;
/** Ceiling on the whole reveal, so a long answer doesn't crawl. */
const MAX_MS = 2400;

export interface Reveal {
  /** How many tokens to render. */
  upTo: number;
  done: boolean;
  /** Reveal the rest now (the Stop button, and any click on the bubble). */
  skip: () => void;
}

/** Ramp 0 → count over time. Instant when disabled or motion is unwelcome.

    `onDone` fires once the last word is out — including when the reveal is
    skipped — so the caller can drop its "still writing" affordances. It is held
    in a ref, so a new closure each render doesn't restart the ramp. */
export function useReveal(count: number, enabled: boolean, onDone?: () => void): Reveal {
  const animate = enabled && count > 1 && !prefersReduced();
  const [upTo, setUpTo] = useState(animate ? 0 : count);
  const skipped = useRef(false);
  const finished = useRef(onDone);
  finished.current = onDone;

  const land = useCallback(() => {
    setUpTo(count);
    finished.current?.();
  }, [count]);

  useEffect(() => {
    /* Not animating still reports done — a one-word answer, or reduced motion,
       must not leave the caller waiting for a reveal that never runs. */
    if (!animate) { land(); return; }
    skipped.current = false;
    const step = Math.min(TOK_MS, MAX_MS / count);
    const start = performance.now();
    let raf = requestAnimationFrame(function tick(now) {
      if (skipped.current) return;
      const n = Math.min(count, Math.floor((now - start) / step) + 1);
      if (n >= count) return land();
      setUpTo(n);
      raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [animate, count, land]);

  const skip = useCallback(() => { skipped.current = true; land(); }, [land]);
  return { upTo, done: upTo >= count, skip };
}
