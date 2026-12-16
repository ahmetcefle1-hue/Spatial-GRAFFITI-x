'use strict';
// Authoritative room state: players, strokes, undo history, permissions, persistence.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_PLAYERS = 10;
const MAX_STROKES = 4000;
const MAX_POINTS = 1500;            // per stroke; clients split longer ones
const MAX_ROOM_POINTS = 600000;
const MAX_ROOMS = 300;
const MAX_IMAGE = 1500000;          // chars of a data URL
const SEAT_HOLD = 2 * 60 * 1000;    // keep a disconnected player's seat
const ROOM_TTL = 6 * 60 * 60 * 1000;

const BRUSHES = ['pen', 'marker', 'neon', 'spray', 'soft', 'rainbow', 'eraser'];
const HEX = /^#[0-9a-f]{6}$/i;

const clamp = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const hash = s => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 16);
const cleanName = s => String(s || '').replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').trim().slice(0, 20) || 'Player';

function cleanColor(c) {
  if (!c || typeof c !== 'object') return { type: 'solid', c: '#ff2d95' };
  const stops = Array.isArray(c.stops) ? c.stops.filter(s => HEX.test(s)).slice(0, 8) : [];
  if (c.type === 'rainbow') return { type: 'rainbow' };
  if (c.type === 'gradient' && stops.length > 1) return { type: 'gradient', stops };
  if (c.type === 'anim' && stops.length > 1) return { type: 'anim', stops };
  return { type: 'solid', c: HEX.test(c.c) ? c.c : '#ff2d95' };
}

function cleanStyle(s = {}) {
  return {
    brush: BRUSHES.includes(s.brush) ? s.brush : 'pen',
    color: cleanColor(s.color),
    size: clamp(s.size, 2, 140, 14),
    alpha: clamp(s.alpha, 0.05, 1, 1)
  };
}

function cleanPoints(pts, room) {
  if (!Array.isArray(pts)) return [];
  const out = [];
  for (const p of pts.slice(0, 120)) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    out.push([Math.round(clamp(p[0], 0, 1, 0) * 1e4) / 1e4, Math.round(clamp(p[1], 0, 1, 0) * 1e4) / 1e4]);
  }
  return out;
}

function cleanBackground(b) {
  if (!b || typeof b !== 'object') return null;
  if (b.type === 'gen' && /^[a-z]{2,12}:\d{1,9}$/.test(b.id)) return { type: 'gen', id: b.id };
  if (b.type === 'file' && /^[\w\- .]{1,80}\.(png|jpe?g|webp|svg)$/i.test(b.name)) return { type: 'file', name: b.name };
  if (b.type === 'image' && typeof b.data === 'string' && b.data.length <= MAX_IMAGE &&
      /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(b.data)) return { type: 'image', data: b.data };
  return null;
}

const tx = (ws, obj) => { if (ws && ws.readyState === 1) ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj)); };

class Room {
  constructor(code, hostKey) {
    this.code = code;
    this.hostKey = hostKey;              // hashed
    this.host = null;
    this.players = new Map();            // pid -> player
    this.strokes = [];                   // paint order = completion order
    this.byId = new Map();
    this.undo = [];                      // {actor, type:'stroke'|'clear', ids}
    this.redo = [];
    this.banned = new Set();
    this.background = { type: 'gen', id: 'brick:1' };
    this.settings = { locked: false, shared: true };
    this.points = 0;
    this.seq = 0;
    this.touched = Date.now();
    this.dirty = true;
  }

  playerList() {
    return [...this.players.values()].map(p => ({
      pid: p.pid, name: p.name, color: p.color, online: !!p.ws, canDraw: p.canDraw
    }));
  }

  state() {
    return {
      code: this.code, background: this.background, settings: this.settings,
      players: this.playerList(), strokes: this.strokes
    };
  }

  broadcast(obj, except) {
    const data = JSON.stringify(obj);
    if (this.host !== except) tx(this.host, data);
    for (const p of this.players.values()) if (p.ws && p.ws !== except) tx(p.ws, data);
  }

  sendPlayers() { this.broadcast({ t: 'players', players: this.playerList() }); }

  add(stroke) {
    this.strokes.push(stroke);
    this.byId.set(stroke.id, stroke);
    this.points += stroke.points.length;
    // Trim the oldest strokes once limits are reached.
    while (this.strokes.length > MAX_STROKES || this.points > MAX_ROOM_POINTS) {
      const old = this.strokes.shift();
      this.byId.delete(old.id);
      this.points -= old.points.length;
    }
  }

  end(stroke) {
    if (!stroke || !stroke.live) return;
    delete stroke.live;
    const i = this.strokes.indexOf(stroke);
    if (i >= 0) { this.strokes.splice(i, 1); this.strokes.push(stroke); }
    this.broadcast({ t: 'end', id: stroke.id });
    this.dirty = true;
  }

  endAll(pid) {
    for (const s of this.strokes.filter(s => s.live && (!pid || s.pid === pid))) this.end(s);
  }

  setHidden(ids, hidden) {
    const done = [];
    for (const id of ids) {
      const s = this.byId.get(id);
      if (s) { s.hidden = hidden; done.push(id); }
    }
    if (done.length) this.broadcast({ t: 'vis', ids: done, hidden });
    this.dirty = true;
  }

  // actor: a player id, or 'host' (which may undo anyone's latest action)
  step(actor, from, to, undoing) {
    for (let i = from.length - 1; i >= 0; i--) {
      if (actor !== 'host' && from[i].actor !== actor) continue;
      const [action] = from.splice(i, 1);
      to.push(action);
      this.setHidden(action.ids, action.type === 'stroke' ? undoing : !undoing);
      return;
    }
  }

  record(actor, type, ids) {
    this.undo.push({ actor, type, ids });
    if (this.undo.length > 1000) this.undo.shift();
    this.redo = this.redo.filter(a => a.actor !== actor);
  }

  clear(actor) {
    this.endAll();
    const ids = this.strokes.filter(s => !s.hidden).map(s => s.id);
    if (!ids.length) return;
    this.record(actor, 'clear', ids);
    this.setHidden(ids, true);
  }

  reset() {
    this.strokes = []; this.byId.clear(); this.undo = []; this.redo = []; this.points = 0;
    this.broadcast({ t: 'reset' });
    this.dirty = true;
  }

  load(data) {
    this.background = cleanBackground(data.background) || this.background;
    if (data.settings) this.settings = { locked: !!data.settings.locked, shared: data.settings.shared !== false };
    for (const pid of Array.isArray(data.banned) ? data.banned : []) this.banned.add(String(pid));
    for (const s of Array.isArray(data.strokes) ? data.strokes.slice(-MAX_STROKES) : []) {
      if (!s || typeof s.id !== 'string' || !Array.isArray(s.points) || this.byId.has(s.id)) continue;
      const points = [];
      for (let i = 0; i < Math.min(s.points.length, MAX_POINTS); i += 120) {
        points.push(...cleanPoints(s.points.slice(i, i + 120)));
      }
      if (!points.length) continue;
      const stroke = { id: s.id.slice(0, 40), pid: String(s.pid).slice(0, 16), ...cleanStyle(s), points };
      if (s.hidden) stroke.hidden = true;
      else this.undo.push({ actor: stroke.pid, type: 'stroke', ids: [stroke.id] });
      this.add(stroke);
    }
    this.undo = this.undo.slice(-1000);
  }
}

class Hub {
  constructor({ dataDir } = {}) {
    this.rooms = new Map();
    this.attempts = new Map();           // ip -> {n, reset}
    this.dataDir = dataDir || null;
    this.restore();
  }

  restore() {
    if (!this.dataDir) return;
    fs.mkdirSync(this.dataDir, { recursive: true });
    for (const f of fs.readdirSync(this.dataDir)) {
      if (!/^\d{6}\.json$/.test(f)) continue;
      try {
        const data = JSON.parse(fs.readFileSync(path.join(this.dataDir, f)));
        const room = new Room(data.code, data.hostKey);
        room.load(data);
        room.dirty = false;
        this.rooms.set(room.code, room);
      } catch (e) { console.error('could not restore', f, e.message); }
    }
  }

  flush() {
    if (!this.dataDir) return;
    for (const room of this.rooms.values()) {
      if (!room.dirty) continue;
      const file = path.join(this.dataDir, room.code + '.json');
      const data = JSON.stringify({ ...room.state(), players: undefined, hostKey: room.hostKey, banned: [...room.banned] });
      try {
        fs.writeFileSync(file + '.tmp', data);
        fs.renameSync(file + '.tmp', file);
        room.dirty = false;
      } catch (e) { console.error('save failed', e.message); }
    }
  }

  sweep() {
    const now = Date.now();
    for (const [code, room] of this.rooms) {
      let changed = false;
      for (const [pid, p] of room.players) {
        if (!p.ws && now - p.left > SEAT_HOLD) { room.players.delete(pid); changed = true; }
      }
      if (changed) room.sendPlayers();
      if (room.host || [...room.players.values()].some(p => p.ws)) room.touched = now;
      else if (now - room.touched > ROOM_TTL) this.remove(code);
    }
    for (const [ip, a] of this.attempts) if (now > a.reset) this.attempts.delete(ip);
    this.flush();
  }

  remove(code) {
    this.rooms.delete(code);
    if (this.dataDir) fs.rmSync(path.join(this.dataDir, code + '.json'), { force: true });
  }

  newCode() {
    let code;
    do code = String(crypto.randomInt(100000, 1000000)); while (this.rooms.has(code));
    return code;
  }

  // Limits guessing of 6-digit codes.
  blocked(ip) {
    const a = this.attempts.get(ip);
    return !!a && a.n >= 120 && Date.now() < a.reset;
  }
  failed(ip) {
    let a = this.attempts.get(ip);
    if (!a || Date.now() > a.reset) this.attempts.set(ip, a = { n: 0, reset: Date.now() + 60000 });
    a.n++;
  }

  attachHost(ws, room, key) {
    this.detach(ws);
    if (room.host && room.host !== ws) { tx(room.host, { t: 'replaced' }); room.host.room = null; }
    room.host = ws;
    ws.room = room; ws.role = 'host';
    room.touched = Date.now();
    tx(ws, { t: 'hosting', key, state: room.state() });
    room.broadcast({ t: 'host', online: true }, ws);
  }

  detach(ws) {
    const room = ws.room;
    if (!room) return;
    ws.room = null;
    if (ws.role === 'host') {
      if (room.host === ws) { room.host = null; room.broadcast({ t: 'host', online: false }); }
    } else {
      const p = room.players.get(ws.pid);
      if (p && p.ws === ws) {
        room.endAll(p.pid);
        p.ws = null; p.left = Date.now();
        room.sendPlayers();
      }
    }
  }

  disconnect(ws) { this.detach(ws); }

  handle(ws, m) {
    if (m.t === 'ping') return tx(ws, { t: 'pong', at: m.at });
    if (m.t === 'create') {
      if (this.rooms.size >= MAX_ROOMS) return tx(ws, { t: 'error', error: 'busy' });
      const key = crypto.randomBytes(16).toString('hex');
      const room = new Room(this.newCode(), hash(key));
      this.rooms.set(room.code, room);
      return this.attachHost(ws, room, key);
    }
    if (m.t === 'resume') {
      const code = String(m.code);
      let room = this.rooms.get(code);
      if (!room && m.backup && /^\d{6}$/.test(code) && typeof m.key === 'string' && this.rooms.size < MAX_ROOMS) {
        // Server restarted without its disk (free hosting): rebuild from the TV's backup.
        room = new Room(code, hash(m.key));
        room.load(m.backup);
        this.rooms.set(code, room);
      }
      if (!room) return tx(ws, { t: 'error', error: 'no-room' });
      if (room.hostKey !== hash(m.key)) return tx(ws, { t: 'error', error: 'bad-key' });
      return this.attachHost(ws, room, m.key);
    }
    if (m.t === 'join') return this.join(ws, m);

    const room = ws.room;
    if (!room) return;
    room.touched = Date.now();
    if (ws.role === 'host') this.hostMessage(ws, room, m);
    else this.playerMessage(ws, room, m);
  }

  join(ws, m) {
    if (this.blocked(ws.ip)) return tx(ws, { t: 'error', error: 'slow-down' });
    const room = this.rooms.get(String(m.code));
    if (!room) { this.failed(ws.ip); return tx(ws, { t: 'error', error: 'no-room' }); }
    if (typeof m.key !== 'string' || m.key.length < 8) return tx(ws, { t: 'error', error: 'bad-key' });
    const pid = hash(m.key);
    if (room.banned.has(pid)) return tx(ws, { t: 'error', error: 'kicked' });
    let player = room.players.get(pid);
    if (!player) {
      if (room.settings.locked) return tx(ws, { t: 'error', error: 'locked' });
      if (room.players.size >= MAX_PLAYERS) {
        // A new player may take the seat of the longest-gone disconnected one.
        const gone = [...room.players.values()].filter(p => !p.ws).sort((a, b) => a.left - b.left)[0];
        if (!gone) return tx(ws, { t: 'error', error: 'full' });
        room.players.delete(gone.pid);
      }
      player = { pid, canDraw: true };
      room.players.set(pid, player);
    }
    this.detach(ws);
    if (player.ws && player.ws !== ws) { tx(player.ws, { t: 'replaced' }); player.ws.room = null; room.endAll(pid); }
    Object.assign(player, { ws, name: cleanName(m.name), color: HEX.test(m.color) ? m.color : '#00e5ff' });
    ws.room = room; ws.role = 'player'; ws.pid = pid;
    tx(ws, { t: 'joined', pid, hostOnline: !!room.host, state: room.state() });
    room.sendPlayers();
  }

  hostMessage(ws, room, m) {
    switch (m.t) {
      case 'kick': {
        const p = room.players.get(m.pid);
        if (!p) return;
        room.endAll(p.pid);
        room.banned.add(p.pid);
        room.players.delete(p.pid);
        if (p.ws) { tx(p.ws, { t: 'kicked' }); p.ws.room = null; }
        room.dirty = true;
        return room.sendPlayers();
      }
      case 'perm': {
        const p = room.players.get(m.pid);
        if (!p) return;
        p.canDraw = !!m.canDraw;
        if (!p.canDraw) room.endAll(p.pid);
        return room.sendPlayers();
      }
      case 'settings':
        if (typeof m.locked === 'boolean') room.settings.locked = m.locked;
        if (typeof m.shared === 'boolean') room.settings.shared = m.shared;
        room.dirty = true;
        return room.broadcast({ t: 'settings', settings: room.settings });
      case 'bg': return this.background(room, m, ws);
      case 'undo': room.endAll(); return room.step('host', room.undo, room.redo, true);
      case 'redo': return room.step('host', room.redo, room.undo, false);
      case 'clear': return room.clear('host');
      case 'new': return room.reset();
      case 'close': {
        room.broadcast({ t: 'closed' });
        for (const p of room.players.values()) if (p.ws) p.ws.room = null;
        ws.room = null;
        return this.remove(room.code);
      }
    }
  }

  background(room, m, ws) {
    const bg = cleanBackground(m.background);
    if (!bg) return tx(ws, { t: 'error', error: 'bad-image' });
    room.background = bg;
    room.dirty = true;
    room.broadcast({ t: 'bg', background: bg });
  }

  playerMessage(ws, room, m) {
    const p = room.players.get(ws.pid);
    if (!p) return;
    const own = () => {
      const s = room.byId.get(p.pid + ':' + m.id);
      return s && s.live ? s : null;
    };
    switch (m.t) {
      case 'move':
        return tx(room.host, { t: 'cursor', pid: p.pid, x: clamp(m.x, 0, 1, 0.5), y: clamp(m.y, 0, 1, 0.5), size: clamp(m.size, 2, 140, 14) });
      case 'start': {
        if (!p.canDraw) return tx(ws, { t: 'denied' });
        if (!Number.isInteger(m.id)) return;
        const id = p.pid + ':' + m.id;
        const points = cleanPoints(m.pts);
        if (room.byId.has(id) || !points.length) return;
        room.endAll(p.pid);
        const stroke = { id, pid: p.pid, ...cleanStyle(m.style), points, live: true };
        room.add(stroke);
        room.record(p.pid, 'stroke', [id]);
        return room.broadcast({ t: 'start', stroke });
      }
      case 'pts': {
        const s = own();
        if (!s) return;
        const points = cleanPoints(m.pts).slice(0, MAX_POINTS - s.points.length);
        if (!points.length) return;
        s.points.push(...points);
        room.points += points.length;
        return room.broadcast({ t: 'pts', id: s.id, pts: points });
      }
      case 'end': return room.end(own());
      case 'undo': room.endAll(p.pid); return room.step(p.pid, room.undo, room.redo, true);
      case 'redo': return room.step(p.pid, room.redo, room.undo, false);
      case 'clear': return room.settings.shared && p.canDraw ? room.clear(p.pid) : tx(ws, { t: 'denied' });
      case 'bg': return room.settings.shared && p.canDraw ? this.background(room, m, ws) : tx(ws, { t: 'denied' });
      case 'profile':
        p.name = cleanName(m.name);
        if (HEX.test(m.color)) p.color = m.color;
        return room.sendPlayers();
      case 'leave':
        room.endAll(p.pid);
        room.players.delete(p.pid);
        ws.room = null;
        return room.sendPlayers();
    }
  }
}

module.exports = { Hub, MAX_PLAYERS };
