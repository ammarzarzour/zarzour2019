// Verify that the EXACT eight-file Zarzour Soft release works when served as
// an independent static site; no real network endpoint, database, or login.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { softFiles } from './build-soft-standalone.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'zarzour-soft');
const permitted = new Set(softFiles);
let server;
let origin;

async function sendAsset(request, response) {
  let pathname;
  try { pathname = new URL(request.url, 'http://localhost').pathname; }
  catch { response.writeHead(400).end(); return; }
  // Simulate either a separate site's root or a separate hosting subpath.
  if (pathname.startsWith('/standalone-soft/')) pathname = pathname.slice('/standalone-soft/'.length);
  else pathname = pathname.slice(1);
  const name = pathname || 'index.html';
  if (!permitted.has(name)) { response.writeHead(404).end('Not found in independent Soft artifact'); return; }
  try {
    const content = await readFile(path.join(root, name));
    response.writeHead(200, {
      'Content-Type': name.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    response.end(content);
  } catch { response.writeHead(500).end('Missing packaged asset'); }
}

before(async () => {
  server = createServer((request, response) => { void sendAsset(request, response); });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  if (server) await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
});

test('real independent release has exactly the eight allowlisted source-matching files', async () => {
  assert.deepEqual((await readdir(root)).sort(), [...softFiles].sort());
  for (const name of softFiles) {
    const actual = await readFile(path.join(root, name));
    const source = await readFile(path.resolve(root, '..', '..', 'docs', 'soft', name));
    assert.deepEqual(actual, source, 'release bytes differ from audited source for ' + name);
  }
});

test('all pages and browser modules are accessible at a separate static host root', async () => {
  for (const name of softFiles) {
    const response = await fetch(origin + '/' + name);
    assert.equal(response.status, 200, name);
    assert.match(response.headers.get('content-type'), name.endsWith('.html') ? /text\/html/ : /text\/javascript/);
    assert.equal((await response.arrayBuffer()).byteLength, (await readFile(path.join(root, name))).byteLength);
  }
  const homepage = await fetch(origin + '/');
  assert.equal(homepage.status, 200);
  assert.equal(await homepage.text(), await readFile(path.join(root, 'index.html'), 'utf8'));
});

test('independent site also resolves its exact relative pages from a subpath', async () => {
  for (const name of ['index.html', 'brief.html', 'projects.html', 'office-demo.html', 'brief.mjs', 'projects-model.mjs']) {
    const response = await fetch(origin + '/standalone-soft/' + name);
    assert.equal(response.status, 200, name);
    assert.equal(await response.text(), await readFile(path.join(root, name), 'utf8'));
  }
  const index = await (await fetch(origin + '/standalone-soft/')).text();
  for (const href of ['brief.html', 'projects.html', 'office-demo.html']) {
    assert.ok(index.includes('href="' + href + '"'));
    assert.equal((await fetch(new URL(href, origin + '/standalone-soft/'))).status, 200);
  }
});

test('travel screens, API routes, arbitrary files and missing scripts are not served', async () => {
  for (const url of [
    '/dashboard.html', '/bookings.html', '/soft/private.json', '/api/orders',
    '/standalone-soft/../dashboard.html', '/standalone-soft/dashboard.html',
    '/standalone-soft/secret.env', '/standalone-soft/unknown.mjs'
  ]) {
    const response = await fetch(origin + url);
    assert.equal(response.status, 404, url);
  }
});

test('the standalone browser modules make no Travel or remote runtime requests', async () => {
  for (const name of softFiles) {
    const content = await readFile(path.join(root, name), 'utf8');
    assert.doesNotMatch(content, /\b(?:fetch\s*\(|XMLHttpRequest\b|WebSocket\b|sendBeacon\s*\()/i, name);
    assert.doesNotMatch(content, /<\s*(?:iframe|base)\b/i, name);
    assert.doesNotMatch(content, /(?:^|["'])\/(?:api|travel|dashboard)/i, name);
  }
});

test('office demo keeps same-reference edits, exports, and resets separate', async () => {
  const {runInNewContext} = await import('node:vm');
  const html = await (await fetch(origin + '/standalone-soft/office-demo.html')).text();
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, 'served demo script missing');
  const boundary = script.indexOf('const labels =');
  assert.ok(boundary > 0);
  const untouched = {'zarzour-soft-projects-v1':'soft sentinel','zarzour-bookings-v1':'travel sentinel'};
  const values = new Map(Object.entries(untouched));
  const storage = {
    getItem:key=>values.get(key) ?? null,
    setItem:(key,value)=>values.set(key,value),
    removeItem:key=>values.delete(key),
  };
  const make = runInNewContext(script.slice(0,boundary) + '\ncreateDemo');
  const demo = make(storage);
  assert.equal(demo.booking('travel').reference, demo.booking('umrah').reference);
  assert.equal(demo.summary('travel').overdue, 4);
  assert.equal(demo.summary('umrah').today, 3);
  assert.throws(()=>demo.update('umrah',0), /Expected/);
  demo.update('umrah',6);
  assert.equal(make(storage).summary('umrah').today, 6);
  assert.equal(demo.exportOffice('travel').bookings[0].headcount, 4);
  assert.equal(demo.exportOffice('umrah').bookings[0].headcount, 6);
  assert.equal(demo.exportOffice('umrah').bookings.length, 1);
  demo.reset('umrah');
  assert.equal(demo.summary('umrah').today, 3);
  const officeKey='zarzour-soft-fictional-office-v1:umrah';
  for (const bad of ['',' 4','04','4.0','4e0','0x4','100','0']) {
    values.set(officeKey,bad);
    assert.throws(()=>demo.booking('umrah'), /Invalid local demo data/);
    assert.throws(()=>demo.exportOffice('umrah'), /Invalid local demo data/);
    assert.equal(demo.booking('travel').headcount,4);
  }
  demo.reset('umrah');
  assert.equal(demo.booking('umrah').headcount,3);
  assert.match(html,/form-action 'none'/);
  for(const id of ['headcount','save','reset','export']) assert.match(html,new RegExp('id="'+id+'"[^>]*disabled'));
  assert.deepEqual(Object.fromEntries(values), untouched);
});

test('office language toggle preserves only the current unsaved draft', async () => {
  const {runInNewContext} = await import('node:vm');
  const html = await (await fetch(origin + '/office-demo.html')).text();
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  const nodes = new Map();
  const el = id => {
    if (!nodes.has(id)) nodes.set(id,{
      value:'', disabled:['headcount','save','reset','export'].includes(id),
      textContent:'', setAttribute(){},
      get valueAsNumber(){return this.value==='' ? NaN : Number(this.value)}
    });
    return nodes.get(id);
  };
  const values = new Map();
  let unavailable = false;
  const storage = {
    getItem:key=>{if(unavailable)throw Error('unavailable');return values.get(key)??null;},
    setItem:(key,value)=>values.set(key,value), removeItem:key=>values.delete(key)
  };
  const document = {getElementById:el,documentElement:{}};
  runInNewContext(script,{document,window:{localStorage:storage}});
  const input=el('headcount'), save=()=>el('edit').onsubmit({preventDefault(){}});
  assert.equal(String(input.value),'4');
  input.value='6';
  el('language').onclick();
  assert.equal(document.documentElement.lang,'en');
  assert.equal(String(input.value),'6');
  assert.match(el('summary').textContent,/overdue: 4/);
  assert.equal(values.size,0);
  el('language').onclick();
  assert.equal(String(input.value),'6');
  save();
  assert.equal(values.get('zarzour-soft-fictional-office-v1:travel'),'6');
  assert.equal(String(input.value),'6');
  el('umrah').onclick();
  assert.equal(String(input.value),'3');
  input.value='';
  el('language').onclick();
  assert.equal(input.value,'');
  save();
  assert.equal(values.has('zarzour-soft-fictional-office-v1:umrah'),false);
  input.value='100';
  el('language').onclick();
  assert.equal(String(input.value),'100');
  save();
  assert.equal(values.has('zarzour-soft-fictional-office-v1:umrah'),false);
  el('travel').onclick();
  assert.equal(String(input.value),'6');
  input.value='8';
  unavailable=true;
  el('language').onclick();
  assert.equal(input.disabled,true);
  assert.equal(el('save').disabled,true);
  assert.equal(el('export').disabled,true);
  assert.equal(input.value,'');
  assert.equal(values.get('zarzour-soft-fictional-office-v1:travel'),'6');
});
