// The author's view: an example file opened from disk loads the runtime, shows the dev bar's
// verdict, and its controls work (spec/capabilities/html-mode.md → Success Criteria).
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

const ROOT = process.cwd();
const RUNTIME_URL = 'https://blog0.smalltech.in/b0/v1/runtime.js';
const RUNTIME = readFileSync(path.join(ROOT, 'public', 'b0', 'v1', 'runtime.js'), 'utf8');
const example = (name: string) => readFileSync(path.join(ROOT, 'spec', 'b0html', 'examples', name), 'utf8');

/** Serves `html` as a page on an http origin, with the runtime URL answered from the built file. */
async function open(page: Page, html: string): Promise<void> {
  await page.route(RUNTIME_URL, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: RUNTIME }));
  await page.route('http://author.test/explainer.html', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: html }));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://author.test/explainer.html');
  await expect(page.locator('.b0dev__status')).toBeVisible();
  expect(errors).toEqual([]);
}

test('compound interest: ✓, the slider updates the sentence and the chart', async ({ page }) => {
  await open(page, example('compound-interest.html'));
  await expect(page.locator('.b0dev__status')).toHaveAttribute('data-ok', 'true');
  await expect(page.locator('.b0dev__status')).toHaveText(/Follows the format/);

  const final = page.locator('strong.b0-hl b0-value');
  const before = await final.textContent();
  expect(before).toMatch(/^\$[\d,]+$/);
  const path0 = await page.locator('b0-chart path').first().getAttribute('d');

  const years = page.locator('b0-slider[name="years"] input[type=range]');
  await years.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(final).not.toHaveText(before!);
  await expect(page.locator('b0-slider[name="years"] output')).toHaveText('32');
  expect(await page.locator('b0-chart path').first().getAttribute('d')).not.toBe(path0);

  // the toggle shows the simple-interest sentence and the second series
  await expect(page.locator('p[data-b0-when="simple"]')).toBeHidden();
  await page.getByRole('switch', { name: 'Compare with simple interest' }).click();
  await expect(page.locator('p[data-b0-when="simple"]')).toBeVisible();
  await expect(page.locator('.b0-chart__legend')).toContainText('Simple');

  // quiz: the right answer is marked
  await page.locator('b0-answer[correct] .b0-answer__btn').click();
  await expect(page.locator('.b0-quiz__result')).toHaveText('Correct.');
});

test('binary search: Next moves to step 2 and the mid pointer appears', async ({ page }) => {
  await open(page, example('binary-search.html'));
  await expect(page.locator('.b0dev__status')).toHaveAttribute('data-ok', 'true');
  const pointer = page.locator('g[data-b0-when="step > 1"]');
  await expect(pointer).toBeHidden();
  await expect(page.locator('.b0-steps__status')).toHaveText('Step 1 of 4 · Start');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('.b0-steps__status')).toHaveText('Step 2 of 4 · Check the middle');
  await expect(pointer).toBeVisible();
  await expect(pointer).toHaveAttribute('transform', 'translate(216 0)');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(pointer).toHaveAttribute('transform', 'translate(336 0)');

  // choice + compare
  await page.getByRole('radio', { name: '1,000,000' }).click();
  await expect(page.locator('b0-side').nth(1).locator('b0-value')).toHaveText('20');

  // tabs
  await page.getByRole('tab', { name: 'As code' }).click();
  await expect(page.locator('b0-tab[label="As code"]')).toBeVisible();
  await expect(page.locator('b0-tab[label="In plain words"]')).toBeHidden();
});

test('a <script> in the file is listed as B0_ELEMENT_NOT_ALLOWED', async ({ page }) => {
  const bad = example('starter.html').replace('</b0-doc>', '<script>window.hacked = 1</script>\n</b0-doc>');
  await open(page, bad);
  await expect(page.locator('.b0dev__status')).toHaveAttribute('data-ok', 'false');
  await expect(page.locator('.b0dev__list li[data-code="B0_ELEMENT_NOT_ALLOWED"]')).toHaveCount(1);
});

test('the theme switch flips data-theme on <html>', async ({ page }) => {
  await open(page, example('starter.html'));
  const html = page.locator('html');
  await expect(html).not.toHaveAttribute('data-theme', /.+/);
  await page.locator('.b0dev__theme button[data-value="dark"]').click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe('rgb(28, 27, 24)');
  await page.locator('.b0dev__theme button[data-value="light"]').click();
  await expect(html).toHaveAttribute('data-theme', 'light');
});
