import test from 'node:test';
import assert from 'node:assert/strict';
import { nextOption, slideDirection, withOption, pickLook, clampParameter } from '../src/model.js';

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
