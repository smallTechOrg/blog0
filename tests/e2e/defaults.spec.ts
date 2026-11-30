// SMA-64 (sub-topic), SMA-65 (TLDR is the default mode), SMA-68 (follow the OS theme live),
// SMA-70 (AI-generated label) — the reader- and editor-facing behaviour in a real browser.
import { expect, test } from '@playwright/test';

import { createArticleApi, originOf, publishApi, signIn } from './helpers/admin';

const SEEDED_WITH_DECK = 'humans-are-software';

test('SMA-65: an article link and a home-page card open the TLDR deck; /read and a paragraph link open Read; the old ?read redirects', async ({ page }) => {
  // the home-page card leads to the deck
  await page.goto('/');
  await page.locator(`a.post__link[href="/p/${SEEDED_WITH_DECK}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`/p/${SEEDED_WITH_DECK}$`));
  await expect(page.locator('.tdeck')).toBeVisible();

  // the plain article address is the deck too (a shared link, a reload)
  await page.goto(`/p/${SEEDED_WITH_DECK}`);
  await expect(page.locator('.tdeck')).toBeVisible();

  // closing it lands on Read at an explicit address, and a reload stays in Read
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(new RegExp(`/p/${SEEDED_WITH_DECK}/read$`));
  await page.reload();
  await expect(page.locator('.tdeck')).toHaveCount(0);
  await expect(page.locator('.readbody')).toBeVisible();

  // a shared paragraph link is for the paragraph: it opens Read, not the deck
  await page.goto(`/p/${SEEDED_WITH_DECK}#p-0000abcd`);
  await expect(page.locator('.readbody')).toBeVisible();
  await expect(page.locator('.tdeck')).toHaveCount(0);

  // a link shared with the old ?read address lands on /read (a permanent redirect)
  await page.goto(`/p/${SEEDED_WITH_DECK}?read`);
  await expect(page).toHaveURL(new RegExp(`/p/${SEEDED_WITH_DECK}/read$`));
  await expect(page.locator('.readbody')).toBeVisible();

  // the explicit deck address still works
  await page.goto(`/p/${SEEDED_WITH_DECK}/tldr`);
  await expect(page.locator('.tdeck')).toBeVisible();
});

test('SMA-64 / SMA-70: a sub-topic and the AI-generated label show on the page, the card, the archive and the footer', async ({ page }, testInfo) => {
  await signIn(page);
  const origin = originOf(testInfo);
  const article = await createArticleApi(page.request, origin, {
    title: 'Tagged walk',
    topic: 'Walks',
    bodyMd: 'A paragraph that is long enough to publish as the body of this article.',
  });

  await page.goto(`/admin/articles/${article.id}`);
  await page.getByLabel('Sub-topic (optional)').fill('Coastal');
  await page.getByText('Settings', { exact: true }).click();
  await page.getByLabel(/^AI-Crafted/).check();
  // the live preview shows both before saving
  const preview = page.getByRole('region', { name: 'Live preview' });
  await expect(preview.locator('.tag--sub')).toHaveText('Coastal');
  await expect(preview.locator('.tag--ai')).toHaveText('AI-Crafted');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.pubbar__state')).toHaveText(/Saved/);
  await publishApi(page.request, origin, article.id, article.currentRevision.id);

  // the public article (no deck → Read opens)
  await page.goto(`/p/${article.slug}`);
  await expect(page.locator('.readhead .tag').first()).toHaveText('Walks');
  await expect(page.locator('.readhead .tag--sub')).toHaveText('Coastal');
  await expect(page.locator('.readhead .tag--ai')).toHaveText('AI-Crafted');

  // the home card
  await page.goto('/');
  const card = page.locator('.post, .fcard').filter({ has: page.locator(`a[href="/p/${article.slug}"]`) }).first();
  await expect(card.locator('.tag--sub')).toHaveText('Coastal');
  await expect(card.locator('.tag--ai, .tag--human')).toHaveCount(0); // the authorship label is on the article page only

  // the archive: choosing the topic offers its sub-topics, and a sub-topic filters
  await page.goto('/archive?topic=Walks');
  const sub = page.getByRole('group', { name: 'Filter by sub-topic' });
  await expect(sub.getByRole('button', { name: 'Coastal' })).toBeVisible();
  await sub.getByRole('button', { name: 'Coastal' }).click();
  await expect(page).toHaveURL(/topic=Walks&sub=Coastal/);
  await expect(page.locator('.archive-row')).toHaveCount(1);
  await expect(page.getByText('1 article in Walks › Coastal, newest first.')).toBeVisible();

  // the footer lists it under its topic and links to the filtered archive
  await page.goto('/about');
  await page.getByRole('list', { name: 'Walks sub-topics' }).getByRole('button', { name: 'Coastal' }).click();
  await expect(page).toHaveURL(/\/archive\?topic=Walks&sub=Coastal/);
});

test('SMA-68: the theme follows the OS live until the visitor picks one; then their choice wins', async ({ browser }, testInfo) => {
  const context = await browser.newContext({ baseURL: originOf(testInfo), colorScheme: 'light' });
  const page = await context.newPage();
  const theme = () => page.locator('html').getAttribute('data-theme');

  await page.goto('/about');
  expect(await theme()).toBe('light');
  await page.emulateMedia({ colorScheme: 'dark' }); // the OS flips (e.g. at sunset)
  await expect.poll(theme).toBe('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(theme).toBe('light');

  // the visitor picks with the toggle: remembered, and the OS no longer drives the page
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  expect(await theme()).toBe('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.emulateMedia({ colorScheme: 'light' });
  expect(await theme()).toBe('dark');
  await page.reload();
  expect(await theme()).toBe('dark');
  await context.close();
});

test('SMA-49: an article that opens on its deck shows the deck at once — no typewriter, no fade-in over Read', async ({ page }) => {
  // the plain address (deck by default): the pre-paint typing mark is lifted while the HTML parses
  await page.goto(`/p/${SEEDED_WITH_DECK}`, { waitUntil: 'commit' });
  const deck = page.locator('.tdeck');
  await expect(deck).toBeVisible();
  await expect(deck).toHaveClass(/tdeck--arrived/);
  expect(await deck.evaluate((el) => getComputedStyle(el).opacity)).toBe('1'); // no fade from 0
  expect(await page.evaluate(() => document.documentElement.dataset.typing ?? null)).toBeNull();
  await expect(deck.locator('.tdeck__big')).toHaveText(/\S/);

  // closing it shows Read without typing it in; opening it again from the capsule slides it in
  await page.keyboard.press('Escape');
  await expect(page.locator('.readbody')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.typing ?? null)).toBeNull();
  await page.locator('.modedock').getByRole('tab', { name: /^TLDR/ }).click();
  await expect(page.locator('.tdeck')).not.toHaveClass(/tdeck--arrived/);

  // Read asked for explicitly still types in, as before
  await page.goto(`/p/${SEEDED_WITH_DECK}/read`, { waitUntil: 'commit' });
  await expect(page.locator('.readbody')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.typing ?? null)).toBe('1');
});
