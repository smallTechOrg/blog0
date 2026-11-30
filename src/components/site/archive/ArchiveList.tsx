'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Icon } from '@/components/design/Icon';
import { cx } from '@/components/design/motion';
import { modeHref } from '@/components/reader/article-address';
import { modeOrder } from '@/lib/opens-in';
import type { PostCardViewModel } from '@/lib/view-models';

import { archiveHref, archiveSubtopics, archiveSummary, archiveTopics, filterArchive, groupByMonth, rowDate } from './archive-model';

/* ============================================================
   Archive (design `Archive`): header line, topic pills (a real filter —
   the chosen one reads as pressed), month groups of date + title rows with
   the quick TLDR button. The topic lives in `?topic=` so a footer topic
   lands here pre-filtered and the address can be shared. Listen stays
   hidden until an article has published audio (divergence 9).
   ============================================================ */
export interface ArchiveListProps {
  posts: PostCardViewModel[];
  /** From `?topic=` (already sanitised), or null for all topics. */
  topic: string | null;
  /** From `?sub=` (SMA-64): only meaningful with a topic. */
  subtopic?: string | null;
}

export function ArchiveList({ posts, topic: initialTopic, subtopic: initialSub = null }: ArchiveListProps) {
  const router = useRouter();
  // The pill applies at once; back/forward or a footer topic link re-renders the page with a
  // new `?topic=`/`?sub=`, which then wins (state adjusted during render, not in an effect).
  const fromKey = `${initialTopic ?? ''}\u0000${initialSub ?? ''}`;
  const [picked, setPicked] = useState<{ topic: string | null; sub: string | null; from: string }>({ topic: initialTopic, sub: initialSub, from: fromKey });
  if (picked.from !== fromKey) setPicked({ topic: initialTopic, sub: initialSub, from: fromKey });
  const topic = picked.from === fromKey ? picked.topic : initialTopic;
  const subtopic = topic ? (picked.from === fromKey ? picked.sub : initialSub) : null;

  const topics = archiveTopics(posts);
  const subtopics = archiveSubtopics(posts, topic);
  const shown = filterArchive(posts, topic, subtopic);
  const groups = groupByMonth(shown);

  function choose(next: string | null, nextSub: string | null = null): void {
    setPicked({ topic: next, sub: nextSub, from: fromKey });
    router.replace(archiveHref(next, nextSub), { scroll: false });
  }

  return (
    <main className="col">
      <header className="pagehead">
        <h1>Archive</h1>
        <p aria-live="polite">{archiveSummary(shown.length, topic, subtopic)}</p>
      </header>
      {topics.length ? (
        <div className="archfilter" role="group" aria-label="Filter by topic">
          {[{ label: 'All topics', v: null as string | null }, ...topics.map((t) => ({ label: t, v: t as string | null }))].map((o) => {
            const on = topic === o.v;
            return (
              <button key={o.label} type="button" className={cx('topicpill', on && 'is-on')} aria-pressed={on} onClick={() => choose(o.v)}>
                {o.label}
              </button>
            );
          })}
        </div>
      ) : null}
      {subtopics.length ? (
        <div className="archfilter archfilter--sub" role="group" aria-label="Filter by sub-topic">
          {[{ label: 'All of ' + topic, v: null as string | null }, ...subtopics.map((s) => ({ label: s, v: s as string | null }))].map((o) => {
            const on = subtopic === o.v;
            return (
              <button key={o.label} type="button" className={cx('topicpill', on && 'is-on')} aria-pressed={on} onClick={() => choose(topic, o.v)}>
                {o.label}
              </button>
            );
          })}
        </div>
      ) : null}
      {!shown.length ? (
        <p className="archive-none">{posts.length ? 'Nothing filed under that topic yet.' : 'Nothing published yet.'}</p>
      ) : null}
      {groups.map((g) => (
        <section key={g.key}>
          <h2 className="archive-month">{g.heading}</h2>
          {g.items.map((it) => (
            <div key={it.slug} className="archive-row">
              <Link className="archive-row__link" href={'/p/' + it.slug}>
                <span className="meta">{rowDate(it.publishedLabel)}</span>
                <span className="t">{it.title}</span>
              </Link>
              {/* SMA-95: every mode the post has, as links — even just one (a slideshow post: TLDR only) */}
              {/* every mode the post has, even just one (a slideshow post: TLDR only), the default mode first */}
              <div className="quick quick--row">
                {modeOrder(it.plainMode).map((m) => {
                  const href = modeHref(it.slug, m, it.plainMode);
                  if (m === 'read' && !it.mediaOnly && it.times.read != null) {
                    return (
                      <Link key={m} className="quick__btn" href={href} aria-label={'Read ' + it.title + ' — ' + it.times.read + ' min'}>
                        <Icon name="text" size={14} />
                        <span>Read</span>
                        <span className="quick__d">{it.times.read + ' min'}</span>
                      </Link>
                    );
                  }
                  if (m === 'deck' && it.times.tldr != null) {
                    return (
                      <Link key={m} className="quick__btn" href={href} aria-label={'Summary of ' + it.title + ' — ' + it.times.tldr + ' min'}>
                        <Icon name="bolt" size={14} />
                        <span>TLDR</span>
                        <span className="quick__d">{it.times.tldr + ' min'}</span>
                      </Link>
                    );
                  }
                  if (m === 'listen' && !it.mediaOnly && it.times.listen != null) {
                    return (
                      <Link key={m} className="quick__btn" href={href} aria-label={'Listen to ' + it.title + ' — ' + it.times.listen + ' min'}>
                        <Icon name="headphones" size={14} />
                        <span>Listen</span>
                        <span className="quick__d">{it.times.listen + ' min'}</span>
                      </Link>
                    );
                  }
                  if (m === 'html' && !it.mediaOnly && it.hasHtml) {
                    return (
                      <Link key={m} className="quick__btn" href={href} aria-label={it.title + ' — HTML, interactive'}>
                        <Icon name="pointer" size={14} />
                        <span>HTML</span>
                        <span className="quick__d">interactive</span>
                      </Link>
                    );
                  }
                  return null;
                })}
              </div>
            </div>
          ))}
        </section>
      ))}
    </main>
  );
}
