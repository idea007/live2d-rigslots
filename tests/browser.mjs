import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(
  process.env.BOARD_EDITOR_ROOT
    ? path.resolve(process.env.BOARD_EDITOR_ROOT, 'package.json')
    : import.meta.url,
);
const { chromium } = require('playwright');
const url = process.env.RIGSLOTS_URL || 'http://localhost:7916/';
const manifest = await fetch(new URL('rig/manifest.json', url)).then((r) => r.json());
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const errors = [],
  foreignRequests = new Set();
async function open(options = {}, software = false) {
  const ctx = await browser.newContext(options),
    page = await ctx.newPage();
  if (software)
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type === 'webgl' ? null : getContext.call(this, type, ...args);
      };
    });
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(response.status() + ' ' + new URL(response.url()).pathname);
  });
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== new URL(url).origin) foreignRequests.add(request.url());
  });
  await page.goto(url);
  await ready(page);
  return { page, ctx };
}
const ready = (page) =>
  page.waitForFunction(() => document.getElementById('live-status').textContent.trim() === '实时');
const painted = (page) =>
  page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const componentGroup = (page, id) => page.locator('.component-group[data-slot="' + id + '"]');
const currentHair = (page) => componentGroup(page, 'hair').locator('summary').getAttribute('aria-label');
async function expandGroup(page, id) {
  const group = componentGroup(page, id);
  if ((await group.getAttribute('open')) === null) await group.locator('summary').click();
  return group;
}
async function hitPoint(page) {
  await page.locator('#stage').scrollIntoViewIfNeeded();
  const r = await page.locator('#stage').boundingBox();
  for (const y of [0.14, 0.21, 0.28, 0.34, 0.44])
    for (const x of [0.5, 0.47, 0.53]) {
      const p = { x: r.x + r.width * x, y: r.y + r.height * y };
      await page.mouse.move(p.x, p.y);
      await painted(page);
      if (
        (await page.locator('#hover-label').isVisible()) &&
        /^发型/.test(await page.locator('#hover-label').textContent())
      )
        return p;
    }
  throw Error('当前舞台没有可点选的头发');
}
async function changedHair(page, before) {
  await page.waitForFunction(
    (name) => document.querySelector('.component-group[data-slot="hair"] summary').getAttribute('aria-label') !== name,
    before,
  );
  await ready(page);
}
async function exerciseDragPreview(page, point) {
  const outline = page.locator('#stage-outline');
  assert.ok(await outline.isVisible(), 'hovering a part should show its rectangle');
  const before = await currentHair(page),
    box = await outline.boundingBox(),
    stage = page.locator('#stage');
  const screenshot = () => stage.screenshot({ style: '#stage-outline, #hover-label { visibility: hidden; }' });
  await page.mouse.down();
  const resting = await screenshot();
  await page.mouse.move(point.x + 64, point.y, { steps: 4 });
  await painted(page);
  assert.ok((await outline.boundingBox()).x > box.x + 40, 'the rectangle should follow the dragged part');
  assert.ok(!(await screenshot()).equals(resting), 'the part should move before the pointer is released');
  await page.mouse.move(point.x, point.y, { steps: 4 });
  await page.mouse.up();
  await painted(page);
  assert.equal(await currentHair(page), before, 'returning a drag to its start should keep the current part');
  assert.ok((await screenshot()).equals(resting), 'canceling a drag should restore the canvas');
}
async function exerciseLoadRecovery(page) {
  const nose = manifest.slots.find((s) => s.id === 'nose');
  const options = nose.options.filter((o) => o.id !== manifest.initial.nose);
  const group = await expandGroup(page, 'nose'),
    summary = group.locator('summary');
  const select = (option) => group.getByRole('button', { name: option.name, exact: true }).click();
  const original = await summary.getAttribute('aria-label');
  const first = options[0],
    slow = options[Math.floor(options.length / 2)],
    last = options.at(-1);
  await page.route('**/rig/' + first.chunk, (route) => route.abort(), { times: 1 });
  await select(first);
  await page.locator('#stage-message').getByRole('button', { name: '重试' }).waitFor();
  assert.equal(await summary.getAttribute('aria-label'), original, 'failed option must keep its previous look');
  await page.getByRole('button', { name: '重试' }).click();
  await ready(page);
  assert.equal(await summary.getAttribute('aria-label'), '鼻子，当前 ' + first.name);

  const release = Promise.withResolvers();
  const pattern = '**/rig/' + slow.chunk;
  await page.route(
    pattern,
    async (route) => {
      await release.promise;
      await route.continue();
    },
    { times: 1 },
  );
  const pending = page.waitForRequest(pattern, { timeout: 8000 });
  await select(slow);
  await pending;
  try {
    await select(last);
    await ready(page);
  } finally {
    release.resolve();
  }
  await page.waitForLoadState('networkidle');
  assert.equal(await summary.getAttribute('aria-label'), '鼻子，当前 ' + last.name);
}
try {
  const { page, ctx } = await open({ viewport: { width: 1440, height: 900 } });
  assert.equal(await page.locator('.component-group').count(), manifest.slots.length);
  const stagePanel = page.locator('#stage-panel'),
    stageBounds = await stagePanel.boundingBox(),
    libBounds = await page.locator('#library').boundingBox();
  assert.ok(libBounds.x + libBounds.width < stageBounds.x && libBounds.y === stageBounds.y);
  for (const slot of manifest.slots) {
    const group = await expandGroup(page, slot.id),
      options = group.locator('.option');
    assert.equal(await options.count(), slot.options.length);
    assert.ok(await options.first().isVisible(), 'expanding should reveal the thumbnails');
    assert.equal(await group.getByRole('button', { name: /Hiyori|Miara|Miku|初音未来/i }).count(), 0);
    assert.notEqual(await componentGroup(page, 'hair').getAttribute('open'), null);
    assert.deepEqual(await stagePanel.boundingBox(), stageBounds, 'expanding a group should keep the stage in place');
    if (slot.id !== 'hair') {
      await group.locator('summary').press('Enter');
      assert.equal(await options.first().isVisible(), false, 'the group should also collapse with the keyboard');
    }
  }
  const swatchesFit = await page
    .locator('.component-group[open] .swatch img')
    .evaluateAll((imgs) => imgs.every((img) => img.clientHeight <= img.parentElement.clientHeight + 1));
  assert.ok(swatchesFit, 'component previews should fit their cards');
  const point = await hitPoint(page),
    old = await currentHair(page);
  await page.mouse.click(point.x, point.y);
  await changedHair(page, old);
  const next = await currentHair(page),
    dragStart = await hitPoint(page);
  await exerciseDragPreview(page, dragStart);
  await page.mouse.down();
  await page.mouse.move(dragStart.x + 64, dragStart.y, { steps: 4 });
  await page.mouse.up();
  await changedHair(page, next);
  assert.equal(await currentHair(page), old, 'dragging right should select the previous part');
  const leftStart = await hitPoint(page);
  await page.mouse.down();
  await page.mouse.move(leftStart.x - 64, leftStart.y, { steps: 4 });
  await page.mouse.up();
  await changedHair(page, old);
  assert.equal(await currentHair(page), next, 'dragging left should select the next part');
  await page.mouse.move(0, 0);
  assert.equal(await page.locator('#stage-outline').isVisible(), false);
  assert.match(await page.locator('#param-context').textContent(), /发型/);
  const eyesGroup = await expandGroup(page, 'eyes');
  const eyes = manifest.slots.find((s) => s.id === 'eyes');
  const option =
    eyes.options.find((o) => o.family === 'hibiki') ||
    eyes.options.find((o) => o.id !== manifest.initial.eyes) ||
    eyes.options[0];
  const eyeOption = eyesGroup.getByRole('button', { name: option.name, exact: true });
  await eyeOption.click();
  await ready(page);
  await painted(page);
  assert.equal(await eyeOption.getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('#param-context').textContent(), /眼睛/);
  const eye = page.getByRole('slider', { name: '左眼开合', exact: true });
  const normal = await page.locator('#stage').screenshot();
  await eye.focus();
  await eye.press('Home');
  await painted(page);
  assert.equal(await eye.inputValue(), await eye.getAttribute('min'));
  const blink = await page.locator('#stage').screenshot();
  assert.ok(!normal.equals(blink), 'blink must change stage pixels');
  await page.getByRole('button', { name: '重置全部参数' }).click();
  await painted(page);
  assert.ok(
    (await page.locator('#stage').screenshot()).equals(normal),
    'reset must restore the original pose',
  );
  await page.getByRole('button', { name: /^全部参数/ }).click();
  assert.equal(await page.locator('.range').count(), manifest.parameters.length);
  await exerciseLoadRecovery(page);
  const names = page.locator('.component-summary small'),
    first = await names.allTextContents();
  await page.getByRole('button', { name: /随机试手气/ }).click();
  await ready(page);
  assert.notDeepEqual(await names.allTextContents(), first);
  await page.getByRole('button', { name: '全身', exact: true }).click();
  await painted(page);
  assert.equal(
    await page.getByRole('button', { name: '全身', exact: true }).getAttribute('aria-pressed'),
    'true',
  );
  await ctx.close();

  const mobile = await open({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  assert.ok(await mobile.page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth));
  const phoneStage = await mobile.page.locator('#stage-panel').boundingBox(),
    phoneLibrary = await mobile.page.locator('#library').boundingBox();
  assert.ok(phoneLibrary.y >= phoneStage.y + phoneStage.height);
  const p = await hitPoint(mobile.page),
    before = await currentHair(mobile.page);
  const cdp = await mobile.ctx.newCDPSession(mobile.page);
  for (const dx of [0, -12, -32, -65]) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: dx === 0 ? 'touchStart' : 'touchMove',
      touchPoints: [{ x: p.x + dx, y: p.y }],
    });
  }
  assert.ok(await mobile.page.locator('#stage-outline').isVisible(), 'touch dragging should show the rectangle');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await changedHair(mobile.page, before);
  assert.equal(await mobile.page.locator('#stage-outline').isVisible(), false);
  assert.match(await mobile.page.locator('#param-context').textContent(), /发型/);
  const defaultHair = manifest.slots.find((s) => s.id === 'hair').options.find((o) => o.id === manifest.initial.hair);
  await componentGroup(mobile.page, 'hair').getByRole('button', { name: defaultHair.name, exact: true }).tap();
  await ready(mobile.page);
  assert.equal(await currentHair(mobile.page), before);
  await mobile.ctx.close();

  const fallback = await open({ viewport: { width: 700, height: 680 } }, true);
  const hasPixels = await fallback.page.locator('#stage').evaluate((canvas) => {
    const alpha = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < alpha.length; i += 4) if (alpha[i] > 128) return true;
    return false;
  });
  assert.ok(hasPixels, 'Canvas 2D fallback must render the model');
  await exerciseDragPreview(fallback.page, await hitPoint(fallback.page));
  await fallback.ctx.close();
  assert.deepEqual(errors, []);
  assert.equal(foreignRequests.size, 0);
  console.log(
    '已验证侧栏独立展开收起、缩略图换件、移动端布局、舞台点选和双向拖拽、换件调参及 Canvas 2D 回退。',
  );
} finally {
  await browser.close();
}
