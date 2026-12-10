import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
export async function saveHashed(dir, name, suffix, bytes) {
  const file = name + '.' + digest(bytes).slice(0, 16) + '.' + suffix;
  await writeFile(path.join(dir, file), bytes);
  return file;
}

// Recover the lip ink from a light skin matte so it can blend over another face.
export function removeSkinMatte(pixels, skin) {
  const ink = Buffer.alloc(pixels.length);
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue;
    const coverage = Math.max(
      0,
      (skin[0] - pixels[i]) / skin[0],
      (skin[1] - pixels[i + 1]) / skin[1],
      (skin[2] - pixels[i + 2]) / skin[2],
    );
    if (!coverage) continue;
    ink[i + 3] = Math.round(pixels[i + 3] * coverage);
    for (let ch = 0; ch < 3; ch++) {
      const color = skin[ch] + (pixels[i + ch] - skin[ch]) / coverage;
      ink[i + ch] = Math.round(Math.max(0, Math.min(255, color)));
    }
  }
  return ink;
}

// Match the original face's upper oval, then ease into the existing side contour.
export function roundFaceTop({ pixels, width, height }) {
  const result = Buffer.from(pixels),
    centerX = width / 2,
    ovalY = height * 0.41,
    radiusX = width * 0.445,
    radiusY = height * 0.37,
    endY = height * 0.52;
  for (let y = 0; y + 0.5 < endY; y++) {
    const row = y + 0.5;
    let span;
    if (row < ovalY) {
      const rise = (ovalY - row) / radiusY;
      span = radiusX * Math.sqrt(Math.max(0, 1 - rise * rise));
    } else {
      const t = (row - ovalY) / (endY - ovalY);
      span = radiusX + (centerX - radiusX) * t * t * (3 - 2 * t);
    }
    const left = centerX - span,
      right = centerX + span;
    for (let x = 0; x < width; x++) {
      const coverage = Math.max(0, Math.min(x + 1, right) - Math.max(x, left));
      const alpha = (y * width + x) * 4 + 3;
      result[alpha] = Math.round(result[alpha] * coverage);
    }
  }
  return result;
}

// Each atlas belongs to a selectable option. Two pixels isolate the sampled edges.
export async function createAtlases(sharp, sources, out) {
  const limit = 2048,
    gap = 2,
    sheets = [],
    placements = new Map();
  const sorted = [...sources].sort((a, b) => b.height - a.height || a.id.localeCompare(b.id));
  for (const item of sorted) {
    let chosen;
    for (const sheet of sheets) {
      let x = sheet.x,
        y = sheet.y,
        line = sheet.line;
      if (x + item.width + gap > limit) {
        x = gap;
        y += line + gap * 2;
        line = 0;
      }
      if (y + item.height + gap <= limit) {
        chosen = { sheet, x, y, line };
        break;
      }
    }
    if (!chosen) {
      const sheet = { items: [], x: gap, y: gap, line: 0, width: 1, height: 1 };
      sheets.push(sheet);
      chosen = { sheet, x: gap, y: gap, line: 0 };
    }
    const { sheet, x, y, line } = chosen;
    sheet.items.push({ item, x, y });
    sheet.x = x + item.width + gap * 2;
    sheet.y = y;
    sheet.line = Math.max(line, item.height);
    sheet.width = Math.max(sheet.width, x + item.width + gap);
    sheet.height = Math.max(sheet.height, y + item.height + gap);
  }
  for (const sheet of sheets) {
    const raw = Buffer.alloc(sheet.width * sheet.height * 4);
    for (const { item, x, y } of sheet.items) {
      for (let row = 0; row < item.height; row++)
        item.pixels.copy(
          raw,
          ((y + row) * sheet.width + x) * 4,
          row * item.width * 4,
          (row + 1) * item.width * 4,
        );
    }
    const bytes = await sharp(raw, { raw: { width: sheet.width, height: sheet.height, channels: 4 } })
      .webp({ quality: 94, alphaQuality: 100, effort: 3 })
      .toBuffer();
    const file = await saveHashed(out, 'atlas', 'webp', bytes);
    for (const { item, x, y } of sheet.items)
      placements.set(item.id, {
        file,
        x,
        y,
        w: sheet.width,
        h: sheet.height,
        width: item.width,
        height: item.height,
      });
  }
  return placements;
}

export async function decodeTexture(sharp, bytes, id) {
  const { data, info } = await sharp(bytes)
    .toColourspace('srgb')
    .ensureAlpha()
    .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { id, pixels: data, width: info.width, height: info.height };
}
