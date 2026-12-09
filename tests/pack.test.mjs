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

const project = fileURLToPath(new URL('../', import.meta.url));
const pack = process.env.RIGSLOTS_PACK || path.join(project, 'public/rig');
const backup = process.env.RIGSLOTS_SOURCE || path.join(project, '.local/board/board-backup.json');
const available = existsSync(path.join(pack, 'manifest.json'));
const json = async (dir, name) => JSON.parse(await readFile(path.join(dir, name), 'utf8'));
const tag = '0123456789abcdef';
const removedSources = ['Hiyori', 'Miara', 'Miku'];
test('removed character groups stay out of the catalog with default and explicit imports', () => {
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
  const retired = removedSources.map((s) => s.toLowerCase());
  for (const include of [new Set(), new Set(['original', ...retired])]) {
    const slots = makeCatalog(nodes, root.id, include);
    assert.equal(slots.length, 9);
    const families = slots.flatMap((slot) => slot.options.map((o) => o.family)).sort();
    assert.deepEqual(families, ['none', ...Array(9).fill('original')]);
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
    for (const source of removedSources) {
      option.family = source.toLowerCase();
      await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(m));
      await assert.rejects(packFiles(dir), /已移除的角色部件/);
    }
    option.family = 'haru';
    m.slots[0].options[0].chunk = '../old.json';
    await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(m));
    await assert.rejects(packFiles(dir), /文件名无效/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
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
    for (const id of records.keys()) {
      for (let node = board.nodes[id]; node; node = board.nodes[node.parentId]) {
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
        const expected = original(r.id),
          actual = packed(r.id);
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
