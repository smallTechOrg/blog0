// TLDR live slides: a generated HTML-only deck gets the explainer's pieces among the AI's lines —
// each after the last chosen line before it in the article, charts and pictures first, at most 4.
import { describe, expect, it } from 'vitest';

import { AUTO_LIVE_MAX, withLivePieces, type LivePiece } from '@/server/articles/tldr-source';
import type { TldrSlide } from '@/server/formats/payload';

const lines = [
  { sid: 's0', index: 0, text: 'Coffee cools fast at first.' },
  { sid: 's1', index: 1, text: 'Then it slows down.' },
  { sid: 's2', index: 2, text: 'A lid keeps the heat in.' },
  { sid: 's3', index: 3, text: 'Check yourself below.' },
];
const line = (sid: string): TldrSlide => ({ sid, text: lines.find((l) => l.sid === sid)!.text, source: 'jev' });
const piece = (ref: string, kind: LivePiece['kind'], after: string): LivePiece => ({ ref, kind, label: ref, html: `<p>${ref}</p>`, after });

describe('withLivePieces', () => {
  it('places each piece after the chosen line just before it in the article', () => {
    const deck = withLivePieces([line('s0'), line('s2'), line('s3')], lines, [
      piece('curve', 'chart', 'Coffee cools fast at first. Then it slows down.'),
      piece('lid', 'hotspots', 'A lid keeps the heat in.'),
    ]);
    expect(deck.map((s) => s.sid)).toEqual(['s0', 'live:curve', 's2', 'live:lid', 's3']);
    expect(deck[1]).toMatchObject({ source: 'live', text: '', live: { ref: 'curve', kind: 'chart', html: '<p>curve</p>' } });
  });

  it('a piece before every chosen line opens the deck; one after all of them closes it', () => {
    const deck = withLivePieces([line('s1')], lines, [piece('top', 'chart', ''), piece('end', 'quiz', 'Check yourself below.')]);
    expect(deck.map((s) => s.sid)).toEqual(['live:top', 's1', 'live:end']);
  });

  it(`keeps at most ${AUTO_LIVE_MAX}, charts and pictures first, in article order`, () => {
    const pieces = [
      piece('q1', 'quiz', ''),
      piece('c1', 'chart', ''),
      piece('cmp', 'compare', ''),
      piece('c2', 'chart', ''),
      piece('h1', 'hotspots', ''),
      piece('f1', 'figure', ''),
    ];
    const deck = withLivePieces([line('s0')], lines, pieces);
    expect(deck.filter((s) => s.live).map((s) => s.live!.ref)).toEqual(['c1', 'c2', 'h1', 'f1']);
  });
});
