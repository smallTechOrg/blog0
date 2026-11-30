import type { HtmlResponse } from '@/lib/api/dto';
import { actorOf, idParam } from '@/server/articles/http';
import { getHtmlState, HTML_LIMITS, removeHtml, uploadHtml } from '@/server/b0html/service';
import { withApi } from '@/server/http/api';
import { formFile } from '@/server/media/ingest';

// SMA-91 HTML mode (spec/capabilities/html-mode.md → API).
// GET    /api/admin/articles/:id/html — HtmlStateDto (status missing|ready|text_changed, draft, published, kit).
// POST   /api/admin/articles/:id/html — multipart `file`: one blog0 HTML v1 file (≤ 5 MB). 200 with the
//        state (warnings shown, never blocking); 422 B0_INVALID { errors, warnings } and nothing stored;
//        413 over the limit. Validation is code (spec/b0html/format-v1.md §12) — this never calls the AI.
// DELETE /api/admin/articles/:id/html — clears the draft (published HTML untouched). Idempotent.

export const dynamic = 'force-dynamic';

function summarizeHtml(d: unknown): Record<string, unknown> {
  const h = (d as HtmlResponse | null)?.html;
  return h ? { status: h.status, elements: h.draft?.stats.elements ?? null, warnings: h.draft?.warnings.length ?? null } : {};
}

export const GET = withApi({ auth: 'admin', summarizeOutput: summarizeHtml }, async ({ auth, params }): Promise<HtmlResponse> => ({
  html: await getHtmlState(auth.user.siteId, idParam(params)),
}));

export const POST = withApi(
  {
    auth: 'admin',
    body: 'multipart',
    maxBytes: HTML_LIMITS.maxBytes,
    summarizeInput: (form) => {
      const file = form.get('file');
      return file instanceof File ? { file_bytes: file.size, file_type: file.type || null } : { file_bytes: null };
    },
    summarizeOutput: summarizeHtml,
  },
  async ({ auth, params, body, requestId }): Promise<HtmlResponse> => {
    const file = formFile(body, 'Attach the .html file as the multipart field "file".');
    return { html: await uploadHtml(idParam(params), file, actorOf(auth), { requestId }) };
  },
);

export const DELETE = withApi({ auth: 'admin', summarizeOutput: summarizeHtml }, async ({ auth, params, requestId }): Promise<HtmlResponse> => ({
  html: await removeHtml(idParam(params), actorOf(auth), { requestId }),
}));
