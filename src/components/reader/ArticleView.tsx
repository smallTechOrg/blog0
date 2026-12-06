'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

import { buildDeckSlides } from '@/lib/deck/timing';
import { articleSubject } from '@/lib/share-links';
import type { ArticleViewModel } from '@/lib/view-models';
import { cameFromSite } from '@/components/site/nav-origin';

import { ArticleBody } from './ArticleBody';
import { useArticleLayer } from './ArticleLayer';
import { articleAddress } from './article-address';
import { ArticleFoot } from './ArticleFoot';
import { HtmlView } from './HtmlView';
import { ListenView } from './ListenView';
import { ModeBar } from './ModeBar';
import { ModeCapsule, type ReaderMode } from './ModeCapsule';
import { ParagraphShare } from './ParagraphShare';
import { ReadHead } from './ReadHead';
import { FALLBACK_BRAND, placeAgainst, useShare } from './ShareMenu';
import { TldrDeck } from './TldrDeck';

/* Article template — one component, every article (design ArticlePage):
   modebar strip, readhead, readbody, artfoot, and the capsule docked at the
   base of the viewport. TLDR opens the deck over the article; the tab
   underneath stays on Read, so closing the deck puts the reader back
   exactly where they were. Listen replaces the Read column with the player
   and the synced text; both are part of the address (/tldr, /listen). */
export type ArticleInitialMode = 'read' | 'tldr' | 'listen' | 'html';

export interface ArticleViewProps {
  article: ArticleViewModel;
  /** `'tldr'` at /p/<slug>/tldr (ignored without a published deck); `'listen'` at /p/<slug>/listen
      (ignored without a published Listen). */
  initialMode?: ArticleInitialMode;
  /** The site record's wordmark — the brand in every outgoing share text (spec/capabilities/paragraph-share.md). */
  brand?: string;
  /** SMA-51: the desk editor for this article; set only for a signed-in author/admin. */
  editHref?: string;
}

export function ArticleView({ article: a, initialMode = 'read', brand = FALLBACK_BRAND, editHref }: ArticleViewProps) {
  const router = useRouter();
  /* the deck's eyebrow: topic · sub-topic */
  const tagLine = [a.topic, a.subtopic].filter(Boolean).join(' · ');
  /* SMA-91: an article can be HTML only (no Read body): it opens in HTML and has no Read tab */
  const htmlOnly = a.blocks.length === 0 && a.html != null;
  /* SMA-95: the mode switcher appears only when there is a choice — one usable mode, no switcher */
  const hasChoice = [!htmlOnly, a.deck != null, a.listen != null, a.html != null].filter(Boolean).length >= 2;
  const [mode, setMode] = useState<'read' | 'listen' | 'html'>(
    htmlOnly ? 'html' : initialMode === 'listen' && a.listen != null ? 'listen' : initialMode === 'html' && a.html != null ? 'html' : 'read',
  );
  /* the deck is part of the address: /p/<slug>/tldr opens it, closing returns to /p/<slug> */
  const [deck, setDeck] = useState((initialMode === 'tldr' || a.mediaOnly) && a.deck != null);
  /* the deck the page opened on doesn't fade in over the article; one opened later does */
  const [arrived, setArrived] = useState(deck);
  /* SMA-95: the view the reader arrived in. When they came from another page of the site, its X
     takes them back there (the archive, a topic, the home page); a view they switched to closes back
     to Read. Without an in-site origin (a shared link, a reload) closing keeps SMA-65's rules: the
     deck, Listen and HTML close to Read, Read closes to the home page. */
  const [entryView] = useState<'deck' | 'read' | 'listen' | 'html'>(deck ? 'deck' : mode);
  const [fromSiteNav, setFromSite] = useState(false);
  /* SMA-147: opened as a layer over another page of the site — the X and the entry view's close go
     back to that page (closing the layer), never to the home page */
  const layer = useArticleLayer();
  const fromSite = fromSiteNav || layer !== null;
  useEffect(() => {
    // the tracker records this page in its own effect; read the origin once it has
    const t = setTimeout(() => setFromSite(cameFromSite(window.location.pathname)), 0);
    return () => clearTimeout(t);
  }, []);
  const backOnClose = (view: 'deck' | 'read' | 'listen' | 'html') => fromSite && entryView === view;
  /** Back to where the reader came from: closes the layer, or one step back in the site. */
  function goBack() {
    if (layer) layer.close();
    else router.back();
  }
  function leave() {
    if (layer || cameFromSite(window.location.pathname)) goBack();
    else router.push('/');
  }

  /* the article's default mode leads the mode switcher */
  const firstMode: ReaderMode = a.plainMode === 'deck' ? 'tldr' : a.plainMode;
  const listening = mode === 'listen';
  /* SMA-91: the interactive explainer replaces the Read column, like Listen */
  const exploring = mode === 'html' && a.html != null;
  const reading = !listening && !exploring;
  const base = '/p/' + a.slug;
  useEffect(() => {
    if (a.mediaOnly) return; // a slideshow post keeps its one address, /p/<slug>
    if (htmlOnly) {
      // an HTML-only post: /p/<slug>/tldr while its deck is open, else the address it was opened at
      // (/p/<slug> or /p/<slug>/html) — never a stale /tldr after the deck closed
      try {
        const path = window.location.pathname;
        const target = deck ? base + '/tldr' : /\/(tldr|read)\/?$/.test(path) ? base : null;
        if (target && target !== path) window.history.replaceState(window.history.state, '', target + window.location.hash);
      } catch {
        /* history unavailable (sandboxed frames) */
      }
      return;
    }
    try {
      const target = articleAddress({
        base,
        mode: deck ? 'deck' : listening ? 'listen' : exploring ? 'html' : 'read',
        plain: a.plainMode,
        pathname: window.location.pathname,
        search: window.location.search,
      });
      if (target) window.history.replaceState(window.history.state, '', target + window.location.hash);
    } catch {
      /* history unavailable (sandboxed frames) — the deck and the player still work */
    }
  }, [deck, listening, exploring, base, a.mediaOnly, a.plainMode, htmlOnly]);

  /* A shared paragraph link (…/p/<slug>#p-…) is for the paragraph: it opens Read, not the default
     deck or HTML (an HTML paragraph link is …/p/<slug>/html#p-…; an HTML-only article stays in HTML). */
  useEffect(() => {
    // The fragment is invisible to the server, so this can only be decided after hydration (once).
    if (!/^#p-/.test(window.location.hash) || window.location.pathname.replace(/\/+$/, '') !== base) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (initialMode === 'tldr') setDeck(false);
    else if (initialMode === 'html' && !htmlOnly) setMode('read');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* one share surface for the page: paragraphs, selections and Share article */
  const sharing = useShare(brand);
  const readRef = useRef<HTMLDivElement>(null);
  /* SMA-91: HTML mode shares paragraphs like Read (links open HTML at the paragraph) */
  const htmlRef = useRef<HTMLDivElement>(null);

  const slides = useMemo(
    () => (a.deck ? buildDeckSlides(a.title, a.dek, a.deck.slides) : []),
    [a.deck, a.title, a.dek],
  );

  function pickMode(k: ReaderMode) {
    if (k === 'tldr') {
      if (a.deck) {
        setArrived(false); // opened by the reader: it slides in over the article
        setDeck(true);
      }
      return;
    }
    if (k === 'listen' && !a.listen) return;
    if (k === 'html' && !a.html) return;
    if (k === 'read' && htmlOnly) return;
    setMode(k);
  }

  /* A slideshow-only post is its deck: no Read column, no Listen, no capsule. Closing the deck
     returns to the home page. */
  if (a.mediaOnly && a.deck) {
    return (
      <main className="modeframe">
        <TldrDeck
          key={a.slug + '-deck'}
          arrived={arrived}
          slides={slides}
          title={a.title}
          tag={tagLine}
          meta={a.publishedLabel}
          shareLink={a.articleUrl}
          brand={brand}
          times={{ read: 0, tldr: a.times.tldr ?? 1, listen: null }}
          slideshow
          editHref={editHref}
          onClose={leave}
        />
      </main>
    );
  }

  return (
    <main className="modeframe">
      <div className="artwrap">
        {/* TL;DR is not an in-page section — it takes over the viewport. First in the markup, so when the
            page opens on it (the default) nothing of the article can paint before it (SMA-49). */}
        {deck && a.deck && a.times.tldr != null ? (
          <TldrDeck
            key={a.slug + '-deck'}
            arrived={arrived}
            slides={slides}
            title={a.title}
            tag={tagLine}
            meta={a.publishedLabel + ' · ' + (htmlOnly ? 'interactive' : a.times.read + ' min read')}
            shareLink={a.deck.shareUrl}
            brand={brand}
            editHref={editHref}
            times={{ read: a.times.read, tldr: a.times.tldr, listen: a.times.listen }}
            onClose={() => {
              if (backOnClose('deck')) return goBack();
              setArrived(false);
              setDeck(false);
            }}
            onRead={
              htmlOnly
                ? undefined
                : () => {
                    setDeck(false);
                    setMode('read');
                  }
            }
            htmlOnly={htmlOnly}
            firstMode={firstMode}
            onHtml={
              a.html
                ? (hash?: string) => {
                    setDeck(false);
                    setMode('html');
                    // once HTML mode is on screen, go to the part the link named (it opens tabs/steps)
                    if (hash) window.setTimeout(() => (window.location.hash = hash), 80);
                  }
                : undefined
            }
            onListen={
              a.listen
                ? () => {
                    setDeck(false);
                    setMode('listen');
                  }
                : undefined
            }
          />
        ) : null}

        <ModeBar
          mode={listening ? 'listen' : exploring ? 'html' : 'read'}
          title={a.title}
          editHref={editHref}
          closeLabel={reading || htmlOnly ? (fromSite ? 'Back' : 'Back to all articles') : backOnClose(mode) ? 'Back' : undefined}
          onClose={() => {
            if (reading || htmlOnly) leave();
            else if (backOnClose(mode)) goBack();
            else setMode('read');
          }}
        />

        {/* HTML mode keeps the article's own head (title, dek, byline, date, authorship label) above the explainer:
            blog0 owns it, the HTML starts below it. */}
        {exploring ? (
          <ReadHead
            key={a.slug + '-head'}
            title={a.title}
            dek={a.dek}
            topic={a.topic}
            subtopic={a.subtopic}
            aiGenerated={a.aiGenerated}
            bylineName={a.bylineName}
            dateLabel={a.publishedLabel}
            inProgress={a.inProgress}
          />
        ) : null}

        {/* HTML: the interactive explainer in the reading column (SMA-91). Read comes back with the capsule or the X. */}
        {exploring && a.html ? (
          <div className="readbody htmlbody" ref={htmlRef} data-type-skip="">
            <HtmlView key={a.slug + '-html'} content={a.html.content} />
          </div>
        ) : null}

        {/* Listen: the title and the player beside the text, the paragraph being read lit.
            Read comes back with the capsule, Escape or the X. */}
        {listening && a.listen ? (
          <ListenView
            key={a.slug + '-listen'}
            topic={a.topic}
            title={a.title}
            bylineName={a.bylineName}
            blocks={a.blocks}
            listen={a.listen}
            onClose={() => (backOnClose('listen') ? goBack() : setMode('read'))}
          />
        ) : null}

        {/* Read: tag and author/date across the top, then title, dek, body */}
        {reading ? (
          <ReadHead
            key={a.slug}
            title={a.title}
            dek={a.dek}
            topic={a.topic}
            subtopic={a.subtopic}
            aiGenerated={a.aiGenerated}
            bylineName={a.bylineName}
            dateLabel={a.publishedLabel}
            inProgress={a.inProgress}
          />
        ) : null}

        {reading ? (
          <div className="readbody" ref={readRef}>
            <ArticleBody blocks={a.blocks} />
            <ArticleFoot
              inProgress={a.inProgress}
              next={a.next}
              shareOpen={sharing.openKind === 'article'}
              onShare={(button, keyboard) =>
                sharing.share(articleSubject(a.title, a.articleUrl, brand), {
                  place: () => placeAgainst(button),
                  returnFocus: keyboard ? button : null,
                })
              }
            />
          </div>
        ) : null}
        {/* Read view only: tap/click/select a paragraph to share it; #p-… deep links */}
        {reading ? (
          <ParagraphShare
            key={a.slug + '-share'}
            scopeRef={readRef}
            articleUrl={a.articleUrl}
            brand={brand}
            controller={sharing}
          />
        ) : null}
        {exploring && a.html ? (
          <ParagraphShare key={a.slug + '-html-share'} scopeRef={htmlRef} articleUrl={a.html.shareUrl} brand={brand} controller={sharing} />
        ) : null}
        {sharing.menu}
      </div>
      {/* The capsule floats at the base of the viewport in every mode. The deck
          carries its own copy, so this one steps aside while the deck is open. */}
      {deck || !hasChoice ? null : (
        // types with the page head (data-type-early), not after the whole article
        <div className="modedock" data-type-early="">
          <ModeCapsule active={listening ? 'listen' : exploring ? 'html' : 'read'} times={a.times} onPick={pickMode} hasHtml={a.html != null} hasRead={!htmlOnly} first={firstMode} />
        </div>
      )}
    </main>
  );
}
