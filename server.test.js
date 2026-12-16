'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');
const { createServer } = require('../server');

const listen = async opts => {
  const server = createServer(opts);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return server;
};
async function client(server) {
  const ws = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws`);
  const inbox = [], waiters = [];
  ws.on('message', raw => {
    const m = JSON.parse(raw);
    const i = waiters.findIndex(w => w.type === m.t);
    if (i >= 0) waiters.splice(i, 1)[0].ok(m); else inbox.push(m);
  });
  await new Promise(r => ws.on('open', r));
  return {
    ws, inbox,
    send: o => ws.send(JSON.stringify(o)),
    next(type) {
      const i = inbox.findIndex(m => m.t === type);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      return new Promise((ok, no) => {
        const timer = setTimeout(() => no(new Error('timeout waiting for ' + type)), 3000);
        waiters.push({ type, ok: m => { clearTimeout(timer); ok(m); } });
      });
    }
  };
}
const key = i => 'player-secret-' + i;
async function room(server) {
  const host = await client(server);
  host.send({ t: 'create' });
  const hosting = await host.next('hosting');
  return { host, code: hosting.state.code, hostKey: hosting.key };
}
async function join(server, code, i) {
  const c = await client(server);
  c.send({ t: 'join', code, key: key(i), name: 'P' + i, color: '#ff0000' });
  c.joined = await c.next('joined');
  return c;
}
const style = { brush: 'pen', color: { type: 'solid', c: '#00ff00' }, size: 10, alpha: 1 };
async function stroke(p, id) {
  p.send({ t: 'start', id, style, pts: [[0.1, 0.1]] });
  p.send({ t: 'pts', id, pts: [[0.2, 0.2], [0.3, 0.25]] });
  p.send({ t: 'end', id });
}
const sync = async c => { c.send({ t: 'ping' }); await c.next('pong'); };

test('room codes, 10 players, 11th rejected', async () => {
  const server = await listen();
  const { code } = await room(server);
  assert.match(code, /^\d{6}$/);
  const players = [];
  for (let i = 0; i < 10; i++) players.push(await join(server, code, i));
  const extra = await client(server);
  extra.send({ t: 'join', code, key: key(99), name: 'x' });
  assert.equal((await extra.next('error')).error, 'full');
  extra.send({ t: 'join', code: '000000', key: key(99) });
  assert.equal((await extra.next('error')).error, 'no-room');
  await server.shutdown();
});

test('simultaneous drawing is synced, late joiner gets everything', async () => {
  const server = await listen();
  const { host, code } = await room(server);
  const players = [];
  for (let i = 0; i < 9; i++) players.push(await join(server, code, i));
  players.forEach(p => p.send({ t: 'start', id: 1, style, pts: [[0.1, 0.1]] }));
  players.forEach(p => p.send({ t: 'pts', id: 1, pts: [[0.5, 0.5]] }));
  players.forEach(p => p.send({ t: 'end', id: 1 }));
  for (let i = 0; i < 9; i++) await host.next('end');
  const late = await join(server, code, 9);
  assert.equal(late.joined.state.strokes.length, 9);
  assert.ok(late.joined.state.strokes.every(s => s.points.length === 2 && !s.live));
  await server.shutdown();
});

test('undo, redo, clear are per player; permissions and kick', async () => {
  const server = await listen();
  const { host, code } = await room(server);
  const a = await join(server, code, 1), b = await join(server, code, 2);
  await stroke(a, 1); await host.next('end');
  await stroke(b, 1); await host.next('end');
  a.send({ t: 'undo' });
  let vis = await host.next('vis');
  assert.deepEqual([vis.ids, vis.hidden], [[a.joined.pid + ':1'], true]);
  a.send({ t: 'redo' });
  assert.equal((await host.next('vis')).hidden, false);
  b.send({ t: 'clear' });
  assert.equal((await host.next('vis')).ids.length, 2);
  b.send({ t: 'undo' });
  assert.equal((await host.next('vis')).hidden, false);

  host.send({ t: 'settings', shared: false });
  await host.next('settings');
  b.send({ t: 'clear' });
  await b.next('denied');
  host.send({ t: 'perm', pid: a.joined.pid, canDraw: false });
  await sync(host);
  a.send({ t: 'start', id: 2, style, pts: [[0, 0]] });
  await a.next('denied');

  host.send({ t: 'kick', pid: a.joined.pid });
  await a.next('kicked');
  const again = await client(server);
  again.send({ t: 'join', code, key: key(1) });
  assert.equal((await again.next('error')).error, 'kicked');
  // A player cannot use host commands.
  b.send({ t: 'new' });
  await sync(b);
  assert.equal(server.hub.rooms.get(code).strokes.length, 2);
  await server.shutdown();
});

test('backgrounds are validated and shared', async () => {
  const server = await listen();
  const { host, code } = await room(server);
  const p = await join(server, code, 1);
  p.send({ t: 'bg', background: { type: 'gen', id: 'neon:4' } });
  assert.equal((await host.next('bg')).background.id, 'neon:4');
  p.send({ t: 'bg', background: { type: 'image', data: 'javascript:alert(1)' } });
  assert.equal((await p.next('error')).error, 'bad-image');
  p.send({ t: 'bg', background: { type: 'image', data: 'data:image/png;base64,iVBORw0KGgo=' } });
  assert.equal((await host.next('bg')).background.type, 'image');
  await server.shutdown();
});

test('reconnect keeps identity and drawings; live stroke is closed on drop', async () => {
  const server = await listen();
  const { host, code, hostKey } = await room(server);
  const p = await join(server, code, 1);
  p.send({ t: 'start', id: 5, style, pts: [[0.1, 0.1]] });
  await host.next('start');
  p.ws.terminate();
  await host.next('end');
  const back = await join(server, code, 1);
  assert.equal(back.joined.pid, p.joined.pid);
  assert.equal(back.joined.state.strokes.length, 1);
  host.ws.terminate();
  const tv = await client(server);
  tv.send({ t: 'resume', code, key: 'wrong' });
  assert.equal((await tv.next('error')).error, 'bad-key');
  tv.send({ t: 'resume', code, key: hostKey });
  assert.equal((await tv.next('hosting')).state.strokes.length, 1);
  await server.shutdown();
});

test('room survives restart from disk, or from the TV backup without disk', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-'));
  let server = await listen({ dataDir: dir });
  const { host, code, hostKey } = await room(server);
  const p = await join(server, code, 1);
  await stroke(p, 1); await host.next('end');
  const backup = { strokes: server.hub.rooms.get(code).strokes, background: { type: 'gen', id: 'art:2' } };
  await server.shutdown();

  server = await listen({ dataDir: dir });
  let tv = await client(server);
  tv.send({ t: 'resume', code, key: hostKey });
  assert.equal((await tv.next('hosting')).state.strokes.length, 1);
  await server.shutdown();

  server = await listen();                       // disk gone
  tv = await client(server);
  tv.send({ t: 'resume', code, key: hostKey, backup });
  const restored = await tv.next('hosting');
  assert.equal(restored.state.strokes.length, 1);
  assert.equal(restored.state.background.id, 'art:2');
  const again = await join(server, code, 1);
  again.send({ t: 'undo' });
  assert.equal((await tv.next('vis')).hidden, true);
  await server.shutdown();
  fs.rmSync(dir, { recursive: true });
});

test('static files served, traversal blocked', async () => {
  const server = await listen();
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const u of ['/', '/tv', '/play', '/js/tv.js', '/css/app.css', '/healthz', '/api/backgrounds']) {
    assert.equal((await fetch(base + u)).status, 200, u);
  }
  assert.notEqual((await fetch(base + '/..%2fserver.js')).status, 200);
  await server.shutdown();
});
