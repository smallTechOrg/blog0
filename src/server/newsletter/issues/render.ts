// Issue rendering (spec/architecture.md §13.4) — pure, no I/O. One model (`IssueRenderInput`) →
// a single-column, inline-styled HTML email and a plain-text alternative built from the same
// model (never from the HTML). Both bodies carry the two provider placeholders of
// `sender/types.ts` exactly once each; the stub sender, the test message and the preview fill them
// (`fillPlaceholders`), the Listmonk adapter rewrites them to template expressions.

import type { IssuePost, IssuePostFormat } from '@/lib/api/dto';

import { BODY, esc, footerRows, HEAD, mailFrame, MAIL, MONO, postalAddressLines } from '../mail/layout';
import { CONSENT_PLACEHOLDER, UNSUBSCRIBE_PLACEHOLDER } from '../sender/types';

export { CONSENT_PLACEHOLDER, UNSUBSCRIBE_PLACEHOLDER };

export interface IssueRenderInput {
  brand: string;
  publisherName: string;
  publicBaseUrl: string;
  /** SMA-153: the site wordmark (masthead image) and tagline; default to the brand / none. */
  wordmark?: string;
  tagline?: string;
  /** SMA-153: the send date ("9 Dec 2026"), beside the issue number in the top strip; '' shows none. */
  dateLabel?: string;
  title: string;
  /** The intro Markdown rendered to the email-safe inline subset (paragraphs, emphasis, links). */
  introHtml: string;
  /** The same intro as plain text. */
  introText: string;
  posts: IssuePost[];
  number: number;
  year: number;
  /** Site setting `newsletterPostalAddress` (fix pass): printed in the footer only when non-blank. */
  postalAddress: string;
  /** Absolute `<publicBaseUrl>/privacy`, linked in the footer (fix pass). */
  privacyUrl: string;
}

/** The post's formats: the SMA-153 snapshot's list, else (older snapshots) Read / TLDR / Listen from the URLs. */
export function postFormats(post: IssuePost): IssuePostFormat[] {
  if (post.formats && post.formats.length > 0) return post.formats.filter((f) => f.url);
  const links: IssuePostFormat[] = [{ label: 'Read', url: post.readUrl, detail: '' }];
  if (post.tldrUrl) links.push({ label: 'TLDR', url: post.tldrUrl, detail: '' });
  if (post.listenUrl) links.push({ label: 'Listen', url: post.listenUrl, detail: '' });
  return links;
}

function eyebrow(post: IssuePost): string {
  return [post.topic, post.authorship ?? '', post.publishedLabel].filter((s) => s.trim() !== '').join(' · ');
}

const PAD = 'padding-left:44px;padding-right:44px;';

function chips(post: IssuePost): string {
  const cells: string[] = [];
  if (post.topic.trim()) {
    cells.push(
      `<td style="padding:0 10px 0 0;"><span style="display:inline-block;padding:3px 8px;background:${MAIL.accentSoft};font-family:${HEAD};font-size:13px;font-weight:500;line-height:1.4;color:${MAIL.accentInk};">${esc(post.topic.trim())}</span></td>`,
    );
  }
  if (post.authorship?.trim()) {
    cells.push(
      `<td style="padding:0;"><span style="display:inline-block;padding:2px 7px;border:1px solid ${MAIL.faint};font-family:${HEAD};font-size:13px;font-weight:500;line-height:1.4;color:${MAIL.faint};">${esc(post.authorship.trim())}</span></td>`,
    );
  }
  const date = post.publishedLabel.trim()
    ? `<td align="right" style="padding:0;font-family:${HEAD};font-size:12px;line-height:1.4;color:${MAIL.muted};white-space:nowrap;">${esc(post.publishedLabel.trim())}</td>`
    : '';
  if (cells.length === 0 && !date) return '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;"><tr><td style="padding:0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${cells.join('')}</tr></table></td>${date}</tr></table>`;
}

function pills(post: IssuePost): string {
  const cells = postFormats(post).map((f) => {
    const detail = f.detail ? `&nbsp;&nbsp;<span style="font-family:${MONO};font-size:10px;font-weight:400;color:${MAIL.muted};">${esc(f.detail)}</span>` : '';
    return `<td style="padding:0 8px 8px 0;"><a href="${esc(f.url)}" style="display:inline-block;padding:5px 12px;border:1px solid ${MAIL.rule};border-radius:999px;background:#fbfaf7;font-family:${HEAD};font-size:11px;font-weight:700;line-height:1.4;color:${MAIL.ink};text-decoration:none;white-space:nowrap;">${f.label}${detail}</a></td>`;
  });
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${cells.join('')}</tr></table>`;
}

function postHtml(post: IssuePost, brand: string, first: boolean): string {
  const rows = [
    chips(post),
    `<h2 style="margin:0 0 10px;font-family:${HEAD};font-size:26px;line-height:1.2;font-weight:500;letter-spacing:-.01em;"><a href="${esc(post.readUrl)}" style="color:${MAIL.ink};text-decoration:none;">${esc(post.title)}</a></h2>`,
    post.dek ? `<p style="margin:0 0 8px;font-family:${BODY};font-size:16px;line-height:1.5;font-style:italic;color:${MAIL.muted};">${esc(post.dek)}</p>` : '',
    post.byline?.trim() ? `<p style="margin:0 0 14px;font-family:${HEAD};font-size:11px;line-height:1.4;color:${MAIL.muted};">By ${esc(post.byline.trim())}</p>` : '',
    post.excerpt ? `<p style="margin:0 0 16px;font-family:${BODY};font-size:16px;line-height:1.65;color:${MAIL.ink};">${esc(post.excerpt)}</p>` : '',
    `<p style="margin:0 0 16px;font-family:${HEAD};font-size:14px;line-height:1.4;font-weight:500;"><a href="${esc(post.readUrl)}" style="color:${MAIL.accentInk};text-decoration:underline;">Continue reading on ${esc(brand)} &rarr;</a></p>`,
    pills(post),
  ].filter(Boolean);
  return `<tr><td style="padding:${first ? 24 : 8}px 24px 0;"><div style="height:1px;line-height:1px;font-size:0;background:${MAIL.rule};">&nbsp;</div></td></tr>
<tr><td class="b0-pad" style="padding-top:22px;padding-bottom:22px;${PAD}">
${rows.join('\n')}
</td></tr>`;
}

/** The email HTML: contains UNSUBSCRIBE_PLACEHOLDER and CONSENT_PLACEHOLDER exactly once each. */
export function renderIssueHtml(input: IssueRenderInput): string {
  const intro = input.introHtml.trim()
    ? `<tr><td class="b0-pad" style="padding:14px 24px 0;font-family:${BODY};font-size:16px;line-height:1.65;color:${MAIL.ink};">${input.introHtml}</td></tr>\n`
    : '';
  const label = [`Issue #${input.number}`, input.dateLabel?.trim() ?? ''].filter(Boolean).join(' • ');
  const body = `<tr><td class="b0-pad" style="padding:36px 24px 0;font-family:${HEAD};font-size:34px;line-height:1.2;font-weight:500;letter-spacing:-.015em;color:${MAIL.ink};">${esc(input.title)}</td></tr>
${intro}${input.posts.map((p, i) => postHtml(p, input.brand, i === 0)).join('\n')}
<tr><td style="padding:0 0 24px;font-size:0;line-height:0;">&nbsp;</td></tr>`;
  return mailFrame({
    title: input.title,
    label,
    brand: input.brand,
    wordmark: input.wordmark?.trim() || input.brand,
    tagline: input.tagline ?? '',
    publicBaseUrl: input.publicBaseUrl,
    body,
    footer: footerRows({
      brand: input.brand,
      publisherName: input.publisherName,
      year: input.year,
      unsubscribeHref: UNSUBSCRIBE_PLACEHOLDER,
      privacyUrl: input.privacyUrl,
      consentHtml: CONSENT_PLACEHOLDER,
      postalAddress: input.postalAddress,
    }),
  });
}

/** The plain-text alternative, from the model (not from the HTML). Same placeholders, once each. */
export function renderIssueText(input: IssueRenderInput): string {
  const lines: string[] = [[`${input.brand} — Issue #${input.number}`, input.dateLabel?.trim() ?? ''].filter(Boolean).join(' · '), '', input.title];
  if (input.introText.trim()) lines.push('', input.introText.trim());
  for (const post of input.posts) {
    lines.push('', '———', '');
    if (eyebrow(post)) lines.push(eyebrow(post));
    lines.push(post.title);
    if (post.dek) lines.push(post.dek);
    if (post.byline?.trim()) lines.push(`By ${post.byline.trim()}`);
    if (post.excerpt) lines.push('', post.excerpt);
    lines.push('');
    for (const f of postFormats(post)) lines.push(`${f.label}${f.detail ? ` (${f.detail})` : ''}: ${f.url}`);
  }
  lines.push('', '———', '', `Unsubscribe: ${UNSUBSCRIBE_PLACEHOLDER}`, `Privacy: ${input.privacyUrl}`, CONSENT_PLACEHOLDER);
  lines.push(...postalAddressLines(input.postalAddress), `© ${input.year} ${input.brand} | ${input.publisherName}`, '');
  return lines.join('\n');
}

/** Per-recipient values for the two placeholders; HTML bodies get them escaped. */
export function fillPlaceholders(body: string, values: { unsubscribeUrl: string; consentLine: string }, format: 'html' | 'text' = 'html'): string {
  const enc = format === 'html' ? esc : (s: string) => s;
  return body.split(UNSUBSCRIBE_PLACEHOLDER).join(enc(values.unsubscribeUrl)).split(CONSENT_PLACEHOLDER).join(enc(values.consentLine));
}
