import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { isRemovedFamily } from './board-catalog.mjs';

export async function packFiles(dir) {
  const manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'));
  if (manifest.version !== 1 || !manifest.slots?.length) throw new Error('模型清单格式无效');
  const files = new Set(['manifest.json']);
  const add = (name, kind, ext) => {
    if (typeof name !== 'string' || !new RegExp('^' + kind + '\\.[0-9a-f]{16}\\.' + ext + '$').test(name))
      throw new Error('模型清单文件名无效');
    files.add(name);
  };
  add(manifest.core, 'skeleton', 'json');
  add(manifest.engine, 'engine', 'js');
  add(manifest.poster, 'poster', 'webp');
  const chunks = new Set();
  for (const slot of manifest.slots)
    for (const option of slot.options) {
      if (isRemovedFamily(option.family)) throw new Error('此模型包包含已移除的角色部件，请重新导入画板。');
      add(option.chunk, 'part', 'json');
      chunks.add(option.chunk);
      if (option.thumb) add(option.thumb, 'swatch', 'webp');
    }
  for (const file of chunks) {
    const chunk = JSON.parse(await readFile(path.join(dir, file), 'utf8'));
    for (const draw of chunk.records) add(draw.atlas, 'atlas', 'webp');
  }
  return [...files].sort();
}
