'use client';

import { useEffect, useRef } from 'react';

import { mountB0 } from '@/lib/b0html/runtime/mount';
import { B0_COMPONENT_CSS } from '@/lib/b0html/runtime/styles';

/* SMA-91 HTML mode: the article's interactive explainer, inline in the page (spec/capabilities/
   html-mode.md). `content` is blog0 HTML rebuilt from the validated upload with the initial values
   already applied (server snapshot), so it reads correctly before — and without — JavaScript; the
   runtime then takes over the same nodes. React never re-renders the inner HTML (it is set once),
   so the runtime may restructure the components freely. */
export interface HtmlViewProps {
  content: string;
  /** Desk preview only: force a theme instead of following the site's. */
  theme?: 'light' | 'dark';
  /** Desk preview only: keep `b0-wide` parts inside the frame instead of breaking out of the column. */
  contained?: boolean;
  className?: string;
}

export function HtmlView({ content, theme, contained, className }: HtmlViewProps) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    return mountB0(el);
  }, [content]);
  // The component styles come with the server HTML (same id the runtime looks for), so the page is
  // styled at first paint and for readers without JavaScript, not only after the runtime loads.
  return (
    <>
      <style id="b0html-css" dangerouslySetInnerHTML={{ __html: B0_COMPONENT_CSS }} />
      <div
        ref={root}
        key={content}
        className={'b0doc' + (className ? ' ' + className : '')}
        data-b0-version="1"
        data-b0-theme={theme}
        data-b0-contained={contained ? '' : undefined}
        dangerouslySetInnerHTML={{ __html: content }}
      />
    </>
  );
}
