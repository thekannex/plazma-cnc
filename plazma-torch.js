// Plasma Kontrol — Torç bekçisi (ek özellik, sunucu tarafı)
// Karta gönderilen satırlardan torcun yanıyor olabileceğini izler ve beklenmedik durumda kapatır:
//  - Kart "error" verirse: işin kalanı atılır, "M3 S0" gönderilir.
//  - Duraklatınca: kart Hold bildirince 0x9E (spindle stop) BİR kez gönderilir. 0x9E aç/kapa çalışır, ikincisi torcu
//    geri yakar (FluidNC Protocol.cpp, SpindleStopOvr); bu yüzden Hold bitene kadar tekrarlanmaz. "~" ile torç yeniden yanar.
//  - Kart susarsa (SILENT_MS) ya da bağlantı koparsa: işin kalanı atılır, ağ bağlantısında ayrı bir bağlantı açılıp
//    "M3 S0" iletilmeye çalışılır, ekranda acil stop uyarısı çıkar.
// Kapatma komutu M3 S0'dır: bu makinede M5'in röleyi bıraktığı doğrulanmadı (devir/DURUM.md, 19 Aralık).
'use strict';
const net = require('net');

const OFF = 'M3 S0';
const MARK = 'M3 S0 (plazma-torc)'; // sentBuffer'da kendi kapatma satırımızı tanımak için
const SILENT_MS = 4000;
const RESCUE_MS = 30000;

// deps: { write(text), dropQueue(), sentBuffer, notify(level, text), now?, connect?, silentMs?, rescueMs?, retryMs? }
module.exports = function createTorchGuard(deps) {
  const now = deps.now || Date.now;
  const connect = deps.connect || ((port, ip) => net.connect(port, ip));
  const silentMs = deps.silentMs || SILENT_MS, rescueMs = deps.rescueMs || RESCUE_MS, retryMs = deps.retryMs || 1000;
  const buf = deps.sentBuffer;
  let sent, acked, on, lastRx, resetAt, silent, holdWanted, holdSent, rescue = null;
  let other = false, laser = false; // lazer / router işi: karışma (lazer modunda kart 0x9E'yi zaten kendi uygular)

  function clear() {
    sent = { dir: false, s: 0 }; acked = { dir: false, s: 0 };
    on = false; lastRx = now(); resetAt = 0; silent = false; holdWanted = false; holdSent = false;
  }
  clear();

  function apply(st, line) {
    const code = String(line).replace(/\(.*?\)/g, '').split(';')[0].toUpperCase();
    if (/^\s*\$/.test(code)) return;
    const s = /S\s*([-+]?[\d.]+)/.exec(code);
    if (s) st.s = parseFloat(s[1]) || 0;
    (code.match(/M\s*\d+/g) || []).forEach((m) => {
      const v = parseInt(m.replace(/\D/g, ''), 10);
      if (v === 3 || v === 4) st.dir = true;
      else if (v === 5 || v === 2 || v === 30) st.dir = false;
    });
  }
  const lit = (st) => st.dir && st.s > 0;
  const active = () => on && !other && !laser;

  // İşin kalanını at, kapatma satırını doğrudan yaz (kuyruktan geçmez)
  function shutOff() {
    if (buf.indexOf(MARK) >= 0) return;
    deps.dropQueue();
    buf.push(MARK);
    apply(sent, OFF);
    deps.write(OFF + '\n');
  }

  function startRescue(ip) {
    if (rescue || !ip) return;
    const r = rescue = { sock: null, timer: null, done: false, until: now() + rescueMs };
    const finish = (ok) => {
      if (r.done) return;
      r.done = true; clearTimeout(r.timer);
      if (r.sock) r.sock.destroy();
      if (rescue === r) rescue = null;
      if (ok) deps.notify('ok', 'Karta yeniden ulaşıldı ve torç kapatma komutu (M3 S0) kabul edildi. Torcun söndüğünü gözle kontrol edin.');
      else deps.notify('danger', 'Karta ulaşılamadı, torç kapatma komutu İLETİLEMEDİ. Torç yanıyorsa kablolu ACİL STOP\'a basın.');
    };
    r.cancel = () => { r.done = true; clearTimeout(r.timer); if (r.sock) r.sock.destroy(); if (rescue === r) rescue = null; };
    const attempt = () => {
      if (r.done) return;
      if (now() > r.until) return finish(false);
      let again = false, text = '';
      const retry = () => { if (again || r.done) return; again = true; clearTimeout(r.timer); sock.destroy(); r.timer = setTimeout(attempt, retryMs); };
      const sock = r.sock = connect(23, ip);
      r.timer = setTimeout(retry, Math.max(retryMs, 3000));
      sock.on('connect', () => sock.write(OFF + '\n'));
      sock.on('data', (d) => { text += d; if (/(^|\n)ok\r?\n/.test(text)) finish(true); });
      sock.on('error', retry);
      sock.on('close', retry);
    };
    attempt();
  }

  return {
    MARK,
    isOn: () => on,
    // yeni iş: lazer / router işlerine karışma
    job(data) {
      const t = String(data || '');
      other = /;\s*Operation \d+:\s*(Laser|CNC|Drill|Drag|Pen)/i.test(t) && !/;\s*Operation \d+:\s*Plasma/i.test(t);
    },
    opened() { clear(); laser = false; },
    sent(line) { apply(sent, line); if (lit(sent)) on = true; },
    // Ctrl-X: karttan cevap gelene kadar torç kapandı sayılmaz
    realtime(text) { if (text === '\x18') resetAt = now(); },
    line(data, ip) {
      lastRx = now(); silent = false;
      if (/^\$32=/.test(data)) laser = parseFloat(data.slice(4)) > 0;
      if (data[0] !== '<') return;
      if (resetAt && now() - resetAt > 300) { const l = laser, o = other; clear(); laser = l; other = o; }
      if (/^<Hold/i.test(data)) {
        if (holdWanted && !holdSent && active()) { holdSent = true; deps.write('\x9E'); }
        holdWanted = false;
      } else holdSent = false;
    },
    // true: bu "ok" işlendi, normal kuyruk akışı çalışmasın
    ok(command) {
      if (command !== undefined) apply(acked, command === MARK ? OFF : command);
      if (!lit(acked) && !lit(sent)) on = false;
      if (buf.indexOf(MARK) < 0) return false;
      buf.shift();
      return true;
    },
    // Kendi kapatma satırımız reddedildi (kart alarmda kilitli)
    ownError(command) {
      if (command !== MARK) return false;
      buf.shift();
      deps.notify('danger', 'Kart torç kapatma komutunu (M3 S0) kabul etmedi. Torç yanıyorsa kablolu ACİL STOP\'a basın.');
      return true;
    },
    afterError() {
      if (!active()) return;
      shutOff();
      deps.notify('warn', 'Kart hata verdi: iş durduruldu, torç kapatma komutu (M3 S0) gönderildi. Torcun söndüğünü kontrol edin.');
    },
    paused() { holdWanted = true; },
    resumed() { holdWanted = false; },
    // düzenli çağrılır
    tick(ip) {
      if (!active() || silent || now() - lastRx < silentMs) return;
      silent = true;
      shutOff();
      deps.notify('danger', 'Kart ' + Math.round(silentMs / 1000) + ' saniyedir cevap vermiyor ve torç yanıyor olabilir. Torç yanıyorsa kablolu ACİL STOP\'a basın. Program torcu kapatmayı deniyor.');
      startRescue(ip);
    },
    closed(ip) {
      if (active()) {
        deps.notify('danger', 'Bağlantı koptu ve torç yanıyor olabilir. Torç yanıyorsa kablolu ACİL STOP\'a basın.' + (ip ? ' Program torcu kapatmayı deniyor.' : ''));
        startRescue(ip);
      }
      clear();
    },
    // program kapanırken / bağlantı bilerek kesilirken
    leaving() { if (active()) deps.write(OFF + '\n'); },
    cancelRescue() { if (rescue) rescue.cancel(); }
  };
};
