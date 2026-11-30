// TLDR live slides: an interactive piece of the article's HTML explainer as a deck slide. The pieces
// are made at upload; the editor offers them; a saved live slide carries a copy of the piece's
// content; an HTML-only article's deck draws its lines from the explainer's text version; readers
// get the piece in the published deck.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { POST as uploadRoute } from '@/app/api/admin/articles/[id]/html/route';
import { GET as tldrRoute, PUT as saveDeckRoute } from '@/app/api/admin/articles/[id]/tldr/route';
import type { HtmlResponse, TldrStateDto } from '@/lib/api/dto';
import { resetConfigForTests } from '@/server/config';
import { getPublishedArticle } from '@/server/public/articles';

import { actAs, call, createArticle, data, err, publish } from '../helpers/api';
import { resetDb } from '../helpers/db';
import { loginAs } from '../helpers/session';
import { resetStorage } from '../helpers/storage';

const GALLERY = readFileSync(path.join(import.meta.dirname, '..', '..', 'spec', 'b0html', 'examples', 'gallery.html'), 'utf8');

beforeEach(async () => {
  resetConfigForTests();
  resetStorage();
  await resetDb();
  actAs(await loginAs());
});

async function uploadHtml(id: string, text: string) {
  const form = new FormData();
  form.set('file', new File([text], 'gallery.html', { type: 'text/html' }));
  const res = await call<HtmlResponse>(uploadRoute, 'POST', `/api/admin/articles/${id}/html`, { form, id });
  expect(res.status, JSON.stringify(res.env)).toBe(200);
}

async function tldr(id: string): Promise<TldrStateDto> {
  return data((await call<TldrStateDto>(tldrRoute, 'GET', `/api/admin/articles/${id}/tldr`, { id })).env);
}

function putDeck(id: string, body: Record<string, unknown>) {
  return call<{ tldr: TldrStateDto }>(saveDeckRoute, 'PUT', `/api/admin/articles/${id}/tldr`, { body, id });
}

describe('TLDR live slides', () => {
  it('an HTML-only article: lines from the text version, pieces offered, a live slide saved with its content and published', async () => {
    const article = await createArticle({ title: 'Coffee', topic: 'Craft', bodyMd: '' });
    await uploadHtml(article.id, GALLERY);

    const state = await tldr(article.id);
    expect(state.fromHtml).toBe(true);
    expect(state.eligibleCount).toBeGreaterThan(5); // the AI has sentences to rank
    expect(state.pieces.map((p) => p.kind)).toEqual(['chart', 'hotspots', 'chart', 'chart', 'chart', 'chart', 'compare', 'quiz', 'quiz']);
    const chart = state.pieces[0];
    expect(chart.label).toBe('Coffee temperature over the first hour');
    expect(chart.html).toContain('<b0-slider name="start"'); // the controls the chart reads come along
    expect(chart.html).toContain('<b0-chart type="line"');

    const line = state.sentences.find((s) => s.text.startsWith('A fresh cup loses heat fast'))!;
    const saved = data(
      (
        await putDeck(article.id, {
          revisionId: article.currentRevision.id,
          slides: [
            { sid: line.sid, source: 'writer' },
            // the client sends only the ref and a caption; the server copies the piece itself
            { sid: `live:${chart.ref}`, source: 'live', ref: chart.ref, text: 'Move the sliders', html: '<script>x</script>' },
          ],
        })
      ).env,
    ).tldr;
    expect(saved.draft!.slides.map((s) => s.source)).toEqual(['writer', 'live']);
    expect(saved.draft!.slides[1].live!.html).toBe(chart.html);
    expect(saved.draft!.slides[1].text).toBe('Move the sliders');
    expect(saved.status).toBe('ready');

    expect((await publish(article.id, article.currentRevision.id)).status).toBe(200);
    const reader = await getPublishedArticle(article.slug);
    expect(reader!.deck!.slides[1]).toEqual({ text: 'Move the sliders', live: { html: chart.html, label: chart.label } });
    expect(reader!.times.tldr).not.toBeNull();
  });

  it('a live slide must name a piece of the HTML, under its own sid', async () => {
    const article = await createArticle({ title: 'Coffee', topic: 'Craft', bodyMd: 'A first sentence long enough to be picked.' });
    await uploadHtml(article.id, GALLERY);
    const state = await tldr(article.id);
    expect(state.fromHtml).toBe(false); // there is a body: its sentences are the deck's lines
    expect(state.pieces.length).toBe(9);
    for (const slide of [
      { sid: 'live:nope', source: 'live', ref: 'nope', text: '' },
      { sid: 'live:other', source: 'live', ref: state.pieces[0].ref, text: '' },
    ]) {
      const res = await putDeck(article.id, { revisionId: article.currentRevision.id, slides: [slide] });
      expect(res.status).toBe(422);
      expect(err(res.env).code).toBe('DECK_INVALID');
    }
  });
});
