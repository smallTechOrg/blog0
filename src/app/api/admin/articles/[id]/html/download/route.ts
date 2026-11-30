import { idParam } from '@/server/articles/http';
import { downloadHtml } from '@/server/b0html/service';
import { apiResult, withApi } from '@/server/http/api';
import { asciiFilename } from '@/server/media/range';

// GET /api/admin/articles/:id/html/download — the draft as a complete, valid blog0 HTML v1 file,
// rebuilt from the validated content (never the uploaded bytes). Always an attachment, never
// rendered on this origin: octet-stream + nosniff + a sandbox CSP (spec/capabilities/html-mode.md).

export const dynamic = 'force-dynamic';

export const GET = withApi({ auth: 'admin' }, async ({ auth, params }) => {
  const file = await downloadHtml(auth.user.siteId, idParam(params));
  return apiResult(
    { filename: file.filename, bytes: file.body.length },
    {
      body: file.body,
      headers: [
        ['content-type', 'application/octet-stream'],
        ['content-disposition', `attachment; filename="${asciiFilename(file.filename)}"`],
        ['x-content-type-options', 'nosniff'],
        ['content-security-policy', 'sandbox'],
      ],
    },
  );
});
