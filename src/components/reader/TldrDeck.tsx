'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

import { Icon } from '@/components/design/Icon';
import { cx, useReducedMotion } from '@/components/design/motion';
import { useHeadTop, usePageLock } from '@/components/design/overlay';
import {
  TDECK_LAYOUT,
  TDECK_STEP_MS,
  TDECK_SWIPE,
  TDECK_WHEEL,
  tdeckSlide,
  tldrDwell,
  tldrType,
  type DeckLayout,
  type DeckSlide,
} from '@/lib/deck/timing';
import { deckSubject } from '@/lib/share-links';

import { ModeCapsule, type ReaderMode } from './ModeCapsule';
import { ShareLinkButton } from './ShareLinkButton';
import { FALLBACK_BRAND, placeAgainst, useShare } from './ShareMenu';
import { HtmlView } from './HtmlView';

/* ============================================================
   TL;DR deck — the summary as a full-viewport horizontal story
   ------------------------------------------------------------
   A wheel or trackpad gesture drives horizontal progression: deltas
   accumulate until they clear a threshold, then one eased step fires
   and a short lock keeps a single flick from skipping three slides.
   Touch drags the track directly and snaps on release. Both ends
   rubber-band instead of dead-stopping.
   ============================================================ */


/** In a live slide, what is used rather than swiped (TLDR live slides). */
const LIVE_CONTROLS = '.tdeck__live :is(input, button, select, a, [role="tab"], [role="switch"], svg, .b0-hs__stage)';
export interface TldrDeckProps {
  /** The whole deck, intro title card first — build it with `buildDeckSlides(title, dek, lines)`. */
  slides: DeckSlide[];
  /** Article title (running head + dialog label). */
  title: string;
  /** Eyebrow parts on the intro slide, joined with " · " — the topic … */
  tag?: string;
  /** … and "<date> · N min read". */
  meta?: string;
  /** Absolute deck link the end slide's Share copies (…/p/<slug>/tldr). Defaults to the current URL. */
  shareLink?: string;
  /** The site record's wordmark, carried by the deck's share text (`<title> — TLDR — <brand>`). */
  brand?: string;
  /** Minutes shown in the deck's own capsule; `listen: null` shows "—". */
  times: { read: number; tldr: number; listen: number | null };
  /** X, Escape. */
  onClose: () => void;
  /** "Read the full article" + the capsule's Read; omitted → the end button is hidden and Read disabled. */
  onRead?: () => void;
  /** Capsule Listen; omitted → disabled (without a recording, `times.listen` null, it is hidden). */
  onListen?: () => void;
  /** The article's HTML mode (SMA-91): the capsule's HTML tab, the end button of an HTML-only
   *  article, and in-page links of a live slide whose target is elsewhere (`hash` = '#id'). */
  onHtml?: (hash?: string) => void;
  /** An HTML-only article: no Read to hand over to (the capsule has no Read tab). */
  htmlOnly?: boolean;
  /** The article's default mode: first in the capsule. */
  firstMode?: ReaderMode;
  layout?: DeckLayout;
  /** A slideshow-only post (SMA-49): no Read / Listen to hand over to, so the mode capsule and the
   *  "Read the full article" button are left out. */
  slideshow?: boolean;
  /** SMA-49: the deck is the page's first view (it opened with the page): no fade-in over the article. */
  arrived?: boolean;
  /** SMA-51: the desk editor for this article; set only for a signed-in author/admin. */
  editHref?: string;
}

type TouchState = { x: number; y: number; axis: 'x' | 'y' | null; w: number; last?: number };

export function TldrDeck(props: TldrDeckProps) {
  const { slides, title, times, onClose, onRead, onListen, onHtml, htmlOnly, firstMode } = props;
  const n = slides.length;
  const [idx, setIdx] = useState(0);
  /* auto-advance runs until the reader takes over or the deck ends */
  const [playing, setPlaying] = useState(true);
  const [drag, setDrag] = useState(0); /* live drag, in % of a slide */
  const [animating, setAnimating] = useState(true);

  const idxRef = useRef(0);
  const lockRef = useRef(false);
  const accRef = useRef(0);
  const touchRef = useRef<TouchState | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const slidesRef = useRef(slides);
  const reduce = useReducedMotion();
  const reduceRef = useRef(reduce);

  /* the end slide's Share: copy the deck text + link, then the menu inside the deck (or the
     native sheet on touch/narrow). Escape and outside taps close the menu, never the deck. */
  const sharing = useShare(props.brand || FALLBACK_BRAND);
  const closeShare = sharing.close;
  function shareDeck(button: HTMLButtonElement, keyboard: boolean) {
    const link = props.shareLink || String(window.location.href).split('#')[0];
    sharing.share(deckSubject(title, link, props.brand || FALLBACK_BRAND), {
      place: () => placeAgainst(button),
      returnFocus: keyboard ? button : null,
    });
  }

  useLayoutEffect(() => {
    idxRef.current = idx;
    onCloseRef.current = onClose;
    slidesRef.current = slides;
    reduceRef.current = reduce;
  });

  /* The deck starts where the site header ends, so the header stays in view. */
  const headTop = useHeadTop();
  usePageLock({ overscroll: true, toTop: Boolean(props.arrived) });

  const goTo = useCallback(
    (next: number): boolean => {
      const clamped = Math.max(0, Math.min(n - 1, next));
      if (clamped === idxRef.current) return false;
      idxRef.current = clamped;
      setAnimating(true);
      setIdx(clamped);
      return true;
    },
    [n],
  );

  /* One step per gesture: the lock clears after the transition, so a long
     trackpad flick advances one slide rather than running to the end. */
  const step = useCallback(
    (d: number): boolean => {
      if (lockRef.current) return false;
      const moved = goTo(idxRef.current + d);
      if (moved) {
        lockRef.current = true;
        window.setTimeout(
          () => {
            lockRef.current = false;
          },
          reduceRef.current ? 60 : TDECK_STEP_MS * 0.72,
        );
      }
      return moved;
    },
    [goTo],
  );

  /* a menu belongs to the end slide; moving off it closes the menu */
  useEffect(() => {
    closeShare();
  }, [idx, closeShare]);

  /* --- auto-advance ---------------------------------------------------
     Each slide holds for about as long as it takes to read, and the bar
     across the top fills over the same span. It stops at the last slide
     rather than looping, and any manual move hands control back. */
  useEffect(() => {
    if (!playing || idx >= n - 1) return;
    const t = window.setTimeout(() => {
      lockRef.current = false;
      step(1);
    }, tldrDwell(tdeckSlide(slidesRef.current[idx])));
    return () => window.clearTimeout(t);
    // a parent re-render with a fresh (equal) slides array must not restart the dwell
  }, [idx, playing, n, step]);

  /* --- live slides: a link to a part of the article outside the slide opens HTML mode there --- */
  const onHtmlRef = useRef(onHtml);
  useEffect(() => {
    onHtmlRef.current = onHtml;
  });
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('.tdeck__live a[href^="#"]');
      const open = onHtmlRef.current;
      if (!a || !open) return;
      const id = (a.getAttribute('href') ?? '').slice(1);
      if (!id || a.closest('.tdeck__live')?.querySelector('#' + CSS.escape(id))) return; // inside the piece: the piece handles it
      e.preventDefault();
      e.stopPropagation();
      open('#' + id);
    };
    el.addEventListener('click', onClick, true);
    return () => el.removeEventListener('click', onClick, true);
  }, []);

  /* --- live slides: using one pauses the deck, so it never slides away mid-try --- */
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const pause = (e: Event) => {
      if ((e.target as Element | null)?.closest?.('.tdeck__live')) setPlaying(false);
    };
    el.addEventListener('pointerdown', pause, true);
    el.addEventListener('keydown', pause, true);
    return () => {
      el.removeEventListener('pointerdown', pause, true);
      el.removeEventListener('keydown', pause, true);
    };
  }, []);

  /* --- wheel: vertical scroll drives horizontal progression ----------- */
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let settle: number | undefined;

    function onWheel(e: WheelEvent) {
      /* a live slide taller than the room it has scrolls itself */
      const lv = (e.target as Element | null)?.closest?.('.tdeck__live');
      if (lv && lv.scrollHeight > lv.clientHeight + 2) return;
      e.preventDefault(); /* the page underneath never scrolls */
      if (lockRef.current) return;
      /* trackpads send horizontal deltas too; take whichever is dominant */
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      accRef.current += d;
      if (Math.abs(accRef.current) < TDECK_WHEEL) {
        /* rubber-band at the ends so the gesture still reads as received */
        const at = idxRef.current;
        const over = (at === 0 && accRef.current < 0) || (at === n - 1 && accRef.current > 0);
        if (over && !reduceRef.current) {
          setAnimating(false);
          setDrag(Math.max(-6, Math.min(6, -accRef.current / 26)));
          window.clearTimeout(settle);
          settle = window.setTimeout(() => {
            setAnimating(true);
            setDrag(0);
            accRef.current = 0;
          }, 140);
        }
        return;
      }
      const dir = accRef.current > 0 ? 1 : -1;
      accRef.current = 0;
      setDrag(0);
      step(dir);
    }

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      window.clearTimeout(settle);
    };
  }, [n, step]);

  /* --- touch: drag the track, snap on release ------------------------- */
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    function onStart(e: TouchEvent) {
      if (e.touches.length !== 1) return;
      /* a slider, button, chart or picture in a live slide is used, not swiped */
      if ((e.target as Element | null)?.closest?.(LIVE_CONTROLS)) {
        touchRef.current = null;
        return;
      }
      const t = e.touches[0];
      touchRef.current = { x: t.clientX, y: t.clientY, axis: null, w: el!.offsetWidth || 1 };
    }
    function onMove(e: TouchEvent) {
      const st = touchRef.current;
      if (!st) return;
      const t = e.touches[0];
      const dx = t.clientX - st.x;
      const dy = t.clientY - st.y;
      if (!st.axis) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        /* a horizontal swipe is the natural gesture here; a vertical one
           still works, so the desktop metaphor is not lost on touch */
        st.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      }
      e.preventDefault();
      const raw = st.axis === 'x' ? dx : dy;
      let pct = (raw / st.w) * 100;
      const at = idxRef.current;
      if ((at === 0 && pct > 0) || (at === n - 1 && pct < 0)) pct *= 0.28; /* resist at the ends */
      st.last = raw;
      setAnimating(false);
      setDrag(Math.max(-100, Math.min(100, pct)));
    }
    function onEnd() {
      const st = touchRef.current;
      touchRef.current = null;
      setAnimating(true);
      setDrag(0);
      if (!st || !st.axis) return;
      const moved = st.last || 0;
      if (Math.abs(moved) > TDECK_SWIPE) {
        lockRef.current = false;
        step(moved < 0 ? 1 : -1);
      }
    }

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [n, step]);

  /* --- keys ---------------------------------------------------------- */
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      /* arrow keys on a slider, tab or chart in a live slide move that, not the deck */
      if ((document.activeElement as Element | null)?.closest?.('.tdeck__live')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        lockRef.current = false;
        step(1);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        lockRef.current = false;
        step(-1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        goTo(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        goTo(n - 1);
      }
    }
    document.addEventListener('keydown', onKey);
    if (rootRef.current) rootRef.current.focus({ preventScroll: true });
    return () => document.removeEventListener('keydown', onKey);
  }, [n, step, goTo]);

  if (!n) return null;
  const last = idx === n - 1;
  const live = tdeckSlide(slides[idx]);
  const dwell = tldrDwell(live);
  const layout = props.layout || TDECK_LAYOUT;
  const ease = 'cubic-bezier(.76,0,.24,1)';
  const trackStyle: CSSProperties = {
    transform: 'translate3d(' + (-idx * 100 + drag) + '%,0,0)',
    transition: animating && !reduce ? 'transform ' + TDECK_STEP_MS + 'ms ' + ease : 'none',
  };

  /* Progress, one segment per slide, the live one filling over the time
     that slide holds for. It is also the navigation — a segment can be
     clicked. It now sits at the base of the deck, above the capsule. */
  const bar = (
    <div className="tdeck__bar" role="tablist" aria-label="Summary progress">
      {slides.map((_, i) => (
        <button
          key={i}
          type="button"
          className={cx('tdeck__seg', i < idx && 'is-done', i === idx && 'is-live')}
          role="tab"
          aria-selected={i === idx ? 'true' : 'false'}
          aria-label={'Slide ' + (i + 1) + ' of ' + n}
          onClick={() => goTo(i)}
        >
          <span
            key={'f' + idx}
            className="tdeck__segfill"
            style={
              i === idx
                ? { animationDuration: dwell + 'ms', animationPlayState: playing ? 'running' : 'paused' }
                : undefined
            }
          />
        </button>
      ))}
    </div>
  );

  const eyebrow = [props.tag, props.meta].filter(Boolean).join(' · ');

  return (
    <div
      className={cx('tdeck', props.arrived && 'tdeck--arrived')}
      ref={rootRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={'Summary of ' + title}
      style={headTop ? { top: headTop + 'px' } : undefined /* unmeasured: the CSS --head-top */}
    >
      <div className="tdeck__scrim" />

      {/* The strip: "TL;DR | title", pause, and the X — the same strip the Read
          and Listen views carry, so the three modes read as one frame. */}
      <div className="tdeck__head">
        <p className="tdeck__runhead">
          <span className="tdeck__kick">TL;DR</span>
          {title}
        </p>
        <button
          className="tdeck__pp"
          type="button"
          aria-label={playing ? 'Pause the summary' : 'Play the summary'}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? '❙❙' : '▶'}
        </button>
        {props.editHref ? (
          <a className="editlink" href={props.editHref}>
            Edit
          </a>
        ) : null}
        <button className="tdeck__x" type="button" onClick={onClose} aria-label="Close summary">
          <Icon name="close" size={14} />
        </button>
      </div>

      <div className={cx('tdeck__next', last && 'is-off')} aria-hidden="true">
        <span>Next</span>
        <i />
      </div>

      <div className="tdeck__track" style={trackStyle}>
        {slides.map((raw, i) => {
          const sl = tdeckSlide(raw);
          /* an image, when there is one, always gets the split figure layout; a live slide the photo frame */
          const lay: DeckLayout | 'photo' = sl.img || sl.live ? 'photo' : layout;
          const d = i - idx;
          /* the card drifts against the track and fades off-centre */
          const cardStyle: CSSProperties = {
            transform: reduce ? 'none' : 'translate3d(' + d * 13 + '%,0,0)',
            opacity: d === 0 ? 1 : 0.08,
            transition: reduce
              ? 'none'
              : 'transform ' + TDECK_STEP_MS + 'ms ' + ease + ', opacity ' + TDECK_STEP_MS * 0.8 + 'ms ease',
          };

          /* the last slide ends on Read + Share: the summary's own link goes
             to the clipboard, so the deck can be passed on as it stands */
          const tail =
            i === n - 1 ? (
              <div key="end" className="tdeck__end">
                {htmlOnly && onHtml ? (
                  <button className="btn-outline" type="button" onClick={() => onHtml()}>
                    Open the interactive article
                  </button>
                ) : onRead && !props.slideshow ? (
                  <button className="btn-outline" type="button" onClick={onRead}>
                    Read the full article
                  </button>
                ) : null}
                <ShareLinkButton
                  onShare={shareDeck}
                  ariaLabel="Share this summary"
                  expanded={sharing.openKind === 'deck'}
                />
              </div>
            ) : null;

          /* V1 is full text or full image. The first slide is the title card. */
          let inner;
          if (sl.kind === 'intro') {
            inner = (
              <>
                <div key="i" className="tdeck__intro">
                  <p className="tdeck__eyebrow">{eyebrow}</p>
                  <h2 className="tdeck__big">{sl.text}</h2>
                  {sl.sub ? <p className="tdeck__stand">{sl.sub}</p> : null}
                </div>
                {tail}
              </>
            );
          } else if (sl.live) {
            /* a live slide: the piece of the explainer, usable right here, with the whole slide to
               itself (no caption — a chart with controls under it needs the room). Mounted only next
               to the current slide, so a long deck stays light. */
            inner = (
              <>
                <div key="l" className="tdeck__live" data-testid="tdeck-live" role="group" aria-label={sl.live.label}>
                  {Math.abs(d) <= 1 ? <HtmlView content={sl.live.html} contained className="tdeck__livedoc" /> : null}
                </div>
                {tail ? (
                  <div key="g" className="tdeck__photofoot">
                    {tail}
                  </div>
                ) : null}
              </>
            );
          } else if (lay === 'photo' && sl.img) {
            /* a picture takes the whole slide: fitted (never cropped) to the room there is, by its own
               aspect ratio; the caption and, on the last slide, the end buttons sit under it */
            inner = (
              <>
                <div key="f" className="tdeck__photoframe">
                  {/* eslint-disable-next-line @next/next/no-img-element -- deck art is user content */}
                  <img className="tdeck__photoimg" src={sl.img} alt={sl.alt || ''} />
                </div>
                {sl.text || tail ? (
                  <div key="g" className="tdeck__photofoot">
                    {sl.text ? <p className="tdeck__cap">{sl.text}</p> : null}
                    {tail}
                  </div>
                ) : null}
              </>
            );
          } else {
            /* type scales with the sentence, so a short line lands large */
            inner = (
              <>
                <p key="b" className="tdeck__body" style={{ fontSize: tldrType(sl) }}>
                  {sl.text}
                </p>
                {tail}
              </>
            );
          }

          return (
            <section key={i} className="tdeck__slide" aria-hidden={d === 0 ? 'false' : 'true'}>
              <div
                className={cx('tdeck__card', 'tdeck__card--' + (sl.kind === 'intro' ? 'intro' : lay))}
                style={cardStyle}
              >
                {inner}
              </div>
            </section>
          );
        })}
      </div>

      {bar}

      {/* The mode switcher stays reachable from inside the deck, so Read and
          Audio are one tap away without closing it first. */}
      <div className="tdeck__foot">
        {props.slideshow ? null : <ModeCapsule
          className="modes--deck"
          active="tldr"
          times={{ read: times.read, tldr: times.tldr, listen: onListen ? times.listen : null }}
          enabled={{ read: Boolean(onRead) }}
          hasHtml={Boolean(onHtml)}
          hasRead={!htmlOnly}
          first={firstMode}
          onPick={(mode) => {
            if (mode === 'read') onRead?.();
            else if (mode === 'listen') onListen?.();
            else if (mode === 'html') onHtml?.();
          }}
        />}
        <span className="sr" aria-live="polite">
          {'Slide ' + (idx + 1) + ' of ' + n}
        </span>
      </div>

      {/* outside the transformed track/card, so the fixed menu places against the viewport */}
      {sharing.menu}
    </div>
  );
}
