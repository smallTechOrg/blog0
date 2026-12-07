import 'server-only';

import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { ImageResponse } from 'next/og';
import type { ReactElement, ReactNode } from 'react';

import { CARD_SIZE, type ArticleCardInput, type SiteCardInput } from '@/lib/og/card';

// SMA-149: the link-preview cards (1200×630 PNG), drawn with next/og (Satori + resvg: flexbox only,
// no grid). Colours are the site's light tokens (src/styles/brand.css); the face is Space Grotesk,
// the site's heading font (static TTFs in ./fonts, OFL — next/font serves only woff2, which Satori
// can't read). The Dockerfile copies ./fonts next to the standalone server (process.cwd() = /app).

const C = {
  bg: '#f5f1ee',
  text: '#1c1b18',
  accent: '#d68a2e',
  accentInk: '#83602e',
  muted: '#4f4d4a',
  border: '#c4c3c0',
  panel: '#e8e3dc',
} as const;

const FONT_DIR = path.join(process.cwd(), 'src', 'server', 'og', 'fonts');

let fonts: Promise<Array<{ name: string; data: Buffer; weight: 500 | 700; style: 'normal' }>> | null = null;

function loadFonts() {
  fonts ??= Promise.all([
    readFile(path.join(FONT_DIR, 'SpaceGrotesk-Medium.ttf')),
    readFile(path.join(FONT_DIR, 'SpaceGrotesk-Bold.ttf')),
  ]).then(([medium, bold]) => [
    { name: 'Space Grotesk', data: medium, weight: 500 as const, style: 'normal' as const },
    { name: 'Space Grotesk', data: bold, weight: 700 as const, style: 'normal' as const },
  ]);
  return fonts;
}

/** "blog0" → "blog" + an amber "0" (the logo's digit); a wordmark without trailing digits stays one colour. */
function Wordmark({ text, size }: { text: string; size: number }) {
  const m = /^(.*?)(\d+)$/.exec(text);
  return (
    <div style={{ display: 'flex', fontSize: size, fontWeight: 700, letterSpacing: -size * 0.03, lineHeight: 1 }}>
      <span style={{ color: C.text }}>{m ? m[1] : text}</span>
      {m ? <span style={{ color: C.accent }}>{m[2]}</span> : null}
    </div>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <div style={{ display: 'flex', width: '100%', height: '100%', background: C.bg, fontFamily: 'Space Grotesk', position: 'relative' }}>
      {children}
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 10, background: C.accent }} />
    </div>
  );
}

async function png(element: ReactElement): Promise<ArrayBuffer> {
  const res = new ImageResponse(element, { ...CARD_SIZE, fonts: await loadFonts() });
  return res.arrayBuffer();
}

export async function renderSiteCard(input: SiteCardInput): Promise<ArrayBuffer> {
  const tagline = clip(input.tagline, 90);
  return png(
    <Frame>
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '0 96px', width: '100%' }}>
        <Wordmark text={input.wordmark} size={input.wordmark.length > 8 ? 150 : 200} />
        {tagline ? <div style={{ display: 'flex', marginTop: 36, fontSize: 46, fontWeight: 500, color: C.muted, lineHeight: 1.2 }}>{tagline}</div> : null}
      </div>
    </Frame>,
  );
}

/** At most `max` characters, cut at a word with an ellipsis. */
function clip(text: string, max: number): string {
  const t = text.trim().replace(/\s+/g, ' ');
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const at = cut.lastIndexOf(' ');
  return (at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.!?…—–-]+$/u, '') + '…';
}

/** "Topic · Sub-topic" when it fits, else the topic alone (clipped) — never a dangling "·…". */
function kickerText(kicker: string, max: number): string {
  if (kicker.length <= max) return kicker;
  return clip(kicker.split(' · ')[0], max);
}

/** Estimated average glyph width of bold Space Grotesk, as a fraction of the font size. The title
 *  box has room for a line more than the estimate allows, so an under-estimate never overflows. */
const GLYPH = 0.52;

/** The largest title size whose estimated wrap fits the column (3 lines when large, up to 5 when
 *  small); a title too long even then is cut at a word with an ellipsis. Beside a dek (`withDek`)
 *  the title gets at most 3 estimated lines with a wider glyph estimate, so the dek and byline
 *  always keep their room even when the real wrap runs a line longer. */
export function titleLayout(title: string, columnPx: number, withDek = false): { size: number; text: string } {
  const t = title.trim().replace(/\s+/g, ' ');
  const glyph = withDek ? 0.58 : GLYPH;
  const lines = (size: number) => (withDek ? 3 : size >= 64 ? 3 : size >= 52 ? 4 : 5);
  const sizes = withDek ? [72, 64, 58, 52, 46] : [80, 72, 64, 58, 52, 46];
  for (const size of sizes) {
    const perLine = Math.floor(columnPx / (size * glyph));
    if (Math.ceil(t.length / perLine) <= lines(size)) return { size, text: t };
  }
  const size = 46;
  return { size, text: clip(t, Math.floor(columnPx / (size * glyph)) * lines(size)) };
}

const IMAGE_PANEL = 440;
const DEK_SIZE = 28;
const PAD = 72;

export async function renderArticleCard(input: ArticleCardInput, image: { dataUrl: string } | null): Promise<ArrayBuffer> {
  const column = CARD_SIZE.width - PAD * 2 - (image ? IMAGE_PANEL : 0);
  const title = titleLayout(input.title, column, input.dek !== '');
  // the dek: at most two lines (Space Grotesk 500 at 28 px ≈ 0.5 em per glyph)
  const dek = input.dek ? clip(input.dek, Math.floor(column / (DEK_SIZE * 0.5)) * 2) : '';
  // the narrower column beside an image: smaller pills and wordmark, so four formats still fit one row
  const pill = image ? { font: 22, pad: '6px 16px', gap: 10, mark: 38 } : { font: 26, pad: '7px 20px', gap: 12, mark: 46 };
  return png(
    <Frame>
      <div style={{ display: 'flex', flexDirection: 'column', width: CARD_SIZE.width - (image ? IMAGE_PANEL : 0), height: '100%', padding: `${PAD - 8}px ${PAD}px ${PAD}px` }}>
        <div style={{ display: 'flex', height: 34, fontSize: 26, fontWeight: 500, color: C.accentInk, letterSpacing: 2, textTransform: 'uppercase' }}>
          {kickerText(input.kicker, image ? 34 : 52)}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, justifyContent: 'center' }}>
          <div style={{ display: 'flex', fontSize: title.size, fontWeight: 700, color: C.text, lineHeight: 1.08, letterSpacing: -title.size * 0.02 }}>
            {title.text}
          </div>
          {dek ? (
            <div style={{ display: 'flex', marginTop: 18, fontSize: DEK_SIZE, fontWeight: 500, color: C.muted, lineHeight: 1.3 }}>{dek}</div>
          ) : null}
          {input.byline ? (
            <div style={{ display: 'flex', marginTop: dek ? 16 : 20, fontSize: 24, fontWeight: 500, color: C.accentInk }}>
              {clip('By ' + input.byline, image ? 40 : 60)}
            </div>
          ) : null}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
          <div style={{ display: 'flex', gap: pill.gap }}>
            {input.formats.map((label) => {
              const on = label === input.highlight;
              return (
                <div
                  key={label}
                  style={{
                    display: 'flex',
                    padding: pill.pad,
                    borderRadius: 999,
                    border: `2px solid ${on ? C.accent : C.border}`,
                    background: on ? C.accent : 'transparent',
                    color: on ? C.text : C.muted,
                    fontSize: pill.font,
                    fontWeight: on ? 700 : 500,
                  }}
                >
                  {label}
                </div>
              );
            })}
          </div>
          <Wordmark text={input.wordmark} size={pill.mark} />
        </div>
      </div>
      {image ? (
        <div style={{ display: 'flex', width: IMAGE_PANEL, height: '100%', background: C.panel }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- drawn by Satori, not a page */}
          <img src={image.dataUrl} width={IMAGE_PANEL} height={CARD_SIZE.height} style={{ objectFit: 'cover' }} alt="" />
        </div>
      ) : null}
    </Frame>,
  );
}
