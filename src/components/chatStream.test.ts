/* The reveal tokeniser.

   Two things must hold for every prefix the animation renders, and both are
   easy to break by "simplifying" the split: the words must add back up to the
   original answer, and no prefix may ever show a raw `**` marker — which is
   exactly what splitting the string before parsing bold would do. */

import { describe, it, expect } from 'vitest';
import { tokenize } from './chatStream';

const ANSWER = 'Revenue **₹3.2Cr** for Cult — **1,719** orders placed.';

describe('tokenize', () => {
  it('reassembles the original text, markers removed', () => {
    expect(tokenize(ANSWER).map(t => t.text).join('')).toBe(ANSWER.replace(/\*\*/g, ''));
  });

  it('never leaks a marker into any prefix the reveal renders', () => {
    const toks = tokenize(ANSWER);
    for (let n = 0; n <= toks.length; n++) {
      expect(toks.slice(0, n).map(t => t.text).join('')).not.toContain('*');
    }
  });

  it('marks the bold run and nothing else', () => {
    const bold = tokenize(ANSWER).filter(t => t.bold).map(t => t.text.trim());
    expect(bold).toEqual(['₹3.2Cr', '1,719']);
  });

  it('keeps whitespace with its word, so a gap costs no tick', () => {
    expect(tokenize('one two three')).toHaveLength(3);
  });

  it('handles the empty and marker-only cases', () => {
    expect(tokenize('')).toEqual([]);
    expect(tokenize('**all bold**').every(t => t.bold)).toBe(true);
  });
});
