import { $, el, t, store, translate, toggleLang, toast, gallery, download, share, showGallery } from './common.js';
import { Net } from './net.js';
import { Scene, backgroundPicker } from './scene.js';
import { Pointer } from './motion.js';
import { colorPicker } from './colorpicker.js';

const BRUSHES = { pen: 12, marker: 34, neon: 16, spray: 36, soft: 44, rainbow: 40, eraser: 60 };
const DEFAULT_COLORS = ['#ff2d95', '#00e5ff', '#39ff14', '#ffd300', '#bc13fe', '#ff6b00'];
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

let key = store.get('key');
if (!key) store.set('key', key = uid());

const startColor = store.get('cursor') || DEFAULT_COLORS[Math.floor(Math.random() * DEFAULT_COLORS.length)];
const tools = {
  brush: store.get('brush', 'spray'),
  sizes: { ...BRUSHES, ...store.get('sizes', {}) },
  colors: store.get('colors', {}),
  alpha: store.get('alpha', 1)
};
const color = () => tools.colors[tools.brush] || { type: 'solid', c: startColor };
const style = () => ({ brush: tools.brush, color: color(), size: tools.sizes[tools.brush], alpha: tools.alpha });

const pointer = new Pointer();
pointer.sensitivity = store.get('sens', 1);
pointer.smoothing = store.get('smooth', 0.5);

let everJoined = false, retryTimer = null;
let net = null, scene = null, code = null, pid = null, joined = false, canDraw = true;
let drawing = false, stroke = null, pending = [], lastSent = null, nextId = Math.floor(Date.now() / 10);
let pos = [0.5, 0.5], sensorSeen = false, motionOn = false;

// ---------- connection ----------
const status = text => { $('#status').hidden = !text; $('#status').textContent = text ? t(text) : ''; };

function connect() {
  net?.stop();
  status('connecting');
  net = new Net({
    onOpen: () => net.send({ t: 'join', code, key, name: $('#name').value, color: $('#mycolor').value }),
    onStatus: ok => { if (!ok) { joined = false; stopDrawing(); status('reconnecting'); } },
    onMessage
  });
}

function onMessage(m) {
  if (scene?.apply(m)) return;
  switch (m.t) {
    case 'joined': {
      pid = m.pid; joined = everJoined = true;
      stroke = null; drawing = false; setDrawButton();
      $('#join').hidden = true; $('#pad').hidden = false;
      scene ||= new Scene($('#bg'), $('#ink'), 0.5);
      scene.load(m.state);
      status(m.hostOnline ? null : 'hostOff');
      $('#roomno').textContent = code;
      $('#who').textContent = $('#name').value;
      $('#dot').style.background = $('#mycolor').value;
      sessionStorage.setItem('sg.room', code);
      history.replaceState(null, '', '/play?room=' + code);
      update(m.state.players);
      break;
    }
    case 'players': update(m.players); break;
    case 'host': status(m.online ? null : 'hostOff'); break;
    case 'denied': toast('noPerm'); stopDrawing(); break;
    case 'kicked': case 'closed': case 'replaced': leave(m.t); break;
    case 'error':
      // After a server restart the phone can return before the TV has restored the room.
      if (everJoined && ['no-room', 'slow-down'].includes(m.error)) {
        status('reconnecting');
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => net?.send({ t: 'join', code, key, name: $('#name').value, color: $('#mycolor').value }), 6000 + Math.random() * 4000);
        break;
      }
      toast(m.error);
      if (['no-room', 'full', 'locked', 'kicked', 'bad-key', 'slow-down'].includes(m.error)) leave(m.error);
      break;
  }
}

function update(players) {
  const me = players.find(p => p.pid === pid);
  if (!me) return;
  canDraw = me.canDraw;
  $('#draw').disabled = !canDraw;
  if (!canDraw) { stopDrawing(); }
  setDrawButton();
}

function leave(reason) {
  joined = everJoined = false; stopDrawing();
  clearTimeout(retryTimer);
  net?.stop(); net = null;
  status(null);
  sessionStorage.removeItem('sg.room');
  $('#join').hidden = false; $('#pad').hidden = true;
  if (reason) toast(reason);
}

// ---------- drawing ----------
function setDrawButton() {
  const b = $('#draw');
  b.textContent = !canDraw ? t('noPerm') : $('#hold').checked ? t('holdDraw') : t(drawing ? 'stop' : 'start');
  b.classList.toggle('active', drawing);
}
function startDrawing() {
  if (drawing || !joined || !canDraw) return;
  drawing = true;
  begin(pos);
  navigator.vibrate?.(20);
  setDrawButton();
}
function begin(point) {
  stroke = { id: ++nextId, count: 1 };
  pending = []; lastSent = point.slice();
  net.send({ t: 'start', id: stroke.id, style: style(), pts: [point] });
}
function flush() {
  if (stroke && pending.length) net.send({ t: 'pts', id: stroke.id, pts: pending.splice(0, 100) });
}
function stopDrawing() {
  if (!drawing) return;
  drawing = false;
  if (stroke) { flush(); net?.send({ t: 'end', id: stroke.id }); stroke = null; }
  setDrawButton();
}
function addPoint() {
  if (!stroke || Math.hypot(pos[0] - lastSent[0], pos[1] - lastSent[1]) < 0.0012) return;
  lastSent = pos.slice();
  pending.push(lastSent);
  if (++stroke.count >= 1400) {                    // continue in a fresh stroke
    flush(); net.send({ t: 'end', id: stroke.id }); begin(lastSent);
  }
}
let sentPos = '';
setInterval(() => {
  if (!joined) return;
  if (drawing) return flush();
  const now = pos.join() + tools.sizes[tools.brush];
  if (now !== sentPos) { sentPos = now; net.send({ t: 'move', x: pos[0], y: pos[1], size: tools.sizes[tools.brush] }); }
}, 33);

function setPos(x, y) {
  pos = [x, y];
  $('#aim').style.left = x * 100 + '%';
  $('#aim').style.top = y * 100 + '%';
  if (drawing) addPoint();
}

// ---------- sensors ----------
let shakes = 0, lastShake = 0;
function onOrientation(e) {
  const p = pointer.update(e.alpha, e.beta, e.gamma, performance.now());
  if (!p) return;
  sensorSeen = true;
  $('#nosensor').hidden = true;
  if (!touching) setPos(...p);
}
function onMotion(e) {
  const a = e.acceleration;
  if (!a || !$('#shake').checked || drawing || !joined) return;
  if (Math.hypot(a.x || 0, a.y || 0, a.z || 0) < 22) return;
  const now = performance.now();
  if (now - lastShake < 120) return;
  shakes = now - lastShake < 600 ? shakes + 1 : 1;
  lastShake = now;
  if (shakes === 3) { shakes = 0; net.send({ t: 'undo' }); navigator.vibrate?.(60); }
}
// Must run inside a tap handler: iOS only grants permission from a user gesture.
async function enableMotion() {
  if (motionOn) return;
  try {
    const asks = [window.DeviceOrientationEvent, window.DeviceMotionEvent]
      .filter(E => typeof E?.requestPermission === 'function').map(E => E.requestPermission());
    if ((await Promise.all(asks)).includes('denied')) throw new Error('denied');
    addEventListener('deviceorientation', onOrientation);
    addEventListener('devicemotion', onMotion);
    motionOn = true;
    $('#enable').hidden = true;
    setTimeout(() => { $('#nosensor').hidden = sensorSeen; }, 2500);
  } catch {
    $('#enable').hidden = false;
    toast('denied');
  }
}

// Backup touchpad: relative movement, like a laptop trackpad.
let touching = null;
const touch = $('#touch');
touch.onpointerdown = e => { touch.setPointerCapture(e.pointerId); touching = [e.clientX, e.clientY]; };
touch.onpointermove = e => {
  if (!touching) return;
  const k = pointer.sensitivity * 1.3 / touch.clientWidth;
  const clamp = v => Math.max(0, Math.min(1, v));
  setPos(clamp(pos[0] + (e.clientX - touching[0]) * k), clamp(pos[1] + (e.clientY - touching[1]) * k * 16 / 9));
  touching = [e.clientX, e.clientY];
};
touch.onpointerup = touch.onpointercancel = () => { touching = null; };

// ---------- controls ----------
const draw = $('#draw');
draw.onpointerdown = e => {
  e.preventDefault();
  if ($('#hold').checked) { draw.setPointerCapture(e.pointerId); startDrawing(); }
  else if (drawing) stopDrawing(); else startDrawing();
};
draw.onpointerup = draw.onpointercancel = () => { if ($('#hold').checked) stopDrawing(); };
draw.onkeydown = e => { if (e.key === 'Enter') drawing ? stopDrawing() : startDrawing(); };
draw.oncontextmenu = e => e.preventDefault();
$('#hold').checked = store.get('hold', false);
$('#hold').onchange = e => { stopDrawing(); store.set('hold', e.target.checked); setDrawButton(); };
$('#calibrate').onclick = () => {
  enableMotion();
  const lifted = drawing; stopDrawing();
  if (!pointer.calibrate()) { pointer.x = pointer.y = 0.5; }
  setPos(0.5, 0.5);
  if (lifted) startDrawing();
  navigator.vibrate?.(30);
};
$('#enable').onclick = enableMotion;
$('#undo').onclick = () => { stopDrawing(); net.send({ t: 'undo' }); };
$('#redo').onclick = () => net.send({ t: 'redo' });
$('#clear').onclick = () => { if (confirm(t('clearAsk'))) { stopDrawing(); net.send({ t: 'clear' }); } };
for (const [id, prop, name] of [['#sens', 'sensitivity', 'sens'], ['#smooth', 'smoothing', 'smooth']]) {
  $(id).value = pointer[prop];
  $(id).oninput = e => { pointer[prop] = +e.target.value; store.set(name, pointer[prop]); };
}
$('#shake').checked = store.get('shake', false);
$('#shake').onchange = e => store.set('shake', e.target.checked);

function renderBrushes() {
  $('#brushes').replaceChildren(...Object.keys(BRUSHES).map(b => el('button', {
    textContent: t(b), className: b === tools.brush ? 'on' : '',
    onclick: () => { stopDrawing(); tools.brush = b; store.set('brush', b); renderBrushes(); }
  })));
  $('#size').value = tools.sizes[tools.brush];
  $('#size-val').textContent = tools.sizes[tools.brush];
  $('#alpha').value = tools.alpha;
  $('#alpha-val').textContent = Math.round(tools.alpha * 100) + '%';
}
$('#size').oninput = e => { tools.sizes[tools.brush] = +e.target.value; store.set('sizes', tools.sizes); $('#size-val').textContent = e.target.value; };
$('#alpha').oninput = e => { tools.alpha = +e.target.value; store.set('alpha', tools.alpha); $('#alpha-val').textContent = Math.round(tools.alpha * 100) + '%'; };

const colors = colorPicker($('[data-pane=color]'), color, c => {
  tools.colors[tools.brush] = c; store.set('colors', tools.colors);
});
const picker = backgroundPicker($('[data-pane=bgs]'), background => net.send({ t: 'bg', background }));

const png = () => scene.png($('#with-bg').checked);
$('#save').onclick = async () => { await gallery.add(await png()); toast('saved'); showGallery($('#gallery')); };
$('#download').onclick = async () => download(await png());
$('#share').onclick = async () => share(await png());

let tab = 'draw';
for (const b of document.querySelectorAll('.tabs button')) b.onclick = () => {
  stopDrawing();
  tab = b.dataset.tab;
  for (const x of document.querySelectorAll('.tabs button')) x.classList.toggle('on', x === b);
  for (const p of document.querySelectorAll('[data-pane]')) p.hidden = p.dataset.pane !== tab;
  renderTab();
};
function renderTab() {
  if (tab === 'brush') renderBrushes();
  if (tab === 'color') colors.render();
  if (tab === 'bgs') picker.render();
  if (tab === 'art') showGallery($('#gallery'));
}
for (const b of document.querySelectorAll('.lang')) b.onclick = () => { toggleLang(); setDrawButton(); renderTab(); };

$('#leave').onclick = () => { stopDrawing(); net?.send({ t: 'leave' }); leave(); };

// ---------- joining ----------
$('#join-form').onsubmit = e => {
  e.preventDefault();
  code = $('#code').value.trim();
  store.set('name', $('#name').value);
  store.set('cursor', $('#mycolor').value);
  stopScan();
  enableMotion();
  navigator.wakeLock?.request('screen').catch(() => {});
  connect();
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopDrawing();
  else if (joined) navigator.wakeLock?.request('screen').catch(() => {});
});

let stream = null;
function stopScan() {
  stream?.getTracks().forEach(x => x.stop());
  stream = null;
  $('#video').hidden = true;
}
async function makeDecoder() {
  if ('BarcodeDetector' in window) {
    const d = new BarcodeDetector({ formats: ['qr_code'] });
    return async video => (await d.detect(video))[0]?.rawValue;
  }
  await new Promise((ok, no) => document.head.append(el('script', { src: '/vendor/jsqr.js', onload: ok, onerror: no })));
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  return async video => {
    c.width = 640; c.height = Math.round(640 * video.videoHeight / video.videoWidth);
    g.drawImage(video, 0, 0, c.width, c.height);
    return window.jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data;
  };
}
$('#scan').onclick = async () => {
  if (stream) return stopScan();
  try {
    const video = $('#video');
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    video.srcObject = stream; video.hidden = false;
    await video.play();
    const decode = await makeDecoder();
    while (stream) {
      const text = video.videoWidth ? await decode(video).catch(() => null) : null;
      const found = text?.match(/(?:room=|^)(\d{6})\b/);
      if (found) {
        $('#code').value = found[1];
        stopScan();
        if ($('#name').value) $('#join-form').requestSubmit(); else $('#name').focus();
        break;
      }
      await new Promise(r => setTimeout(r, 150));
    }
  } catch { stopScan(); toast('noCamera'); }
};

translate();
setDrawButton();
$('#name').value = store.get('name', '');
$('#mycolor').value = startColor;
$('#code').value = new URLSearchParams(location.search).get('room') || '';
// Rejoin automatically after a page reload.
if (sessionStorage.getItem('sg.room') === $('#code').value && $('#code').value && $('#name').value) {
  code = $('#code').value;
  connect();
  if (typeof window.DeviceOrientationEvent?.requestPermission === 'function') $('#enable').hidden = false;
  else enableMotion();
}
