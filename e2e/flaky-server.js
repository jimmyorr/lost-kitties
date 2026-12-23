import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

const DIST = join(import.meta.dirname, '../dist');
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

/**
 * Serve dist/ with network faults, which also reach the service worker's own requests.
 * `fault(path)` returns 'stall', 'drop', 'cut' (half the body), 'error' (503) or nothing.
 * `deploy()` switches to a new version with renamed scripts and styles.
 */
export async function startFlakyServer() {
  const state = { fault: () => null, version: 1 };
  const stalled = new Set();

  async function readDist(path) {
    if (state.version === 1) return readFile(join(DIST, path));
    if (path === '/index.html') {
      const html = await readFile(join(DIST, path), 'utf8');
      return Buffer.from(
        html
          .replace(/(assets\/main-[\w-]+)\.(js|css)/g, '$1.v2.$2')
          .replace('<html', '<html data-version="2"')
      );
    }
    if (/\/assets\/main-/.test(path)) {
      // Like a real deploy, the old files are gone.
      if (!path.includes('.v2.')) throw new Error('Not found');
      return readFile(join(DIST, path.replace('.v2.', '.')));
    }
    return readFile(join(DIST, path));
  }

  const server = createServer(async (req, res) => {
    let { pathname } = new URL(req.url, 'http://localhost');
    if (pathname === '/') pathname = '/index.html';
    const fault = state.fault(pathname);
    if (fault === 'stall') {
      stalled.add(req.socket);
      return;
    }
    if (fault === 'drop') {
      req.socket.destroy();
      return;
    }
    if (fault === 'error') {
      res.writeHead(503, { 'content-type': 'text/html' }).end('<h1>Unavailable</h1>');
      return;
    }
    try {
      const body = await readDist(pathname);
      res.writeHead(200, {
        'content-type': TYPES[extname(pathname)] ?? 'application/octet-stream',
        'content-length': body.length,
        // Keep the browser's own cache from hiding what the service worker has saved.
        'cache-control': 'no-store',
      });
      if (fault === 'cut') {
        res.write(body.subarray(0, body.length / 2), () => req.socket.destroy());
      } else {
        res.end(body);
      }
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, 'localhost', done));

  return {
    url: `http://localhost:${server.address().port}/`,
    /** Also ends stalled requests, or the browser would queue new ones for the same file behind them. */
    setFault(fault) {
      for (const socket of stalled) socket.destroy();
      stalled.clear();
      state.fault = typeof fault === 'function' ? fault : () => fault;
    },
    deploy() {
      state.version = 2;
    },
    close() {
      server.closeAllConnections();
      return new Promise((done) => server.close(done));
    },
  };
}
