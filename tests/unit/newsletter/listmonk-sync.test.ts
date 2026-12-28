import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SenderSubscriber } from '@/server/newsletter/sender';

// blog0 shares its Listmonk with mail0: a person can be on other lists there and carry attributes blog0 did
// not write. A sync must leave both alone. The fake below does what Listmonk v5.1.0 does with the requests
// (seen on the real one; tests/integration/newsletter-listmonk.test.ts repeats the main case there).

vi.mock('@/server/log', () => {
  const noop = () => undefined;
  return { log: { debug: noop, info: noop, warn: noop, error: noop }, maskEmail: (e: string) => e };
});

const { Secret } = await import('@/server/config');
const { ListmonkSender } = await import('@/server/newsletter/sender');

const BLOG0 = 3;
const LOCAL = 4;
const OTHER = 5;
const EMAIL = 'reader@example.org';
const PUT = 'PUT /api/subscribers/7';
const ADD = 'PUT /api/subscribers/lists';

type Status = 'confirmed' | 'unconfirmed' | 'unsubscribed';
interface Row {
  id: number;
  email: string;
  name: string;
  status: string;
  attribs: Record<string, unknown>;
  updated_at: string;
  lists: Array<{ id: number; subscription_status: Status; subscription_updated_at: string }>;
}
interface Body {
  email: string;
  name: string;
  status: string;
  attribs: Record<string, unknown>;
  lists?: number[];
  preconfirm_subscriptions?: boolean;
}

const OLD = '2026-01-01T00:00:00Z';
const on = (id: number, subscription_status: Status) => ({ id, subscription_status, subscription_updated_at: OLD });

let row: Row | null = null;
const writes: Array<{ call: string; body: Record<string, unknown> }> = [];

/** Status of each list the person is on. */
const memberships = () => Object.fromEntries(row!.lists.map((l) => [l.id, l.subscription_status]));

beforeEach(() => {
  row = null;
  writes.length = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const call = `${init.method} ${new URL(url).pathname}`;
    const json = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (call === 'GET /api/subscribers') return json({ results: row === null ? [] : [row], total: row === null ? 0 : 1 });
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    writes.push({ call, body });
    if (call === ADD) {
      const { target_list_ids: ids, status } = body as { target_list_ids: number[]; status: Status };
      row!.lists = [...row!.lists.filter((l) => !ids.includes(l.id)), ...ids.map((id) => on(id, status))];
      return json(true);
    }
    const b = body as unknown as Body;
    const added: Status = b.status === 'blocklisted' ? 'unsubscribed' : b.preconfirm_subscriptions === true ? 'confirmed' : 'unconfirmed';
    const before = new Map((row?.lists ?? []).map((l) => [l.id, l.subscription_status]));
    row = {
      id: 7,
      email: b.email,
      name: b.name,
      status: b.status,
      attribs: b.attribs,
      updated_at: OLD,
      // Lists that are not named are deleted. A named one keeps `confirmed` / `unsubscribed`; `unconfirmed` is set anew.
      lists: (b.lists ?? []).map((id) => {
        const was = before.get(id);
        return on(id, b.status !== 'blocklisted' && (was === 'confirmed' || was === 'unsubscribed') ? was : added);
      }),
    };
    return json(row);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const sender = () => new ListmonkSender({ url: 'http://listmonk.test:9000', apiUser: 'blog0', apiToken: new Secret('tok'), listId: BLOG0 });

const attribs: SenderSubscriber['attribs'] = {
  blog0_subscriber_id: 'sub-1',
  blog0_unsubscribe_url: 'https://blog.test/newsletter/unsubscribe?t=1',
  blog0_consent_line: 'You signed up on 1 Oct 2026.',
  consent_version: 'v1',
  consented_at: '2026-10-01T10:00:00.000Z',
  confirmed_at: '2026-10-02T10:00:00.000Z',
  signup_source_url: null,
};
const MAIL0 = { mail0_consent_basis: 'asked at the 2026 meetup', mail0_import_id: '6f0c', city: 'Pune' };

const reader = (overrides: Partial<SenderSubscriber> = {}): SenderSubscriber => ({ subscriberId: 'sub-1', email: EMAIL, name: 'Reader', status: 'enabled', attribs, ...overrides });
const person = (overrides: Partial<Row> = {}): Row => ({ id: 7, email: EMAIL, name: 'Reader', status: 'enabled', attribs: { ...attribs, ...MAIL0 }, updated_at: OLD, lists: [on(BLOG0, 'confirmed')], ...overrides });

describe('ListmonkSender.syncSubscriber leaves what is not blog0\'s alone', () => {
  it('names every list the person is on, keeps their status and the other attributes; a second sync writes nothing', async () => {
    row = person({ attribs: { ...MAIL0, ...attribs, blog0_consent_line: 'old line' }, lists: [on(LOCAL, 'confirmed'), on(OTHER, 'unsubscribed'), on(BLOG0, 'confirmed')] });
    expect(await sender().syncSubscriber(reader())).toEqual({ providerId: '7', changed: true });
    expect(writes.map((w) => w.call)).toEqual([PUT]);
    expect(writes[0]!.body.lists).toEqual([LOCAL, OTHER, BLOG0]);
    expect(writes[0]!.body.attribs).toEqual({ ...MAIL0, ...attribs });
    expect(memberships()).toEqual({ [LOCAL]: 'confirmed', [OTHER]: 'unsubscribed', [BLOG0]: 'confirmed' });

    expect(await sender().syncSubscriber(reader())).toEqual({ providerId: '7', changed: false });
    expect(writes).toHaveLength(1);
  });

  it('a person imported by mail0 who signs up in blog0: only blog0\'s list is added, confirmed', async () => {
    row = person({ attribs: MAIL0, lists: [on(LOCAL, 'confirmed')] });
    expect((await sender().syncSubscriber(reader())).changed).toBe(true);
    expect(writes.map((w) => w.call)).toEqual([PUT, ADD]);
    expect(writes[1]!.body).toEqual({ ids: [7], action: 'add', target_list_ids: [BLOG0], status: 'confirmed' });
    expect(row.attribs).toEqual({ ...MAIL0, ...attribs });
    expect(memberships()).toEqual({ [LOCAL]: 'confirmed', [BLOG0]: 'confirmed' });
    expect((await sender().syncSubscriber(reader())).changed).toBe(false);
  });

  it('never confirms another list the person has not confirmed', async () => {
    row = person({ attribs: MAIL0, lists: [on(OTHER, 'unconfirmed'), on(BLOG0, 'unconfirmed')] });
    expect((await sender().syncSubscriber(reader())).changed).toBe(true);
    expect(memberships()).toEqual({ [OTHER]: 'unconfirmed', [BLOG0]: 'confirmed' });
  });

  it('other lists and attributes alone are no difference: nothing is written', async () => {
    row = person({ lists: [on(BLOG0, 'confirmed'), on(LOCAL, 'unsubscribed')] });
    expect(await sender().syncSubscriber(reader())).toEqual({ providerId: '7', changed: false });
    expect(writes).toEqual([]);
  });

  it('removes a blog0 attribute that blog0 no longer has, and only that', async () => {
    row = person({ attribs: { ...attribs, ...MAIL0, blog0_old: 'x' } });
    expect((await sender().syncSubscriber(reader())).changed).toBe(true);
    expect(row.attribs).toEqual({ ...attribs, ...MAIL0 });
    expect((await sender().syncSubscriber(reader())).changed).toBe(false);
  });

  it('unsubscribing in blog0 and consenting again: enabled, on blog0\'s list only, attributes kept, blog0\'s mark gone', async () => {
    row = person({ lists: [on(LOCAL, 'confirmed'), on(OTHER, 'unsubscribed'), on(BLOG0, 'confirmed')] });
    expect(await sender().removeSubscriber(EMAIL)).toEqual({ changed: true });
    expect(row.status).toBe('blocklisted');
    expect(row.attribs).toEqual({ ...attribs, ...MAIL0, blog0_blocklisted_at: expect.any(String) });
    // Listmonk itself unsubscribes a blocklisted person from every list; the rows stay.
    expect(memberships()).toEqual({ [LOCAL]: 'unsubscribed', [OTHER]: 'unsubscribed', [BLOG0]: 'unsubscribed' });

    expect(await sender().syncSubscriber(reader())).toEqual({ providerId: '7', changed: true });
    expect(row.status).toBe('enabled');
    expect(row.attribs).toEqual({ ...attribs, ...MAIL0 });
    expect(memberships()).toEqual({ [LOCAL]: 'unsubscribed', [OTHER]: 'unsubscribed', [BLOG0]: 'confirmed' });
  });

  it('a new person is created on blog0\'s list, confirmed, in one request', async () => {
    expect(await sender().syncSubscriber(reader())).toEqual({ providerId: '7', changed: true });
    expect(writes).toEqual([
      { call: 'POST /api/subscribers', body: { email: EMAIL, name: 'Reader', status: 'enabled', lists: [BLOG0], attribs, preconfirm_subscriptions: true } },
    ]);
  });
});
