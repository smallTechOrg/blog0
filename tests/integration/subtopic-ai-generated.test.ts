// SMA-64 (optional sub-topic under the topic) and SMA-70 (mark an article AI-generated), end to end:
// editor API → published view model → cards → feed.
import { beforeEach, describe, expect, it } from 'vitest';

import { PATCH as patchRoute } from '@/app/api/admin/articles/[id]/route';
import { GET as detailRoute } from '@/app/api/admin/articles/[id]/route';
import type { ArticleResponse, UpdateArticleResponse } from '@/lib/api/dto';
import { archiveSubtopics, filterArchive } from '@/components/site/archive/archive-model';
import { getPublishedArticle, listPublishedPostCards } from '@/server/public/articles';
import { publishedSubtopics } from '@/server/public/home';
import { rssFeed } from '@/server/public/metadata';
import { getCurrentSite } from '@/server/site/current';

import { actAs, call, createArticle, data, err, publish } from '../helpers/api';
import { resetDb } from '../helpers/db';
import { loginAs } from '../helpers/session';

const BODY = 'A paragraph long enough to publish as the body of this article.';

beforeEach(async () => {
  await resetDb();
  actAs(await loginAs({ displayName: 'Asha Writer' }));
});

async function patch(id: string, body: Record<string, unknown>) {
  return data((await call<UpdateArticleResponse>(patchRoute, 'PATCH', `/api/admin/articles/${id}`, { body, id })).env);
}

describe('sub-topic', () => {
  it('is optional: an article with none publishes with an empty sub-topic', async () => {
    const created = await createArticle({ title: 'Plain', topic: 'Essays', bodyMd: BODY });
    expect(created.subtopic).toBe('');
    const published = data((await publish(created.id, created.currentRevision.id)).env).article;
    expect((await getPublishedArticle(published.slug))!.subtopic).toBe('');
  });

  it('is saved with the article, validated (≤ 40), offered as a suggestion, and shown on the page, the cards and the feed', async () => {
    const created = await createArticle({ title: 'Deeper', topic: 'Essays', subtopic: 'Buddhism', bodyMd: BODY });
    expect(created.subtopic).toBe('Buddhism');

    const long = await call<UpdateArticleResponse>(patchRoute, 'PATCH', `/api/admin/articles/${created.id}`, {
      body: { baseRevisionId: created.currentRevision.id, subtopic: 'x'.repeat(41) },
      id: created.id,
    });
    expect(long.status).toBe(400);
    expect(err(long.env).code).toBe('VALIDATION_FAILED');

    const { article } = await patch(created.id, { baseRevisionId: created.currentRevision.id, subtopic: '  Zen  ' });
    expect(article.subtopic).toBe('Zen');
    const detail = data((await call<ArticleResponse>(detailRoute, 'GET', `/api/admin/articles/${created.id}`, { id: created.id })).env).article;
    expect(detail.subtopics).toEqual(['Zen']);

    const published = data((await publish(created.id, article.currentRevision.id)).env).article;
    const view = await getPublishedArticle(published.slug);
    expect(view!.topic).toBe('Essays');
    expect(view!.subtopic).toBe('Zen');

    const cards = await listPublishedPostCards();
    expect(cards.map((c) => [c.topic, c.subtopic])).toEqual([['Essays', 'Zen']]);
    expect(await publishedSubtopics((await getCurrentSite()).id)).toEqual([{ topic: 'Essays', subtopic: 'Zen' }]);
    expect(await rssFeed()).toContain('<category>Zen</category>');
  });

  it('the archive offers a topic\'s sub-topics and filters by them', async () => {
    for (const [title, topic, subtopic] of [['A', 'Essays', 'Zen'], ['B', 'Essays', 'Stoics'], ['C', 'Essays', ''], ['D', 'Notes', 'Zen']] as const) {
      const a = await createArticle({ title, topic, subtopic, bodyMd: BODY });
      await publish(a.id, a.currentRevision.id);
    }
    const cards = await listPublishedPostCards();

    expect(archiveSubtopics(cards, 'Essays').sort()).toEqual(['Stoics', 'Zen']);
    expect(archiveSubtopics(cards, null)).toEqual([]);
    expect(filterArchive(cards, 'Essays', 'Zen').map((c) => c.title)).toEqual(['A']);
    expect(filterArchive(cards, 'Essays').map((c) => c.title).sort()).toEqual(['A', 'B', 'C']);
    expect(filterArchive(cards, null, 'Zen')).toHaveLength(4); // a sub-topic only applies inside a topic
  });
});

describe('AI-generated (SMA-70)', () => {
  it('is off by default, toggled from the editor, and reaches the page, the cards and the feed', async () => {
    const created = await createArticle({ title: 'Machine made', topic: 'Essays', bodyMd: BODY });
    expect(created.aiGenerated).toBe(false);

    const { article } = await patch(created.id, { baseRevisionId: created.currentRevision.id, aiGenerated: true });
    expect(article.aiGenerated).toBe(true);
    expect(article.currentRevision.id).toBe(created.currentRevision.id); // not a content change: no new revision

    const published = data((await publish(created.id, article.currentRevision.id)).env).article;
    expect((await getPublishedArticle(published.slug))!.aiGenerated).toBe(true);
    expect((await listPublishedPostCards())[0].aiGenerated).toBe(true);
    expect(await rssFeed()).toContain('<category>AI-Crafted</category>');

    const off = await patch(created.id, { baseRevisionId: article.currentRevision.id, aiGenerated: false });
    expect(off.article.aiGenerated).toBe(false);
  });

  it('a human-written article carries no label or category', async () => {
    const created = await createArticle({ title: 'Human made', topic: 'Essays', bodyMd: BODY });
    await publish(created.id, created.currentRevision.id);
    expect((await listPublishedPostCards())[0].aiGenerated).toBe(false);
    expect(await rssFeed()).not.toContain('AI-Crafted');
    expect(await rssFeed()).toContain('<category>Hand-Crafted</category>'); // every other article says Hand-Crafted
  });
});

describe('opens in (default mode per article)', () => {
  it('defaults to automatic, saves the writer’s pick, validates it, and falls back when the pick is not published', async () => {
    const created = await createArticle({ title: 'Modes', topic: 'Essays', bodyMd: BODY });
    expect(created.opensIn).toBe('auto');

    const bad = await call<UpdateArticleResponse>(patchRoute, 'PATCH', `/api/admin/articles/${created.id}`, {
      body: { baseRevisionId: created.currentRevision.id, opensIn: 'video' },
      id: created.id,
    });
    expect(bad.status).toBe(400);

    const { article } = await patch(created.id, { baseRevisionId: created.currentRevision.id, opensIn: 'listen' });
    expect(article.opensIn).toBe('listen');
    expect(article.currentRevision.id).toBe(created.currentRevision.id); // not a content change

    const published = data((await publish(created.id, article.currentRevision.id)).env).article;
    // no Listen, deck or HTML published: the pick falls back to automatic → Read
    expect((await getPublishedArticle(published.slug))!.plainMode).toBe('read');
    expect((await listPublishedPostCards())[0].plainMode).toBe('read');
  });
});
