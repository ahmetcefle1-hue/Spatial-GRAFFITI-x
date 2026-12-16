// Browser test: one TV and ten phones with simulated motion sensors.
// Needs Playwright:  node test/e2e.js [screenshot-dir]
const { chromium, devices } = require('playwright');
const assert = require('node:assert');
const path = require('path');
const { createServer } = require('../server');
const shots = process.argv[2];

(async () => {
  let server = createServer();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const errors = [];
  const watch = (page, who) => {
    page.on('pageerror', e => errors.push(`${who}: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error') errors.push(`${who}: ${m.text()}`); });
    page.on('dialog', d => d.accept());
  };
  const tvContext = await browser.newContext({ viewport: { width: 1600, height: 900 }, locale: 'ar', acceptDownloads: true });
  const tv = await tvContext.newPage(); watch(tv, 'tv');
  await tv.goto(base + '/tv');
  await tv.click('#create');
  await tv.waitForSelector('#room:not([hidden])');
  const code = await tv.textContent('#panel .code');
  assert.match(code, /^\d{6}$/);
  const step = name => console.log('ok -', name);
  step('room created ' + code);

  const phones = [];
  for (let i = 0; i < 10; i++) {
    const { defaultBrowserType, deviceScaleFactor, ...pixel } = devices['Pixel 7'];
    const context = await browser.newContext({ ...pixel, deviceScaleFactor: 1, locale: 'ar', acceptDownloads: true });
    const p = await context.newPage(); watch(p, 'phone' + i);
    await p.goto(`${base}/play?room=${code}`);
    await p.fill('#name', i === 0 ? 'سارة' : 'Player ' + (i + 1));
    await p.click('#join-form button.primary');
    await p.waitForSelector('#pad:not([hidden])');
    phones.push(p);
  }
  await tv.waitForFunction(() => document.querySelector('#count').textContent === '10/10');
  step('10 phones joined');

  const aim = (p, alpha, beta) => p.evaluate(async ([alpha, beta]) => {
    for (let i = 0; i < 14; i++) {
      dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha, beta, gamma: 0 }));
      await new Promise(r => setTimeout(r, 16));
    }
  }, [alpha, beta]);
  const ink = page => page.evaluate(() => {
    const c = document.querySelector('#ink'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 20) n++;
    return n / (c.width * c.height);
  });

  const BRUSHES = ['spray', 'pen', 'neon', 'marker', 'soft', 'rainbow', 'pen', 'neon', 'spray', 'marker'];
  await Promise.all(phones.map(async (p, i) => {
    await aim(p, 0, 0);
    await p.click('[data-tab=brush]');
    await p.locator('#brushes button').nth(['pen', 'marker', 'neon', 'spray', 'soft', 'rainbow'].indexOf(BRUSHES[i])).click();
    await p.click('[data-tab=color]');
    const hex = ['#ff2d95', '#00e5ff', '#39ff14', '#ffd300', '#bc13fe', '#ff6b00', '#ffffff', '#1f51ff', '#ff073a', '#00ffb3'][i];
    await p.fill('[aria-label=HEX]', hex);
    await p.click('[data-tab=draw]');
  }));
  step('brushes and HEX colours chosen');

  await Promise.all(phones.map(async (p, i) => {
    const col = i % 5, row = Math.floor(i / 5);
    const yaw = 22 - col * 11, pitch = row ? -9 : 9;
    await aim(p, (yaw + 360) % 360, pitch);
    await p.click('#draw');
    for (let k = 0; k <= 16; k++) {
      const a = k / 16 * Math.PI * 2;
      await aim(p, (yaw + Math.cos(a) * 4 + 360) % 360, pitch + Math.sin(a) * 6);
    }
    await p.click('#draw');
  }));
  await tv.waitForTimeout(600);
  const strokes = () => [...server.hub.rooms.get(code).strokes];
  assert.equal(strokes().length, 10);
  assert.ok(strokes().every(s => s.points.length > 8), 'motion produced real paths');
  const tvInk = await ink(tv), phoneInk = await ink(phones[3]);
  assert.ok(tvInk > 0.01, 'TV shows drawing ' + tvInk);
  assert.ok(Math.abs(tvInk - phoneInk) < tvInk * 0.5, `phone mirrors TV ${tvInk} ${phoneInk}`);
  step(`10 players drew at once by motion; TV coverage ${(tvInk * 100).toFixed(1)}%`);
  if (shots) {
    await tv.screenshot({ path: path.join(shots, 'tv.png') });
    await phones[0].screenshot({ path: path.join(shots, 'phone.png') });
  }

  const wait = () => tv.waitForTimeout(400);
  const before = await ink(tv);
  await phones[2].click('#undo'); await wait();
  const undone = await ink(tv);
  assert.ok(undone < before);
  await phones[2].click('#redo'); await wait();
  assert.ok(Math.abs(await ink(tv) - before) < 0.001);
  await tv.click('#clear'); await wait();
  assert.equal(await ink(tv), 0);
  await tv.click('#undo'); await wait();
  assert.ok(Math.abs(await ink(tv) - before) < 0.001);
  step('undo / redo / clear');

  // eraser through the backup touchpad, animated colour, hold mode
  const p = phones[1];
  await p.click('[data-tab=brush]'); await p.locator('#brushes button').nth(6).click();
  await p.fill('#size', '140');
  await p.click('[data-tab=draw]');
  await p.click('summary');
  await p.locator('#touch').scrollIntoViewIfNeeded();
  const full = await ink(tv);
  await p.click('#calibrate');
  await p.click('#draw');
  const box = await p.locator('#touch').boundingBox();
  await p.locator('#touch').evaluate((t, w) => {
    const ev = (type, x) => t.dispatchEvent(new PointerEvent(type, { pointerId: 7, clientX: x, clientY: 0, bubbles: true }));
    t.setPointerCapture = () => {};
    ev('pointerdown', 0);
    for (let i = 1; i <= 20; i++) ev('pointermove', -w * i / 40);
    ev('pointerup', 0);
    ev('pointerdown', 0);
    for (let i = 1; i <= 40; i++) ev('pointermove', w * i / 40);
    ev('pointerup', 0);
  }, box.width);
  await p.waitForTimeout(100);
  await p.click('#draw'); await wait();
  const last = strokes().at(-1);
  assert.equal(last.brush, 'eraser');
  assert.ok(await ink(tv) <= full);
  step('eraser and backup touchpad');

  await p.click('[data-tab=brush]'); await p.locator('#brushes button').nth(0).click();
  await p.click('[data-tab=color]');
  await p.locator('.swatches.long').nth(1).locator('button').first().click();
  await p.click('[data-tab=draw]');
  await p.check('#hold');
  await p.locator('#draw').scrollIntoViewIfNeeded();
  const b = await p.locator('#draw').boundingBox();
  await aim(p, 0, 0);
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await p.mouse.down();
  for (let k = 0; k < 8; k++) await aim(p, (10 - k * 3 + 360) % 360, 0);
  await p.mouse.up(); await wait();
  assert.equal(strokes().at(-1).color.type, 'anim');
  const pixels = () => tv.evaluate(() => document.querySelector('#ink').toDataURL());
  const f1 = await pixels(); await tv.waitForTimeout(500);
  assert.notEqual(f1, await pixels(), 'colour animates');
  step('animated colour and press-and-hold');

  await tv.click('[data-tab=bgs]');
  await tv.locator('[data-pane=bgs] .chips button').nth(6).click();
  await tv.locator('.bg-grid .thumb').nth(2).click();
  await tv.locator('dialog[open]').waitFor();
  if (shots) await tv.screenshot({ path: path.join(shots, 'preview.png') });
  await tv.click('dialog[open] .primary'); await wait();
  assert.equal(server.hub.rooms.get(code).background.id, 'neon:3');
  const png = Buffer.from((await tv.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 800; c.height = 1200;
    const g = c.getContext('2d'); g.fillStyle = '#284'; g.fillRect(0, 0, 800, 1200);
    return c.toDataURL('image/png');
  })).split(',')[1], 'base64');
  await phones[4].click('[data-tab=bgs]');
  await phones[4].locator('[data-pane=bgs] input[type=file]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: png });
  await phones[4].locator('dialog[open] .primary').click(); await wait();
  assert.equal(server.hub.rooms.get(code).background.type, 'image');
  step('background preview, change, and photo upload from phone');

  const [dl] = await Promise.all([tv.waitForEvent('download'), tv.click('#save')]);
  assert.match(dl.suggestedFilename(), /\.png$/);
  await tv.click('[data-tab=art]');
  await tv.waitForSelector('[data-pane=art] figure');
  await phones[5].click('[data-tab=art]');
  const [dl2] = await Promise.all([phones[5].waitForEvent('download'), phones[5].click('#download')]);
  assert.ok(await dl2.path());
  await phones[5].click('#save');
  await phones[5].waitForSelector('#gallery figure');
  step('PNG save, phone download, galleries');

  const count = strokes().length;
  await phones[6].context().setOffline(true);
  await phones[6].evaluate(() => dispatchEvent(new Event('offline')));
  await phones[6].waitForSelector('#status:not([hidden])');
  await phones[6].context().setOffline(false);
  await phones[6].evaluate(() => dispatchEvent(new Event('online')));
  await phones[6].waitForSelector('#status', { state: 'hidden', timeout: 25000 });
  await tv.reload();
  await tv.waitForSelector('#room:not([hidden])');
  await tv.waitForFunction(() => document.querySelector('#count').textContent === '10/10');
  await wait();
  assert.equal(strokes().length, count);
  assert.ok(await ink(tv) > 0.01);
  step('phone reconnects, TV reload keeps room and drawings');

  await tv.locator('#players li', { hasText: 'Player 10' }).locator('input').uncheck();
  await phones[9].waitForSelector('#draw:disabled');
  await tv.locator('#players li', { hasText: 'Player 10' }).locator('button').click();
  await phones[9].waitForSelector('#join:not([hidden])');
  await tv.waitForFunction(() => document.querySelector('#count').textContent === '9/10');
  step('permission toggle and kick');

  await tv.click('#new');
  for (let i = 0; i < 100 && strokes().length; i++) await tv.waitForTimeout(100);
  assert.equal(strokes().length, 0);
  await tv.locator('#panel .lang').click();
  assert.equal(await tv.getAttribute('html', 'dir'), 'ltr');
  await phones[0].locator('header .lang').click();
  if (shots) {
    await phones[0].click('[data-tab=color]');
    await phones[0].screenshot({ path: path.join(shots, 'phone-color.png') });
  }
  step('new board, language switch');

  const q = phones[0];
  await q.click('[data-tab=color]');
  await q.fill('[aria-label=R]', '10');
  await q.fill('[aria-label=G]', '200');
  await q.fill('[aria-label=B]', '30');
  assert.equal(await q.inputValue('[aria-label=HEX]'), '#0ac81e');
  await q.getByText('Add to favorites').click();
  await q.click('[data-tab=draw]');
  await q.locator('#draw').click();
  await aim(q, 0, 0); await aim(q, 345, 5);
  await q.locator('#draw').click(); await wait();
  assert.equal(strokes().at(-1).color.c, '#0ac81e');
  await q.check('#shake');
  await q.evaluate(async () => {
    for (let i = 0; i < 3; i++) {
      dispatchEvent(new DeviceMotionEvent('devicemotion', { acceleration: { x: 30, y: 0, z: 0 } }));
      await new Promise(r => setTimeout(r, 200));
    }
  });
  await wait();
  assert.equal(strokes().at(-1).hidden, true);
  await q.click('#redo'); await wait();
  step('RGB input, favourites, shake to undo');

  // Server restarts and loses its disk: the TV restores the room, phones come back.
  await tv.waitForTimeout(5500);                     // TV backup interval
  const port = server.address().port, saved = strokes().length;
  await server.shutdown();
  server = createServer();
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  const online = () => [...(server.hub.rooms.get(code)?.players.values() || [])].filter(p => p.ws).length;
  for (let i = 0; i < 400 && online() < 9; i++) await tv.waitForTimeout(100);
  assert.equal(online(), 9, 'players back after restart');
  assert.equal(strokes().length, saved);
  step('server restart without disk: room, drawings and players restored');

  await tv.check('#locked');
  await tv.click('#hide');
  assert.ok(await tv.isHidden('#panel'));
  await tv.click('#menu');
  await tv.click('#full');
  await tv.evaluate(() => document.fullscreenElement && document.exitFullscreen());
  await tv.click('[data-tab=art]');
  const figures = await tv.locator('[data-pane=art] figure').count();
  await tv.locator('[data-pane=art] figure button.danger').first().click();
  await tv.waitForFunction(n => document.querySelectorAll('[data-pane=art] figure').length === n - 1, figures);
  const [shared] = await Promise.all([tv.waitForEvent('download'), tv.click('#share')]);
  assert.ok(await shared.path());
  await q.click('#leave');
  await tv.waitForFunction(() => document.querySelector('#count').textContent === '8/10');
  await q.click('#join-form button.primary');
  await q.waitForSelector('#toast.show');            // left players are new again: locked out
  assert.ok(await q.isVisible('#join'));
  step('lock, panel, gallery delete, share fallback, leave');
  await tv.click('#close');
  await phones[3].waitForSelector('#join:not([hidden])');
  assert.equal(server.hub.rooms.size, 0);
  step('end room');

  assert.deepEqual(errors.filter(e => !/ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_REFUSED/.test(e)), []);
  step('no page errors');
  await browser.close();
  await server.shutdown();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
