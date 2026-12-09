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
const hairCard = (page) => page.getByRole('button', { name: /^发型，当前/ });
const currentHair = (page) => hairCard(page).getAttribute('aria-label');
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
    (name) => document.querySelector('.component-card').getAttribute('aria-label') !== name,
    before,
  );
  await ready(page);
}
async function exerciseLoadRecovery(page) {
  const nose = manifest.slots.find((s) => s.id === 'nose');
  const options = nose.options.filter((o) => o.id !== manifest.initial.nose);
  const card = page.getByRole('button', { name: /^鼻子，当前/ });
  const select = async (option) => {
    await card.click();
    await page.locator('#picker').getByRole('button', { name: option.name, exact: true }).click();
  };
  const original = await card.getAttribute('aria-label');
  const first = options[0],
    slow = options[Math.floor(options.length / 2)],
    last = options.at(-1);
  await page.route('**/rig/' + first.chunk, (route) => route.abort(), { times: 1 });
  await select(first);
  await page.locator('#stage-message').getByRole('button', { name: '重试' }).waitFor();
  assert.equal(await card.getAttribute('aria-label'), original, 'failed option must keep its previous look');
  await page.getByRole('button', { name: '重试' }).click();
  await ready(page);
  assert.equal(await card.getAttribute('aria-label'), '鼻子，当前 ' + first.name + '，选择款式');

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
  assert.equal(await card.getAttribute('aria-label'), '鼻子，当前 ' + last.name + '，选择款式');
}
try {
  const { page, ctx } = await open({ viewport: { width: 1440, height: 900 } });
  assert.equal(await page.locator('.component-card').count(), manifest.slots.length);
  const picker = page.locator('#picker');
  for (const slot of manifest.slots) {
    await page.getByRole('button', { name: new RegExp('^' + slot.label + '，当前') }).click();
    assert.equal(await picker.locator('.option').count(), slot.options.length);
    assert.equal(await picker.getByRole('button', { name: /Hiyori|Miara|Miku|初音未来/i }).count(), 0);
    await picker.getByRole('button', { name: '关闭组件选择' }).click();
  }
  const swatchesFit = await page
    .locator('.component-card .swatch img')
    .evaluateAll((imgs) => imgs.every((img) => img.clientHeight <= img.parentElement.clientHeight + 1));
  assert.ok(swatchesFit, 'component previews should fit their cards');
  const point = await hitPoint(page),
    old = await currentHair(page);
  await page.mouse.click(point.x, point.y);
  await changedHair(page, old);
  assert.match(await page.locator('#param-context').textContent(), /发型/);
  await page.getByRole('button', { name: /^眼睛，当前/ }).click();
  const eyes = manifest.slots.find((s) => s.id === 'eyes');
  const option =
    eyes.options.find((o) => o.family === 'hibiki') ||
    eyes.options.find((o) => o.id !== manifest.initial.eyes) ||
    eyes.options[0];
  await page.locator('#picker').getByRole('button', { name: option.name, exact: true }).click();
  await ready(page);
  await painted(page);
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
  const first = await page.locator('.component-card').allTextContents();
  await page.getByRole('button', { name: /随机试手气/ }).click();
  await ready(page);
  assert.notDeepEqual(await page.locator('.component-card').allTextContents(), first);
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
  const p = await hitPoint(mobile.page),
    before = await currentHair(mobile.page);
  const cdp = await mobile.ctx.newCDPSession(mobile.page);
  for (const dx of [0, -12, -32, -65]) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: dx === 0 ? 'touchStart' : 'touchMove',
      touchPoints: [{ x: p.x + dx, y: p.y }],
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await changedHair(mobile.page, before);
  assert.match(await mobile.page.locator('#param-context').textContent(), /发型/);
  await mobile.ctx.close();

  const fallback = await open({ viewport: { width: 700, height: 680 } }, true);
  const hasPixels = await fallback.page.locator('#stage').evaluate((canvas) => {
    const alpha = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < alpha.length; i += 4) if (alpha[i] > 128) return true;
    return false;
  });
  assert.ok(hasPixels, 'Canvas 2D fallback must render the model');
  await fallback.ctx.close();
  assert.deepEqual(errors, []);
  assert.equal(foreignRequests.size, 0);
  console.log(
    '已验证舞台点选、移动端触摸横滑、换件调参、眨眼与重置、随机混搭、全身视图、窄屏排版及 Canvas 2D 回退。',
  );
} finally {
  await browser.close();
}
