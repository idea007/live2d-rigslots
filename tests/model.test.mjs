import test from 'node:test';
import assert from 'node:assert/strict';
import { nextOption, slideDirection, withOption, pickLook, clampParameter } from '../src/model.js';
import { boundsRelativeToAnchors, faceAnchorOf, stageCamera } from '../src/framing.js';

function slot(id, families) {
  return { id, options: families.map((family, i) => ({ id: id + '-' + i, family })) };
}
const hair = slot('hair', ['haru', 'mao', 'hibiki']);
const accessory = slot('accessory', ['none', 'haru', 'mao', 'original']);
const brows = slot('brows', ['haru', 'avatar', 'avatar', 'avatar', 'avatar']);
const slots = [hair, accessory, brows];
const start = { hair: 'hair-0', accessory: 'accessory-1', brows: 'brows-0' };

test('cycling wraps and horizontal swipes respect direction and vertical scrolling', () => {
  assert.equal(nextOption(hair, 'hair-0', -1), 'hair-2');
  assert.equal(nextOption(hair, 'hair-2', 1), 'hair-0');
  assert.deepEqual(
    [slideDirection(40, 0), slideDirection(-48, 6), slideDirection(18, 0), slideDirection(37, 50)],
    [-1, 1, 0, 0],
  );
});

test('hairstyles carry their own ornament and respect a manually mixed or empty slot', () => {
  assert.deepEqual(withOption(slots, start, 'hair', 'hair-1'), {
    ...start,
    hair: 'hair-1',
    accessory: 'accessory-2',
  });
  assert.equal(withOption(slots, start, 'hair', 'hair-2').accessory, 'accessory-0');
  for (const id of ['accessory-3', 'accessory-0']) {
    assert.equal(withOption(slots, { ...start, accessory: id }, 'hair', 'hair-1').accessory, id);
  }
  assert.equal(start.hair, 'hair-0');
});

test('shuffle draws from families first and yields a new valid combination', () => {
  const rand = () => 0.4;
  const current = pickLook(slots, {}, rand),
    next = pickLook(slots, current, rand);
  assert.equal(current.brows, 'brows-0');
  assert.notDeepEqual(current, next);
  for (const result of [current, next]) {
    for (const slot of slots) assert.ok(slot.options.some((o) => o.id === result[slot.id]));
    const adornment = accessory.options.find((o) => o.id === result.accessory);
    assert.ok(['none', hair.options.find((o) => o.id === result.hair).family].includes(adornment.family));
  }
  const only = { id: 'nose', options: [{ id: 'single', family: 'one' }] };
  assert.deepEqual(pickLook([only], { nose: 'single' }, rand), { nose: 'single' });
  const small = [slot('hair', ['haru']), slot('accessory', ['none', 'haru'])];
  const first = pickLook(small, {}, () => 0);
  assert.notEqual(pickLook(small, first, () => 0).accessory, first.accessory);
});

test('slider values obey source limits and neutral defaults', () => {
  const param = { min: -30, max: 30, defaultValue: 0 };
  assert.deepEqual(
    [-90, 10.5, 90, NaN].map((x) => clampParameter(param, x)),
    [-30, 10.5, 30, 0],
  );
});

test('both views keep the neutral face anchor aligned and use a fixed zoom across options', () => {
  const face = { opacity: 1, masks: [], neutral: [-10, -30, 10, 0] },
    shadow = { ...face, masks: ['face'], neutral: [-20, -20, 20, 10] };
  const anchor = faceAnchorOf([face, shadow]),
    alternate = faceAnchorOf([{ ...face, neutral: [-12, -20, 24, 4] }]);
  assert.deepEqual(anchor, { x: 0, y: 0 });
  assert.deepEqual(alternate, { x: 6, y: 4 });

  const bounds = [-40, -60, 55, 180],
    fullBounds = boundsRelativeToAnchors(bounds, [anchor, alternate]);
  for (const [view, vertical] of [['portrait', 0.5], ['full', 0.25]]) {
    const first = stageCamera(view, 4 / 3, anchor, 120, fullBounds),
      second = stageCamera(view, 4 / 3, alternate, 120, fullBounds);
    assert.equal(first.h, second.h);
    for (const [camera, point] of [[first, anchor], [second, alternate]]) {
      assert.equal(camera.x, point.x - camera.w / 2);
      assert.equal(camera.y, point.y - camera.h * vertical);
      if (view === 'full') {
        assert.ok(camera.x <= bounds[0] && camera.y <= bounds[1]);
        assert.ok(camera.x + camera.w >= bounds[2] && camera.y + camera.h >= bounds[3]);
      }
    }
  }
});
