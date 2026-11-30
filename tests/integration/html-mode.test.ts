// SMA-91 HTML mode against real blog0_test + real files under var/storage-test
// (spec/capabilities/html-mode.md → Success Criteria). Upload → validated, rebuilt, stored; a
// rejected upload stores nothing; embedded images move to the media library; Download is an
// attachment that re-validates; publish copies the draft and readers get it; editing the text
// after an upload is `text_changed` and never blocks publishing; no AI is ever called.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as downloadRoute } from '@/app/api/admin/articles/[id]/html/download/route';
import { DELETE as deleteRoute, GET as getRoute, POST as uploadRoute } from '@/app/api/admin/articles/[id]/html/route';
import { PATCH as patchRoute } from '@/app/api/admin/articles/[id]/route';
import { GET as promptRoute } from '@/app/b0/v1/prompt.txt/route';
import { GET as starterRoute } from '@/app/b0/v1/starter.html/route';
import type { ArticleDetailDto, HtmlInvalidDetails, HtmlResponse, HtmlStateDto, UpdateArticleResponse } from '@/lib/api/dto';
import { validateDocument } from '@/lib/b0html/validate';
import { resetConfigForTests } from '@/server/config';
import { parseB0Html } from '@/server/b0html/parse';
import { getDb } from '@/server/db/client';
import { aiGeneration, articleFormat, mediaAsset } from '@/server/db/schema';
import { getPublishedArticle, listPublishedPostCards, loadPublishedArticle } from '@/server/public/articles';
import { articleRouteMetadata, articleStructuredData, rssFeed } from '@/server/public/metadata';

import { actAs, call, createArticle as create, data, err, publish as publishCall } from '../helpers/api';
import { resetDb } from '../helpers/db';
import { captureLogs, type CapturedLogs } from '../helpers/logs';
import { loginAs } from '../helpers/session';
import { resetStorage } from '../helpers/storage';

const EXAMPLES = path.join(import.meta.dirname, '..', '..', 'spec', 'b0html', 'examples');
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const RUNTIME = '<script src="https://blog0.smalltech.in/b0/v1/runtime.js" defer></script>';

function example(name: string): string {
  return readFileSync(path.join(EXAMPLES, name), 'utf8');
}

function file(content: string): string {
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Probe</title>\n${RUNTIME}\n</head>\n<body>\n<b0-doc version="1">\n${content}\n</b0-doc>\n</body>\n</html>\n`;
}

function fileOf(text: string, name = 'explainer.html'): File {
  return new File([text], name, { type: 'text/html' });
}

let storageDir: string;
let logs: CapturedLogs;

function createArticle(): Promise<ArticleDetailDto> {
  return create({ title: 'An explained article', topic: 'Craft', bodyMd: 'First paragraph of the article.\n\nSecond paragraph of the article.' });
}

async function upload(id: string, text: string, name?: string) {
  const form = new FormData();
  form.set('file', fileOf(text, name));
  return call<HtmlResponse>(uploadRoute, 'POST', `/api/admin/articles/${id}/html`, { form, id });
}

async function uploadOk(id: string, text: string): Promise<HtmlStateDto> {
  const res = await upload(id, text);
  expect(res.status, JSON.stringify(res.env)).toBe(200);
  return data(res.env).html;
}

async function htmlRow(articleId: string) {
  const [row] = await getDb()
    .select()
    .from(articleFormat)
    .where(and(eq(articleFormat.articleId, articleId), eq(articleFormat.kind, 'html')));
  return row ?? null;
}

beforeEach(async () => {
  resetConfigForTests();
  storageDir = resetStorage();
  await resetDb();
  actAs(await loginAs());
  logs = captureLogs();
});

afterEach(() => {
  logs.stop();
});

describe('POST /api/admin/articles/:id/html', () => {
  it('stores the compound-interest example: ready, rebuilt content with initial values, chips report html', async () => {
    const article = await createArticle();
    const html = await uploadOk(article.id, example('compound-interest.html'));
    expect(html.status).toBe('ready');
    expect(html.draft!.title).toBe('Why compound interest feels slow, then sudden');
    expect(html.draft!.warnings).toEqual([]);
    expect(html.draft!.stats.values).toBe(7);
    expect(html.draft!.stats.components['b0-slider']).toBe(3);
    // the snapshot: $10,000 at 7% for 30 years
    expect(html.draft!.content).toContain('>$76,123</b0-value>');
    expect(html.draft!.content).toContain('data-b0-when="simple" hidden=""');
    expect(html.draft!.content).not.toContain('<script');
    expect(html.kit.promptUrl).toMatch(/\/b0\/v1\/prompt\.txt$/);

    const row = await htmlRow(article.id);
    expect(row!.draftPayload).toMatchObject({ version: 1, validatorVersion: '1.2.0' });
    expect(html.kit.checkerVersion).toBe('1.2.0');

    const got = await call<HtmlResponse>(getRoute, 'GET', `/api/admin/articles/${article.id}/html`, { id: article.id });
    expect(data(got.env).html.status).toBe('ready');
    expect(logs.lines.some((l) => l.event === 'html.upload' && l.outcome === 'ok')).toBe(true);
  });

  it('rejects an invalid file with every issue (line numbers) and stores nothing', async () => {
    const article = await createArticle();
    const res = await upload(article.id, file('<p onclick="steal()">x</p>\n<script>alert(1)</script>\n<p><b0-value expr="nope"></b0-value></p>'));
    expect(res.status).toBe(422);
    const e = err(res.env);
    expect(e.code).toBe('B0_INVALID');
    const details = e.details as HtmlInvalidDetails;
    expect(details.errors.map((i) => i.code).sort()).toEqual(['B0_ATTRIBUTE_NOT_ALLOWED', 'B0_ELEMENT_NOT_ALLOWED', 'B0_NAME_UNKNOWN']);
    expect(details.errors.find((i) => i.code === 'B0_ELEMENT_NOT_ALLOWED')!.line).toBe(11);
    expect(await htmlRow(article.id)).toBeNull();
    expect(logs.lines.some((l) => l.event === 'html.upload' && l.outcome === 'rejected')).toBe(true);
  });

  it('keeps the previous draft when a replacement is rejected', async () => {
    const article = await createArticle();
    await uploadOk(article.id, example('starter.html'));
    const res = await upload(article.id, file('<div>no</div>'));
    expect(res.status).toBe(422);
    const state = data((await call<HtmlResponse>(getRoute, 'GET', `/api/admin/articles/${article.id}/html`, { id: article.id })).env).html;
    expect(state.draft!.title).toBe('My interactive explainer');
  });

  it('refuses a file that is not UTF-8 and an empty file', async () => {
    const article = await createArticle();
    const form = new FormData();
    form.set('file', new File([new Uint8Array([0x3c, 0xff, 0xfe, 0x3e])], 'x.html', { type: 'text/html' }));
    const bad = await call<HtmlResponse>(uploadRoute, 'POST', `/api/admin/articles/${article.id}/html`, { form, id: article.id });
    expect(bad.status).toBe(422);
    expect((err(bad.env).details as HtmlInvalidDetails).errors[0].code).toBe('B0_NOT_B0HTML');
    const empty = await upload(article.id, '');
    expect(empty.status).toBe(400);
  });

  it('moves embedded data: images into the media library (identical bytes once) and rewrites src', async () => {
    const article = await createArticle();
    const img = `<img src="data:image/png;base64,${PNG_1PX}" alt="A dot">`;
    const html = await uploadOk(article.id, file(`<figure>${img}<figcaption>One</figcaption></figure><p>${img.replace('A dot', 'Same dot')}</p>`));
    expect(html.draft!.imageCount).toBe(1);
    expect(html.draft!.content).not.toContain('data:image');
    const assets = await getDb().select().from(mediaAsset);
    expect(assets).toHaveLength(1);
    expect(assets[0]).toMatchObject({ kind: 'image', mimeType: 'image/png', width: 1, height: 1, articleId: article.id });
    expect(html.draft!.content.match(new RegExp(`src="/media/${assets[0].storageKey}"`, 'g'))).toHaveLength(2);
    expect(existsSync(path.join(storageDir, assets[0].storageKey))).toBe(true);
  });

  it('404s for an unknown article before reading the file', async () => {
    const res = await upload('00000000-0000-4000-8000-000000000000', example('starter.html'));
    expect(res.status).toBe(404);
  });
});

describe('download, remove, publish, text_changed', () => {
  it('Download is an attachment, never renderable here, and the file validates again', async () => {
    const article = await createArticle();
    await uploadOk(article.id, file(`<p>Hi</p><img src="data:image/png;base64,${PNG_1PX}" alt="A dot">`));
    const res = await downloadRoute(new Request(`http://localhost:3410/api/admin/articles/${article.id}/html/download`, { headers: { host: 'localhost:3410', cookie: (await loginAs({ email: 'second@example.com' })).cookie } }), {
      params: Promise.resolve({ id: article.id }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/octet-stream');
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="explainer\.html"/);
    expect(res.headers.get('content-security-policy')).toBe('sandbox');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const body = await res.text();
    expect(body).toContain('src="http://localhost:3410/media/');
    const again = validateDocument(parseB0Html(body), { runtimeOrigins: ['http://localhost:3410'], mediaOrigins: ['http://localhost:3410'] });
    expect(again.issues).toEqual([]);
  });

  it('publish copies the draft to readers; remove clears only the draft; no AI generation is recorded', async () => {
    const article = await createArticle();
    await uploadOk(article.id, example('binary-search.html'));
    const pub = await publishCall(article.id, article.currentRevision.id);
    expect(pub.status).toBe(200);
    const chip = data(pub.env).article.formats.find((f) => f.kind === 'html');
    expect(chip).toMatchObject({ status: 'ready', published: true, hasUnpublishedChanges: false });

    const reader = await getPublishedArticle(article.slug);
    expect(reader!.html!.title).toBe('How binary search finds things fast');
    expect(reader!.html!.content).toContain('<b0-steps name="step"');
    expect(reader!.html!.shareUrl).toMatch(new RegExp(`/p/${article.slug}/html$`));

    const removed = await call<HtmlResponse>(deleteRoute, 'DELETE', `/api/admin/articles/${article.id}/html`, { id: article.id });
    expect(data(removed.env).html.status).toBe('missing');
    expect(data(removed.env).html.published).not.toBeNull();
    expect((await getPublishedArticle(article.slug))!.html).not.toBeNull();
    const again = await call<HtmlResponse>(deleteRoute, 'DELETE', `/api/admin/articles/${article.id}/html`, { id: article.id });
    expect(again.status).toBe(200);

    expect(await getDb().select().from(aiGeneration)).toHaveLength(0);
  });

  it('editing a paragraph after upload is text_changed; publishing still succeeds', async () => {
    const article = await createArticle();
    await uploadOk(article.id, example('starter.html'));
    const patched = await call<UpdateArticleResponse>(patchRoute, 'PATCH', `/api/admin/articles/${article.id}`, {
      id: article.id,
      body: { baseRevisionId: article.currentRevision.id, bodyMd: 'A rewritten first paragraph.\n\nSecond paragraph of the article.' },
    });
    expect(patched.status).toBe(200);
    const revision = data(patched.env).article.currentRevision;
    const state = data((await call<HtmlResponse>(getRoute, 'GET', `/api/admin/articles/${article.id}/html`, { id: article.id })).env).html;
    expect(state.status).toBe('text_changed');
    const pub = await publishCall(article.id, revision.id);
    expect(pub.status).toBe(200);
    expect((await getPublishedArticle(article.slug))!.html).not.toBeNull();
  });
});

describe('the author kit is made per site (/b0/v1/prompt.txt, /b0/v1/starter.html)', () => {
  it("the prompt and starter carry this site's runtime URL, and a file made from them uploads", async () => {
    const prompt = promptRoute();
    expect(prompt.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    const text = await prompt.text();
    expect(text).toContain('<script src="http://localhost:3410/b0/v1/runtime.js" defer></script>');
    expect(text).not.toContain('blog0.smalltech.in');
    expect(text.startsWith('You are converting an existing HTML page')).toBe(true);

    const starter = starterRoute();
    expect(starter.headers.get('content-disposition')).toBe('attachment; filename="starter.html"');
    const file = await starter.text();
    expect(file).toContain('<script src="http://localhost:3410/b0/v1/runtime.js" defer></script>');
    const article = await createArticle();
    expect((await uploadOk(article.id, file)).status).toBe('ready');
  });

  it("a wrong runtime line is reported with this site's line", async () => {
    const article = await createArticle();
    const res = await upload(article.id, example('starter.html').replace('https://blog0.smalltech.in/b0/v1/runtime.js', 'https://cdn.example.com/runtime.js'));
    expect(res.status).toBe(422);
    const messages = (err(res.env).details as HtmlInvalidDetails).errors.map((i) => i.message).join(' ');
    expect(messages).toContain('http://localhost:3410/b0/v1/runtime.js');
  });
});

describe('an HTML-only article (no Read body)', () => {
  it('publishes with an empty body once an HTML version is uploaded; without one it is still refused', async () => {
    const article = await create({ title: 'Only interactive', topic: 'Craft', bodyMd: '' });
    const blocked = await publishCall(article.id, article.currentRevision.id);
    expect(blocked.status).toBe(422);
    const reasons = (err(blocked.env).details as { reasons: Array<{ code: string; message: string }> }).reasons;
    expect(reasons.map((r) => r.code)).toEqual(['BODY_REQUIRED']);
    expect(reasons[0].message).toContain('HTML tab');

    await uploadOk(article.id, example('gallery.html'));
    const pub = await publishCall(article.id, article.currentRevision.id);
    expect(pub.status, JSON.stringify(pub.env)).toBe(200);
    const reader = await getPublishedArticle(article.slug);
    expect(reader!.blocks).toEqual([]);
    expect(reader!.html!.title).toBe('Why your coffee goes cold the way it does');
    // SMA-95: its card knows there is no Read body and that HTML is there
    const card = (await listPublishedPostCards()).find((c) => c.slug === article.slug)!;
    expect(card.times.read).toBeNull();
    expect(card.hasHtml).toBe(true);
  });

  it('the text version is stored at upload and gives an article without a dek its description, JSON-LD body and RSS description', async () => {
    const article = await create({ title: 'Coffee, explained', topic: 'Craft', bodyMd: '', dek: '' });
    const html = await uploadOk(article.id, example('gallery.html'));
    expect(html.draft!.text.words).toBeGreaterThan(300);
    expect(html.draft!.text.markdown).toContain('**Evaporation**');
    // paragraphs carry Read's share bookmarks in the reader content, never in the Download source
    expect(html.draft!.content).toMatch(/<p class="b0-lead para" id="p-[0-9a-f]{8}">A fresh cup/);
    expect(html.draft!.content).toContain('<p class="b0-note__label">The idea in one line</p>');
    expect((await htmlRow(article.id))!.draftPayload).not.toMatchObject({ source: expect.stringContaining('class="para"') });
    const row = await htmlRow(article.id);
    expect((row!.draftPayload as { text: { lead: string } }).text.lead).toMatch(/^A fresh cup loses heat fast/);

    expect((await publishCall(article.id, article.currentRevision.id)).status).toBe(200);
    const page = (await loadPublishedArticle(article.slug))!;
    expect(String(articleRouteMetadata(page, 'read').description)).toMatch(/^A fresh cup loses heat fast/);
    expect(String(articleRouteMetadata(page, 'read').description).length).toBeLessThanOrEqual(161);
    const ld = articleStructuredData(page);
    expect(ld.articleBody).toContain('Newton');
    expect(ld.wordCount).toBeGreaterThan(300);
    expect(await rssFeed()).toContain('<description>A fresh cup loses heat fast');
  });
});
