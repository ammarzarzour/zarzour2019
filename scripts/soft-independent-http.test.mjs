// Independent-origin smoke test; no production data or external requests.
// Run: node --test scripts/soft-independent-http.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildSoftStandalone, softFiles } from './build-soft-standalone.mjs';

test('Soft bundle serves at its own origin without Travel routes', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'soft-http-'));
  const destination = path.join(root, 'site');
  const server = createServer(async (req, res) => {
    const route = new URL(req.url, 'http://localhost').pathname;
    const file = route === '/' ? 'index.html' : route.slice(1);
    if (!softFiles.includes(file)) {
      res.writeHead(404).end();
      return;
    }
    try {
      const bytes = await readFile(path.join(destination, file));
      res.writeHead(200, { 'Content-Type': file.endsWith('.mjs') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8' });
      res.end(bytes);
    } catch {
      res.writeHead(500).end();
    }
  });
  try {
    await buildSoftStandalone(path.resolve('docs/soft'), destination);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const origin = 'http://127.0.0.1:' + server.address().port;
    for (const file of softFiles) {
      const response = await fetch(origin + '/' + file, { redirect: 'error' });
      assert.equal(response.status, 200, file);
      assert.match(response.headers.get('content-type'), file.endsWith('.mjs') ? /javascript/ : /text\/html/);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), await readFile(path.join(destination, file)));
    }
    const home = await fetch(origin + '/');
    assert.equal(home.status, 200);
    assert.deepEqual(Buffer.from(await home.arrayBuffer()), await readFile(path.join(destination, 'index.html')));
    for (const route of ['/travel/', '/dashboard.html', '/soft/', '/missing.mjs']) {
      const response = await fetch(origin + route);
      assert.equal(response.status, 404, route);
      await response.arrayBuffer();
    }
  } finally {
    if (server.listening) await new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); });
    await rm(root, { recursive: true, force: true });
  }
});
