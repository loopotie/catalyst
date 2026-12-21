const { test, expect } = require('@playwright/test');

async function startNote(page) {
  await page.goto('/');
  await page.waitForTimeout(500);
  if (await page.locator('#home-new-note').isVisible().catch(() => false)) await page.locator('#home-new-note').click();
  await page.waitForTimeout(300);
}

async function openAutoDraw(page) {
  await page.locator('[data-glisse-for="auto-draw-sidebar"]:not([inert])').first().click();
  await page.waitForTimeout(150);
}

async function chooseShape(page, category, shape) {
  if (category) await page.locator('.auto-draw-type-choice', { hasText: category }).click();
  await page.locator('[data-glisse-for="auto-draw-chooser-choose"]').click();
  await page.waitForTimeout(100);
  if (shape) await page.locator('.auto-draw-type-choice', { hasText: shape }).click();
  await page.locator('[data-glisse-for="auto-draw-chooser-choose"]').click();
  await page.waitForTimeout(300);
}

async function addShapeTab(page, category, shape) {
  await page.locator('[data-glisse-for="auto-draw-new-tab"]').click();
  await page.waitForTimeout(100);
  await chooseShape(page, category, shape);
}

async function tabIds(page) {
  return page.locator('.auto-draw-tab').evaluateAll(elements => elements.map(element => element.dataset.tabId));
}

function pathFor(page, id) {
  return page.locator(`#auto-draw-workspace-dialog .auto-shape-instance[data-tab-id="${id}"] path`).first();
}

async function dragBy(page, start, delta, steps = 6) {
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + delta.x, start.y + delta.y, { steps });
}

test('Auto Draw chooser, tabs, validation, one scene card, and persistence', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await startNote(page);
  await openAutoDraw(page);
  await expect(page.locator('#auto-draw-chooser-dialog')).toHaveJSProperty('open', true);
  await expect(page.locator('.auto-draw-type-choice')).toHaveCount(4);
  await page.locator('[data-glisse-for="auto-draw-chooser-choose"]').click();
  await page.locator('#auto-draw-shape-search').fill('equilateral');
  await expect(page.locator('.auto-draw-type-choice')).toHaveCount(1);
  await page.locator('.auto-draw-type-choice').click();
  await page.locator('[data-glisse-for="auto-draw-chooser-choose"]').click();
  await expect(page.locator('#auto-draw-workspace-dialog')).toHaveJSProperty('open', true);
  await page.locator('#auto-draw-dimension-fields input').first().fill('5');
  await page.waitForTimeout(250);
  expect(await page.locator('#auto-draw-canvas > *').count()).toBeGreaterThan(0);
  expect(await page.locator('#auto-draw-label-layer .auto-draw-label').count()).toBeGreaterThan(0);
  expect(await page.locator('#auto-draw-measurements .auto-measure-row').count()).toBeGreaterThan(0);

  await addShapeTab(page, 'Quadrilateral', 'Square');
  await expect(page.locator('#auto-draw-tabs .auto-draw-tab')).toHaveCount(2);
  await page.locator('#auto-draw-dimension-fields input').first().fill('4');
  await page.waitForTimeout(250);
  await expect(page.locator('#auto-draw-workspace-dialog .auto-shape-instance')).toHaveCount(2);
  await expect(page.locator('#auto-draw-show-side')).toBeDisabled();
  await expect(page.locator('#auto-draw-label-limit-note')).toBeVisible();
  await page.locator('.auto-draw-tab-switch').first().click();
  await expect(page.locator('#auto-draw-dimension-fields input').first()).toHaveValue('5');
  await expect(page.locator('#auto-draw-workspace-dialog .auto-shape-instance')).toHaveCount(2);
  await page.locator('.auto-draw-tab-switch').nth(1).click();
  await page.locator('#auto-draw-dimension-fields input').nth(1).fill('999');
  await page.waitForTimeout(250);
  await expect(page.locator('#auto-draw-error')).not.toBeEmpty();
  await page.locator('#auto-draw-dimension-fields input').nth(1).fill('');
  await page.waitForTimeout(250);
  await page.locator('[data-glisse-for="auto-draw-add-note"]').click();
  await page.waitForTimeout(500);
  await expect(page.locator('.autodraw-card')).toHaveCount(1);
  await expect(page.locator('.autodraw-card .auto-shape-instance')).toHaveCount(2);
  expect(await page.locator('.autodraw-card .auto-draw-scene-shape-measurements').count()).toBeGreaterThanOrEqual(2);

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await expect(page.locator('.autodraw-card')).toHaveCount(1);
  await expect(page.locator('.autodraw-card .auto-shape-instance')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('shape snapping merges a shared corner, drags rigidly, and closes one tab only', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await startNote(page);
  await openAutoDraw(page);
  await chooseShape(page, 'Triangle', 'Equilateral triangle');
  await page.locator('#auto-draw-dimension-fields input').first().fill('5');
  await page.waitForTimeout(250);
  await addShapeTab(page, 'Quadrilateral', 'Square');
  await page.locator('#auto-draw-dimension-fields input').first().fill('4');
  await page.waitForTimeout(300);

  const ids = await tabIds(page);
  const squareBefore = await pathFor(page, ids[1]).getAttribute('d');
  const triangleBox = await pathFor(page, ids[0]).boundingBox();
  const triangleVertices = JSON.parse(await page.locator(`#auto-draw-workspace-dialog .auto-shape-instance[data-tab-id="${ids[0]}"]`).getAttribute('data-vertices'));
  const squareVertices = JSON.parse(await page.locator(`#auto-draw-workspace-dialog .auto-shape-instance[data-tab-id="${ids[1]}"]`).getAttribute('data-vertices'));
  let pair = null;
  for (const source of triangleVertices) for (const target of squareVertices) {
    const distance = Math.hypot(target[0] - source[0], target[1] - source[1]);
    if (!pair || distance < pair.distance) pair = { source, target, distance };
  }
  const source = { x: pair.source[0], y: pair.source[1] }, target = { x: pair.target[0], y: pair.target[1] };
  const widthBefore = triangleBox.width, heightBefore = triangleBox.height;
  const start = { x: triangleBox.x + triangleBox.width / 2, y: triangleBox.y + triangleBox.height / 2 };
  const delta = { x: target.x - source.x, y: target.y - source.y };
  await dragBy(page, start, delta);
  await page.waitForTimeout(150);
  await expect(page.locator('.auto-draw-snap-cue')).toHaveCount(1);
  const snapTarget = await page.locator('.auto-draw-snap-cue').getAttribute('data-snap-target');
  expect(snapTarget).toBeTruthy();
  await page.mouse.move(start.x + delta.x + 3, start.y + delta.y + 3, { steps: 2 });
  await page.waitForTimeout(150);
  expect(await page.locator('.auto-draw-snap-cue').getAttribute('data-snap-target')).toBe(snapTarget);
  await page.mouse.up();
  await page.waitForTimeout(300);

  await expect(page.locator('.auto-draw-snap-cue')).toHaveCount(0);
  await expect(page.locator('.auto-draw-scene-vertex-label[data-member-count="2"]')).toHaveCount(1);
  expect(await pathFor(page, ids[1]).getAttribute('d')).toBe(squareBefore);
  const triangleAfter = await pathFor(page, ids[0]).boundingBox();
  expect(Math.abs(triangleAfter.width - widthBefore)).toBeLessThan(1);
  expect(Math.abs(triangleAfter.height - heightBefore)).toBeLessThan(1);
  await expect(page.locator('#auto-draw-dimension-fields input').first()).toHaveValue('5');
  await expect(page.locator('#auto-draw-workspace-dialog .widget-resize-handle')).toHaveCount(0);
  expect(await page.evaluate(() => [...document.querySelectorAll('#auto-draw-canvas-wrap *')].filter(element => /resize/.test(getComputedStyle(element).cursor)).length)).toBe(0);

  page.once('dialog', dialog => dialog.accept());
  await page.locator('.auto-draw-tab').first().locator('.auto-draw-tab-close').click();
  await page.waitForTimeout(350);
  await expect(page.locator('#auto-draw-tabs .auto-draw-tab')).toHaveCount(1);
  await expect(page.locator('.auto-shape-instance')).toHaveCount(1);
  await expect(page.locator('#auto-draw-workspace-dialog')).toHaveJSProperty('open', true);
  expect(errors).toEqual([]);
});

test('a vertex snapped to another edge gets one T-junction label without a long leader', async ({ page }) => {
  await startNote(page);
  await openAutoDraw(page);
  await chooseShape(page, 'Triangle', 'Equilateral triangle');
  await page.locator('#auto-draw-dimension-fields input').first().fill('5');
  await page.waitForTimeout(250);
  await addShapeTab(page, 'Quadrilateral', 'Square');
  await page.locator('#auto-draw-dimension-fields input').first().fill('4');
  await page.waitForTimeout(300);

  const ids = await tabIds(page);
  const triangleBox = await pathFor(page, ids[0]).boundingBox();
  const squareBox = await pathFor(page, ids[1]).boundingBox();
  const source = { x: triangleBox.x + triangleBox.width / 2, y: triangleBox.y };
  const target = { x: squareBox.x, y: squareBox.y + squareBox.height / 2 };
  await dragBy(page, { x: triangleBox.x + triangleBox.width / 2, y: triangleBox.y + triangleBox.height / 2 }, { x: target.x - source.x, y: target.y - source.y });
  await page.mouse.up();
  await page.waitForTimeout(350);

  const tJunction = page.locator('.auto-draw-scene-vertex-label[data-t-junction="true"]');
  await expect(tJunction).toHaveCount(1);
  await expect(tJunction).toHaveAttribute('data-has-leader', 'false');
  await expect(page.locator('#auto-draw-dimension-fields input').first()).toHaveValue('5');
  await page.locator('[data-glisse-for="auto-draw-add-note"]').click();
  await page.waitForTimeout(500);
  await expect(page.locator('.autodraw-card .auto-draw-scene-vertex-label[data-t-junction="true"]')).toHaveCount(1);
  const rows = await page.locator('.autodraw-card .auto-measure-row').allTextContents();
  expect(new Set(rows).size).toBe(rows.length);
});

test('editing and saving the scene keeps tabs, values, units, offsets, and card identity', async ({ page }) => {
  await startNote(page);
  await openAutoDraw(page);
  await chooseShape(page, 'Triangle', 'Equilateral triangle');
  await page.locator('#auto-draw-dimension-fields input').first().fill('5');
  await page.waitForTimeout(250);
  await addShapeTab(page, 'Quadrilateral', 'Square');
  await page.locator('#auto-draw-dimension-fields input').first().fill('4');
  await page.waitForTimeout(300);

  const offsets = await page.locator('#auto-draw-workspace-dialog .auto-shape-instance').evaluateAll(elements => elements.map(element => ({ id: element.dataset.tabId, x: element.dataset.offsetX, y: element.dataset.offsetY })));
  await page.locator('[data-glisse-for="auto-draw-add-note"]').click();
  await page.waitForTimeout(500);
  const card = page.locator('.autodraw-card').first();
  const widgetId = await card.getAttribute('data-widget-id');
  expect(widgetId).toBeTruthy();

  await card.locator('.ui-button', { hasText: 'Edit' }).click();
  await page.waitForTimeout(350);
  await expect(page.locator('#auto-draw-tabs .auto-draw-tab')).toHaveCount(2);
  const reopenedOffsets = await page.locator('#auto-draw-workspace-dialog .auto-shape-instance').evaluateAll(elements => elements.map(element => ({ id: element.dataset.tabId, x: element.dataset.offsetX, y: element.dataset.offsetY })));
  expect(reopenedOffsets).toEqual(offsets);
  await page.locator('.auto-draw-tab-switch').nth(1).click();
  await expect(page.locator('#auto-draw-dimension-fields input').first()).toHaveValue('4');
  await page.locator('#auto-draw-length-unit').selectOption('m');
  await page.waitForTimeout(200);
  await page.locator('#auto-draw-dimension-fields input').first().fill('0.03');
  await page.locator('[data-glisse-for="auto-draw-add-note"]').click();
  await page.waitForTimeout(500);

  await expect(page.locator('.autodraw-card')).toHaveCount(1);
  await expect(page.locator('.autodraw-card').first()).toHaveAttribute('data-widget-id', widgetId);
  await expect(page.locator('.autodraw-card .auto-shape-instance')).toHaveCount(2);
  await page.locator('.autodraw-card .ui-button', { hasText: 'Undo' }).click();
  await page.waitForTimeout(300);
  await expect(page.locator('.autodraw-card')).not.toContainText('0.03 m');
  await page.locator('.autodraw-card .ui-button', { hasText: 'Redo' }).click();
  await page.waitForTimeout(300);
  await expect(page.locator('.autodraw-card')).toContainText('0.03 m');
  await page.locator('.autodraw-card .ui-button', { hasText: 'Edit' }).click();
  await page.waitForTimeout(350);
  await expect(page.locator('.auto-draw-tab-switch').nth(1)).toContainText('Square');
  await expect(page.locator('#auto-draw-length-unit')).toHaveValue('m');
  await expect(page.locator('#auto-draw-dimension-fields input').first()).toHaveValue('0.03');
  const offsetsAfter = await page.locator('#auto-draw-workspace-dialog .auto-shape-instance').evaluateAll(elements => elements.map(element => ({ id: element.dataset.tabId, x: element.dataset.offsetX, y: element.dataset.offsetY })));
  expect(offsetsAfter).toEqual(offsets);

  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await expect(page.locator('.autodraw-card')).toHaveCount(1);
  await expect(page.locator('.autodraw-card .auto-shape-instance')).toHaveCount(2);
});

test('legacy single-shape Auto Draw widgets still load, edit, and save as a scene', async ({ page }) => {
  await startNote(page);
  await openAutoDraw(page);
  await chooseShape(page, 'Triangle', 'Equilateral triangle');
  await page.locator('#auto-draw-dimension-fields input').first().fill('5');
  await page.waitForTimeout(250);
  await page.locator('[data-glisse-for="auto-draw-add-note"]').click();
  await page.waitForTimeout(500);
  await expect(page.locator('.autodraw-card')).toHaveCount(1);

  await page.evaluate(() => localStorage.setItem('math-notepad-no-homepage-v1', 'true'));
  await page.evaluate(() => {
    const key = 'math-notepad-current-v1';
    const state = JSON.parse(localStorage.getItem(key));
    const widget = state.widgets.find(item => item.type === 'autodraw');
    const shape = widget.shapes[0];
    for (const name of ['version', 'shapes', 'vertexLabels', 'activeShapeId']) delete widget[name];
    Object.assign(widget, { shapeId: shape.shapeId, specs: shape.specs, lengthUnit: shape.lengthUnit, areaUnit: shape.areaUnit, showVertex: shape.showVertex, showSide: shape.showSide, showAngle: shape.showAngle });
    localStorage.setItem(key, JSON.stringify(state));
    localStorage.setItem(key + '-saved-at', String(Date.now() + 10000));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await expect(page.locator('.autodraw-card')).toHaveCount(1);
  await expect(page.locator('.autodraw-card .auto-shape-instance')).toHaveCount(1);
  await page.locator('.autodraw-card .ui-button', { hasText: 'Edit' }).click();
  await page.waitForTimeout(350);
  await expect(page.locator('#auto-draw-tabs .auto-draw-tab')).toHaveCount(1);
  await expect(page.locator('#auto-draw-dimension-fields input').first()).toHaveValue('5');
  await page.locator('[data-glisse-for="auto-draw-add-note"]').click();
  await page.waitForTimeout(500);
  await expect(page.locator('.autodraw-card')).toHaveCount(1);
  const migrated = await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('math-notepad-current-v1'));
    const widget = state.widgets.find(item => item.type === 'autodraw');
    return { version: widget.version, shapes: widget.shapes?.length };
  });
  expect(migrated).toEqual({ version: 2, shapes: 1 });
});

test('Enter works on both chooser screens and search text stays editable', async ({ page }) => {
  await startNote(page);
  await openAutoDraw(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('#auto-draw-chooser-title')).toHaveText('Triangle');
  await expect(page.locator('#auto-draw-shape-search')).toBeVisible();
  await page.locator('#auto-draw-shape-search').fill('zzzz-no-shape');
  await page.keyboard.press('Enter');
  await expect(page.locator('#auto-draw-chooser-dialog')).toHaveJSProperty('open', true);
  await expect(page.locator('#auto-draw-workspace-dialog')).toHaveJSProperty('open', false);
  await page.keyboard.press('Backspace');
  await expect(page.locator('#auto-draw-shape-search')).toHaveValue('zzzz-no-shap');
  await page.keyboard.press('Escape');
  await expect(page.locator('#auto-draw-chooser-dialog')).toHaveJSProperty('open', true);
  await page.locator('#auto-draw-shape-search').fill('equilateral');
  await page.keyboard.press('Enter');
  await expect(page.locator('#auto-draw-workspace-dialog')).toHaveJSProperty('open', true);
  await expect(page.locator('#auto-draw-tabs .auto-draw-tab')).toHaveCount(1);
});

test('Backspace navigates the chooser only when focus is outside text entry', async ({ page }) => {
  await startNote(page);
  await openAutoDraw(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('#auto-draw-chooser-title')).toHaveText('Triangle');
  await page.locator('.auto-draw-type-choice').first().focus();
  await page.keyboard.press('Backspace');
  await expect(page.locator('#auto-draw-chooser-title')).toHaveText('New Auto Draw');
  await page.keyboard.press('Escape');
  await expect(page.locator('#auto-draw-chooser-dialog')).toHaveJSProperty('open', false);
});

test('Auto Draw caps the workspace at ten tabs with stable action layout', async ({ page }) => {
  await startNote(page);
  await openAutoDraw(page);
  await page.locator('[data-glisse-for="auto-draw-chooser-choose"]').click();
  await page.locator('[data-glisse-for="auto-draw-chooser-choose"]').click();
  await page.waitForTimeout(300);
  await expect(page.locator('#auto-draw-workspace-dialog .dialog-close')).toHaveCount(0);
  await expect(page.locator('[data-glisse-for="auto-draw-workspace-close"]')).toHaveCount(1);
  for (let index = 1; index < 10; index++) await addShapeTab(page, null, null);

  await expect(page.locator('#auto-draw-tabs .auto-draw-tab')).toHaveCount(10);
  await expect(page.locator('#auto-draw-new-tab')).toBeDisabled();
  await expect(page.locator('[data-glisse-for="auto-draw-new-tab"]')).toBeDisabled();
  await expect(page.locator('#auto-draw-tab-limit')).toBeVisible();

  const layoutAt = async width => {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(250);
    return page.evaluate(() => {
      const rect = selector => document.querySelector(selector)?.getBoundingClientRect();
      const overlap = (a, b) => Boolean(a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
      const plus = rect('[data-glisse-for="auto-draw-new-tab"]');
      const close = rect('[data-glisse-for="auto-draw-workspace-close"]');
      const add = rect('[data-glisse-for="auto-draw-add-note"]');
      const row = rect('#auto-draw-tabs');
      const actions = rect('.auto-draw-tab-actions');
      const tabs = [...document.querySelectorAll('.auto-draw-tab')].map(element => element.getBoundingClientRect());
      const hit = selector => {
        const element = document.querySelector(selector), box = element.getBoundingClientRect();
        const target = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return target === element || element.contains(target);
      };
      return {
        rowPlus: overlap(row, plus), rowActions: overlap(row, actions), plusActions: overlap(plus, actions),
        actionsAdd: !actions || !add ? true : add.left >= actions.left && add.right <= actions.right + 1,
        actionsClose: !actions || !close ? true : close.left >= actions.left && close.right <= actions.right + 1,
        rowAdd: overlap(row, add), plusAdd: overlap(plus, add), closeAdd: overlap(close, add),
        tabActions: tabs.some(tab => overlap(tab, actions)),
        minWidth: Math.min(...tabs.map(tab => tab.width)), maxWidth: Math.max(...tabs.map(tab => tab.width)),
        scrollable: document.querySelector('#auto-draw-tabs').scrollWidth > document.querySelector('#auto-draw-tabs').clientWidth,
        wrap: getComputedStyle(document.querySelector('#auto-draw-tabs')).flexWrap,
        hitPlus: hit('[data-glisse-for="auto-draw-new-tab"]'), hitClose: hit('[data-glisse-for="auto-draw-workspace-close"]'), hitAdd: hit('[data-glisse-for="auto-draw-add-note"]'),
        actionsVisible: Boolean(actions && actions.width > 0 && actions.height > 0)
      };
    });
  };

  for (const width of [1280, 700]) {
    const layout = await layoutAt(width);
    expect(layout.rowPlus).toBe(false);
    expect(layout.rowActions).toBe(false);
    expect(layout.plusActions).toBe(false);
    expect(layout.actionsAdd).toBe(true);
    expect(layout.actionsClose).toBe(true);
    expect(layout.rowAdd).toBe(false);
    expect(layout.plusAdd).toBe(false);
    expect(layout.closeAdd).toBe(false);
    expect(layout.tabActions).toBe(false);
    expect(layout.minWidth).toBeGreaterThanOrEqual(109);
    expect(layout.maxWidth).toBeLessThanOrEqual(186);
    expect(layout.scrollable).toBe(true);
    expect(layout.wrap).toBe('nowrap');
    expect(layout.hitPlus).toBe(true);
    expect(layout.hitClose).toBe(true);
    expect(layout.hitAdd).toBe(true);
    expect(layout.actionsVisible).toBe(true);
  }

  await page.locator('.auto-draw-tab-switch').first().click();
  await expect(page.locator('.auto-draw-tab').first()).toHaveAttribute('aria-selected', 'true');
  await page.locator('.auto-draw-tab').first().locator('.auto-draw-tab-close').click();
  await expect(page.locator('#auto-draw-tabs .auto-draw-tab')).toHaveCount(9);
  await expect(page.locator('[data-glisse-for="auto-draw-new-tab"]')).toBeEnabled();
  await page.locator('[data-glisse-for="auto-draw-workspace-close"]').click();
  await expect(page.locator('#auto-draw-workspace-dialog')).toHaveJSProperty('open', false);
});
