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

// The gallery (spec/b0html/examples/gallery.html) uses every v1 component; each one is driven here.
test.describe('gallery: every component works', () => {
  test.beforeEach(async ({ page }) => {
    await open(page, example('gallery.html'));
    await expect(page.locator('.b0dev__status')).toHaveAttribute('data-ok', 'true');
  });

  test('slider, choice, toggle, b0-value, b0-calc and data-b0-when', async ({ page }) => {
    const drink = page.locator('strong.b0-hl b0-value');
    await expect(drink).toHaveText('12.7');
    await page.locator('b0-slider[name="room"] input[type=range]').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('b0-slider[name="room"] output')).toHaveText('22');
    await expect(drink).not.toHaveText('12.7');

    await page.getByRole('radio', { name: 'Paper' }).click();
    await expect(page.getByRole('radio', { name: 'Paper' })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('ArrowRight'); // keyboard moves within the choice
    await expect(page.getByRole('radio', { name: 'Insulated steel' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    const lidText = page.locator('p[data-b0-when="lid"]');
    await expect(lidText).toBeHidden();
    await page.getByRole('switch', { name: 'Lid on' }).click();
    await expect(page.getByRole('switch', { name: 'Lid on' })).toHaveAttribute('aria-checked', 'true');
    await expect(lidText).toBeVisible();
  });

  test('line chart: series appear by data-b0-when, the mark moves, hover and keys show the tooltip', async ({
    page,
  }) => {
    const chart = page.locator('b0-chart').first();
    await expect(chart.locator('.b0-chart__legend')).toBeHidden();
    const mark0 = await chart.locator('.b0-chart__mark').getAttribute('x1');
    await page.getByRole('radio', { name: 'Paper' }).click();
    await expect(chart.locator('.b0-chart__legend')).toBeVisible();
    await expect(chart.locator('.b0-chart__legend')).toContainText('Ceramic, no lid');
    expect(await chart.locator('.b0-chart__mark').getAttribute('x1')).not.toBe(mark0);

    const svg = chart.locator('svg.b0-chart__svg');
    await svg.scrollIntoViewIfNeeded();
    const box = (await svg.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(chart.locator('.b0-chart__tip')).toBeVisible();
    await expect(chart.locator('.b0-chart__tip')).toContainText('Your cup:');
    await page.mouse.move(0, 0);
    await expect(chart.locator('.b0-chart__tip')).toBeHidden();
    await svg.focus();
    await page.keyboard.press('ArrowRight');
    await expect(chart.locator('.b0-chart__tip')).toBeVisible();
    // screen-reader table
    await expect(chart.locator('table.b0-sr caption')).toHaveText('Coffee temperature over the first hour');
  });

  test('steps with a stage that reacts', async ({ page }) => {
    const steps = page.locator('b0-steps');
    await expect(steps.locator('.b0-steps__status')).toHaveText('Step 1 of 3 · Evaporation');
    await expect(steps.getByRole('button', { name: 'Back' })).toBeDisabled();
    const wall = steps.locator('path[data-b0-class="b0-stroke-accent: mode == 2"]');
    await expect(wall).toHaveClass('b0-stroke-muted');
    await steps.getByRole('button', { name: 'Next' }).click();
    await expect(steps.locator('.b0-steps__status')).toHaveText('Step 2 of 3 · Through the wall');
    await expect(wall).toHaveClass('b0-stroke-accent');
    await steps.getByRole('button', { name: 'Step 3: Into the table' }).click();
    await expect(steps.getByRole('button', { name: 'Next' })).toBeDisabled();
    await expect(steps.locator('b0-step[label="Into the table"]')).toBeVisible();
    await expect(steps.locator('b0-step[label="Evaporation"]')).toBeHidden();
  });

  test('hotspots open, switch and close with Escape', async ({ page }) => {
    const lid = page.locator('b0-hotspot[label="Lid"]');
    await expect(lid).toBeHidden();
    await expect(page.locator('.b0-hs__pin')).toHaveCount(4);
    await page.getByRole('button', { name: '1: Lid' }).click();
    await expect(lid).toBeVisible();
    await page.getByRole('button', { name: '3: Wall' }).click();
    await expect(lid).toBeHidden();
    await expect(page.locator('b0-hotspot[label="Wall"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('b0-hotspot[label="Wall"]')).toBeHidden();
  });

  test('tabs with a named value; bar, scatter and area charts from data and series', async ({ page }) => {
    const tabs = page.locator('b0-tabs');
    await expect(tabs.locator('b0-tab[label="By cup"] rect.b0-fill-s1')).toHaveCount(4);
    await expect(tabs.locator('b0-tab[label="By cup"] .b0-chart__legend')).toContainText('Insulated steel'); // y-labels
    await expect(page.locator('p[data-b0-when="view == 2"]')).toBeHidden();
    await page.getByRole('tab', { name: 'Every reading' }).click();
    await expect(tabs.locator('b0-tab[label="Every reading"] circle.b0-fill-s1')).toHaveCount(9);
    await expect(page.locator('p[data-b0-when="view == 2"]')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'By drink' })).toHaveAttribute('aria-selected', 'true');
    // bars by category: horizontal, one row per text label, tooltip follows the row
    const byDrink = tabs.locator('b0-tab[label="By drink"] b0-chart');
    await expect(byDrink.locator('rect.b0-fill-s1')).toHaveCount(4);
    await expect(byDrink.locator('text.b0-chart__cat')).toHaveCount(4);
    await expect(byDrink.locator('text.b0-chart__cat').nth(1)).toHaveText('Filter coffee');
    await expect(byDrink.locator('text.b0-chart__cat').nth(2).locator('tspan')).toHaveText(['Latte (milk cools it', 'first)']); // long labels wrap to two lines
    const svg = byDrink.locator('svg.b0-chart__svg');
    await svg.scrollIntoViewIfNeeded();
    const box = (await svg.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.1);
    await expect(byDrink.locator('.b0-chart__tip')).toContainText('Espresso (small and thin)');
    await expect(byDrink.locator('.b0-chart__tip')).toContainText('minutes: 6');
    await svg.focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(byDrink.locator('.b0-chart__tip')).toContainText('Latte (milk cools it first)');
    await expect(byDrink.locator('table.b0-sr tbody td').first()).toHaveText('Espresso (small and thin)');

    await page.getByRole('tab', { name: 'Heat lost' }).click();
    await expect(tabs.locator('b0-tab[label="Heat lost"] path[fill-opacity="0.18"]')).toHaveCount(1);
  });

  test('compare, notes, reveal and play', async ({ page }) => {
    await expect(page.locator('.b0-side__label')).toHaveText(['Hot cup, cold room', 'Warm cup, warm room']);
    await expect(page.locator('.b0-note__label')).toHaveText(['The idea in one line', 'Careful']);

    const reveal = page.locator('b0-reveal');
    await expect(reveal.locator('.b0-reveal__body')).toBeVisible(); // `open`
    await reveal.getByRole('button', { name: 'Show the formula' }).click();
    await expect(reveal.locator('.b0-reveal__body')).toBeHidden();

    const minute = page.locator('tspan[data-b0-text="t"]');
    await expect(minute).toHaveText('0');
    await page.getByRole('button', { name: 'Play the first hour: play' }).click();
    await expect(minute).not.toHaveText('0');
    await page.getByRole('button', { name: 'Play the first hour: pause' }).click();
    await page.waitForTimeout(100); // the last frame's update lands
    const paused = await minute.textContent();
    await page.waitForTimeout(300);
    await expect(minute).toHaveText(paused!);
  });

  test('quizzes: single answer and multiple answers, with try again', async ({ page }) => {
    const single = page.locator('b0-quiz').first();
    await single.getByRole('button', { name: 'One at 50 °C' }).click();
    await expect(single.locator('.b0-quiz__result')).toHaveText('Not quite — the right answer is marked.');
    await expect(single.locator('b0-answer[correct]')).toHaveAttribute('data-state', 'correct');
    await single.getByRole('button', { name: 'Try again' }).click();
    await single.getByRole('button', { name: 'One at 90 °C' }).click();
    await expect(single.locator('.b0-quiz__result')).toHaveText('Correct.');

    const multi = page.locator('b0-quiz[multiple]');
    await multi.getByLabel('Putting a lid on').check();
    await multi.getByLabel('An insulated cup').check();
    await multi.getByRole('button', { name: 'Check' }).click();
    await expect(multi.locator('.b0-quiz__result')).toHaveText('Correct.');
  });

  test('b0-info: a small icon opens the explanation; Escape and a click elsewhere close it', async ({ page }) => {
    const info = page.locator('b0-info').first();
    const btn = info.getByRole('button', { name: 'About The gap' });
    await expect(info.locator('.b0-info__pop')).toBeHidden();
    const box = (await btn.boundingBox())!;
    expect(box.width).toBeLessThan(24); // a small icon, not a glyph in the text
    await btn.click();
    await expect(info.locator('.b0-info__pop')).toBeVisible();
    await expect(info.locator('.b0-info__pop')).toContainText('The gap');
    await expect(info.locator('.b0-info__pop')).toContainText('in degrees');
    await page.keyboard.press('Escape');
    await expect(info.locator('.b0-info__pop')).toBeHidden();
    await btn.click();
    await page.locator('h3').first().click();
    await expect(info.locator('.b0-info__pop')).toBeHidden();
  });

  test('in-page links open the hidden tab or step they point to', async ({ page }) => {
    await expect(page.locator('#by-drink')).toBeHidden();
    await page.getByRole('link', { name: 'the drink comparison' }).click();
    await expect(page.locator('#by-drink')).toBeVisible();
    await expect(page.getByRole('tab', { name: 'By drink' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#by-drink')).toBeInViewport();
    expect(new URL(page.url()).hash).toBe('#by-drink');

    await expect(page.locator('#table-loss')).toBeHidden();
    await page.getByRole('link', { name: 'how the table takes heat' }).click();
    await expect(page.locator('#table-loss')).toBeVisible();
    await expect(page.locator('b0-steps .b0-steps__status')).toHaveText('Step 3 of 3 · Into the table');
  });

  test('opened at #id, that part is shown', async ({ page }) => {
    await page.goto('http://author.test/explainer.html#by-drink');
    await expect(page.locator('#by-drink')).toBeVisible();
  });

  test('the preview shows the head blog0 adds, from <title> and the description', async ({ page }) => {
    await expect(page.locator('.b0dev__head h1')).toHaveText('Why your coffee goes cold the way it does');
    await expect(page.locator('.b0dev__head')).toContainText('added by blog0');
  });

  test('phone width: nothing overflows sideways', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
