'use strict';
const test = require('node:test');
const assert = require('node:assert');

test('motion: turning right/up moves the cursor right/up, recenter works', async () => {
  const { Pointer } = await import('../public/js/motion.js');
  for (const beta of [0, 90]) {                  // remote-style grip and upright grip
    const p = new Pointer();
    let now = 0;
    const feed = (a, b) => { let r; for (let i = 0; i < 60; i++) r = p.update(a, b, 0, (now += 16)); return r; };
    const [x0, y0] = feed(10, beta);
    assert.ok(Math.abs(x0 - 0.5) < 0.01 && Math.abs(y0 - 0.5) < 0.01);
    assert.ok(feed(355, beta)[0] > 0.7, 'right across the 0/360 wrap');
    assert.ok(feed(25, beta)[0] < 0.3, 'left');
    assert.ok(feed(10, beta + 10)[1] < 0.3, 'up');
    assert.ok(feed(10, beta - 10)[1] > 0.7, 'down');
    feed(70, beta);
    p.calibrate();
    assert.ok(Math.abs(feed(70, beta)[0] - 0.5) < 0.01);
  }
});
