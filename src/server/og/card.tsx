import 'server-only';

import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { ImageResponse } from 'next/og';
import type { ReactElement, ReactNode } from 'react';

import { CARD_SIZE, EMAIL_MASTHEAD_SIZE, type ArticleCardInput, type EmailMastheadInput, type SiteCardInput } from '@/lib/og/card';
import type { PlainMode } from '@/lib/opens-in';

// SMA-149: the link-preview cards (1200×630 PNG), drawn with next/og (Satori + resvg: flexbox only,
// no grid), to the designer's layout: a dark ground with a faint dot grid and amber glows, the logo
// mark + wordmark in amber, then (site) the tagline in serif italic or (article) the title, byline,
// dek in mono, the topic chips and one pill per format. Faces: Space Grotesk (wordmark, title, UI),
// JetBrains Mono (dek, times), Source Serif 4 Italic (tagline) — static TTFs in ./assets, OFL
// (next/font serves only woff2, which Satori can't read). The Dockerfile copies ./assets next to
// the standalone server (process.cwd() = /app).

const C = {
  bg: '#1c1b18',
  text: '#f5f1ee',
  muted: '#b9b6b1',
  line: '#7b7977',
  pill: 'rgba(46,45,44,0.85)',
  accent: '#d68a2e',
  accentSoft: 'rgba(214,138,46,0.26)',
} as const;

const ASSETS = path.join(process.cwd(), 'src', 'server', 'og', 'assets');

type Font = { name: string; data: Buffer; weight: 400 | 500 | 700; style: 'normal' | 'italic' };

let assets: Promise<{ fonts: Font[]; mark: string }> | null = null;

function loadAssets() {
  assets ??= Promise.all(
    ['SpaceGrotesk-Medium.ttf', 'SpaceGrotesk-Bold.ttf', 'JetBrainsMono-Regular.ttf', 'SourceSerif4-It.ttf', 'mark.png'].map((f) => readFile(path.join(ASSETS, f))),
  ).then(([medium, bold, mono, serif, mark]) => ({
    fonts: [
      { name: 'Space Grotesk', data: medium, weight: 500, style: 'normal' },
      { name: 'Space Grotesk', data: bold, weight: 700, style: 'normal' },
      { name: 'JetBrains Mono', data: mono, weight: 400, style: 'normal' },
      { name: 'Source Serif', data: serif, weight: 400, style: 'italic' },
    ],
    mark: `data:image/png;base64,${mark.toString('base64')}`,
  }));
  return assets;
}

/** The logo mark's aspect (mark.png is 566×595). */
const MARK_RATIO = 566 / 595;

async function png(element: ReactElement, size: { width: number; height: number } = CARD_SIZE): Promise<ArrayBuffer> {
  const { fonts } = await loadAssets();
  const res = new ImageResponse(element, { ...size, fonts });
  return res.arrayBuffer();
}

/** Amber glows, each centred at (x, y) and fading out by 65 % of its radius r. One full-card layer
 *  (Satori mis-sizes a gradient on a box that starts off the card, so no off-card boxes). */
function Glows({ at, alpha }: { at: Array<{ x: number; y: number; r: number }>; alpha: number }) {
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: CARD_SIZE.width,
        height: CARD_SIZE.height,
        backgroundImage: at
          .map(({ x, y, r }) => `radial-gradient(circle at ${x}px ${y}px, rgba(214,138,46,${alpha}) 0px, rgba(214,138,46,0) ${Math.round(r * 0.65)}px)`)
          .join(', '),
      }}
    />
  );
}

function Ground({ glows, children }: { glows: ReactNode; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', width: '100%', height: '100%', background: C.bg, fontFamily: 'Space Grotesk', position: 'relative', color: C.text }}>
      {glows}
      {/* the dot grid: 1 px dots every 22 px */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: CARD_SIZE.width,
          height: CARD_SIZE.height,
          backgroundImage: 'radial-gradient(circle, rgba(245,241,238,0.05) 1px, rgba(245,241,238,0) 1.5px)',
          backgroundSize: '22px 22px',
          backgroundPosition: '-4px -3px',
        }}
      />
      {children}
    </div>
  );
}

function Brand({ wordmark, mark, size }: { wordmark: string; mark: string; size: number }) {
  // mark height ≈ 0.82 × the type size, gap ≈ 0.28 × (the designer's 114 px mark beside 140 px type)
  const h = Math.round(size * 0.82);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: Math.round(size * 0.28) }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- drawn by Satori, not a page */}
      <img src={mark} width={Math.round(h * MARK_RATIO)} height={h} alt="" />
      <div style={{ display: 'flex', fontSize: size, fontWeight: 500, color: C.accent, letterSpacing: -size * 0.02, lineHeight: 1, marginTop: -size * 0.12 }}>
        {wordmark}
      </div>
    </div>
  );
}

export async function renderSiteCard(input: SiteCardInput): Promise<ArrayBuffer> {
  const { mark } = await loadAssets();
  const tagline = clip(input.tagline, 60);
  const size = input.wordmark.length > 8 ? 96 : 140;
  return png(
    <Ground glows={<Glows at={[{ x: 600, y: 315, r: 594 }]} alpha={0.2} />}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', paddingTop: 30 }}>
        <Brand wordmark={input.wordmark} mark={mark} size={size} />
        {tagline ? (
          <div style={{ display: 'flex', marginTop: 52, fontFamily: 'Source Serif', fontStyle: 'italic', fontSize: 40, color: C.muted }}>{tagline}</div>
        ) : null}
      </div>
    </Ground>,
  );
}

/** SMA-153: the email masthead — mark + amber wordmark, centred on a transparent ground. */
export async function renderEmailMasthead(input: EmailMastheadInput): Promise<ArrayBuffer> {
  const { mark } = await loadAssets();
  const size = input.wordmark.length > 8 ? 64 : 100;
  return png(
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', fontFamily: 'Space Grotesk' }}>
      <Brand wordmark={input.wordmark} mark={mark} size={size} />
    </div>,
    EMAIL_MASTHEAD_SIZE,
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

/** Words into lines of at most `perLine` characters, at most `max` lines (the last ellipsised when cut). */
export function wrapLines(text: string, perLine: number, max: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const w = words[i].length > perLine ? words[i].slice(0, perLine - 1) + '…' : words[i];
    const next = line ? `${line} ${w}` : w;
    if (next.length <= perLine) {
      line = next;
      continue;
    }
    lines.push(line);
    line = w;
    if (lines.length === max) {
      lines[max - 1] = clip(lines[max - 1] + ' ' + words.slice(i).join(' '), perLine);
      return lines;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Estimated average glyph width of Space Grotesk Medium, as a fraction of the font size (on the
 *  generous side, so a title estimated to fit two lines never wraps to a third). */
const GLYPH = 0.56;

/** The designer's 40 px title, shrinking to 34 / 30 px for a long one; at most two lines, a title
 *  too long even then is cut at a word with an ellipsis. */
export function titleLayout(title: string, widthPx: number): { size: number; text: string } {
  const t = title.trim().replace(/\s+/g, ' ');
  for (const size of [40, 34, 30]) {
    const perLine = Math.floor(widthPx / (size * GLYPH));
    if (wrapLines(t, perLine, 3).length <= 2) return { size, text: t };
  }
  const perLine = Math.floor(widthPx / (30 * GLYPH));
  return { size: 30, text: wrapLines(t, perLine, 2).join(' ') };
}

const ICON: Record<PlainMode, ReactNode> = {
  read: <path d="M4.5 6.5h15M4.5 11h15M4.5 15.5h10" />,
  deck: <path d="M13 3 5.5 13.5H11l-1 7.5L18.5 10H13z" />,
  listen: (
    <>
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
      <rect x="2.5" y="13.5" width="4.5" height="7" rx="2" />
      <rect x="17" y="13.5" width="4.5" height="7" rx="2" />
    </>
  ),
  html: (
    <>
      <path d="M9 4.5v10.2l2.6-2.4 1.9 4.6 2.1-.9-1.9-4.5H17z" />
      <path d="M5 8.2a5 5 0 0 1 1.3-3.4M4.2 4.1 3 3" />
    </>
  ),
};

function Pill({ f, on, compact }: { f: ArticleCardInput['formats'][number]; on: boolean; compact: boolean }) {
  const color = on ? C.accent : C.text;
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 7,
        height: 34,
        padding: '0 15px',
        borderRadius: 17,
        background: C.pill,
        border: `1px solid ${on ? C.accent : C.line}`,
      }}
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {ICON[f.mode]}
      </svg>
      <div style={{ display: 'flex', fontSize: 13, fontWeight: 700, color }}>{f.label}</div>
      {f.detail && !compact ? (
        <div style={{ display: 'flex', fontFamily: 'JetBrains Mono', fontSize: 11, color: C.text, opacity: 0.72 }}>{f.detail}</div>
      ) : null}
    </div>
  );
}

function Chip({ text, filled }: { text: string; filled: boolean }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        height: 26,
        padding: '0 10px',
        borderRadius: 2,
        fontSize: 12,
        fontWeight: 500,
        color: filled ? C.accent : C.muted,
        background: filled ? C.accentSoft : 'transparent',
        border: filled ? '1.5px solid transparent' : `1.5px solid ${C.line}`,
      }}
    >
      {text}
    </div>
  );
}

/** Estimated widths (px) of a pill and a chip, to choose what fits the bottom row. */
function pillWidth(f: ArticleCardInput['formats'][number], compact: boolean): number {
  const detail = f.detail && !compact ? 7 + f.detail.length * 6.6 : 0;
  return 30 + 13 + 7 + f.label.length * 8.2 + detail + 2;
}
const chipWidth = (text: string) => 23 + text.length * 7.2;

const IMAGE_PANEL = 440;
/** The designer's text column (dek and bottom row). */
const COLUMN = 580;
const DEK = { size: 18, lineHeight: 29.5, perLine: 53, lines: 4 };

export async function renderArticleCard(input: ArticleCardInput, image: { dataUrl: string } | null): Promise<ArrayBuffer> {
  const { mark } = await loadAssets();
  const area = CARD_SIZE.width - (image ? IMAGE_PANEL : 0);
  const title = titleLayout(input.title, area - (image ? 100 : 320));
  const dekLines = input.dek ? wrapLines(input.dek, DEK.perLine, title.size < 40 ? 3 : DEK.lines) : [];

  // the bottom row: chips left, pills right, 24 px apart at least. It is the designer's 580 px when
  // that fits, wider (up to the content area) when it doesn't; then the times go, then the sub-topic.
  const rowMax = area - 80;
  const pills = (compact: boolean) => input.formats.reduce((w, f) => w + pillWidth(f, compact), 0) + Math.max(0, input.formats.length - 1) * 12;
  let compact = false;
  let topic = clip(input.topic, 28);
  let subtopic = clip(input.subtopic, 28);
  const need = () => (topic ? chipWidth(topic) : 0) + (subtopic ? 9 + chipWidth(subtopic) : 0) + 24 + pills(compact);
  if (need() > rowMax) compact = true;
  if (need() > rowMax) subtopic = '';
  if (need() > rowMax) topic = clip(topic, 14);
  const row = Math.min(rowMax, Math.max(COLUMN, need()));

  return png(
    <Ground
      glows={
        <Glows
          at={[
            { x: 240, y: 33, r: 636 },
            { x: 1088, y: 533, r: 636 },
          ]}
          alpha={0.28}
        />
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: area, height: '100%', paddingTop: 76 }}>
        <Brand wordmark={input.wordmark} mark={mark} size={image ? 54 : 62} />
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexGrow: 1, width: '100%', padding: '66px 40px 0' }}>
          <div
            style={{
              display: 'flex',
              maxWidth: area - (image ? 100 : 320),
              textAlign: 'center',
              justifyContent: 'center',
              fontSize: title.size,
              fontWeight: 500,
              lineHeight: 1.18,
              letterSpacing: -title.size * 0.01,
            }}
          >
            {title.text}
          </div>
          {input.byline ? (
            <div style={{ display: 'flex', marginTop: 12, fontSize: 14, fontWeight: 700, color: C.muted }}>{clip(input.byline, 60)}</div>
          ) : null}
          {dekLines.length ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: 20, fontFamily: 'JetBrains Mono', fontSize: DEK.size, color: C.muted }}>
              {dekLines.map((l, i) => (
                <div key={i} style={{ display: 'flex', height: DEK.lineHeight, alignItems: 'center' }}>
                  {l}
                </div>
              ))}
            </div>
          ) : null}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: topic ? 'space-between' : 'center', width: row, marginBottom: 138 }}>
          {topic ? (
            <div style={{ display: 'flex', gap: 9 }}>
              <Chip text={topic} filled />
              {subtopic ? <Chip text={subtopic} filled={false} /> : null}
            </div>
          ) : null}
          <div style={{ display: 'flex', gap: 12 }}>
            {input.formats.map((f) => (
              <Pill key={f.mode} f={f} on={f.label === input.highlight} compact={compact} />
            ))}
          </div>
        </div>
      </div>
      {image ? (
        <div style={{ display: 'flex', width: IMAGE_PANEL, height: '100%' }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- drawn by Satori, not a page */}
          <img src={image.dataUrl} width={IMAGE_PANEL} height={CARD_SIZE.height} style={{ objectFit: 'cover' }} alt="" />
        </div>
      ) : null}
    </Ground>,
  );
}
