import { kitStarter } from '@/server/b0html/kit';

// /b0/v1/starter.html (spec/capabilities/html-mode.md → "Author kit"): a minimal valid blog0 HTML v1
// file with this site's runtime URL, for authors to open and edit on their own machine. Always a
// download — it is meant to run from the author's disk, not on this origin.

export const dynamic = 'force-dynamic';

export function GET(): Response {
  return new Response(kitStarter(), {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Disposition': 'attachment; filename="starter.html"', 'X-Content-Type-Options': 'nosniff' },
  });
}
