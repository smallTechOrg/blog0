import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';

import { plainOpens } from '@/components/reader/article-address';
import { ArticleView, type ArticleInitialMode } from '@/components/reader/ArticleView';
import { JsonLd } from '@/components/site/JsonLd';
import { viewerIsSignedIn } from '@/server/auth/viewer';
import { articleRouteMetadata, articleStructuredData } from '@/server/public/metadata';
import { loadArticlePage } from '@/server/public/page-data';

// The three addresses of one article — /p/<slug> (Read), /p/<slug>/tldr (deck open on load) and
// /p/<slug>/listen (Listen open on load) — are the same server-rendered page with a different
// initial mode, so a reload keeps the mode open. Closing a mode returns the address to /p/<slug>
// via history.replaceState (ArticleView); without the published format the page falls back to Read.
// Unknown, malformed and unpublished slugs are rewritten by src/proxy.ts to the root not-found
// (404 with the site chrome); the notFound() below is the fallback for a race.

/** Lifts the page typewriter's pre-paint hide: the deck is the first thing the reader sees. */
const DECK_FIRST_SCRIPT = "try{document.documentElement.removeAttribute('data-typing')}catch(e){}";

interface Props {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export function articleRoute(initialMode: ArticleInitialMode) {
  return {
    /** "<Title> — <wordmark>", description = dek, OG article tags; canonical = the Read address
     *  (only /tldr's og:url is the deck link). */
    async generateMetadata({ params }: Props): Promise<Metadata> {
      const { slug } = await params;
      return articleRouteMetadata(await loadArticlePage(slug), initialMode === 'tldr' ? 'tldr' : 'read');
    },
    async Page({ params, searchParams }: Props) {
      const { slug } = await params;
      const page = await loadArticlePage(slug);
      if (!page) notFound();
      // The plain address opens the article's default mode (src/lib/opens-in.ts: HTML when there is
      // one, else the TLDR deck, else Read — or the writer's pick); ?read asks for Read.
      let mode: ArticleInitialMode = initialMode;
      if (initialMode === 'read') {
        const plain = plainOpens(page.article.plainMode, (await searchParams) ?? {});
        mode = plain === 'deck' ? 'tldr' : plain;
      }
      const nonce = (await headers()).get('x-nonce') ?? undefined;
      // SMA-51: a signed-in author/admin gets an Edit button; nobody else ever sees the article id.
      const editHref = (await viewerIsSignedIn()) ? `/admin/articles/${page.articleId}` : undefined;
      // Stage A: one Article JSON-LD block with the request's CSP nonce (spec/ui.md §3).
      // SMA-49: a page that opens on its deck shows the deck at once — no page typewriter, no Read
      // first. This runs while the HTML is parsed, before the article paints (the pre-paint hide is on).
      const opensOnDeck = page.article.deck != null && (mode === 'tldr' || page.article.mediaOnly);
      return (
        <>
          {opensOnDeck ? <script nonce={nonce} dangerouslySetInnerHTML={{ __html: DECK_FIRST_SCRIPT }} /> : null}
          <JsonLd data={articleStructuredData(page)} nonce={nonce} />
          <ArticleView article={page.article} initialMode={mode} brand={page.site.wordmark} editHref={editHref} />
        </>
      );
    },
  };
}
