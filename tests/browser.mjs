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
const core = await fetch(new URL('rig/' + manifest.core, url)).then((r) => r.json());
const combines = core.model.boardsByFrameId[core.frame].parameterCombines ?? [];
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
const ready = (page) => page.locator('#status-label[data-i18n="live"]').waitFor();
const painted = (page) =>
  page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
async function assertStageAspectRatio(page) {
  const surface = await page.locator('#surface').boundingBox();
  assert.ok(surface.width > 0 && Math.abs((surface.width * 3) / 4 - surface.height) < 0.5, 'the stage should be 4:3');
  assert.deepEqual(await page.locator('#stage').boundingBox(), surface);
  return surface;
}
async function exercisePreferences(page) {
  const footer = page.getByRole('contentinfo'),
    html = page.locator('html'),
    angle = page.locator('#value-ParamAngleX'),
    look = () => page.locator('.option[aria-pressed="true"]').evaluateAll((buttons) =>
      buttons.map((button) => button.querySelector('img')?.getAttribute('src') ?? null),
    );
  assert.equal(await html.getAttribute('lang'), 'zh-CN');
  assert.equal(await footer.getByRole('button', { name: '夜间' }).getAttribute('aria-pressed'), 'true');
  const before = await look();
  await angle.fill('9');
  await angle.press('Enter');

  await footer.getByRole('button', { name: 'English', exact: true }).click();
  assert.equal(await html.getAttribute('lang'), 'en');
  assert.equal(await page.locator('#status-label').textContent(), 'Live');
  assert.ok(await page.getByRole('heading', { name: 'Character Builder' }).isVisible());
  assert.equal(await page.getByRole('spinbutton', { name: 'Head turn' }).inputValue(), '9');
  assert.deepEqual(await look(), before);
  await page.getByRole('button', { name: 'Guide', exact: true }).click();
  assert.ok(await page.getByRole('dialog', { name: 'Guide' }).getByText('Adjust parameters', { exact: true }).isVisible());
  await page.getByRole('button', { name: 'Close guide' }).click();

  const background = () => page.locator('body').evaluate((body) => getComputedStyle(body).backgroundColor);
  const darkBackground = await background();
  await footer.getByRole('button', { name: 'Light', exact: true }).click();
  const lightBackground = await background();
  assert.notEqual(lightBackground, darkBackground);
  assert.equal(await html.getAttribute('data-theme'), 'light');
  assert.equal(await angle.inputValue(), '9');
  assert.deepEqual(await look(), before);

  await page.reload();
  await ready(page);
  assert.equal(await html.getAttribute('lang'), 'en');
  assert.equal(await footer.getByRole('button', { name: 'Light', exact: true }).getAttribute('aria-pressed'), 'true');
  assert.equal(await background(), lightBackground);
  await footer.getByRole('button', { name: 'Dark', exact: true }).click();
  await footer.getByRole('button', { name: '简体中文', exact: true }).click();
  assert.equal(await background(), darkBackground);
  assert.equal(await html.getAttribute('lang'), 'zh-CN');
  assert.equal(await page.locator('#status-label').textContent(), '实时');
}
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
async function exerciseParameterPad(page) {
  const x = page.getByRole('spinbutton', { name: '水平转头', exact: true }),
    y = page.getByRole('spinbutton', { name: '俯仰转头', exact: true }),
    pair = page.getByRole('group', { name: '水平转头与俯仰转头' }),
    plot = pair.locator('.param-plot');
  await plot.scrollIntoViewIfNeeded();
  const standing = await page.locator('#stage').screenshot(),
    box = await plot.boundingBox();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.2, { steps: 5 });
  await page.mouse.up();
  await painted(page);
  assert.ok(Number(await x.inputValue()) > 10 && Number(await y.inputValue()) > 10);
  assert.ok(!(await page.locator('#stage').screenshot()).equals(standing), 'the two-axis pose should affect the model');

  await pair.locator('.param-grid-point[data-x="-30"][data-y="0"]').click();
  assert.equal(await x.inputValue(), '-30', 'a grid point should set its exact value');
  assert.equal(await y.inputValue(), '0');
  await x.fill('100');
  await x.press('Enter');
  assert.equal(await x.inputValue(), '30', 'manual values should be clamped to the source range');
  assert.equal(await y.inputValue(), '0');
  return x;
}
async function exerciseMotionPreview(page, angle, reset) {
  const breathe = page.getByRole('button', { name: '呼吸', exact: true }),
    random = page.getByRole('button', { name: '随机动作', exact: true }),
    breathValue = page.locator('#range-ParamBreath'),
    rightArm = page.locator('#range-ParamArmRA');
  const waitForBreath = () => page.waitForFunction(() => document.querySelector('#range-ParamBreath').valueAsNumber > 0.08);
  for (const button of [breathe, random]) {
    assert.ok(await button.isEnabled());
    assert.equal(await button.getAttribute('aria-pressed'), 'false');
  }
  await angle.fill('4');
  await angle.press('Enter');
  await rightArm.press('ArrowRight');
  const manualArmValue = await rightArm.inputValue();
  assert.notEqual(manualArmValue, '0');
  const bodyBaselines = await page.evaluate(() =>
    ['ParamBodyAngleX', 'ParamBodyAngleY', 'ParamBodyAngleZ', 'ParamArmRA', 'ParamArmLA'].map((id) => {
      const range = document.getElementById('range-' + id);
      return [range.id, range.value];
    }),
  );
  await painted(page);
  const resting = await page.locator('#stage').screenshot();
  await breathe.click();
  await waitForBreath();
  await painted(page);
  assert.ok(!(await page.locator('#stage').screenshot()).equals(resting), 'breathing should deform the stage');
  await random.click();
  await page.waitForFunction(() => ['ParamAngleX', 'ParamAngleY', 'ParamEyeBallX'].some((id) => {
    const baseline = id === 'ParamAngleX' ? 4 : 0;
    return Math.abs(document.querySelector('#value-' + id).valueAsNumber - baseline) > 0.05;
  }));
  await page.waitForFunction((baselines) => baselines.every(([id, value]) =>
    document.getElementById(id).value !== value,
  ), bodyBaselines);
  await page.waitForFunction(() => ['ParamEyeLOpen', 'ParamEyeROpen'].every((id) =>
    document.querySelector('#value-' + id).valueAsNumber < 0.8,
  ), undefined, { timeout: 9000 });

  await angle.focus();
  assert.equal(await angle.inputValue(), '4', 'editing should show the manual pose');
  assert.equal(await breathValue.inputValue(), '0');
  await angle.fill('7.25');
  await painted(page);
  assert.equal(await angle.inputValue(), '7.25', 'playback should not alter a numeric draft');
  await angle.press('Enter');
  await waitForBreath();

  const mouths = await expandGroup(page, 'mouth'),
    option = manifest.slots.find((slot) => slot.id === 'mouth').options.find((o) => o.id !== manifest.initial.mouth);
  await mouths.getByRole('button', { name: option.name, exact: true }).click();
  await ready(page);
  await page.waitForFunction((previous) =>
    Math.abs(document.querySelector('#range-ParamBreath').valueAsNumber - previous) > 0.03,
    Number(await breathValue.inputValue()),
  );
  assert.equal(await breathe.getAttribute('aria-pressed'), 'true');
  assert.equal(await random.getAttribute('aria-pressed'), 'true');
  await breathe.click();
  assert.equal(await breathValue.inputValue(), '0');
  assert.equal(await random.getAttribute('aria-pressed'), 'true');
  await random.click();
  assert.equal(await angle.inputValue(), '7.25', 'stopping previews should restore the edited manual pose');
  assert.equal(await rightArm.inputValue(), manualArmValue);

  await breathe.click();
  await random.click();
  await reset.click();
  await painted(page);
  assert.equal(await breathe.getAttribute('aria-pressed'), 'false');
  assert.equal(await random.getAttribute('aria-pressed'), 'false');
  assert.equal(await angle.inputValue(), '0');
  assert.equal(await breathValue.inputValue(), '0');
  assert.equal(await rightArm.inputValue(), '0');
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
  const firstPath = new URL('rig/' + first.chunk, url).pathname;
  const isFirstChunk = (target) => target.pathname === firstPath;
  const retry = page.locator('#stage-message').getByRole('button', { name: '重试' });
  await page.route(isFirstChunk, (route) => route.abort(), { times: 2 });
  await select(first);
  await retry.waitFor();
  assert.equal(await summary.getAttribute('aria-label'), original, 'failed option must keep its previous look');
  await page.route(isFirstChunk, (route) => route.abort(), { times: 1 });
  await retry.click();
  await ready(page);
  assert.equal(await summary.getAttribute('aria-label'), '鼻子，当前 ' + first.name);
  assert.equal(await retry.isVisible(), false);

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
  await assertStageAspectRatio(page);
  const parameterInputs = page.locator('#params input');
  assert.equal(await parameterInputs.count(), manifest.parameters.length);
  assert.equal(await page.locator('#params .param-pair').count(), combines.length);
  assert.equal(await page.locator('.param-tabs').count(), 0);
  assert.equal(await page.locator('.component-group').count(), manifest.slots.length);
  const stagePanel = page.locator('#stage-panel'),
    stageBounds = await stagePanel.boundingBox(),
    libBounds = await page.locator('#library').boundingBox(),
    inspectorBounds = await page.locator('#inspector').boundingBox();
  assert.ok(libBounds.x + libBounds.width < stageBounds.x && libBounds.y === stageBounds.y);
  assert.equal(libBounds.height, stageBounds.height);
  assert.equal(inspectorBounds.height, stageBounds.height);
  for (const slot of manifest.slots) {
    const group = await expandGroup(page, slot.id),
      options = group.locator('.option');
    assert.equal(await options.count(), slot.options.length);
    assert.ok(await options.first().isVisible(), 'expanding should reveal the thumbnails');
    assert.equal(await group.getByRole('button', { name: /Hiyori|Miara|Miku|初音未来/i }).count(), 0);
    assert.notEqual(await componentGroup(page, 'hair').getAttribute('open'), null);
    assert.equal((await stagePanel.boundingBox()).height, stageBounds.height, 'expanding a group should keep the stage size');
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
  assert.equal(await componentGroup(page, 'hair').evaluate((group) => group.classList.contains('current')), true);
  const angle = await exerciseParameterPad(page);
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
  assert.equal(await parameterInputs.count(), manifest.parameters.length);
  assert.equal(await angle.inputValue(), '30', 'changing a part should keep the current pose');
  const reset = page.getByRole('button', { name: '重置全部参数' });
  await reset.click();
  await painted(page);
  assert.equal(await angle.inputValue(), '0');
  const eye = page.getByRole('spinbutton', { name: '左眼开合', exact: true });
  const normal = await page.locator('#stage').screenshot();
  await eye.fill(await eye.getAttribute('min'));
  await eye.press('Enter');
  await painted(page);
  assert.equal(await eye.inputValue(), await eye.getAttribute('min'));
  const blink = await page.locator('#stage').screenshot();
  assert.ok(!normal.equals(blink), 'blink must change stage pixels');
  await reset.click();
  await painted(page);
  assert.ok(
    (await page.locator('#stage').screenshot()).equals(normal),
    'reset must restore the original pose',
  );
  await exerciseMotionPreview(page, angle, reset);
  await exerciseLoadRecovery(page);
  const names = page.locator('.component-summary small'),
    first = await names.allTextContents(),
    shuffle = page.getByRole('button', { name: '随机组装', exact: true });
  assert.ok(await shuffle.locator('[data-icon="dice"] svg').isVisible());
  assert.equal(await shuffle.locator('kbd').count(), 0);
  await shuffle.click();
  await ready(page);
  assert.notDeepEqual(await names.allTextContents(), first);
  await page.getByRole('button', { name: '全身', exact: true }).click();
  await painted(page);
  assert.equal(
    await page.getByRole('button', { name: '全身', exact: true }).getAttribute('aria-pressed'),
    'true',
  );
  const expand = page.getByRole('button', { name: '放大舞台' }),
    restore = page.getByRole('button', { name: '还原舞台' });
  await expand.click();
  await restore.waitFor();
  const expandedSurface = await assertStageAspectRatio(page),
    heading = await stagePanel.locator('.panel-heading').boundingBox(),
    footer = await stagePanel.locator('.stage-footer').boundingBox();
  assert.ok(
    Math.abs(expandedSurface.height - Math.min((heading.width * 3) / 4, footer.y - heading.y - heading.height)) < 0.5,
    'the expanded stage should use the available space',
  );
  await restore.click();
  await expand.waitFor();
  await assertStageAspectRatio(page);
  await exercisePreferences(page);
  await ctx.close();

  const mobile = await open({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  await assertStageAspectRatio(mobile.page);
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
  assert.equal(await componentGroup(mobile.page, 'hair').evaluate((group) => group.classList.contains('current')), true);
  const defaultHair = manifest.slots.find((s) => s.id === 'hair').options.find((o) => o.id === manifest.initial.hair);
  await componentGroup(mobile.page, 'hair').getByRole('button', { name: defaultHair.name, exact: true }).tap();
  await ready(mobile.page);
  assert.equal(await currentHair(mobile.page), before);
  const mobilePlot = mobile.page.getByRole('group', { name: '水平转头与俯仰转头' }).locator('.param-plot');
  await mobilePlot.scrollIntoViewIfNeeded();
  const pad = await mobilePlot.boundingBox();
  for (const [index, ratio] of [0.35, 0.55, 0.8].entries()) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: index === 0 ? 'touchStart' : 'touchMove',
      touchPoints: [{ x: pad.x + pad.width * ratio, y: pad.y + pad.height * (1 - ratio) }],
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.ok(Number(await mobile.page.locator('#value-ParamAngleX').inputValue()) > 10);
  assert.ok(Number(await mobile.page.locator('#value-ParamAngleY').inputValue()) > 10);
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
    '已验证页脚语言和外观切换、呼吸、随机动作、换件续播、手动调参和重置。舞台、二维网格和组件库回归通过。',
  );
} finally {
  await browser.close();
}
