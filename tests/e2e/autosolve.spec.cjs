const { test, expect } = require('@playwright/test');

async function openBlankNote(page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const field = page.locator('#equations');
  if (!(await field.isVisible())) await page.locator('#home-new-note').click();
  await expect(field).toBeVisible();
  await expect.poll(() => field.evaluate(el => Boolean(el.engine || window.MathfieldElement))).toBe(true);
  return field;
}

async function enterRows(field, rows) {
  await field.click();
  for (let index = 0; index < rows.length; index += 1) {
    await field.pressSequentially(rows[index]);
    if (index < rows.length - 1) await field.press('Enter');
  }
}

async function expectLatex(field, pattern) {
  await expect.poll(() => field.evaluate(el => el.value)).toMatch(pattern);
}

async function enterPolynomialAndCommand(field, prefix, exponent, suffix, command) {
  await field.click();
  await field.pressSequentially(`${prefix}^${exponent}`);
  await field.press('ArrowRight'); // leave the MathLive exponent before typing the remaining polynomial
  await field.pressSequentially(suffix);
  await field.press('Enter');
  await field.pressSequentially(command);
}

test('keyboard workflow: equation → y= → Enter → == inserts symbolic result', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const field = await openBlankNote(page);
  await enterRows(field, ['x+y=21', 'y=', '==']);
  await expectLatex(field, /y=21\s*[-−]\s*x/);
  expect(errors).toEqual([]);
});

test('cursor navigation after y= does not disable the next-row solve trigger', async ({ page }) => {
  const field = await openBlankNote(page);
  await field.click();
  await field.pressSequentially('x+y=21');
  await field.press('Enter');
  await field.pressSequentially('y=');
  await field.press('ArrowUp');
  await field.press('ArrowDown');
  await field.press('Enter');
  await field.pressSequentially('==');
  await expectLatex(field, /y=21\s*[-−]\s*x/);
});

test('pressing Enter from the equation row after entering y= still reaches its solve trigger', async ({ page }) => {
  const field = await openBlankNote(page);
  await field.click();
  await field.pressSequentially('x+y=21');
  await field.press('Enter');
  await field.pressSequentially('y=');
  await field.press('ArrowUp');
  await field.press('Enter');
  await field.pressSequentially('==');
  await expectLatex(field, /y=21\s*[-−]\s*x/);
});

const linearCases = [
  ['2x+3y=12', /y=4-\\frac\{2x\}\{3\}/],
  ['-3x+2y=8', /y=\\frac\{3x\}\{2\}\+4/],
  ['5x-4y=7', /y=\\frac\{5x\}\{4\}-\\frac\{7\}\{4\}/],
  ['7x+7y=0', /y=-x/],
  ['0x+5y=15', /y=3/],
  ['9x-2y=-11', /y=\\frac\{9x\}\{2\}\+\\frac\{11\}\{2\}/],
  ['3x+8y=1', /y=\\frac\{1\}\{8\}-\\frac\{3x\}\{8\}/]
];

for (const [equation, expected] of linearCases) {
  test(`keyboard solve-for case: ${equation}`, async ({ page }) => {
    const field = await openBlankNote(page);
    await enterRows(field, [equation, 'y=', '==']);
    await expectLatex(field, expected);
  });
}

test('ambiguous equation reports no unique result and leaves the note unchanged', async ({ page }) => {
  const field = await openBlankNote(page);
  await enterRows(field, ['x+y=21', '==']);
  await expect(page.locator('#autosolve-feedback')).toContainText(/solution/i);
  await expectLatex(field, /x\+y=21/);
  await expectLatex(field, /==/);
  await expectLatex(field, /^(?!.*y=3)/);
});

test('explicit SOLVE command isolates a single variable', async ({ page }) => {
  const field = await openBlankNote(page);
  await enterRows(field, ['3x=78', '=SOLVE']);
  await expectLatex(field, /x=26/);
});

test('MIDT command returns factors for a quadratic', async ({ page }) => {
  const field = await openBlankNote(page);
  await enterPolynomialAndCommand(field, 'x', '2', '-5x+6', '=MIDT');
  await expectLatex(field, /\(x-2\)\(x-3\)/);
});

test('POLYN command returns roots for a quartic', async ({ page }) => {
  const field = await openBlankNote(page);
  await field.click();
  await field.pressSequentially('x^4');
  await field.press('ArrowRight');
  await field.pressSequentially('-5x^2');
  await field.press('ArrowRight');
  await field.pressSequentially('+4');
  await field.press('Enter');
  await field.pressSequentially('=POLYN');
  await expectLatex(field, /x=-2.*x=-1.*x=1.*x=2/);
});

test('decimal trigger .== returns a decimal answer', async ({ page }) => {
  const field = await openBlankNote(page);
  await field.click();
  await field.pressSequentially('2/3');
  await field.press('ArrowRight'); // exit the fraction before typing the decimal trigger
  await field.pressSequentially('.==');
  await expectLatex(field, /htmlId\{autosolve-answer\}\{=0\.67\}/);
});

