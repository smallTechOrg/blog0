// SMA-149: link previews — the share image setting (editor API), the article and site cards
// (GET /og/…) and the page metadata that points at them.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { PATCH as patchRoute } from '@/app/api/admin/articles/[id]/route';
import { GET as mediaRoute } from '@/app/api/admin/media/route';
import { POST as uploadImageRoute } from '@/app/api/admin/uploads/images/route';
import { GET as articleCardRoute } from '@/app/og/p/[slug]/[route]/route';
import { GET as emailMastheadRoute } from '@/app/og/email/route';
import { GET as siteCardRoute } from '@/app/og/site/route';
import type { ArticleDetailDto, MediaLibraryResponse, UpdateArticleResponse } from '@/lib/api/dto';
import type { Envelope } from '@/lib/api/envelope';
import { emailMastheadPath, emailMastheadVersion } from '@/lib/og/card';
import { clearCardCache } from '@/server/og/serve';
import { loadPublishedArticle } from '@/server/public/articles';
import { articleRouteMetadata } from '@/server/public/metadata';

import { actAs, call, createArticle, data, err, ORIGIN, publish } from '../helpers/api';
import { resetDb } from '../helpers/db';
import { loginAs, type TestLogin } from '../helpers/session';
import { resetStorage } from '../helpers/storage';

const FIXTURES = path.resolve(import.meta.dirname, '..', 'fixtures', 'images');
const BODY = 'A paragraph long enough to publish as the body of this article.';

let writer: TestLogin;

beforeEach(async () => {
  await resetDb();
  resetStorage();
  clearCardCache();
  writer = actAs(await loginAs({ displayName: 'Asha Writer' }));
});

async function uploadImage(name: string, type: string): Promise<{ url: string }> {
  const form = new FormData();
  form.set('file', new File([new Uint8Array(readFileSync(path.join(FIXTURES, name)))], name, { type }));
  form.set('alt', 'x');
  const res = await uploadImageRoute(
    new Request(`${ORIGIN}/api/admin/uploads/images`, { method: 'POST', headers: { host: 'localhost:3410', cookie: writer.cookie, origin: ORIGIN }, body: form }),
    { params: Promise.resolve({}) },
  );
  expect(res.status).toBe(201);
  return data((await res.json()) as Envelope<{ asset: { url: string } }>).asset;
}

function patch(a: ArticleDetailDto, body: Record<string, unknown>) {
  return call<UpdateArticleResponse>(patchRoute, 'PATCH', `/api/admin/articles/${a.id}`, { body: { baseRevisionId: a.currentRevision.id, ...body }, id: a.id });
}

function getCard(slug: string, route: string, query = '', headers: Record<string, string> = {}): Promise<Response> {
  return articleCardRoute(new Request(`${ORIGIN}/og/p/${slug}/${route}${query}`, { headers }), { params: Promise.resolve({ slug, route }) });
}

function isPng(buf: ArrayBuffer): boolean {
  return Buffer.from(buf).subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
}

describe('share image setting', () => {
  it('saves an uploaded PNG/JPEG/GIF, clears with \'\', and refuses WebP or a foreign address', async () => {
    const a = await createArticle({ title: 'Cards', topic: 'Design', bodyMd: BODY });
    const jpg = await uploadImage('sample.jpg', 'image/jpeg');
    const webp = await uploadImage('sample.webp', 'image/webp');

    const saved = await patch(a, { shareImage: jpg.url });
    expect(saved.status).toBe(200);
    expect(data(saved.env).article.shareImage).toBe(jpg.url);

    const refused = await patch(a, { shareImage: webp.url });
    expect(refused.status).toBe(422);
    expect(err(refused.env)).toMatchObject({ code: 'SHARE_IMAGE_INVALID', message: expect.stringMatching(/PNG, JPEG or GIF/) });
    for (const foreign of ['/media/blog0/image/2026/12/nope.png', 'https://elsewhere.example/a.png']) {
      const res = await patch(a, { shareImage: foreign });
      expect(res.status).toBe(422);
      expect(err(res.env).code).toBe('SHARE_IMAGE_INVALID');
    }

    // the media library lists the article under the share image
    const lib = data((await call<MediaLibraryResponse>(mediaRoute, 'GET', '/api/admin/media')).env);
    expect(lib.items.find((i) => i.url === jpg.url)?.usedIn.map((u) => u.title)).toEqual(['Cards']);

    const cleared = await patch(a, { shareImage: '' });
    expect(data(cleared.env).article.shareImage).toBeNull();
  });
});

describe('GET /og/p/<slug>/<route>', () => {
  it('draws the published article\'s card; the current version is cached for a year, others briefly', async () => {
    const a = await createArticle({ title: 'Cards', topic: 'Design', bodyMd: BODY });
    const pub = data((await publish(a.id, a.currentRevision.id)).env).article;
    const page = await loadPublishedArticle(pub.slug);
    const meta = articleRouteMetadata(page, 'default');
    const cardUrl = ((meta.openGraph as { images: Array<{ url: string }> }).images[0]).url;
    const version = new URL(cardUrl, ORIGIN).searchParams.get('v')!;

    const res = await getCard(pub.slug, 'article', `?v=${version}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('etag')).toBe(`"${version}"`);
    expect(isPng(await res.arrayBuffer())).toBe(true);

    expect((await getCard(pub.slug, 'article', '?v=old')).headers.get('cache-control')).toBe('public, max-age=300');
    expect((await getCard(pub.slug, 'article', '', { 'if-none-match': `"${version}"` })).status).toBe(304);
    expect((await getCard(pub.slug, 'tldr')).status).toBe(200);
  }, 30_000);

  it('a new share image gives the card a new address and draws the image', async () => {
    const a = await createArticle({ title: 'Cards', topic: 'Design', bodyMd: BODY });
    const pub = data((await publish(a.id, a.currentRevision.id)).env).article;
    const before = (articleRouteMetadata(await loadPublishedArticle(pub.slug), 'default').openGraph as { images: Array<{ url: string }> }).images[0].url;
    const png = await uploadImage('sample.png', 'image/png');
    expect((await patch(pub, { shareImage: png.url })).status).toBe(200);
    const after = (articleRouteMetadata(await loadPublishedArticle(pub.slug), 'default').openGraph as { images: Array<{ url: string }> }).images[0].url;
    expect(after).not.toBe(before);
    const plain = await (await getCard(pub.slug, 'article')).arrayBuffer();
    expect(isPng(plain)).toBe(true);
  }, 30_000);

  it('404s for drafts, unknown slugs and unknown routes', async () => {
    const draft = await createArticle({ title: 'Draft', topic: 'Design', bodyMd: BODY });
    expect((await getCard(draft.slug, 'article')).status).toBe(404);
    expect((await getCard('no-such-article', 'article')).status).toBe(404);
    const pub = data((await publish(draft.id, draft.currentRevision.id)).env).article;
    expect((await getCard(pub.slug, 'deck')).status).toBe(404);
    expect((await getCard(pub.slug, 'default')).status).toBe(404);
  });
});

describe('GET /og/site', () => {
  it('draws the site card from the wordmark and tagline', async () => {
    const res = await siteCardRoute(new Request(`${ORIGIN}/og/site`));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(isPng(await res.arrayBuffer())).toBe(true);
  }, 30_000);
});

describe('GET /og/email (SMA-153)', () => {
  it('draws the email masthead; the address the emails use is cached for a year', async () => {
    const { getCurrentSite } = await import('@/server/site/current');
    const site = await getCurrentSite();
    const res = await emailMastheadRoute(new Request(`${ORIGIN}${emailMastheadPath({ wordmark: site.wordmark })}`));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(res.headers.get('etag')).toBe(`"${emailMastheadVersion({ wordmark: site.wordmark })}"`);
    expect(isPng(await res.arrayBuffer())).toBe(true);
  }, 30_000);
});
