import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { makeCatalog } from './board-catalog.mjs';
import { createAtlases, decodeTexture, digest, removeSkinMatte, roundFaceTop, saveHashed } from './textures.mjs';
import { rasterPreview, thumbnailRect } from './preview.mjs';
import { boundsOf, boundsRelativeToAnchors, faceAnchorOf, stageCamera } from '../src/framing.js';

const eyelidCovers = {
  haru: new Set(['EYE_001_01', 'EYE_001_02', 'EYE_001_13', 'EYE_001_14']),
  hibiki: new Set(['EYE_06', 'EYE_07', 'EYE_13', 'EYE_14']),
};
const haruCreaseShadows = new Set(['EYE_001_10', 'EYE_001_22']);
const mouthMattes = {
  'model-7601': { color: [255, 238, 225], covers: ['上唇', '下唇'], tint: '下唇_颜色' },
  original: { color: [255, 238, 225], covers: ['上唇', '下唇'] },
  haru: { color: [252, 242, 233], covers: ['MOUTH_001_02', 'MOUTH_001_03'] },
  hibiki: { color: [255, 236, 215], covers: ['MOUTH_01', 'MOUTH_02'] },
  mao: { color: [255, 238, 226], covers: ['上唇', '下唇'], tint: '唇色' },
};

const { values: args } = parseArgs({
  options: {
    input: { type: 'string' },
    editor: { type: 'string' },
    frame: { type: 'string', default: 'frame-1' },
    include: { type: 'string' },
    out: { type: 'string' },
    help: { type: 'boolean' },
  },
});
if (args.help || !args.input || !args.editor) {
  console.log(
    'npm run import:board -- --input <工程备份.zip 或解包目录> --editor <画板源码仓库> [--frame frame-1] [--include haru,hibiki] [--out .local/release-rig]',
  );
  process.exit(args.help ? 0 : 1);
}
const project = fileURLToPath(new URL('../', import.meta.url)),
  editor = path.resolve(args.editor),
  input = path.resolve(args.input);
const require = createRequire(path.join(editor, 'package.json')),
  sharp = require('sharp'),
  esbuild = require('esbuild');
const engineSrc = path.join(editor, 'packages/runtime-libraries/board-editor/src');
const finalDir = path.resolve(args.out || path.join(project, 'public/rig')),
  publicDir = path.dirname(finalDir);
await mkdir(publicDir, { recursive: true });
const staging = await mkdtemp(path.join(publicDir, '.rig-import-'));
try {
  await compile(staging);
  // All content paths are immutable. Switch the small manifest only after every file exists.
  await mkdir(finalDir, { recursive: true });
  const { readdir } = await import('node:fs/promises');
  for (const name of await readdir(staging))
    if (name !== 'manifest.json') await rename(path.join(staging, name), path.join(finalDir, name));
  await rename(path.join(staging, 'manifest.json'), path.join(finalDir, 'manifest.json'));
} finally {
  await rm(staging, { recursive: true, force: true });
}

async function compile(out) {
  let readEntry;
  if ((await stat(input)).isDirectory()) readEntry = (name) => readFile(path.join(input, name));
  else {
    const { unzipSync } = require('fflate'),
      zip = unzipSync(await readFile(input), {
        filter: (f) => f.name === 'board-backup.json' || /^assets\/\d+$/.test(f.name),
      });
    readEntry = async (name) => {
      if (!zip[name]) throw new Error('缺少备份条目 ' + name);
      return Buffer.from(zip[name]);
    };
  }
  const backup = JSON.parse(await readEntry('board-backup.json')),
    doc = backup.document,
    frame = args.frame;
  if (backup.format !== 'cursorblinking.board-backup' || !doc?.model?.boardsByFrameId?.[frame])
    throw new Error('请选择包含 Modelboard 的画板工程备份');
  const root = doc.nodes[frame]?.children
    .map((id) => doc.nodes[id])
    .find((n) => n.name === 'PSD 原始图层（已建模）');
  if (!root) throw new Error('指定画板没有 PSD 原始图层（已建模）');
  const include = new Set(
    (args.include || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
  const slots = makeCatalog(doc.nodes, root.id, include),
    meta = doc.model.boardsByFrameId[frame];
  const model = {
    version: 1,
    rootFrameId: frame,
    modelFrameIds: [frame],
    boardsByFrameId: { [frame]: meta },
  };
  const engineCode = await esbuild.build({
    entryPoints: [fileURLToPath(new URL('./pose-runtime.js', import.meta.url))],
    alias: { '@source/rig': path.join(engineSrc, 'editor/modelRigEvaluation.ts') },
    bundle: true,
    minify: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2020',
    logLevel: 'silent',
  });
  const engineFile = await saveHashed(out, 'engine', 'js', engineCode.outputFiles[0].contents);
  const { poseEvaluator } = await import(pathToFileURL(path.join(out, engineFile)).href);
  const utilities = await esbuild.build({
    stdin: {
      contents:
        "export {normalizeEditorDocumentNode} from './editor/document/documentFile'; export {createImageMeshUvContext,getImageMeshUv} from './pixi/imageMeshUv';",
      resolveDir: engineSrc,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent',
  });
  const runtime = { exports: {} };
  new Function('module', 'exports', 'require', utilities.outputFiles[0].text)(
    runtime,
    runtime.exports,
    require,
  );
  const { normalizeEditorDocumentNode, createImageMeshUvContext, getImageMeshUv } = runtime.exports;
  const graph = {},
    order = new Map();
  function index(id) {
    const n = doc.nodes[id];
    graph[id] = normalizeEditorDocumentNode(n);
    if (n.type === 'image') order.set(id, order.size);
    else n.children.forEach(index);
  }
  graph[frame] = normalizeEditorDocumentNode(doc.nodes[frame]);
  index(root.id);
  const defaults = Object.fromEntries(meta.parameters.map((p) => [p.id, p.defaultValue])),
    neutral = poseEvaluator(graph, model, frame, defaults);
  const sourceAssets = new Map(backup.assets.map((a, i) => [a.id, { meta: a, i }]));
  const prepared = new Map(),
    compact = new Map(),
    uses = new Map();
  function ancestry(id) {
    const result = [];
    for (let n = graph[id]; n; n = graph[n.parentId]) result.push(n);
    return result;
  }
  function selected(id, force, into) {
    const n = graph[id];
    if (!n || (!force && !n.visible)) return;
    if (n.type === 'image') {
      if (n.opacity > 0) into.add(id);
      return;
    }
    n.children.forEach((k) => selected(k, false, into));
  }
  function record(id) {
    if (prepared.has(id)) return prepared.get(id);
    const n = graph[id];
    if (!n?.mesh?.network || !order.has(id)) throw new Error('素材或遮罩缺少有效的建模网格 ' + id);
    const network = n.mesh.network,
      idx = new Map(network.nodes.map((v, i) => [v.id, i]));
    const context = createImageMeshUvContext(n),
      uv = network.nodes.flatMap((v) => {
        const p = getImageMeshUv(n, n.mesh.restNodes?.[v.id] || v, context);
        return [p.x, p.y];
      });
    const links = ancestry(id),
      affected = new Set();
    for (const node of links) {
      const bindings = [
        node.binding,
        ...(node.bindings || []),
        node.mesh?.binding,
        ...(node.mesh?.bindings || []),
      ].filter(Boolean);
      for (const b of bindings)
        for (const key of [b.parameterId, b.combine2D?.primaryParamId, b.combine2D?.secondaryParamId])
          if (key) affected.add(key);
    }
    const r = {
      id,
      asset: doc.nodes[id].asset.assetId,
      z: order.get(id),
      masks: n.modelClippingMask?.enabled ? n.modelClippingMask.maskNodeIds : [],
      opacity: links.reduce((s, n) => s * n.opacity, 1),
      blend: n.blendMode,
      origUV: uv,
      tris: network.triangles.flatMap((t) => t.map((v) => idx.get(v))),
      neutral: Array.from(neutral(id), (v) => Math.round(v * 100) / 100),
      params: [...affected],
    };
    if (r.tris.some((i) => i === undefined) || !r.neutral.every(Number.isFinite))
      throw new Error('网格顶点无效 ' + id);
    prepared.set(id, r);
    return r;
  }
  function slim(n) {
    if (compact.has(n.id)) return compact.get(n.id);
    const data = {};
    for (const key of [
      'id',
      'type',
      'parentId',
      'x',
      'y',
      'width',
      'height',
      'rotation',
      'pivotX',
      'pivotY',
      'angleDeg',
      'boardKind',
      'gridCols',
      'gridRows',
      'subdivCols',
      'subdivRows',
      'controlPoints',
      'bezierGuide',
      'bindings',
      'binding',
    ])
      if (n[key] !== undefined) data[key] = n[key];
    if (data.type === 'warpDeformer' && data.bindings?.length) delete data.binding;
    if (n.mesh) {
      data.mesh = { version: n.mesh.version, network: { nodes: n.mesh.network.nodes } };
      for (const k of ['bindings', 'binding', 'skin']) if (n.mesh[k] !== undefined) data.mesh[k] = n.mesh[k];
    }
    compact.set(n.id, data);
    return data;
  }
  const collected = new Map();
  const textureVariants = new Map();
  const artworkName = (id) => doc.nodes[id].name.split(/\s+·\s+/u).at(-1);
  for (const slot of slots)
    for (const opt of slot.options) {
      const draws = new Set();
      opt.roots.forEach((id) => selected(id, true, draws));
      if (opt.roots.length && !draws.size) throw new Error('候选项没有可绘制网格 ' + opt.id);
      if (opt.id === 'face-haru') {
        const id = [...draws].find((id) => artworkName(id) === 'FACE_001_00');
        if (id) {
          const layer = record(id),
            rounded = layer.asset + ':round-top';
          textureVariants.set(rounded, { asset: layer.asset, process: roundFaceTop });
          layer.asset = rounded;
        }
      }
      const lids = slot.id === 'eyes' && eyelidCovers[opt.family],
        mouth = slot.id === 'mouth' && mouthMattes[opt.family];
      if (lids || mouth) {
        const covers = [];
        for (const id of draws) {
          const name = artworkName(id);
          if (lids && lids.has(name)) {
            draws.delete(id);
            covers.push(record(id));
          }
          const lip = mouth && mouth.covers.includes(name);
          if (lip || (mouth && name === mouth.tint)) {
            const layer = record(id);
            // The opaque source is still the occlusion mask. The visible pass shares its mesh.
            if (lip) {
              const mask = { ...layer, id: id + ':skin-cover', nodeId: id };
              prepared.set(mask.id, mask);
              covers.push(mask);
            }
            const ink = layer.asset + ':ink:' + mouth.color.join(',');
            textureVariants.set(ink, {
              asset: layer.asset,
              process: ({ pixels }) => removeSkinMatte(pixels, mouth.color),
            });
            layer.asset = ink;
          }
        }
        for (const id of draws) {
          const layer = record(id);
          const above = covers.filter((mask) => mask.z > layer.z).map((mask) => mask.id);
          if (above.length) layer.eraseMasks = above;
          if (lids && opt.family === 'haru' && haruCreaseShadows.has(artworkName(id))) layer.opacity *= 0.25;
        }
      }
      const all = new Set(draws);
      for (const id of all) {
        const { masks, eraseMasks = [] } = record(id);
        for (const mask of [...masks, ...eraseMasks]) all.add(mask);
      }
      const nodeIds = new Set();
      for (const id of all)
        for (const n of ancestry(record(id).nodeId ?? id)) {
          nodeIds.add(n.id);
          slim(n);
        }
      for (const id of nodeIds) uses.set(id, (uses.get(id) || 0) + 1);
      collected.set(opt.id, {
        draws: [...draws].sort((a, b) => order.get(a) - order.get(b)),
        all: [...all],
        nodeIds,
      });
    }
  // Only shared transform chains go in the core. Individual character meshes stay in option chunks.
  const shared = new Set(
    [...uses].filter(([id, total]) => total > 1 && graph[id].type !== 'image').map(([id]) => id),
  );
  const entries = (ids) => Object.fromEntries([...ids].map((id) => [id, compact.get(id)]));
  const core = { frame, model, nodes: entries(shared) };
  const json = (value) =>
    JSON.stringify(value, (_, v) =>
      typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1e5) / 1e5 : v,
    );
  const coreFile = await saveHashed(out, 'skeleton', 'json', json(core));
  const decoded = new Map();
  async function load(id) {
    if (decoded.has(id)) return decoded.get(id);
    let tex;
    const variant = textureVariants.get(id);
    if (variant) {
      const original = await load(variant.asset);
      tex = { ...original, id, pixels: variant.process(original) };
    } else {
      const ref = sourceAssets.get(id);
      if (!ref) throw new Error('备份缺少部件贴图');
      const buf = await readEntry('assets/' + ref.i);
      if (buf.length !== ref.meta.byteSize || digest(buf) !== ref.meta.contentHash)
        throw new Error('素材校验失败');
      tex = await decodeTexture(sharp, buf, id);
    }
    // Keep memory bounded also when processing a board with many costume sets.
    if (decoded.size > 50) decoded.delete(decoded.keys().next().value);
    decoded.set(id, tex);
    return tex;
  }
  const allOptions = slots.flatMap((s) => s.options),
    initial = {};
  const families = [...new Set(['haru', ...allOptions.map((o) => o.family)])];
  const defaultFamily = families.find((f) =>
    slots.every((s) => s.id === 'accessory' || s.options.some((o) => o.family === f)),
  );
  for (const slot of slots) {
    const option =
      slot.options.find((o) => o.id === slot.id + '-' + defaultFamily) ||
      slot.options.find((o) => o.family === defaultFamily) ||
      slot.options.find((o) => o.id === 'accessory-none') ||
      slot.options[0];
    initial[slot.id] = option.id;
  }
  const textureMap = async (ids) => {
    const map = new Map();
    for (const id of new Set(ids.map((k) => record(k).asset))) map.set(id, await load(id));
    return map;
  };
  const round = (v) => Math.round(v * 1e6) / 1e6;
  for (const slot of slots)
    for (const opt of slot.options) {
      const { draws, all, nodeIds } = collected.get(opt.id);
      delete opt.roots;
      const textures = await textureMap(all),
        atlas = await createAtlases(sharp, [...textures.values()], out);
      const records = all.map((id) => {
        const { origUV, asset, ...layer } = record(id),
          p = atlas.get(asset);
        const uv = origUV.map((v, i) =>
          round(i % 2 ? (p.y + v * p.height) / p.h : (p.x + v * p.width) / p.w),
        );
        return { ...layer, atlas: p.file, uv };
      });
      const chunk = { nodes: entries([...nodeIds].filter((k) => !shared.has(k))), draws, records };
      opt.chunk = await saveHashed(out, 'part', 'json', json(chunk));
      const animated = new Set(draws.flatMap((id) => [id, ...(record(id).eraseMasks || [])]));
      opt.params = [...new Set([...animated].flatMap((id) => record(id).params))];
      if (draws.length) {
        const list = draws.map(record),
          width = 200,
          height = 116;
        const pixels = rasterPreview(list, prepared, textures, width, height, thumbnailRect(slot.id, list));
        const bytes = await sharp(pixels, { raw: { width, height, channels: 4 } })
          .webp({ quality: 90 })
          .toBuffer();
        opt.thumb = await saveHashed(out, 'swatch', 'webp', bytes);
      }
    }
  const defaultDraws = Object.values(initial)
    .flatMap((id) => collected.get(id).draws)
    .sort((a, b) => order.get(a) - order.get(b));
  const face = collected.get(initial.face).draws.map(record),
    [left, top, right, bottom] = boundsOf(face),
    anchor = faceAnchorOf(face) ?? { x: (left + right) / 2, y: bottom };
  const otherFaceAnchors = slots.find(({ id }) => id === 'face').options
    .filter(({ id }) => id !== initial.face)
    .map(({ id }) => faceAnchorOf(collected.get(id).draws.map(record)))
    .filter(Boolean);
  const allDraws = [...new Set(allOptions.flatMap(({ id }) => collected.get(id).draws))].map(record);
  const fullBounds = boundsRelativeToAnchors(boundsOf(allDraws), [anchor, ...otherFaceAnchors]);
  const portraitHeight = Math.max((bottom - top) * 2.55, -fullBounds[1] * 2 * 1.05);
  const width = 960,
    height = 720;
  const camera = stageCamera('portrait', width / height, anchor, portraitHeight, fullBounds);
  const focus = { x: anchor.x, y: camera.y, height: camera.h, fullBounds };
  const allDefault = Object.values(initial).flatMap((id) => collected.get(id).all);
  const poster = rasterPreview(
    defaultDraws.map(record),
    prepared,
    await textureMap(allDefault),
    width,
    height,
    [camera.x, camera.y, camera.x + camera.w, camera.y + camera.h],
  );
  const posterBytes = await sharp(poster, { raw: { width, height, channels: 4 } })
    .webp({ quality: 94 })
    .toBuffer();
  const posterFile = await saveHashed(out, 'poster', 'webp', posterBytes);
  const manifest = {
    version: 1,
    core: coreFile,
    engine: engineFile,
    poster: posterFile,
    focus,
    slots,
    initial,
    parameters: meta.parameters.map(({ id, name, min, max, defaultValue }) => ({
      id,
      name,
      min,
      max,
      defaultValue,
    })),
  };
  await writeFile(path.join(out, 'manifest.json'), JSON.stringify(manifest));
  console.log(
    slots.length +
      ' 个部位，' +
      allOptions.length +
      ' 个选项，' +
      new Set([...prepared.values()].map((r) => r.nodeId ?? r.id)).size +
      ' 个网格，' +
      manifest.parameters.length +
      ' 个参数。',
  );
}
