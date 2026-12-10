export const rigBase = new URL('../rig/', import.meta.url);

async function loadRigFile(name, load) {
  const url = new URL(name, rigBase);
  try {
    return await load(url);
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 200));
    // A fresh URL also bypasses any cached failed response.
    url.searchParams.set('retry', String(Date.now()));
  }
  try {
    return await load(url);
  } catch (cause) {
    throw new Error('模型文件载入失败：' + name, { cause });
  }
}

export function readJSON(name) {
  return loadRigFile(name, async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.json();
  });
}
export function nextOption(slot, current, direction) {
  const index = slot.options.findIndex((o) => o.id === current),
    count = slot.options.length;
  return slot.options[(index + direction + count) % count].id;
}
export function pickLook(slots, previous, random = Math.random) {
  const pick = (list) => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
  const result = {};
  for (const slot of slots) {
    const families = [...new Set(slot.options.map((o) => o.family))];
    const family = pick(families);
    result[slot.id] = pick(slot.options.filter((o) => o.family === family)).id;
  }
  const hair = slots.find((s) => s.id === 'hair'),
    accessories = slots.find((s) => s.id === 'accessory');
  if (hair && accessories) {
    const family = hair.options.find((o) => o.id === result.hair).family;
    const matching = accessories.options.filter((o) => o.family === family || o.family === 'none');
    if (matching.length) result.accessory = pick(matching).id;
  }
  if (slots.every((s) => previous[s.id] === result[s.id])) {
    const available = slots.filter((s) => s.options.length > 1 && s.id !== 'accessory');
    if (available.length) {
      const s = pick(available);
      return withOption(slots, result, s.id, nextOption(s, result[s.id], 1));
    }
    if (accessories) {
      const family = hair?.options.find((o) => o.id === result.hair)?.family;
      const alternate = accessories.options.filter(
        (o) => o.id !== result.accessory && (!family || o.family === family || o.family === 'none'),
      );
      if (alternate.length) result.accessory = pick(alternate).id;
    }
  }
  return result;
}
export function withOption(slots, old, slotId, optionId) {
  const result = { ...old, [slotId]: optionId };
  if (slotId !== 'hair') return result;
  const hair = slots.find((s) => s.id === 'hair'),
    ornaments = slots.find((s) => s.id === 'accessory');
  if (!ornaments) return result;
  const before = hair.options.find((o) => o.id === old.hair)?.family,
    after = hair.options.find((o) => o.id === optionId)?.family;
  const active = ornaments.options.find((o) => o.id === old.accessory);
  if (active?.family === before)
    result.accessory = (
      ornaments.options.find((o) => o.family === after) ||
      ornaments.options.find((o) => o.family === 'none') ||
      active
    ).id;
  return result;
}
export function slideDirection(dx, dy, threshold = 32) {
  if (Math.abs(dx) < threshold || Math.abs(dx) < 1.3 * Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}
export function clampParameter(parameter, input) {
  return Math.max(
    parameter.min,
    Math.min(parameter.max, Number.isFinite(input) ? input : parameter.defaultValue),
  );
}
function memo(cache, key, load) {
  if (!cache.has(key)) {
    const promise = load().catch((error) => {
      if (cache.get(key) === promise) cache.delete(key);
      throw error;
    });
    cache.set(key, promise);
  }
  return cache.get(key);
}
async function readTexture(file) {
  const image = await loadRigFile(file, async (url) => {
    const source = new Image();
    source.decoding = 'async';
    source.src = url.href;
    await source.decode();
    return source;
  });
  const scale = Math.min(1, 512 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data,
    alpha = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
  return {
    file,
    image,
    alpha,
    aw: canvas.width,
    ah: canvas.height,
    bytes: image.width * image.height * 4 + alpha.byteLength,
  };
}
export class PackLibrary {
  constructor(manifest, core, evaluator) {
    this.manifest = manifest;
    this.core = core;
    this.evaluator = evaluator;
    this.chunks = new Map();
    this.textures = new Map();
    this.recent = new Map();
    this.options = new Map(manifest.slots.flatMap((s) => s.options.map((o) => [o.id, o])));
  }
  chunk(id) {
    return memo(this.chunks, id, () => readJSON(this.options.get(id).chunk));
  }
  texture(file) {
    return memo(this.textures, file, () => readTexture(file)).then((texture) => {
      this.recent.delete(file);
      this.recent.set(file, texture);
      return texture;
    });
  }
  async prepare(selection) {
    const parts = await Promise.all(
      this.manifest.slots.map(async (slot) => [slot.id, await this.chunk(selection[slot.id])]),
    );
    const graph = { ...this.core.nodes },
      records = new Map(),
      draw = [],
      files = new Set();
    for (const [slot, part] of parts) {
      Object.assign(graph, part.nodes);
      for (const r of part.records) {
        records.set(r.id, r);
        files.add(r.atlas);
      }
      for (const id of part.draws) draw.push({ id, slot });
    }
    const textures = new Map(await Promise.all([...files].map(async (f) => [f, await this.texture(f)])));
    draw.sort((a, b) => records.get(a.id).z - records.get(b.id).z);
    return { graph, records, draw, textures };
  }
  async prefetch(id) {
    const part = await this.chunk(id);
    await Promise.all([...new Set(part.records.map((r) => r.atlas))].map((f) => this.texture(f)));
  }
  trim(inUse) {
    let bytes = [...this.recent.values()].reduce((sum, t) => sum + t.bytes, 0);
    for (const [file, texture] of this.recent) {
      if (bytes < 64 * 1024 * 1024) break;
      if (inUse.has(file)) continue;
      this.recent.delete(file);
      this.textures.delete(file);
      bytes -= texture.bytes;
    }
  }
}
