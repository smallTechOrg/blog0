// Transactional mail templates (spec/architecture.md §13.2) — pure, no I/O. HTML is built with the
// tiny `esc()` helper, never with the Markdown pipeline. SMA-153: drawn in the shared frame
// (./layout.ts) to the designer's "Confirm Subscription" mockup — a button plus the raw link (mail
// clients that strip buttons still get the URL).

import { BODY, baseUrl, esc, footerRows, HEAD, mailFrame, MAIL, postalAddressLines } from './layout';

export { esc, postalAddressLines };

export interface ConfirmationEmailInput {
  brand: string;
  /** Site wordmark (Admin → Site), drawn in the masthead image; defaults to the brand. */
  wordmark?: string;
  /** Site tagline, under the masthead; '' or absent shows none. */
  tagline?: string;
  /** "smallTech" — who sends the articles; defaults to the brand. */
  publisherName?: string;
  confirmUrl: string;
  unsubscribeUrl: string;
  consentText: string;
  expiresHours: number;
  publicBaseUrl: string;
  /** Site setting `newsletterPostalAddress`; printed in the footer only when non-blank (fix pass). */
  postalAddress: string;
  /** The © year; defaults to the current year. */
  year?: number;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export const IGNORE_LINE = 'If you didn’t sign up, you can ignore this email and nothing will happen.';

export function confirmationEmail(input: ConfirmationEmailInput): RenderedEmail {
  const base = baseUrl(input.publicBaseUrl);
  const privacyUrl = `${base}/privacy`;
  const publisher = (input.publisherName ?? '').trim() || input.brand;
  const year = input.year ?? new Date().getFullYear();
  const address = postalAddressLines(input.postalAddress);
  const subject = `Confirm your subscription to ${input.brand}`;
  const lead = `You asked to get ${input.brand} in your inbox. Confirm your email address to start receiving new articles from ${publisher}.`;
  const expiry = `This link works for ${input.expiresHours} hours.`;
  const text = [
    'Confirm your subscription',
    '',
    lead,
    '',
    'Open this link to confirm:',
    input.confirmUrl,
    '',
    expiry,
    IGNORE_LINE,
    '',
    input.consentText,
    '',
    `${input.brand} · ${input.publicBaseUrl}`,
    `Unsubscribe: ${input.unsubscribeUrl}`,
    `Privacy: ${privacyUrl}`,
    ...(address.length > 0 ? ['', ...address] : []),
  ].join('\n');

  const pad = `padding-left:44px;padding-right:44px;`;
  const body = `<tr><td class="b0-pad" style="padding-top:40px;${pad}font-family:${HEAD};font-size:28px;line-height:1.25;font-weight:500;letter-spacing:-.01em;color:${MAIL.ink};">Confirm your subscription</td></tr>
<tr><td class="b0-pad" style="padding-top:14px;${pad}font-family:${BODY};font-size:16px;line-height:1.75;color:${MAIL.ink};">${esc(lead)}</td></tr>
<tr><td class="b0-pad" style="padding-top:20px;${pad}">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:${MAIL.accent};border-radius:4px;">
<a href="${esc(input.confirmUrl)}" style="display:inline-block;padding:13px 20px;font-family:${HEAD};font-size:16px;font-weight:500;line-height:1.2;color:${MAIL.onAccent};text-decoration:none;border-radius:4px;">Confirm subscription</a>
</td></tr></table>
</td></tr>
<tr><td class="b0-pad" style="padding-top:18px;${pad}font-family:${BODY};font-size:12px;line-height:1.6;color:${MAIL.muted};">${esc(IGNORE_LINE)} ${esc(expiry)}</td></tr>
<tr><td class="b0-pad" style="padding-top:10px;padding-bottom:44px;${pad}font-family:${BODY};font-size:12px;line-height:1.6;color:${MAIL.faint};word-break:break-all;">Button not working? Paste this link into your browser:<br><a href="${esc(input.confirmUrl)}" style="color:${MAIL.accentInk};">${esc(input.confirmUrl)}</a></td></tr>`;

  const html = mailFrame({
    title: subject,
    label: 'Subscription confirmation',
    brand: input.brand,
    wordmark: (input.wordmark ?? '').trim() || input.brand,
    tagline: input.tagline ?? '',
    publicBaseUrl: input.publicBaseUrl,
    body,
    footer: footerRows({
      brand: input.brand,
      publisherName: publisher === input.brand ? '' : publisher,
      year,
      unsubscribeHref: esc(input.unsubscribeUrl),
      privacyUrl,
      consentHtml: esc(input.consentText),
      postalAddress: input.postalAddress,
    }),
  });
  return { subject, html, text };
}
