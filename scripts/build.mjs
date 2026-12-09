import { copyFile, cp, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { packFiles } from './pack-files.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({ options: { pack: { type: 'string' } } });
const pack = path.resolve(values.pack || path.join(root, 'public/rig'));
const files = await packFiles(pack);
const cache = path.join(root, '.local');
await mkdir(cache, { recursive: true });
const staging = await mkdtemp(path.join(cache, 'build-'));
try {
  const site = path.join(staging, 'site');
  await mkdir(path.join(site, 'rig'), { recursive: true });
  await cp(path.join(root, 'src'), path.join(site, 'src'), { recursive: true });
  await copyFile(path.join(root, 'index.html'), path.join(site, 'index.html'));
  for (const file of files) await copyFile(path.join(pack, file), path.join(site, 'rig', file));

  const dist = path.join(root, 'dist');
  await rm(dist, { recursive: true, force: true });
  await rename(site, dist);
  console.log('静态网站已生成到 dist/，包含当前模型清单引用的 ' + files.length + ' 个文件。');
} finally {
  await rm(staging, { recursive: true, force: true });
}
