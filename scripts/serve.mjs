import http from 'node:http';
import { createReadStream } from 'node:fs';
import { createGzip } from 'node:zlib';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';

const project = fileURLToPath(new URL('../', import.meta.url));
const built = process.argv.includes('--dist');
const root = built ? path.join(project, 'dist') : project;
const port = Number(process.env.PORT || 7916);
const types = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};
const server = http.createServer(async (req, res) => {
  try {
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = pathname === '/' ? '/index.html' : pathname;
    if (
      !/^\/(?:index\.html$|(?:src|rig)\/[\w./-]+$)/.test(file) ||
      file.split('/').some((s) => s.startsWith('.'))
    ) {
      res.writeHead(404).end();
      return;
    }
    const disk = await realpath(path.join(root, !built && file.startsWith('/rig/') ? 'public' : '', file));
    if (!disk.startsWith(path.resolve(root) + path.sep)) {
      res.writeHead(404).end();
      return;
    }
    const meta = await stat(disk);
    if (!meta.isFile()) {
      res.writeHead(404).end();
      return;
    }
    const ext = path.extname(disk);
    const zipped =
      meta.size > 1024 &&
      ['.js', '.json', '.css', '.html'].includes(ext) &&
      /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    const headers = {
      'Content-Type':
        (types[ext] || 'application/octet-stream') +
        (['.js', '.html', '.css', '.json'].includes(ext) ? '; charset=utf-8' : ''),
      'Cache-Control': /\.[a-f\d]{12,64}\./.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Accept-Encoding',
    };
    if (zipped) headers['Content-Encoding'] = 'gzip';
    else headers['Content-Length'] = meta.size;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    if (zipped) await pipeline(createReadStream(disk), createGzip(), res);
    else await pipeline(createReadStream(disk), res);
  } catch {
    if (!res.headersSent) res.writeHead(404);
    res.end();
  }
});
server.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => console.log('Rigslots  http://localhost:' + port + '/'));
