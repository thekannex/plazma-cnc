// Sahte FluidNC kartı (telnet, port 23): torç rölesi, Hold, 0x9E aç/kapa ve planlayıcı FluidNC 4.0.3 kaynağına göre.
'use strict';
const net = require('net');
module.exports = function fakeCard(opts) {
  opts = opts || {};
  const c = { relay: false, state: 'Idle', lines: [], rt: [], conns: new Set(), mute: false, relayLog: [], refuse: false };
  let dir = false, s = 0, moves = 0, stopOvr = false;
  const setRelay = (v) => { if (v !== c.relay) { c.relay = v; c.relayLog.push(v); } };
  // hareketler tüketilir; M satırları planlayıcı boşalınca uygulanır
  let waiting = [];
  c.timer = setInterval(() => {
    if (c.state === 'Hold:1') c.state = 'Hold:0';
    if (c.state.indexOf('Hold') === 0) return;
    if (moves > 0) { moves--; c.state = 'Run'; } else c.state = 'Idle';
    while (waiting.length && (moves === 0 || (!waiting[0].sync && moves < 15))) { const w = waiting.shift(); w.run(); }
  }, opts.moveMs || 40);
  function line(l, sock) {
    c.lines.push(l);
    const say = (t) => { if (!c.mute && !sock.destroyed) sock.write(t + '\r\n'); };
    if (/BAD/.test(l)) return say('error:20');
    if (l[0] === '$') { if (l === '$$') say('$32=' + (opts.laser ? 1 : 0)); if (l === '$I') say('[VER:4.0 FluidNC v4.0.3:]'); return say('ok'); }
    const sync = /M\d|G4/.test(l);
    waiting.push({ sync, run() {
      const sm = /S(\d+)/.exec(l); if (sm) s = +sm[1];
      if (/M[34]/.test(l)) dir = true; if (/M5/.test(l)) dir = false;
      if (/G[0123]\s/.test(l)) moves++;
      setRelay(dir && s > 0);
      say('ok');
    } });
  }
  function reset() { waiting = []; moves = 0; dir = false; s = 0; stopOvr = false; setRelay(false); c.state = 'Idle'; }
  c.server = net.createServer((sock) => {
    if (c.refuse) return sock.destroy();
    c.conns.add(sock); let buf = '';
    sock.on('error', () => {}); sock.on('close', () => c.conns.delete(sock));
    sock.write("\r\nGrbl 4.0 [FluidNC v4.0.3 (wifi) '$' for help]\r\n");
    sock.on('data', (d) => {
      for (const b of d) {
        if (b === 0x3f) { if (!c.mute) sock.write('<' + c.state + '|MPos:0.000,0.000,0.000|FS:0,' + (c.relay ? 1000 : 0) + '>\r\n'); }
        else if (b === 0x21) { c.rt.push('!'); c.state = c.state === 'Run' ? 'Hold:1' : 'Hold:0'; }
        else if (b === 0x7e) { c.rt.push('~'); if (c.state === 'Hold:0') { if (stopOvr) { stopOvr = false; setRelay(dir && s > 0); } c.state = 'Run'; } }
        else if (b === 0x9e) { c.rt.push('9E'); if (c.state.indexOf('Hold') === 0) { if (!stopOvr) { if (dir) { stopOvr = true; setRelay(false); } } else { stopOvr = false; setRelay(dir && s > 0); } } }
        else if (b === 0x18) { c.rt.push('^X'); reset(); sock.write("\r\nGrbl 4.0 [FluidNC v4.0.3 (wifi) '$' for help]\r\n"); }
        else if (b === 10) { const l = buf.trim(); buf = ''; if (l) line(l, sock); else sock.write('ok\r\n'); }
        else if (b < 0x80) buf += String.fromCharCode(b);
      }
    });
  });
  c.reset = reset;
  c.dropAll = () => c.conns.forEach((x) => x.destroy());
  c.close = () => { clearInterval(c.timer); c.dropAll(); c.server.close(); };
  c.listen = (port) => new Promise((ok, no) => c.server.on('error', no).listen(port, ok));
  return c;
};
