import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { packFiles } from '../scripts/pack-files.mjs';
import { makeCatalog } from '../scripts/board-catalog.mjs';
import { rasterPreview } from '../scripts/preview.mjs';
import { removeSkinMatte, roundFaceTop } from '../scripts/textures.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const pack = process.env.RIGSLOTS_PACK || path.join(project, 'public/rig');
const backup = process.env.RIGSLOTS_SOURCE || path.join(project, '.local/board/board-backup.json');
const available = existsSync(path.join(pack, 'manifest.json'));
const json = async (dir, name) => JSON.parse(await readFile(path.join(dir, name), 'utf8'));
const tag = '0123456789abcdef';
const removedSources = ['Hiyori', 'Miara', 'Miku'];
test('removed character groups and individual options stay out of default and explicit imports', () => {
  const root = { id: 'root', name: 'PSD 原始图层（已建模）', type: 'group', children: [] };
  const nodes = { root };
  for (const name of ['原版', ...removedSources]) {
    for (const role of ['发型', '眼睛', '眉毛', '嘴巴', '脸', '身体', '发卡', '耳朵', '鼻子']) {
      const id = role + ' · ' + name;
      nodes[id] = { id, name: id, type: 'group', children: [] };
      root.children.push(id);
    }
  }
  // A retired hairstyle can contain subgroups with independently recognized names.
  nodes.nested = { id: 'nested', name: '后发 · Mao', type: 'group', children: [] };
  nodes['发型 · Miku'].children.push('nested');
  for (const id of ['发型 · 7-2-02', '眼睛 · 7-2-02', '发型 · Haru', '头饰（发绳） · Haru']) {
    nodes[id] = { id, name: id, type: 'group', children: [] };
    root.children.push(id);
  }
  const retired = removedSources.map((s) => s.toLowerCase());
  for (const include of [new Set(), new Set(['original', 'model-7202', 'haru', ...retired])]) {
    const slots = makeCatalog(nodes, root.id, include);
    assert.equal(slots.length, 9);
    const families = slots.flatMap((slot) => slot.options.map((o) => o.family)).sort();
    assert.deepEqual(families, ['haru', 'model-7202', 'none', ...Array(9).fill('original')]);
    assert.deepEqual(
      slots.find((slot) => slot.id === 'hair').options.map((o) => o.id).sort(),
      ['hair-haru', 'hair-original'],
    );
    assert.ok(slots.find((slot) => slot.id === 'eyes').options.some((o) => o.id === 'eyes-model-7202'));
    assert.deepEqual(
      slots.find((slot) => slot.id === 'accessory').options.map((o) => o.id).sort(),
      ['accessory-none', 'accessory-original'],
    );
  }
  assert.throws(() => makeCatalog(nodes, root.id, new Set(retired)), /缺少可用部件/);
});

test('static build selects only the current manifest, its option chunks and their atlases', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rigslots-pack-'));
  try {
    const part = 'part.' + tag + '.json',
      atlas = 'atlas.' + tag + '.webp';
    const m = {
      version: 1,
      core: 'skeleton.' + tag + '.json',
      engine: 'engine.' + tag + '.js',
      poster: 'poster.' + tag + '.webp',
      slots: [{ options: [{ chunk: part, thumb: 'swatch.' + tag + '.webp' }] }],
    };
    await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(m));
    await writeFile(path.join(dir, part), JSON.stringify({ records: [{ atlas }] }));
    await writeFile(path.join(dir, 'unlisted.webp'), 'unused');
    assert.deepEqual(
      await packFiles(dir),
      ['manifest.json', m.core, m.engine, m.poster, part, atlas, m.slots[0].options[0].thumb].sort(),
    );
    const option = m.slots[0].options[0];
    for (const removed of [
      ...removedSources.map((source) => ({ family: source.toLowerCase() })),
      { id: 'hair-model-7202', family: 'model-7202' },
      { id: 'accessory-haru', family: 'haru' },
    ]) {
      Object.assign(option, removed);
      await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(m));
      await assert.rejects(packFiles(dir), /已移除的角色部件/);
    }
    option.family = 'model-7202';
    option.id = 'eyes-model-7202';
    await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(m));
    assert.ok((await packFiles(dir)).includes(part));
    m.slots[0].options[0].chunk = '../old.json';
    await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(m));
    await assert.rejects(packFiles(dir), /文件名无效/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('eyelid masks reveal the face behind an eye instead of drawing skin over it', () => {
  const layer = (id, width) => ({
    id,
    asset: id,
    neutral: [0, 0, width, 0, 0, 2, width, 2],
    origUV: [0, 0, 1, 0, 0, 1, 1, 1],
    tris: [0, 1, 2, 2, 1, 3],
    opacity: 1,
    masks: [],
  });
  const face = layer('face', 4),
    eye = { ...layer('eye', 4), eraseMasks: ['cover'] },
    cover = layer('cover', 2);
  const textures = new Map([
    ['face', { width: 1, height: 1, pixels: [234, 185, 153, 255] }],
    ['eye', { width: 1, height: 1, pixels: [23, 39, 67, 255] }],
    ['cover', { width: 1, height: 1, pixels: [255, 248, 240, 255] }],
  ]);
  const records = new Map([face, eye, cover].map((item) => [item.id, item]));
  const preview = rasterPreview([face, eye], records, textures, 4, 2, [0, 0, 4, 2]);
  assert.deepEqual([...preview.subarray(0, 4)], textures.get('face').pixels);
  assert.deepEqual([...preview.subarray(8, 12)], textures.get('eye').pixels);
});

test('mouth textures lose the skin backing and retain their lip color', () => {
  const skin = [255, 238, 225],
    lip = [78, 27, 29],
    pixels = Buffer.from([...skin, 255, ...lip, 255, 254, 228, 212, 180]);
  const ink = removeSkinMatte(pixels, skin);
  assert.equal(ink[3], 0);
  assert.ok(ink[7] > 0 && ink[7] < 255);
  assert.ok(ink[11] > 0 && ink[11] < 30);
  const alpha = ink[7] / 255;
  for (const [ch, value] of lip.entries()) {
    const composited = ink[4 + ch] * alpha + skin[ch] * (1 - alpha);
    assert.ok(Math.abs(composited - value) <= 1);
  }
});

test('the rounded face trims the upper corners and preserves the lower texture', () => {
  const width = 64,
    height = 100,
    pixels = Buffer.alloc(width * height * 4, 220),
    rounded = roundFaceTop({ pixels, width, height });
  const alphaAt = (x, y) => rounded[(y * width + x) * 4 + 3];
  assert.equal(alphaAt(32, 1), 0);
  assert.equal(alphaAt(32, 14), 220);
  assert.equal(alphaAt(2, 14), 0);
  assert.equal(alphaAt(11, 29), 220);
  assert.ok(rounded.some((value, i) => i % 4 === 3 && value > 0 && value < 220));
  assert.deepEqual(rounded.subarray(52 * width * 4), pixels.subarray(52 * width * 4));
});

async function loadScene() {
  const manifest = await json(pack, 'manifest.json'),
    core = await json(pack, manifest.core);
  const graph = { ...core.nodes },
    records = new Map(),
    parts = new Map();
  for (const slot of manifest.slots)
    for (const o of slot.options) {
      const part = await json(pack, o.chunk);
      parts.set(o.id, part);
      Object.assign(graph, part.nodes);
      for (const r of part.records) records.set(r.id, r);
    }
  return { manifest, core, graph, records, parts };
}
const missing = '请先导入模型包';
test(
  'each kit has complete meshes, masks, source parameters and immutable assets',
  { skip: available ? false : missing },
  async () => {
    const { manifest, core, records, parts } = await loadScene();
    const params = new Set(manifest.parameters.map((p) => p.id)),
      known = new Set();
    assert.equal(params.size, core.model.boardsByFrameId[core.frame].parameters.length);
    for (const file of (await packFiles(pack)).filter((f) => f !== 'manifest.json')) {
      assert.equal(
        createHash('sha256')
          .update(await readFile(path.join(pack, file)))
          .digest('hex')
          .slice(0, 16),
        file.split('.')[1],
      );
    }
    for (const slot of manifest.slots) {
      assert.ok(slot.options.some((o) => o.id === manifest.initial[slot.id]));
      for (const o of slot.options) {
        assert.ok(!known.has(o.id));
        known.add(o.id);
        assert.ok(o.params.every((id) => params.has(id)));
        const part = parts.get(o.id),
          local = new Set(part.records.map((r) => r.id));
        let z = -1;
        for (const id of part.draws) {
          const r = records.get(id);
          assert.ok(local.has(id) && r.z >= z);
          z = r.z;
          assert.ok(r.masks.every((mask) => local.has(mask)));
          assert.ok((r.eraseMasks || []).every((mask) => local.has(mask) && !part.draws.includes(mask)));
          assert.equal(r.uv.length, r.neutral.length);
          assert.ok(r.tris.length > 0 && r.tris.length % 3 === 0);
          assert.ok(r.tris.every((i) => Number.isInteger(i) && i >= 0 && i < r.uv.length / 2));
        }
        assert.equal(!!o.thumb, part.draws.length > 0);
      }
    }
    const variants =
      manifest.slots.find((s) => s.id === 'body')?.options.filter((o) => o.family === 'haru') || [];
    if (variants.length) {
      assert.equal(variants.length, 4);
      assert.equal(new Set(variants.map((o) => parts.get(o.id).draws.join(','))).size, 4);
    }
  },
);

function compare(a, b) {
  assert.equal(a.length, b.length);
  let max = 0;
  for (let i = 0; i < a.length; i++) max = Math.max(max, Math.abs(a[i] - b[i]));
  return max;
}
test(
  'packed character poses match the original board at neutral and combined extremes',
  {
    skip: available && existsSync(backup) ? false : '需要模型包及其画板备份',
  },
  async () => {
    const { manifest, core, graph, records } = await loadScene();
    const { document: board } = JSON.parse(await readFile(backup, 'utf8'));
    for (const { id, nodeId = id } of records.values()) {
      for (let node = board.nodes[nodeId]; node; node = board.nodes[node.parentId]) {
        const source = node.name.split(/\s+·\s+/u)[1];
        assert.ok(!removedSources.includes(source), 'removed source in mesh or clipping mask ' + id);
      }
    }
    const { poseEvaluator } = await import(pathToFileURL(path.join(pack, manifest.engine)));
    const neutral = Object.fromEntries(manifest.parameters.map((p) => [p.id, p.defaultValue]));
    const shaped = Object.fromEntries(manifest.parameters.map((p, i) => [p.id, i % 2 ? p.max : p.min]));
    const blink = { ...neutral, ParamEyeLOpen: 0, ParamMouthOpenY: 1, ParamAngleX: 15 };
    let moved = 0;
    for (const [name, values] of [
      ['neutral', neutral],
      ['blink', blink],
      ['extreme', shaped],
    ]) {
      const original = poseEvaluator(board.nodes, board.model, core.frame, values);
      const packed = poseEvaluator(graph, core.model, core.frame, values);
      for (const r of records.values()) {
        const nodeId = r.nodeId ?? r.id,
          expected = original(nodeId),
          actual = packed(nodeId);
        const diff = compare(actual, expected);
        assert.ok(diff < 0.25, name + ' pose error ' + diff + ' for ' + r.id);
        if (name === 'neutral') assert.ok(compare(actual, r.neutral) < 0.25, 'neutral mesh ' + r.id);
        else if (compare(actual, r.neutral) > 0.5) moved++;
        if (r.params.every((id) => neutral[id] === values[id]))
          assert.ok(compare(expected, r.neutral) < 0.25, 'uncached dependency for ' + r.id);
      }
    }
    assert.ok(moved > 0, 'the models must deform');
  },
);
