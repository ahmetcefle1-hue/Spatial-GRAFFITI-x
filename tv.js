import { $, el, t, store, translate, toggleLang, toast, kv, gallery, download, share, showGallery } from './common.js';
import { Net } from './net.js';
import { Scene, backgroundPicker } from './scene.js';
import { drawQR } from './qr.js';

const scene = new Scene($('#bg'), $('#ink'), 1);
let session = store.get('host');          // {code, key}
let code = null, players = [], settings = {}, changed = false, lanBase = null, wanted = null;
const cursors = new Map();

const picker = backgroundPicker($('[data-pane=bgs]'), background => net.send({ t: 'bg', background }));

const net = new Net({
  onOpen: () => {
    if (session && (code || wanted === 'resume')) resume();
    else if (wanted === 'create') net.send({ t: 'create' });
  },
  onStatus: ok => { $('#status').hidden = ok; $('#status').textContent = t('reconnecting'); },
  onMessage
});

// The backup is only uploaded if the server no longer has the room.
async function resume(withBackup) {
  const backup = withBackup ? await kv.get('room-' + session.code) : undefined;
  net.send({ t: 'resume', code: session.code, key: session.key, backup });
}
let triedBackup = false;

function onMessage(m) {
  if (scene.apply(m)) {
    changed = true;
    if (m.t === 'start') moveCursor(m.stroke.pid, m.stroke.points.at(-1), m.stroke.size);
    if (m.t === 'pts') moveCursor(m.id.split(':')[0], m.pts.at(-1));
    return;
  }
  switch (m.t) {
    case 'hosting': {
      code = m.state.code; wanted = null; triedBackup = false;
      session = { code, key: m.key };
      store.set('host', session);
      scene.load(m.state);
      settings = m.state.settings; players = m.state.players; changed = true;
      $('#lobby').hidden = true; $('#room').hidden = false;
      showCode(); renderPlayers();
      break;
    }
    case 'players': players = m.players; renderPlayers(); break;
    case 'settings': settings = m.settings; renderPlayers(); changed = true; break;
    case 'cursor': moveCursor(m.pid, [m.x, m.y], m.size); break;
    case 'error':
      if (m.error === 'no-room' && session && !triedBackup) { triedBackup = true; resume(true); break; }
      toast(m.error);
      if (m.error === 'no-room' || m.error === 'bad-key') { session = null; code = null; store.set('host', null); showLobby(); }
      break;
    case 'replaced': net.stop(); toast('replaced'); $('#status').hidden = false; $('#status').textContent = t('replaced'); break;
  }
}

function joinUrl() {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  return `${local && lanBase ? lanBase : location.origin}/play?room=${code}`;
}
async function showCode() {
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    lanBase = await fetch('/api/info').then(r => r.json()).then(i => i.lan[0]).catch(() => null);
  }
  const url = joinUrl();
  for (const c of document.querySelectorAll('.qr')) drawQR(c, url);
  for (const e of document.querySelectorAll('.code')) e.textContent = code;
  for (const e of document.querySelectorAll('.url')) e.textContent = url.split('?')[0];
}

function renderPlayers() {
  const online = players.filter(p => p.online).length;
  $('#count').textContent = `${online}/10`;
  $('#join-card').hidden = online > 0 || !scene.empty;
  $('#locked').checked = !!settings.locked;
  $('#shared').checked = settings.shared !== false;
  $('#players').replaceChildren(...players.map(p => {
    const dot = el('i'); dot.style.background = p.color;
    const can = el('input', { type: 'checkbox', checked: p.canDraw, onchange: () => net.send({ t: 'perm', pid: p.pid, canDraw: can.checked }) });
    return el('li', { className: p.online ? '' : 'off' }, dot,
      el('b', { textContent: p.name + (p.online ? '' : ` (${t('offline')})`) }),
      el('label', { className: 'check' }, can, el('small', { textContent: t('allow') })),
      el('button', { className: 'danger', textContent: t('kick'), onclick: () => { if (confirm(t('kickAsk'))) net.send({ t: 'kick', pid: p.pid }); } }));
  }));
  for (const [pid, c] of cursors) {
    if (!players.some(p => p.pid === pid && p.online)) { c.remove(); cursors.delete(pid); }
    else decorate(c, players.find(p => p.pid === pid));
  }
}

function decorate(c, p) {
  c.lastChild.textContent = p.name;
  c.style.color = p.color;
}
function moveCursor(pid, point, size) {
  const p = players.find(p => p.pid === pid);
  if (!p || !point) return;
  $('#join-card').hidden = true;
  let c = cursors.get(pid);
  if (!c) {
    c = el('div', { className: 'cursor' }, el('i'), el('span'));
    c.firstChild.style.width = c.firstChild.style.height = '18px';
    decorate(c, p);
    cursors.set(pid, c);
    $('#cursors').append(c);
  }
  c.style.left = point[0] * 100 + '%';
  c.style.top = point[1] * 100 + '%';
  if (size) c.firstChild.style.width = c.firstChild.style.height = Math.max(12, size * $('#stage').clientWidth / 1920) + 'px';
}

function showLobby() {
  $('#lobby').hidden = false; $('#room').hidden = true;
  $('#resume').hidden = !session;
  if (session) $('#resume').textContent = `${t('resume')} ${session.code}`;
}

async function snapshot() {
  const blob = await scene.png($('#with-bg').checked);
  await gallery.add(blob);
  return blob;
}
const refreshGallery = () => { if (!$('[data-pane=art]').hidden) showGallery(galleryBox); };
const galleryBox = el('div', { className: 'gallery' });
$('[data-pane=art]').append(galleryBox);

$('#create').onclick = () => { code = null; session = null; wanted = 'create'; net.send({ t: 'create' }); };
$('#resume').onclick = () => { wanted = 'resume'; triedBackup = false; if (net.ready) resume(); };
$('#locked').onchange = e => net.send({ t: 'settings', locked: e.target.checked });
$('#shared').onchange = e => net.send({ t: 'settings', shared: e.target.checked });
$('#undo').onclick = () => net.send({ t: 'undo' });
$('#redo').onclick = () => net.send({ t: 'redo' });
$('#clear').onclick = () => { if (confirm(t('clearAsk'))) net.send({ t: 'clear' }); };
$('#new').onclick = async () => {
  if (!confirm(t('newAsk'))) return;
  if (!scene.empty) await snapshot();
  net.send({ t: 'new' });
  refreshGallery();
};
$('#save').onclick = async () => { download(await snapshot()); toast('saved'); refreshGallery(); };
$('#share').onclick = async () => share(await scene.png($('#with-bg').checked));
$('#full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
$('#hide').onclick = () => $('#room').classList.add('closed');
$('#menu').onclick = () => $('#room').classList.remove('closed');
$('#close').onclick = () => {
  if (!confirm(t('endAsk'))) return;
  net.send({ t: 'close' });
  kv.set('room-' + code, null);
  session = null; code = null; store.set('host', null);
  for (const c of cursors.values()) c.remove();
  cursors.clear();
  showLobby();
};
for (const tab of document.querySelectorAll('.tabs button')) tab.onclick = () => {
  for (const b of document.querySelectorAll('.tabs button')) b.classList.toggle('on', b === tab);
  for (const p of document.querySelectorAll('[data-pane]')) p.hidden = p.dataset.pane !== tab.dataset.tab;
  if (tab.dataset.tab === 'bgs') picker.render();
  if (tab.dataset.tab === 'art') showGallery(galleryBox);
};
for (const b of document.querySelectorAll('.lang')) b.onclick = () => {
  toggleLang();
  if (code) { renderPlayers(); if (!$('[data-pane=bgs]').hidden) picker.render(); refreshGallery(); } else showLobby();
};

// Local backup so the room survives a server restart.
setInterval(() => {
  if (!code || !changed || !net.ready) return;
  changed = false;
  kv.set('room-' + code, {
    background: scene.background, settings,
    strokes: scene.board.strokes.map(({ live, ...s }) => s)
  });
}, 5000);
// Free hosts sleep without HTTP traffic.
setInterval(() => { if (code) fetch('/healthz').catch(() => {}); }, 4 * 60 * 1000);

translate();
showLobby();
if (session) wanted = 'resume';
