// Turns gyroscope + accelerometer orientation into a cursor on the screen.
const RAD = Math.PI / 180;

// World direction of the phone's top edge ('top') or back camera ('back').
export function direction(alpha, beta, gamma, axis) {
  const a = alpha * RAD, b = beta * RAD, c = gamma * RAD;
  if (axis === 'top') return [-Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), Math.sin(b)];
  return [
    -Math.sin(c) * Math.cos(a) - Math.cos(c) * Math.sin(b) * Math.sin(a),
    -Math.sin(c) * Math.sin(a) + Math.cos(c) * Math.sin(b) * Math.cos(a),
    -Math.cos(c) * Math.cos(b)
  ];
}
const angles = v => ({ az: Math.atan2(v[0], v[1]) / RAD, el: Math.asin(Math.max(-1, Math.min(1, v[2]))) / RAD });
const wrap = d => ((d + 540) % 360) - 180;

class OneEuro {
  constructor() { this.x = null; this.dx = 0; }
  filter(v, dt, minCut, beta) {
    if (this.x === null) return (this.x = v);
    const alpha = cut => 1 / (1 + 1 / (2 * Math.PI * cut * dt));
    this.dx += alpha(1) * ((v - this.x) / dt - this.dx);
    return (this.x += alpha(minCut + beta * Math.abs(this.dx)) * (v - this.x));
  }
}

export class Pointer {
  constructor() {
    this.sensitivity = 1; this.smoothing = 0.5;
    this.x = 0.5; this.y = 0.5;
    this.last = null; this.ref = null;
    this.reset();
  }
  reset() { this.fx = new OneEuro(); this.fy = new OneEuro(); this.time = null; }

  // Aim at the middle of the TV, then call this.
  calibrate() {
    if (!this.last) return false;
    // Use whichever edge is closer to level: remote-style or camera-style grip.
    const [a, b, c] = this.last;
    this.axis = Math.abs(direction(a, b, c, 'top')[2]) <= Math.abs(direction(a, b, c, 'back')[2]) ? 'top' : 'back';
    this.ref = angles(direction(a, b, c, this.axis));
    this.x = this.y = 0.5;
    this.reset();
    return true;
  }

  update(alpha, beta, gamma, now) {
    if (![alpha, beta, gamma].every(Number.isFinite)) return null;
    this.last = [alpha, beta, gamma];
    if (!this.ref) this.calibrate();
    const cur = angles(direction(alpha, beta, gamma, this.axis));
    const spanX = 55 / this.sensitivity, spanY = 34 / this.sensitivity;
    let dx = wrap(cur.az - this.ref.az) / spanX, dy = (cur.el - this.ref.el) / spanY;
    // At the edges the reference follows, so the cursor responds as soon as you turn back.
    if (Math.abs(dx) > 0.5) { this.ref.az = wrap(this.ref.az + (dx - Math.sign(dx) * 0.5) * spanX); dx = Math.sign(dx) * 0.5; }
    if (Math.abs(dy) > 0.5) { this.ref.el += (dy - Math.sign(dy) * 0.5) * spanY; dy = Math.sign(dy) * 0.5; }
    const dt = this.time === null ? 1 / 60 : Math.min(0.1, Math.max(0.004, (now - this.time) / 1000));
    this.time = now;
    const minCut = 6 * Math.pow(0.05, this.smoothing);
    this.x = Math.max(0, Math.min(1, this.fx.filter(0.5 + dx, dt, minCut, 8)));
    this.y = Math.max(0, Math.min(1, this.fy.filter(0.5 - dy, dt, minCut, 8)));
    return [this.x, this.y];
  }
}
