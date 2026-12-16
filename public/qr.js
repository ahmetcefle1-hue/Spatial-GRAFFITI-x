// Minimal QR Code encoder: byte mode, error correction M, versions 1-10.
const BLOCKS = [null,
  [10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43],
  [16, 4, 27], [18, 4, 31], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const EXP = new Array(512), LOG = new Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x > 255) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function reedSolomon(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((c, j) => { next[j] ^= c; next[j + 1] ^= mul(c, EXP[i]); });
    gen = next;
  }
  const rem = new Array(n).fill(0);
  for (const d of data) {
    const f = d ^ rem.shift();
    rem.push(0);
    for (let j = 0; j < n; j++) rem[j] ^= mul(gen[j + 1], f);
  }
  return rem;
}

function codewords(bytes, version) {
  const [ec, n1, d1, n2 = 0, d2 = 0] = BLOCKS[version];
  const total = n1 * d1 + n2 * d2;
  const bits = [];
  const put = (v, len) => { for (let i = len - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(4, 4); put(bytes.length, version < 10 ? 8 : 16);
  bytes.forEach(b => put(b, 8));
  put(0, Math.min(4, total * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0; data.length < total; pad++) data.push(pad % 2 ? 0x11 : 0xec);
  const blocks = [];
  for (let i = 0, at = 0; i < n1 + n2; i++) {
    const len = i < n1 ? d1 : d2;
    const d = data.slice(at, (at += len));
    blocks.push([d, reedSolomon(d, ec)]);
  }
  const out = [];
  for (let i = 0; i < Math.max(d1, d2); i++) for (const b of blocks) if (i < b[0].length) out.push(b[0][i]);
  for (let i = 0; i < ec; i++) for (const b of blocks) out.push(b[1][i]);
  return out;
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0, r => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => (r * c) % 2 + (r * c) % 3 === 0,
  (r, c) => ((r * c) % 2 + (r * c) % 3) % 2 === 0, (r, c) => ((r + c) % 2 + (r * c) % 3) % 2 === 0];

function bch(value, poly, bits) {
  let v = value << bits;
  const top = 31 - Math.clz32(poly);
  while (v && 31 - Math.clz32(v) >= top) v ^= poly << (31 - Math.clz32(v) - top);
  return (value << bits) | v;
}

function penalty(m) {
  const n = m.length;
  let score = 0, dark = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      let run = 0, prev = -1, s = '';
      for (let j = 0; j < n; j++) {
        const v = pass ? m[j][i] : m[i][j];
        s += v;
        if (v === prev) run++; else { if (run >= 5) score += run - 2; run = 1; prev = v; }
      }
      if (run >= 5) score += run - 2;
      for (let k = s.indexOf('1011101'); k >= 0; k = s.indexOf('1011101', k + 1)) {
        if (s.slice(k - 4, k) === '0000' || s.slice(k + 7, k + 11) === '0000') score += 40;
      }
    }
  }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    dark += m[r][c];
    if (r < n - 1 && c < n - 1 && m[r][c] === m[r + 1][c] && m[r][c] === m[r][c + 1] && m[r][c] === m[r + 1][c + 1]) score += 3;
  }
  return score + Math.floor(Math.abs(dark * 20 / (n * n) - 10)) * 10;
}

export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const version = BLOCKS.findIndex((b, v) => b &&
    bytes.length + (v < 10 ? 2 : 3) <= b[1] * b[2] + (b[3] || 0) * (b[4] || 0));
  if (version < 0) throw new Error('Text too long for QR');
  const n = version * 4 + 17;
  const m = Array.from({ length: n }, () => new Array(n).fill(null));
  const set = (r, c, v) => { if (r >= 0 && c >= 0 && r < n && c < n) m[r][c] = v ? 1 : 0; };

  for (const [fr, fc] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const d = Math.max(Math.abs(r - 3), Math.abs(c - 3));
      set(fr + r, fc + c, d !== 2 && d !== 4);
    }
  }
  for (let i = 8; i < n - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const r of ALIGN[version]) for (const c of ALIGN[version]) {
    if (m[r][c] !== null && !(r === 6 || c === 6)) continue;
    if ((r === 6 && c === 6) || (r === 6 && c === n - 7) || (r === n - 7 && c === 6)) continue;
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(r + y, c + x, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  }
  const format = mask => {
    const bits = bch(mask, 0x537, 10) ^ 0x5412;          // level M = 00
    for (let i = 0; i < 15; i++) {
      const b = (bits >> i) & 1;
      if (i < 6) set(i, 8, b); else if (i < 8) set(i + 1, 8, b); else set(n - 15 + i, 8, b);
      if (i < 8) set(8, n - 1 - i, b); else if (i === 8) set(8, 7, b); else set(8, 14 - i, b);
    }
    set(n - 8, 8, 1);
  };
  format(0);
  if (version >= 7) {
    const bits = bch(version, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const b = (bits >> i) & 1;
      set(Math.floor(i / 3), n - 11 + (i % 3), b);
      set(n - 11 + (i % 3), Math.floor(i / 3), b);
    }
  }

  const data = codewords(bytes, version);
  const free = [];
  for (let col = n - 1, up = true; col > 0; col -= 2, up = !up) {
    if (col === 6) col--;
    for (let k = 0; k < n; k++) {
      const r = up ? n - 1 - k : k;
      for (const c of [col, col - 1]) if (m[r][c] === null) free.push([r, c]);
    }
  }
  free.forEach(([r, c], i) => { m[r][c] = i < data.length * 8 ? (data[i >> 3] >> (7 - (i & 7))) & 1 : 0; });

  let best, bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    for (const [r, c] of free) if (MASKS[mask](r, c)) m[r][c] ^= 1;
    format(mask);
    const score = penalty(m);
    if (score < bestScore) { bestScore = score; best = m.map(row => row.slice()); }
    for (const [r, c] of free) if (MASKS[mask](r, c)) m[r][c] ^= 1;
  }
  return best;
}

export function drawQR(canvas, text) {
  const m = qrMatrix(text), n = m.length + 8, k = Math.floor(600 / n);
  canvas.width = canvas.height = n * k;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, n * k, n * k);
  g.fillStyle = '#000';
  m.forEach((row, r) => row.forEach((v, c) => { if (v) g.fillRect((c + 4) * k, (r + 4) * k, k, k); }));
}
