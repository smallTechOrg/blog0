import { kitPrompt } from '@/server/b0html/kit';

// /b0/v1/prompt.txt (spec/capabilities/html-mode.md → "Author kit"): the blog0 HTML v1 author
// prompt with this site's runtime URL. Made per request from BLOG0_PUBLIC_BASE_URL (never baked into
// the build). Public, cross-origin and cache headers come from next.config.ts (/b0/:path*).

export const dynamic = 'force-dynamic';

export function GET(): Response {
  return new Response(kitPrompt(), { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
