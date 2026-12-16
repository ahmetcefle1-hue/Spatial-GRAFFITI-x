// Background + drawing layer + message handling + PNG export, shared by TV and phone.
import { Board } from './render.js';
import { drawBackground, fileToBackground, CATEGORIES, PER_CATEGORY } from './backgrounds.js';
import { $, el, t, lang, toast } from './common.js';

export class Scene {
  constructor(bgCanvas, drawCanvas, scale) {
    this.bgCanvas = bgCanvas;
    bgCanvas.width = 1920 * scale; bgCanvas.height = 1080 * scale;
    this.board = new Board(drawCanvas, scale);
    this.background = null;
    const loop = now => { this.board.frame(now); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  load(state) { this.board.load(state.strokes); this.setBackground(state.background); }
  setBackground(bg) {
    this.background = bg;
    drawBackground(this.bgCanvas, bg).catch(() => toast('bad-image'));
  }
  apply(m) {
    const b = this.board;
    if (m.t === 'start') b.start(m.stroke);
    else if (m.t === 'pts') b.points(m.id, m.pts);
    else if (m.t === 'end') b.end(m.id);
    else if (m.t === 'vis') b.setHidden(m.ids, m.hidden);
    else if (m.t === 'reset') b.reset();
    else if (m.t === 'bg') this.setBackground(m.background);
    else return false;
    return true;
  }
  get empty() { return !this.board.strokes.some(s => !s.hidden); }
  async png(withBackground) {
    // Phones preview at half size; export at full resolution.
    let board = this.board;
    if (board.scale < 1) {
      board = new Board(document.createElement('canvas'), 1);
      board.load(this.board.strokes);
    }
    const c = document.createElement('canvas');
    c.width = board.w; c.height = board.h;
    const g = c.getContext('2d');
    const ink = document.createElement('canvas');
    ink.width = c.width; ink.height = c.height;
    board.compose(ink.getContext('2d'), performance.now());
    if (withBackground && this.background) await drawBackground(c, this.background);
    g.drawImage(ink, 0, 0);
    return new Promise(ok => c.toBlob(ok, 'image/png'));
  }
}

// Library with categories, preview before applying, upload and unlimited variants.
export function backgroundPicker(box, onPick) {
  let cat = 'brick';
  const tabs = el('div', { className: 'chips' });
  const grid = el('div', { className: 'bg-grid' });
  const preview = el('canvas', { width: 960, height: 540, className: 'bg-preview' });
  let chosen = null;
  const use = el('button', { className: 'primary', onclick: () => { if (chosen) { onPick(chosen); dialog.close(); } } });
  const dialog = el('dialog', { className: 'preview' }, preview,
    el('div', { className: 'row' }, use, el('button', { className: 'close', onclick: () => dialog.close() })));
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true });
  file.onchange = async () => {
    if (!file.files[0]) return;
    try { show(await fileToBackground(file.files[0])); } catch { toast('bad-image'); }
    file.value = '';
  };
  const show = async bg => {
    chosen = bg;
    use.textContent = t('apply'); dialog.querySelector('.close').textContent = t('close');
    await drawBackground(preview, bg);
    if (!dialog.open) dialog.showModal();
  };
  const thumb = bg => {
    const c = el('canvas', { width: 192, height: 108 });
    const b = el('button', { className: 'thumb', onclick: () => show(bg) }, c);
    drawBackground(c, bg).catch(() => b.remove());
    return b;
  };
  let token = 0;
  async function fillGrid() {
    const mine = ++token;
    grid.replaceChildren();
    for (const b of tabs.children) b.classList.toggle('on', b.dataset.cat === cat);
    let items;
    if (cat === 'files') {
      const names = await fetch('/api/backgrounds').then(r => r.json()).catch(() => []);
      items = names.map(name => ({ type: 'file', name }));
    } else items = Array.from({ length: PER_CATEGORY }, (_, i) => ({ type: 'gen', id: `${cat}:${i + 1}` }));
    for (const item of items) {
      if (mine !== token) return;
      grid.append(thumb(item));
      await new Promise(r => setTimeout(r));               // keep the UI responsive
    }
  }
  function render() {
    tabs.replaceChildren(...[...Object.entries(CATEGORIES), ['files', { ar: 'مضافة', en: 'Added' }]].map(([key, c]) => {
      const b = el('button', { textContent: c[lang], onclick: () => { cat = key; fillGrid(); } });
      b.dataset.cat = key;
      return b;
    }));
    const actions = el('div', { className: 'row' },
      el('button', { textContent: t('upload'), onclick: () => file.click() }),
      el('button', {
        textContent: t('random'),
        onclick: () => show({ type: 'gen', id: `${cat === 'files' ? 'art' : cat}:${13 + Math.floor(Math.random() * 1e8)}` })
      }));
    box.replaceChildren(tabs, actions, grid, file, dialog);
    fillGrid();
  }
  return { render };
}
