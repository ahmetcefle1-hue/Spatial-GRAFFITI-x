// Language, storage, saved drawings, downloads and sharing.
export const $ = s => document.querySelector(s);
export const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
export const store = {
  get(k, d = null) { try { const v = localStorage.getItem('sg.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sg.' + k, JSON.stringify(v)); } catch { /* private mode */ } }
};

const TEXT = {
  tagline: ['ارسم على الجدار بتحريك هاتفك في الهواء', 'Paint the wall by moving your phone in the air'],
  asTv: ['شاشة العرض (تلفزيون / كمبيوتر)', 'Display (TV / computer)'],
  asPhone: ['الهاتف (أداة الرسم)', 'Phone (controller)'],
  create: ['إنشاء غرفة', 'Create room'],
  resume: ['العودة إلى الغرفة', 'Back to room'],
  code: ['رمز الغرفة', 'Room code'],
  scanToJoin: ['امسح الرمز أو افتح', 'Scan the code or open'],
  players: ['اللاعبون', 'Players'],
  waiting: ['بانتظار دخول اللاعبين…', 'Waiting for players…'],
  kick: ['طرد', 'Kick'],
  kickAsk: ['طرد هذا اللاعب من الغرفة؟', 'Kick this player from the room?'],
  allow: ['يرسم', 'Can draw'],
  offline: ['غير متصل', 'offline'],
  lock: ['قفل الغرفة', 'Lock room'],
  shared: ['السماح للاعبين بمسح اللوحة وتغيير الخلفية', 'Players may clear and change background'],
  undo: ['تراجع', 'Undo'], redo: ['إعادة', 'Redo'],
  clear: ['مسح اللوحة', 'Clear board'],
  clearAsk: ['مسح اللوحة بالكامل؟', 'Clear the whole board?'],
  newBoard: ['لوحة جديدة', 'New board'],
  newAsk: ['بدء لوحة جديدة؟ سيتم حفظ الحالية في المعرض.', 'Start a new board? The current one is saved to the gallery.'],
  save: ['حفظ PNG', 'Save PNG'], share: ['مشاركة', 'Share'],
  withBg: ['مع الخلفية', 'Include background'],
  gallery: ['المعرض', 'Gallery'], empty: ['لا توجد رسومات محفوظة', 'No saved drawings'],
  download: ['تنزيل', 'Download'], delete: ['حذف', 'Delete'], saved: ['تم الحفظ', 'Saved'],
  backgrounds: ['الخلفيات', 'Backgrounds'], upload: ['رفع صورة', 'Upload photo'],
  random: ['توليد جديد', 'Generate new'], mine: ['مضافة', 'Added'],
  apply: ['استخدم هذه الخلفية', 'Use this background'], close: ['إغلاق', 'Close'],
  menu: ['القائمة', 'Menu'], fullscreen: ['ملء الشاشة', 'Fullscreen'],
  endRoom: ['إنهاء الغرفة', 'End room'], endAsk: ['إنهاء الغرفة وفصل الجميع؟', 'End the room and disconnect everyone?'],
  yourName: ['اسمك', 'Your name'], yourColor: ['لون مؤشرك', 'Cursor color'],
  join: ['اتصال', 'Connect'], scan: ['مسح QR بالكاميرا', 'Scan QR with camera'],
  draw: ['الرسم', 'Draw'], brush: ['الفرشاة', 'Brush'], color: ['اللون', 'Color'],
  start: ['ابدأ الرسم', 'Start drawing'], stop: ['إيقاف الرسم', 'Stop drawing'],
  holdDraw: ['اضغط مطولاً للرسم', 'Hold to draw'],
  holdMode: ['الرسم بالضغط المطول', 'Press-and-hold mode'],
  calibrate: ['معايرة (وجّه لمنتصف الشاشة)', 'Recenter (aim at screen middle)'],
  enableMotion: ['تفعيل حساسات الحركة', 'Enable motion sensors'],
  sensitivity: ['الحساسية', 'Sensitivity'], smoothing: ['تنعيم الحركة', 'Smoothing'],
  shake: ['هز الهاتف للتراجع', 'Shake to undo'],
  touchpad: ['لوحة لمس احتياطية', 'Backup touchpad'],
  noSensor: ['لم تصل بيانات من الحساسات. تأكد من فتح الرابط عبر HTTPS والسماح بالحركة، أو استخدم لوحة اللمس.', 'No sensor data. Open over HTTPS and allow motion access, or use the touchpad.'],
  denied: ['تم رفض إذن الحساسات', 'Sensor permission denied'],
  size: ['الحجم', 'Size'], opacity: ['الشفافية', 'Opacity'],
  pen: ['عادية', 'Pen'], marker: ['قلم عريض', 'Marker'], neon: ['نيون', 'Neon'], spray: ['بخاخ', 'Spray'],
  soft: ['ناعمة', 'Soft'], rainbow: ['قوس قزح', 'Rainbow'], eraser: ['ممحاة', 'Eraser'],
  solid: ['ألوان النيون', 'Neon colors'], shades: ['درجات اللون', 'Shades'], gradients: ['تدرجات', 'Gradients'],
  animated: ['ألوان متحركة', 'Animated'], favorites: ['المفضلة (اضغط مطولاً للحذف)', 'Favorites (long-press to remove)'],
  addFav: ['أضف للمفضلة', 'Add to favorites'], custom: ['تدرج مخصص', 'Custom gradient'], useIt: ['استخدم', 'Use'],
  leave: ['خروج', 'Leave'],
  connecting: ['جارٍ الاتصال…', 'Connecting…'], reconnecting: ['انقطع الاتصال، جارٍ إعادة المحاولة…', 'Connection lost, reconnecting…'],
  hostOff: ['شاشة العرض غير متصلة', 'The display is offline'],
  'no-room': ['لا توجد غرفة بهذا الرمز', 'No room with that code'],
  full: ['الغرفة ممتلئة (10 لاعبين)', 'Room is full (10 players)'],
  locked: ['الغرفة مقفلة', 'Room is locked'],
  kicked: ['قام المضيف بإخراجك من الغرفة', 'The host removed you from the room'],
  replaced: ['تم فتح الجلسة في نافذة أخرى', 'Session opened in another window'],
  closed: ['أنهى المضيف الغرفة', 'The host ended the room'],
  'bad-key': ['تعذر التحقق من الجلسة', 'Session could not be verified'],
  'bad-image': ['الصورة غير صالحة أو كبيرة جداً', 'Image invalid or too large'],
  'slow-down': ['محاولات كثيرة، انتظر دقيقة', 'Too many attempts, wait a minute'],
  busy: ['الخادم مشغول', 'Server is busy'],
  noPerm: ['المضيف أوقف هذه الصلاحية', 'The host has turned this off for you'],
  noCamera: ['تعذر فتح الكاميرا. استخدم كاميرا الهاتف العادية لمسح الرمز.', 'Camera unavailable. Scan with your normal camera app instead.']
};

export let lang = store.get('lang') || (navigator.language?.startsWith('en') ? 'en' : 'ar');
export const t = key => (TEXT[key] ? TEXT[key][lang === 'ar' ? 0 : 1] : key);
export function translate() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  for (const e of document.querySelectorAll('[data-i18n]')) e.textContent = t(e.dataset.i18n);
}
export function toggleLang() { lang = lang === 'ar' ? 'en' : 'ar'; store.set('lang', lang); translate(); }

let toastTimer;
export function toast(key) {
  let box = $('#toast');
  if (!box) document.body.append(box = el('div', { id: 'toast' }));
  box.textContent = t(key);
  box.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), 2600);
}

// IndexedDB: saved drawings and the TV's room backup.
let dbp;
const db = () => (dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open('spatial-graffiti', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('art', { keyPath: 'id', autoIncrement: true });
    r.result.createObjectStore('kv');
  };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
}));
const run = async (name, mode, fn) => {
  const d = await db();
  return new Promise((ok, no) => {
    const tx = d.transaction(name, mode), req = fn(tx.objectStore(name));
    tx.oncomplete = () => ok(req.result); tx.onerror = () => no(tx.error);
  });
};
export const kv = {
  get: k => run('kv', 'readonly', s => s.get(k)).catch(() => null),
  set: (k, v) => run('kv', 'readwrite', s => s.put(v, k)).catch(() => {})
};
export const gallery = {
  async add(blob) {
    await run('art', 'readwrite', s => s.add({ blob, date: Date.now() }));
    const all = await this.list();
    for (const old of all.slice(40)) await this.remove(old.id);
  },
  list: () => run('art', 'readonly', s => s.getAll()).then(a => a.reverse()),
  remove: id => run('art', 'readwrite', s => s.delete(id))
};

export function download(blob, name = `graffiti-${Date.now()}.png`) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
export async function share(blob) {
  const file = new File([blob], 'spatial-graffiti.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'SPATIAL GRAFFITI' }); } catch { /* cancelled */ }
  } else download(blob);
}

export async function showGallery(box) {
  box.replaceChildren();
  const items = await gallery.list().catch(() => []);
  if (!items.length) return box.append(el('p', { className: 'muted', textContent: t('empty') }));
  for (const item of items) {
    const url = URL.createObjectURL(item.blob);
    const img = el('img', { src: url, alt: new Date(item.date).toLocaleString(lang) });
    box.append(el('figure', {}, img, el('div', { className: 'row' },
      el('button', { textContent: t('download'), onclick: () => download(item.blob) }),
      el('button', { textContent: t('share'), onclick: () => share(item.blob) }),
      el('button', { textContent: t('delete'), className: 'danger', onclick: async () => { await gallery.remove(item.id); showGallery(box); } })
    )));
  }
}
