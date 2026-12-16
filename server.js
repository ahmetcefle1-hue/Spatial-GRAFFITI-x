'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const { WebSocketServer } = require('ws');
const { Hub } = require('./lib/rooms');

const PUBLIC = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.webmanifest': 'application/manifest+json'
};
const PAGES = { '/': 'index.html', '/tv': 'tv.html', '/play': 'play.html' };

function lanUrls(scheme, port) {
  return Object.values(os.networkInterfaces()).flat()
    .filter(i => i && i.family === 'IPv4' && !i.internal)
    .map(i => `${scheme}://${i.address}:${port}`);
}

function createServer(opts = {}) {
  const hub = new Hub({ dataDir: opts.dataDir });
  const tls = opts.cert && opts.key;
  let server;

  const send = (req, res, status, type, body) => {
    const headers = {
      'Content-Type': type, 'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin'
    };
    if (/text|json|javascript/.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      body = zlib.gzipSync(body);
      headers['Content-Encoding'] = 'gzip';
    }
    res.writeHead(status, headers);
    res.end(body);
  };

  const handler = (req, res) => {
    let url;
    try { url = decodeURIComponent(req.url.split('?')[0]); }
    catch { return send(req, res, 400, 'text/plain', 'Bad request'); }

    if (url === '/healthz') return send(req, res, 200, 'text/plain', 'ok');
    if (url === '/api/info') {
      return send(req, res, 200, MIME['.json'],
        JSON.stringify({ lan: lanUrls(tls ? 'https' : 'http', server.address().port) }));
    }
    // Any image dropped into public/backgrounds shows up in the library.
    if (url === '/api/backgrounds') {
      const bgDir = path.join(PUBLIC, 'backgrounds');
const files = fs.existsSync(bgDir)
  ? fs.readdirSync(bgDir).filter(f => /\.(png|jpe?g|webp|svg)$/i.test(f)).sort()
  : [];
      return send(req, res, 200, MIME['.json'], JSON.stringify(files));
    }
    let file;
    if (url === '/vendor/jsqr.js') {
      try { file = require.resolve('jsqr'); } // QR fallback for browsers without BarcodeDetector
      catch { return send(req, res, 404, 'text/plain', 'jsqr not installed'); }
    } else {
      file = path.join(PUBLIC, PAGES[url] || url);
      if (!file.startsWith(PUBLIC + path.sep)) return send(req, res, 403, 'text/plain', 'Forbidden');
    }
    fs.readFile(file, (err, body) => {
      if (err) return send(req, res, 404, 'text/plain', 'Not found');
      send(req, res, 200, MIME[path.extname(file)] || 'application/octet-stream', body);
    });
  };

  server = tls ? https.createServer({ cert: opts.cert, key: opts.key }, handler) : http.createServer(handler);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 * 1024 });

  wss.on('connection', (ws, req) => {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
    ws.ip = fwd || req.socket.remoteAddress;
    ws.alive = true;
    ws.tokens = 400;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    ws.on('message', raw => {
      if (--ws.tokens < 0) return;           // flood protection
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      if (!msg || typeof msg.t !== 'string') return;
      try { hub.handle(ws, msg); }
      catch (e) { console.error('message error', e); }
    });
    ws.on('close', () => hub.disconnect(ws));
  });

  const refill = setInterval(() => { for (const ws of wss.clients) ws.tokens = Math.min(400, ws.tokens + 200); }, 1000);
  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
    hub.sweep();
  }, 15000);

  server.on('close', () => { clearInterval(refill); clearInterval(beat); });
  server.hub = hub;
  server.shutdown = () => new Promise(done => {
    hub.flush();
    for (const ws of wss.clients) ws.terminate();
    wss.close();
    server.close(() => done());
    server.closeAllConnections();
  });
  return server;
}

if (require.main === module) {
  const read = p => (p ? fs.readFileSync(p) : null);
  const server = createServer({
    dataDir: process.env.DATA_DIR || path.join(__dirname, 'data'),
    cert: read(process.env.SSL_CERT), key: read(process.env.SSL_KEY)
  });
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    const scheme = process.env.SSL_CERT ? 'https' : 'http';
    console.log(`SPATIAL GRAFFITI running: ${scheme}://localhost:${port}`);
    for (const u of lanUrls(scheme, port)) console.log('  on your network: ' + u);
  });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.shutdown().then(() => process.exit(0)));
}

module.exports = { createServer };
