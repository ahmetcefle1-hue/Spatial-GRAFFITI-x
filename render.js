// Deterministic stroke renderer shared by the TV and the phones.
export const W = 1920, H = 1080;

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

export function colorAt(color, dist) {
  if (color.type === 'solid') return color.c;
  if (color.type === 'rainbow') return `hsl(${Math.round(dist * 0.35) % 360} 100% 58%)`;
  if (color.type === 'anim') return '#ffffff';           // mask; tinted at composite time
  const n = color.stops.length - 1;
  let u = (dist / 700) % 2;
  if (u > 1) u = 2 - u;                                   // ping-pong along the stroke
  const i = Math.min(n - 1, Math.floor(u * n)), f = u * n - i;
  const a = hexRgb(color.stops[i]), b = hexRgb(color.stops[i + 1]);
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(',')})`;
}

const sprites = new Map();
function sprite(color) {
  let s = sprites.get(color);
  if (!s) {
    if (sprites.size > 500) sprites.clear();
    s = canvas(64, 64);
    const g = s.getContext('2d');
    g.fillStyle = color; g.fillRect(0, 0, 64, 64);
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(0,0,0,1)'); r.addColorStop(0.45, 'rgba(0,0,0,.5)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'destination-in';
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    sprites.set(color, s);
  }
  return s;
}

function seeded(str) {
  let a = 2166136261;
  for (const ch of str) a = Math.imul(a ^ ch.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Draws a stroke incrementally: each call paints only what is new.
class Pen {
  constructor(stroke, ctx) {
    this.s = stroke; this.g = ctx;
    this.i = 0; this.dist = 0; this.last = null; this.carry = 0;
    this.rng = seeded(stroke.id);
    this.box = [W, H, 0, 0];
  }
  grow(x, y) {
    const r = this.s.size * 3 + 4, b = this.box;
    b[0] = Math.min(b[0], x - r); b[1] = Math.min(b[1], y - r);
    b[2] = Math.max(b[2], x + r); b[3] = Math.max(b[3], y + r);
  }
  pt(i) { const p = this.s.points[i]; return [p[0] * W, p[1] * H]; }

  advance() {
    const n = this.s.points.length;
    for (; this.i < n; this.i++) {
      if (this.i === 0) { this.last = this.pt(0); this.sample(this.last, this.last); continue; }
      const c = this.pt(this.i - 1), p = this.pt(this.i);
      this.curve(this.last, c, [(c[0] + p[0]) / 2, (c[1] + p[1]) / 2]);
    }
  }
  finish() {
    this.advance();
    const end = this.pt(this.s.points.length - 1);
    this.curve(this.last, [(this.last[0] + end[0]) / 2, (this.last[1] + end[1]) / 2], end);
  }
  curve(a, c, b) {
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]) + Math.hypot(b[0] - c[0], b[1] - c[1]);
    if (len < 0.01) return;
    const step = Math.max(2, Math.min(10, this.s.size * 0.25));
    const n = Math.max(1, Math.ceil(len / step));
    let prev = a;
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t;
      const q = [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
      this.sample(prev, q);
      prev = q;
    }
    this.last = b;
  }

  line(a, b, width, color, dx = 0, dy = 0) {
    const g = this.g;
    g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(a[0] + dx, a[1] + dy); g.lineTo(b[0] + dx + 0.01, b[1] + dy); g.stroke();
  }

  sample(a, b) {
    const g = this.g, { brush, size, color } = this.s;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    this.dist += d;
    this.grow(b[0], b[1]);
    const col = brush === 'eraser' ? '#000' : colorAt(color, this.dist);

    if (brush === 'pen' || brush === 'eraser') return this.line(a, b, size, col);

    if (brush === 'marker') {
      const nx = size * 0.55 * Math.SQRT1_2, ny = -nx;
      g.fillStyle = col; g.strokeStyle = col; g.lineWidth = Math.max(2, size * 0.18); g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(a[0] - nx, a[1] - ny); g.lineTo(a[0] + nx, a[1] + ny);
      g.lineTo(b[0] + nx, b[1] + ny); g.lineTo(b[0] - nx, b[1] - ny);
      g.closePath(); g.fill(); g.stroke();
      return;
    }

    if (brush === 'rainbow') {
      const nx = d ? -(b[1] - a[1]) / d : 0, ny = d ? (b[0] - a[0]) / d : 1;
      const band = size / 6;
      const shift = color.type === 'rainbow' ? this.dist * 0.15 : 0;
      for (let k = 0; k < 6; k++) {
        const o = (k - 2.5) * band;
        this.line(a, b, band * 1.35, `hsl(${Math.round(k * 55 + shift) % 360} 100% 56%)`, nx * o, ny * o);
      }
      return;
    }

    if (brush === 'neon') {
      this.carry += d;
      const gap = Math.max(3, size * 0.3);
      if (!d || this.carry >= gap) {
        this.carry = 0;
        g.globalCompositeOperation = 'destination-over';
        g.globalAlpha = 0.16;
        g.drawImage(sprite(col), b[0] - size * 1.6, b[1] - size * 1.6, size * 3.2, size * 3.2);
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = 1;
      }
      this.line(a, b, size * 0.7, col);
      this.line(a, b, size * 0.22, '#ffffff');
      return;
    }

    if (brush === 'soft') {
      this.carry += d;
      const gap = Math.max(1.5, size * 0.14);
      if (d && this.carry < gap) return;
      this.carry = 0;
      g.globalAlpha = 0.22;
      g.drawImage(sprite(col), b[0] - size, b[1] - size, size * 2, size * 2);
      g.globalAlpha = 1;
      return;
    }

    // spray can
    this.carry += d || 6;
    while (this.carry >= 6) {
      this.carry -= 6;
      g.fillStyle = col;
      const count = Math.round(8 + size * 0.7);
      for (let k = 0; k < count; k++) {
        const r = size * 1.1 * Math.pow(this.rng(), 0.75), th = this.rng() * Math.PI * 2;
        const dot = 0.6 + this.rng() * 1.7;
        g.globalAlpha = 0.35 + this.rng() * 0.6;
        g.fillRect(b[0] + Math.cos(th) * r, b[1] + Math.sin(th) * r, dot * 1.6, dot * 1.6);
      }
      g.globalAlpha = 1;
    }
  }
}

export class Board {
  constructor(view, scale = 1) {
    this.scale = scale;
    this.w = Math.round(W * scale); this.h = Math.round(H * scale);
    this.view = view; view.width = this.w; view.height = this.h;
    this.vg = view.getContext('2d');
    this.done = this.layer(); this.scratch = this.layer(); this.tint = this.layer();
    this.pool = [];
    this.reset();
  }
  layer() {
    const c = canvas(this.w, this.h);
    c.g = c.getContext('2d');
    c.g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    return c;
  }
  wipe(c) { c.g.save(); c.g.setTransform(1, 0, 0, 1, 0, 0); c.g.clearRect(0, 0, c.width, c.height); c.g.restore(); }
  blit(g, c, alpha = 1, op = 'source-over') {
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = alpha; g.globalCompositeOperation = op;
    g.drawImage(c, 0, 0);
    g.restore();
  }

  reset() {
    this.strokes = []; this.byId = new Map();
    if (this.active) for (const a of this.active.values()) this.pool.push(a.layer);
    this.active = new Map();
    this.masks = new Map();            // animated colours: key -> {layer, stops}
    this.checkpoints = [];
    this.wipe(this.done);
    this.dirty = true;
  }

  load(strokes) {
    this.reset();
    this.strokes = strokes.map(s => ({ ...s, points: s.points.slice() }));
    for (const s of this.strokes) this.byId.set(s.id, s);
    this.rebuild();
    for (const s of this.strokes) if (s.live) this.begin(s);
  }

  rebuild() {
    const list = this.strokes.filter(s => !s.live && !s.hidden);
    const cp = [...this.checkpoints].reverse().find(c => c.ids.every((id, i) => list[i]?.id === id));
    this.wipe(this.done);
    this.masks = new Map();
    let from = 0;
    if (cp) {
      this.blit(this.done.g, cp.done);
      for (const [key, m] of cp.masks) this.blit(this.mask(key, m.stops).g, m.layer);
      from = cp.ids.length;
    }
    this.checkpoints = cp ? this.checkpoints.slice(0, this.checkpoints.indexOf(cp) + 1) : [];
    for (let i = from; i < list.length; i++) {
      const pen = new Pen(list[i], this.scratch.g);
      pen.finish();
      this.commit(list[i], this.scratch, pen.box);
      this.scratch.g.clearRect(pen.box[0], pen.box[1], pen.box[2] - pen.box[0], pen.box[3] - pen.box[1]);
      if ((i + 1) % 120 === 0 && i + 1 >= list.length - 240) this.checkpoint(list.slice(0, i + 1));
    }
    this.dirty = true;
  }

  checkpoint(list) {
    const done = this.layer(); this.blit(done.g, this.done);
    const masks = [...this.masks].map(([key, m]) => {
      const layer = this.layer(); this.blit(layer.g, m.layer);
      return [key, { layer, stops: m.stops }];
    });
    this.checkpoints.push({ ids: list.map(s => s.id), done, masks });
    if (this.checkpoints.length > 2) this.checkpoints.shift();
  }

  mask(key, stops) {
    let m = this.masks.get(key);
    if (!m) this.masks.set(key, m = { layer: this.layer(), stops });
    return m.layer;
  }

  commit(s, layer, box) {
    // Copy only the stroke's bounding box.
    const k = this.scale;
    const x = Math.max(0, Math.floor(box[0] * k)), y = Math.max(0, Math.floor(box[1] * k));
    const w = Math.min(this.w, Math.ceil(box[2] * k)) - x, h = Math.min(this.h, Math.ceil(box[3] * k)) - y;
    if (w <= 0 || h <= 0) return;
    const put = (dst, op, alpha) => {
      dst.g.save(); dst.g.setTransform(1, 0, 0, 1, 0, 0);
      dst.g.globalCompositeOperation = op; dst.g.globalAlpha = alpha;
      dst.g.drawImage(layer, x, y, w, h, x, y, w, h);
      dst.g.restore();
    };
    const animated = s.brush !== 'eraser' && s.brush !== 'rainbow' && s.color.type === 'anim';
    const own = animated ? this.mask(s.color.stops.join(), s.color.stops) : null;
    for (const m of this.masks.values()) if (m.layer !== own) put(m.layer, 'destination-out', s.alpha);
    if (s.brush === 'eraser') put(this.done, 'destination-out', s.alpha);
    else put(own || this.done, 'source-over', s.alpha);
  }

  begin(stroke) {
    const layer = this.pool.pop() || this.layer();
    this.wipe(layer);
    const pen = new Pen(stroke, layer.g);
    pen.advance();
    this.active.set(stroke.id, { layer, pen, stroke });
    this.dirty = true;
  }
  start(stroke) {
    if (this.byId.has(stroke.id)) return;
    const s = { ...stroke, points: stroke.points.slice() };
    this.strokes.push(s); this.byId.set(s.id, s);
    this.begin(s);
  }
  points(id, pts) {
    const a = this.active.get(id);
    if (!a) return;
    a.stroke.points.push(...pts);
    a.pen.advance();
    this.dirty = true;
  }
  end(id) {
    const a = this.active.get(id);
    if (!a) return;
    a.pen.finish();
    delete a.stroke.live;
    this.active.delete(id);
    this.strokes.splice(this.strokes.indexOf(a.stroke), 1);
    this.strokes.push(a.stroke);
    if (!a.stroke.hidden) this.commit(a.stroke, a.layer, a.pen.box);
    this.pool.push(a.layer);
    this.dirty = true;
  }
  setHidden(ids, hidden) {
    for (const id of ids) { const s = this.byId.get(id); if (s) s.hidden = hidden; }
    this.rebuild();
  }

  tinted(layer, stops, time) {
    const t = this.tint, g = t.g;
    this.wipe(t);
    this.blit(g, layer);
    g.save();
    g.globalCompositeOperation = 'source-in';
    const off = (time / 3) % W;
    const grad = g.createLinearGradient(off - W, 0, off + W, H * 0.3);
    const all = [...stops, ...stops, stops[0]];           // seamless over two periods
    all.forEach((c, i) => grad.addColorStop(i / (all.length - 1), c));
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    g.restore();
    return t;
  }

  frame(time = performance.now()) {
    const anim = this.masks.size || [...this.active.values()].some(a => a.stroke.color.type === 'anim');
    if (!this.dirty && !anim) return;
    this.dirty = false;
    this.compose(this.vg, time);
  }
  compose(g, time) {
    g.clearRect(0, 0, this.w, this.h);
    this.blit(g, this.done);
    for (const m of this.masks.values()) this.blit(g, this.tinted(m.layer, m.stops, time));
    for (const { layer, stroke: s } of this.active.values()) {
      if (s.hidden) continue;
      if (s.brush === 'eraser') this.blit(g, layer, s.alpha, 'destination-out');
      else if (s.brush !== 'rainbow' && s.color.type === 'anim') this.blit(g, this.tinted(layer, s.color.stops, time), s.alpha);
      else this.blit(g, layer, s.alpha);
    }
  }
}
