import { describe, expect, it } from 'vitest';

import {
  articleCardAlt,
  articleCardInput,
  articleCardPath,
  cardRouteOf,
  cardVersion,
  publishedModes,
  sharedMode,
  siteCardAlt,
  siteCardPath,
  type CardArticle,
} from '@/lib/og/card';
import { isShareImageType, isShareImageUrl, mediaImagesIn } from '@/lib/og/share-image';

// SMA-149: what the link-preview cards show and their versioned addresses (src/lib/og/card.ts).

function art(over: Partial<CardArticle> = {}): CardArticle {
  return {
    title: 'An Ode to the Zen of Python',
    dek: 'Wisdom for daily life.',
    bylineName: 'Sai',
    topic: 'Python',
    subtopic: 'Philosophy',
    mediaOnly: false,
    plainMode: 'deck',
    blocks: [{}],
    deck: {},
    listen: {},
    html: null,
    times: { read: 3, tldr: 1, listen: 7 },
    ...over,
  };
}

describe('article card input', () => {
  it('lists the published formats, the default mode first, with their times, beside the topic chips', () => {
    const input = articleCardInput(art(), 'default', 'blog0', null);
    expect(input).toEqual({
      wordmark: 'blog0',
      title: 'An Ode to the Zen of Python',
      dek: 'Wisdom for daily life.',
      byline: 'Sai',
      topic: 'Python',
      subtopic: 'Philosophy',
      formats: [
        { mode: 'deck', label: 'TLDR', detail: '1 min' },
        { mode: 'read', label: 'Read', detail: '3 min' },
        { mode: 'listen', label: 'Listen', detail: '7 min' },
      ],
      highlight: null,
      image: null,
    });
    const labels = (a: CardArticle) => articleCardInput(a, 'default', 'blog0', null).formats.map((f) => f.label);
    expect(labels(art({ plainMode: 'html', html: {} }))).toEqual(['HTML', 'Read', 'TLDR', 'Listen']);
    expect(articleCardInput(art({ html: {} }), 'default', 'blog0', null).formats.find((f) => f.mode === 'html')?.detail).toBe('interactive');
    expect(articleCardInput(art({ times: { read: null, tldr: 1, listen: 7 } }), 'default', 'blog0', null).formats[1]).toEqual({ mode: 'read', label: 'Read', detail: '' });
    expect(articleCardInput(art({ subtopic: ' ' }), 'default', 'blog0', null).subtopic).toBe('');
  });

  it('a slideshow-only post has no Read and no Listen', () => {
    expect(publishedModes(art({ mediaOnly: true }))).toEqual({ read: false, deck: true, listen: false, html: false });
    expect(articleCardInput(art({ mediaOnly: true }), 'default', 'blog0', null).formats.map((f) => f.label)).toEqual(['TLDR']);
  });

  it('a mode address highlights its mode; a mode that is not published highlights nothing', () => {
    expect(articleCardInput(art(), 'listen', 'blog0', null).highlight).toBe('Listen');
    expect(articleCardInput(art(), 'tldr', 'blog0', null).highlight).toBe('TLDR');
    expect(sharedMode(art(), 'html')).toBeNull();
    expect(sharedMode(art(), 'default')).toBeNull();
    expect(sharedMode(art({ deck: null }), 'tldr')).toBeNull();
  });

  it('describes the card for screen readers', () => {
    expect(articleCardAlt(articleCardInput(art(), 'default', 'blog0', null))).toBe('An Ode to the Zen of Python. blog0: TLDR, Read, Listen');
    expect(articleCardAlt(articleCardInput(art(), 'tldr', 'blog0', null))).toBe('An Ode to the Zen of Python — TLDR. blog0: TLDR, Read, Listen');
    expect(siteCardAlt({ wordmark: 'blog0', tagline: 'AI for Everyone' })).toBe('blog0 — AI for Everyone');
    expect(siteCardAlt({ wordmark: 'blog0', tagline: ' ' })).toBe('blog0');
  });
});

describe('card addresses', () => {
  it('change whenever anything drawn changes — and only then', () => {
    const input = articleCardInput(art(), 'default', 'blog0', null);
    expect(cardVersion(input)).toBe(cardVersion(articleCardInput(art(), 'default', 'blog0', null)));
    expect(cardVersion(input)).toMatch(/^[0-9a-z]+$/);
    for (const changed of [
      articleCardInput(art({ title: 'Another title' }), 'default', 'blog0', null),
      articleCardInput(art({ topic: 'AI' }), 'default', 'blog0', null),
      articleCardInput(art({ subtopic: 'Zen' }), 'default', 'blog0', null),
      articleCardInput(art({ times: { read: 4, tldr: 1, listen: 7 } }), 'default', 'blog0', null),
      articleCardInput(art({ dek: 'Another dek.' }), 'default', 'blog0', null),
      articleCardInput(art({ bylineName: 'Asha' }), 'default', 'blog0', null),
      articleCardInput(art(), 'tldr', 'blog0', null),
      articleCardInput(art(), 'default', 'blog1', null),
      articleCardInput(art(), 'default', 'blog0', { sha256: 'aa' }),
    ]) {
      expect(cardVersion(changed)).not.toBe(cardVersion(input));
    }
    expect(cardVersion(articleCardInput(art(), 'default', 'blog0', { sha256: 'aa' }))).not.toBe(cardVersion(articleCardInput(art(), 'default', 'blog0', { sha256: 'bb' })));
    expect(siteCardPath({ wordmark: 'blog0', tagline: 'A' })).not.toBe(siteCardPath({ wordmark: 'blog0', tagline: 'B' }));
  });

  it('name the article address: /og/p/<slug>/article for the plain one, the mode otherwise', () => {
    const input = articleCardInput(art(), 'default', 'blog0', null);
    expect(articleCardPath('zen', 'default', input)).toBe(`/og/p/zen/article?v=${cardVersion(input)}`);
    expect(articleCardPath('zen', 'listen', input)).toMatch(/^\/og\/p\/zen\/listen\?v=/);
    expect(siteCardPath({ wordmark: 'blog0', tagline: 'A' })).toMatch(/^\/og\/site\?v=[0-9a-z]+$/);
  });

  it('parse back from the path segment', () => {
    expect(cardRouteOf('article')).toBe('default');
    expect(cardRouteOf('tldr')).toBe('tldr');
    expect(cardRouteOf('html')).toBe('html');
    expect(cardRouteOf('default')).toBeNull();
    expect(cardRouteOf('deck')).toBeNull();
  });
});

describe('share image rules', () => {
  it('accepts PNG, JPEG and GIF — not WebP (the card renderer drops it)', () => {
    expect(['image/png', 'image/jpeg', 'image/gif'].every(isShareImageType)).toBe(true);
    expect(isShareImageType('image/webp')).toBe(false);
    expect(isShareImageUrl('/media/blog0/image/2026/12/a.JPG')).toBe(true);
    expect(isShareImageUrl('/media/blog0/image/2026/12/a.webp')).toBe(false);
    expect(isShareImageUrl('https://elsewhere.example/a.png')).toBe(false);
  });

  it('lists the article body’s /media images once each, in order', () => {
    const md = '![a](/media/k/1.png)\n\n![b](/media/k/2.webp "cap")\n\n![c](https://x.example/3.png)\n\n![a again](/media/k/1.png)';
    expect(mediaImagesIn(md)).toEqual(['/media/k/1.png', '/media/k/2.webp']);
  });
});
