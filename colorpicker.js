// Colour wheel, HEX/RGB, shades, neon, gradients, animated colours and favourites.
import { el, t, store } from './common.js';

const NEON = ['#ff2d95', '#ff073a', '#ff6b00', '#ffd300', '#faff00', '#39ff14', '#00ffb3', '#00e5ff',
  '#1f51ff', '#7b3cff', '#bc13fe', '#ff44cc', '#ffffff', '#b0b0c0', '#404050', '#000000'];
const GRADIENTS = [['#ff2d95', '#ffd300'], ['#00e5ff', '#1f51ff'], ['#39ff14', '#00e5ff'], ['#ff073a', '#ff6b00', '#faff00'],
  ['#bc13fe', '#ff2d95', '#00e5ff'], ['#ffffff', '#7b3cff'], ['#001aff', '#00ffb3', '#faff00'], ['#ff9a9e', '#a18cd1']];
const ANIMATED = [['#ff0000', '#ffd300', '#39ff14', '#00e5ff', '#7b3cff'], ['#ff2d95', '#00e5ff'],
  ['#ff0000', '#ff8800', '#ffee00'], ['#0033ff', '#00ffee', '#ffffff'], ['#39ff14', '#003300'], ['#ffffff', '#ffd700', '#b8860b']];

export function hsvToHex(h, s, v) {
  const f = n => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0');
  };
  return '#' + f(5) + f(3) + f(1);
}
export function hexToHsv(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const v = Math.max(r, g, b), d = v - Math.min(r, g, b);
  const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, v ? d / v : 0, v];
}
export const cssOf = c => c.type === 'solid' ? c.c
  : c.type === 'rainbow' ? 'linear-gradient(90deg,red,orange,yellow,lime,cyan,blue,magenta)'
  : `linear-gradient(90deg,${c.stops.join()})`;

export function colorPicker(box, get, set) {
  let [h, s, v] = [330, 0.82, 1];
  const wheel = el('canvas', { width: 220, height: 220 });
  const knob = el('i');
  const g = wheel.getContext('2d');
  const img = g.createImageData(220, 220);
  for (let y = 0; y < 220; y++) for (let x = 0; x < 220; x++) {
    const dx = x - 110, dy = y - 110, r = Math.hypot(dx, dy) / 110;
    if (r > 1) continue;
    const hex = hsvToHex((Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, r, 1);
    img.data.set([...[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), 255], (y * 220 + x) * 4);
  }
  g.putImageData(img, 0, 0);

  const bright = el('input', { type: 'range', min: 0, max: 1, step: 0.01 });
  const hexIn = el('input', { maxLength: 7, dir: 'ltr', ariaLabel: 'HEX' });
  const rgb = ['R', 'G', 'B'].map(n => el('input', { type: 'number', min: 0, max: 255, ariaLabel: n, placeholder: n }));
  const current = el('div', { className: 'current' });
  const shades = el('div', { className: 'swatches' });

  const swatch = (color, onclick) => {
    const b = el('button', { onclick: onclick || (() => choose(color)), ariaLabel: color.c || color.type });
    b.style.background = cssOf(color);
    return b;
  };
  function choose(color) {
    set(color);
    if (color.type === 'solid') [h, s, v] = hexToHsv(color.c);
    sync();
  }
  function fromHsv() { set({ type: 'solid', c: hsvToHex(h, s, v) }); sync(); }
  function sync() {
    const c = get();
    current.style.background = cssOf(c);
    const hex = hsvToHex(h, s, v);
    knob.style.left = 110 + Math.cos(h * Math.PI / 180) * s * 110 + 'px';
    knob.style.top = 110 + Math.sin(h * Math.PI / 180) * s * 110 + 'px';
    bright.value = v;
    if (document.activeElement !== hexIn) hexIn.value = hex;
    rgb.forEach((input, i) => { if (document.activeElement !== input) input.value = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16); });
    shades.replaceChildren(...Array.from({ length: 16 }, (_, i) => {
      const u = i / 15;
      return swatch({ type: 'solid', c: u < 0.5 ? hsvToHex(h, s, 0.15 + u * 1.7) : hsvToHex(h, s * (1 - (u - 0.5) * 1.8), 1) });
    }));
  }

  const wrap = el('div', { className: 'wheel-wrap' }, wheel, knob);
  const pick = e => {
    const r = wrap.getBoundingClientRect();
    const dx = e.clientX - r.left - 110, dy = e.clientY - r.top - 110;
    h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
    s = Math.min(1, Math.hypot(dx, dy) / 110);
    if (v < 0.05) v = 1;
    fromHsv();
  };
  wrap.onpointerdown = e => { wrap.setPointerCapture(e.pointerId); pick(e); };
  wrap.onpointermove = e => { if (wrap.hasPointerCapture(e.pointerId)) pick(e); };
  bright.oninput = () => { v = +bright.value; fromHsv(); };
  hexIn.oninput = () => {
    const m = hexIn.value.trim().match(/^#?([0-9a-f]{6})$/i);
    if (m) { [h, s, v] = hexToHsv('#' + m[1]); fromHsv(); }
  };
  for (const input of rgb) input.oninput = () => {
    if (rgb.some(i => i.value === '')) return;
    const hex = '#' + rgb.map(i => Math.max(0, Math.min(255, i.value | 0)).toString(16).padStart(2, '0')).join('');
    [h, s, v] = hexToHsv(hex); fromHsv();
  };

  const favBox = el('div', { className: 'swatches' });
  function renderFavs() {
    favBox.replaceChildren(...store.get('favs', []).map((color, i) => {
      let timer, long = false;
      const b = swatch(color, () => { if (!long) choose(color); });
      b.onpointerdown = () => {
        long = false;
        timer = setTimeout(() => { long = true; const f = store.get('favs', []); f.splice(i, 1); store.set('favs', f); renderFavs(); }, 600);
      };
      b.onpointerup = b.onpointerleave = () => clearTimeout(timer);
      b.oncontextmenu = e => e.preventDefault();
      return b;
    }));
  }

  const stops = ['#ff2d95', '#7b3cff', '#00e5ff'].map(value => el('input', { type: 'color', value }));
  const moving = el('input', { type: 'checkbox' });

  function render() {
    const title = key => el('b', { textContent: t(key) });
    const long = list => el('div', { className: 'swatches long' }, ...list.map(c => swatch(c)));
    box.replaceChildren(current, wrap, bright,
      el('div', { className: 'row fields' }, hexIn, ...rgb),
      el('button', {
        textContent: t('addFav'),
        onclick: () => {
          const favs = [get(), ...store.get('favs', []).filter(f => JSON.stringify(f) !== JSON.stringify(get()))].slice(0, 32);
          store.set('favs', favs); renderFavs();
        }
      }),
      title('favorites'), favBox,
      title('shades'), shades,
      title('solid'), el('div', { className: 'swatches' }, ...NEON.map(c => swatch({ type: 'solid', c }))),
      title('gradients'), long([{ type: 'rainbow' }, ...GRADIENTS.map(s => ({ type: 'gradient', stops: s }))]),
      title('animated'), long(ANIMATED.map(s => ({ type: 'anim', stops: s }))),
      title('custom'), el('div', { className: 'row' }, ...stops,
        el('label', { className: 'check' }, moving, el('span', { textContent: t('animated') })),
        el('button', { textContent: t('useIt'), onclick: () => choose({ type: moving.checked ? 'anim' : 'gradient', stops: stops.map(i => i.value) }) })));
    const c = get();
    if (c.type === 'solid') [h, s, v] = hexToHsv(c.c);
    renderFavs(); sync();
  }
  return { render };
}
