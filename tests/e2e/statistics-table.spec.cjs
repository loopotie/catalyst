const { test, expect } = require('@playwright/test');

async function openBlankNote(page) {
  await page.goto('/');
  for (let attempt = 0; attempt < 4; attempt++) {
    try { await page.evaluate(() => localStorage.clear()); break; }
    catch (_) { await page.waitForLoadState('load'); }
  }
  await page.reload();
  await page.waitForLoadState('load');
  const field = page.locator('#equations');
  if (!(await field.isVisible())) await page.locator('#home-new-note').click();
  await expect(field).toBeVisible();
  await expect.poll(() => field.evaluate(el => Boolean(el.engine || window.MathfieldElement))).toBe(true);
  return field;
}

const value = field => field.evaluate(el => el.value);

async function insertWizard(field) {
  await field.click();
  await field.pressSequentially('=INSERT(statistics)');
  await expect.poll(() => value(field)).toContain('=First?');
}

async function answer(field, text) {
  if (text !== null) await field.pressSequentially(String(text));
  await field.press('Space');
}

const cellTexts = (page, index) => page.locator('.statstable-card tbody tr').nth(index).locator('td')
  .evaluateAll(cells => cells.map(cell => {
    const input = cell.querySelector('input');
    if (input) return input.value;
    const math = cell.querySelector('math-span');
    return math ? (math.getAttribute('aria-label') || math.textContent) : cell.textContent.trim();
  }));

test('=INSERT builds an interactive statistics table that survives reloads', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const field = await openBlankNote(page);

  await insertWizard(field);
  await answer(field, 10);
  await expect.poll(() => value(field)).toContain('=Final?');
  await answer(field, 50);
  await expect.poll(() => value(field)).toContain('=Interval?');
  await answer(field, 5);

  const card = page.locator('.statstable-card');
  await expect(card).toBeVisible();
  await expect(card.locator('table.stats-table')).toBeVisible();
  await expect(card.locator('thead th')).toHaveCount(6);
  await expect(card.locator('thead')).toContainText('u_i=\\frac{x_i-27.5}{5}');
  await expect(card.locator('tbody tr:not(.stats-total-row)')).toHaveCount(8);
  await expect(card.locator('input.stats-freq')).toHaveCount(8);
  expect(await cellTexts(page, 0)).toEqual(['10–15', '', 'empty', 'empty', 'empty', 'empty']);

  // Enter moves through the frequency inputs.
  await card.locator('input.stats-freq').first().click();
  await card.locator('input.stats-freq').first().fill('3');
  await card.locator('input.stats-freq').first().press('Enter');
  await expect(card.locator('input.stats-freq').nth(1)).toBeFocused();
  await card.locator('input.stats-freq').nth(1).fill('5');
  await page.waitForTimeout(250);
  expect(await cellTexts(page, 0)).toEqual(['10–15', '3', '12.5', '-3', '-9', '37.5']);
  expect(await cellTexts(page, 1)).toEqual(['15–20', '5', '17.5', '-2', '-10', '87.5']);
  expect(await cellTexts(page, 8)).toEqual(['Total', '8', '', '', '-19', '125']);

  // Reload restores the widget and its values.
  await page.evaluate(() => localStorage.setItem('math-notepad-no-homepage-v1', 'true'));
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForLoadState('load');
  await expect(page.locator('.statstable-card')).toBeVisible();
  await expect.poll(() => page.locator('.statstable-card input.stats-freq').evaluateAll(inputs => inputs.map(input => input.value))).toEqual(['3', '5', '', '', '', '', '', '']);
  expect(await cellTexts(page, 0)).toEqual(['10–15', '3', '12.5', '-3', '-9', '37.5']);
  expect(await cellTexts(page, 8)).toEqual(['Total', '8', '', '', '-19', '125']);

  // Deleting the widget persists too.
  await page.locator('.statstable-remove').click();
  await expect(page.locator('.statstable-card')).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForLoadState('load');
  await expect(page.locator('.statstable-card')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('skipping First asks Range, and skipping everything builds the defaults table', async ({ page }) => {
  const field = await openBlankNote(page);
  await insertWizard(field);
  await field.press('Space');
  await expect.poll(() => value(field)).toContain('=Range?');

  // Skip Range and Interval as well.
  await field.press('Space');
  await expect.poll(() => value(field)).toContain('=Interval?');
  await field.press('Space');
  await expect.poll(() => value(field)).toContain('\\text{(defaults: 0-10, h=1)}');
  await expect(page.locator('.statstable-card table.stats-table')).toBeVisible();
  await expect(page.locator('.statstable-card caption')).toContainText('Table 1 · 0–10 · h=1');
});
