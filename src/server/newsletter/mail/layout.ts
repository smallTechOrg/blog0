// SMA-153: the frame every blog0 email shares, to the designer's mockups — pure, no I/O.
//
//   SUBSCRIPTION CONFIRMATION                     BLOG0.SMALLTECH.IN   ← mono strip, hairline under it
//                      [mark] blog0                                     ← /og/email PNG (mail clients
//                     AI for Everyone                                     can't load the site's SVG/fonts)
//   ─────────────────────────────────────────────────────────────────   ← amber rule
//   … the message …
//   ███ dark footer band: Unsubscribe · Privacy, consent line, © line ███
//
// Single column, tables + inline styles, light only (`color-scheme: light`, so clients that honour it
// don't invert the amber). Space Grotesk / Source Serif 4 / JetBrains Mono load from Google Fonts
// where the client allows it (Apple Mail, iOS); elsewhere the fallbacks below take over.

import { emailMastheadPath } from '@/lib/og/card';

export function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** The postal address as trimmed lines, or [] when the setting is blank. */
export function postalAddressLines(address: string): string[] {
  return address
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

export const MAIL = {
  page: '#f6f4f0',
  ink: '#22252b',
  muted: '#62666d',
  faint: '#8c8f95',
  rule: '#d9d5cb',
  accent: '#d68a2e',
  accentInk: '#9a6216',
  accentSoft: '#f3dcb9',
  onAccent: '#1f1606',
  band: '#1f1e1b',
  bandText: '#a3a29b',
  bandLink: '#edeae2',
} as const;

export const HEAD = "'Space Grotesk', 'Helvetica Neue', Helvetica, Arial, sans-serif";
export const BODY = "'Source Serif 4', Georgia, 'Times New Roman', serif";
export const MONO = "'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace";

const FONTS_CSS =
  'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400&family=Source+Serif+4:ital,wght@0,400;1,400&family=Space+Grotesk:wght@500;700&display=swap';

/** Horizontal padding of the frame (the strip, masthead and footer). */
export const GUTTER = 24;

export interface MailFrameInput {
  /** The message's <title>. */
  title: string;
  /** Left of the top strip, e.g. "Subscription confirmation", "Issue #7 · 9 Dec 2026". */
  label: string;
  brand: string;
  wordmark: string;
  tagline: string;
  publicBaseUrl: string;
  /** The message's own rows (`<tr>…</tr>`), between the amber rule and the footer band. */
  body: string;
  /** The footer band's rows (`<tr>…</tr>`). */
  footer: string;
}

/** "blog0.smalltech.in" — the public host, shown in the top strip. */
export function hostOf(publicBaseUrl: string): string {
  try {
    return new URL(publicBaseUrl).host;
  } catch {
    return publicBaseUrl.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  }
}

export function baseUrl(publicBaseUrl: string): string {
  return publicBaseUrl.replace(/\/+$/, '');
}

export function mailFrame(input: MailFrameInput): string {
  const base = baseUrl(input.publicBaseUrl);
  const masthead = `${base}${emailMastheadPath({ wordmark: input.wordmark })}`;
  const tagline = input.tagline.trim()
    ? `<tr><td align="center" style="padding:6px ${GUTTER}px 0;font-family:${BODY};font-style:italic;font-size:17px;line-height:1.4;color:${MAIL.accentInk};">${esc(input.tagline.trim())}</td></tr>\n`
    : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(input.title)}</title>
<link href="${FONTS_CSS}" rel="stylesheet">
<style>
:root { color-scheme: light; supported-color-schemes: light; }
a { color: inherit; }
@media (max-width: 480px) { .b0-pad { padding-left: 20px !important; padding-right: 20px !important; } }
</style>
</head>
<body style="margin:0;padding:0;background:${MAIL.page};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${MAIL.page};">
<tr><td align="center" style="padding:0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:${MAIL.page};">
<tr><td style="padding:28px ${GUTTER}px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-bottom:1px solid ${MAIL.rule};">
<tr>
<td style="padding:0 0 10px;font-family:${MONO};font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:${MAIL.muted};">${esc(input.label)}</td>
<td align="right" style="padding:0 0 10px;font-family:${MONO};font-size:11px;letter-spacing:.1em;text-transform:uppercase;"><a href="${esc(base)}" style="color:${MAIL.muted};text-decoration:none;">${esc(hostOf(base))}</a></td>
</tr>
</table>
</td></tr>
<tr><td align="center" style="padding:26px ${GUTTER}px 0;"><a href="${esc(base)}" style="text-decoration:none;"><img src="${esc(masthead)}" width="270" height="72" alt="${esc(input.wordmark)}" style="display:block;border:0;width:270px;height:72px;font-family:${HEAD};font-size:40px;font-weight:500;color:${MAIL.accent};"></a></td></tr>
${tagline}<tr><td style="padding:22px ${GUTTER}px 0;"><div style="height:2px;line-height:2px;font-size:0;background:${MAIL.accent};">&nbsp;</div></td></tr>
${input.body}
<tr><td style="padding:0;background:${MAIL.band};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${input.footer}
</table>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

export interface FooterInput {
  brand: string;
  publisherName: string;
  year: number;
  /** The unsubscribe href (already escaped, or a provider placeholder). */
  unsubscribeHref: string;
  privacyUrl: string;
  /** The consent line (already escaped, or a provider placeholder). */
  consentHtml: string;
  postalAddress: string;
}

/** The dark band: Unsubscribe · Privacy, the consent line, then "© year brand | publisher | address". */
export function footerRows(input: FooterInput): string {
  const link = `color:${MAIL.bandLink};text-decoration:underline;`;
  const credit = [`© ${input.year} ${esc(input.brand)}`, esc(input.publisherName), ...postalAddressLines(input.postalAddress).map(esc)]
    .filter((s) => s.trim() !== '')
    .join(`<span style="color:#55544f;">&nbsp;&nbsp;|&nbsp;&nbsp;</span>`);
  return `<tr><td align="center" class="b0-pad" style="padding:32px ${GUTTER}px 0;font-family:${BODY};font-size:15px;line-height:1.5;"><a href="${input.unsubscribeHref}" style="${link}">Unsubscribe</a>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<a href="${esc(input.privacyUrl)}" style="${link}">Privacy</a></td></tr>
<tr><td align="center" class="b0-pad" style="padding:14px 40px 0;font-family:${BODY};font-size:14px;line-height:1.6;color:${MAIL.bandText};">${input.consentHtml}</td></tr>
<tr><td align="center" class="b0-pad" style="padding:18px ${GUTTER}px 32px;font-family:${MONO};font-size:12px;line-height:1.6;letter-spacing:.04em;color:${MAIL.bandText};">${credit}</td></tr>`;
}
