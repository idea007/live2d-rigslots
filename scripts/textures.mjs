import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
export async function saveHashed(dir, name, suffix, bytes) {
  const file = name + '.' + digest(bytes).slice(0, 16) + '.' + suffix;
  await writeFile(path.join(dir, file), bytes);
  return file;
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
