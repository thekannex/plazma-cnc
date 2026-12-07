// Plasma Kontrol — Ağdaki FluidNC makinelerini otomatik bulma (ek özellik; El Terminali'ndeki taramanın aynısı)
// Bilgisayarın bağlı olduğu her yerel ağda (/24) 1-254 adreslerine HTTP ile [ESP800] sorulur. FluidNC cevap
// verirse adı (hostname) ve sürümüyle "Network Ports" listesine eklenir; bağlantı yine telnet (23) iledir.
// Sayfa (CONTROL arayüzü) makinelere doğrudan istek atamaz (CORS), tarama burada, Node tarafında yapılır.
'use strict';
const http = require('http');
const os = require('os');

// "192.168.1" gibi /24 önekleri: özel (yerel) IPv4 adresli, iç olmayan arayüzler
function localPrefixes() {
  const out = [];
  const ifs = os.networkInterfaces();
  Object.keys(ifs).forEach(function(name) {
    (ifs[name] || []).forEach(function(a) {
      if (a.internal || (a.family !== 'IPv4' && a.family !== 4)) return;
      const p = a.address.split('.').map(Number);
      const priv = p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168);
      if (!priv) return;
      const prefix = p.slice(0, 3).join('.');
      if (out.indexOf(prefix) < 0) out.push(prefix);
    });
  });
  return out;
}

// El Terminali www/js/fluidnc/parse.js parseEsp800 ile aynı kural
function parseEsp800(text) {
  const out = { isFluidNC: false, version: null, hostname: null };
  if (typeof text !== 'string' || !/fluidnc/i.test(text)) return out;
  out.isFluidNC = true;
  const ver = text.match(/FluidNC\s+(v[\w.\-]+)/i);
  if (ver) out.version = ver[1];
  const host = text.match(/hostname:\s*([^\s#]+)/i);
  if (host) out.hostname = host[1];
  return out;
}

function probe(ip, port, timeoutMs) {
  return new Promise(function(resolve) {
    let done = false;
    function end(v) { if (!done) { done = true; resolve(v); } }
    const req = http.get({ host: ip, port: port, path: '/command?plain=%5BESP800%5D', timeout: timeoutMs, agent: false }, function(res) {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', function(c) { body += c; if (body.length > 4096) req.destroy(); });
      res.on('end', function() { end(body); });
      res.on('error', function() { end(body || null); });
    });
    req.on('timeout', function() { req.destroy(); end(null); });
    req.on('error', function() { end(null); });
    setTimeout(function() { req.destroy(); end(null); }, timeoutMs + 300); // yavaş cevaplara da üst sınır
  });
}

// opts: { prefixes?: ['192.168.1'], port=80, concurrency=48, timeoutMs=800, onFound(dev) }
async function scanFluidNC(opts) {
  opts = opts || {};
  const prefixes = opts.prefixes && opts.prefixes.length ? opts.prefixes : localPrefixes();
  const port = opts.port || 80, timeoutMs = opts.timeoutMs || 800;
  const hosts = [];
  prefixes.forEach(function(p) { for (let i = 1; i <= 254; i++) hosts.push(p + '.' + i); });
  const found = [];
  let next = 0;
  async function worker() {
    while (next < hosts.length) {
      const ip = hosts[next++];
      const info = parseEsp800(await probe(ip, port, timeoutMs));
      if (!info.isFluidNC) continue;
      const dev = { ip: ip, hostname: info.hostname, version: info.version };
      found.push(dev);
      if (opts.onFound) opts.onFound(dev);
    }
  }
  const n = Math.max(1, Math.min(opts.concurrency || 48, hosts.length));
  await Promise.all(Array.from({ length: n }, worker));
  found.sort(function(a, b) { return a.ip.split('.').map(Number)[3] - b.ip.split('.').map(Number)[3] || (a.ip < b.ip ? -1 : 1); });
  return { prefixes: prefixes, found: found };
}

// index.js'e bağlama: io (socket.io sunucusu), getStatus() → status nesnesi, log(msg)
function attach(io, getStatus, log) {
  let running = null;
  function run() {
    if (running) return running;
    io.sockets.emit('plazmaScan', { state: 'start', prefixes: localPrefixes() });
    running = scanFluidNC({
      onFound: function(dev) { io.sockets.emit('plazmaScan', { state: 'found', dev: dev }); }
    }).then(function(r) {
      // Bulunanlar "Network Ports" listesine: taranan ağlardaki eski kayıtlar yerine, diğerleri (elle taranmış) kalır
      const st = getStatus();
      const scanned = function(ip) { return r.prefixes.indexOf(ip.split('.').slice(0, 3).join('.')) >= 0; };
      const keep = (st.comms.interfaces.networkDevices || []).filter(function(d) { return !scanned(d.ip) && !d.fluidnc; });
      const devs = r.found.map(function(d) {
        return { ip: d.ip, type: 'FluidNC' + (d.hostname ? ' · ' + d.hostname : '') + (d.version ? ' ' + d.version : ''), banner: '', fluidnc: true, hostname: d.hostname, version: d.version };
      });
      st.comms.interfaces.networkDevices = devs.concat(keep).sort(function(a, b) { return a.ip.split('.')[3] - b.ip.split('.')[3]; });
      if (log) log('Ag taramasi: ' + r.prefixes.join(', ') + ' -> ' + r.found.map(function(d) { return d.ip + (d.hostname ? '(' + d.hostname + ')' : ''); }).join(', '));
      io.sockets.emit('plazmaScan', { state: 'done', prefixes: r.prefixes, found: r.found });
      return r;
    }).catch(function(e) {
      io.sockets.emit('plazmaScan', { state: 'error', message: String(e && e.message || e) });
    }).then(function(r) { running = null; return r; });
    return running;
  }
  io.on('connection', function(socket) {
    socket.on('plazmaScanFluidNC', function() { run(); });
  });
  return { run: run };
}

module.exports = { attach: attach, scanFluidNC: scanFluidNC, parseEsp800: parseEsp800, localPrefixes: localPrefixes };
