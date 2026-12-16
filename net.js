// WebSocket with automatic reconnection and dead-link detection.
export class Net {
  constructor({ onOpen, onMessage, onStatus }) {
    Object.assign(this, { onOpen, onMessage, onStatus });
    this.delay = 500; this.stopped = false; this.seen = 0;
    this.connect();
    this.timer = setInterval(() => {
      if (!this.ready) return;
      if (Date.now() - this.seen > 12000) return this.ws.close();
      this.send({ t: 'ping', at: Date.now() });
    }, 4000);
    addEventListener('online', () => this.retryNow());
    addEventListener('offline', () => this.ws?.close());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.retryNow(); });
  }
  get ready() { return this.ws?.readyState === 1; }
  connect() {
    clearTimeout(this.retry);
    const ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => { if (ws !== this.ws) return; this.delay = 500; this.seen = Date.now(); this.onStatus?.(true); this.onOpen?.(); };
    ws.onmessage = e => {
      if (ws !== this.ws) return;
      this.seen = Date.now();
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t !== 'pong') this.onMessage(m);
    };
    ws.onclose = () => {
      if (ws !== this.ws || this.stopped) return;
      this.onStatus?.(false);
      this.retry = setTimeout(() => this.connect(), this.delay);
      this.delay = Math.min(5000, this.delay * 1.6);
    };
  }
  retryNow() { if (!this.stopped && (!this.ws || this.ws.readyState > 1)) this.connect(); }
  send(o) { if (this.ready) this.ws.send(JSON.stringify(o)); }
  stop() { this.stopped = true; clearInterval(this.timer); clearTimeout(this.retry); this.ws?.close(); }
}
