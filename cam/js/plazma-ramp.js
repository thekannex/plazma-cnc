// Plasma Kontrol — Rampalı giriş (ek özellik)
// Delmede erimiş metal deliğin çevresine yığılır (cüruf tepesi). Torç delme noktasının tam üstünde kesim
// yüksekliğine inerse meme bu tepeye değer: çift ark, meme ucunda çapak, verev ya da delinmemiş kenar.
// Bu işleyici delme sonrası dik inişi ("Direct Plunge") kaldırır: lead-in hareketi delme yüksekliğinden
// başlar ve kesim yüksekliğine alçalarak yapılır (yay lead-in'de sarmal G2/G3). Torç tepeden uzaklaşırken iner.
// Sadece lead-in'i olan konturlarda (delme konturun dışında). Lead-in kapalıysa (konturda del) dik iniş kalır.
// Mikro bağlantı yeniden delmeleri konturun üstündedir; onlara dokunulmaz.
// Kaldırılan satır not olarak kalır: "Kaldığı yerden" kontur ortasından başlarken bu inişi kullanır.
// Ayar: Settings → Advanced → Plasma: Delme Sonrası İniş (plazmaRampLeadin). Kapalıyken çıktı birebir aynı.
// Script sırası cam/index.html'de leadio → material → joints → ramp olmalıdır (mikro bağlantı dik iniş satırını kullanır).
(function() {
  'use strict';
  var EPS = 0.01;
  var MARK = '; Plazma rampali giris, dik inis yerine: ';

  function strip(ln) { return ln.replace(/\s*;.*$/, ''); }
  function words(code) {
    var w = {};
    code.replace(/([XYZF])\s*(-?[\d.]+)/gi, function(m, l, v) { w[l.toUpperCase()] = parseFloat(v); });
    return w;
  }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  window.plazmaRampEnabled = function() {
    var v = (typeof $ === 'function' && $('#plazmaRampLeadin').val()) || localStorage.getItem('plazmaRampLeadin') || 'on';
    return String(v) !== 'off';
  };

  // Delme noktası (bloğun G0'ı) konturda tekrar geçilmiyorsa ve ilk hareket kontura ulaşan bir giriş ise lead-in vardır:
  // yay giriş ya da kontur kapanırken ilk noktaya dönülen düz giriş (CAM'in lead-in'i, küçük delik merkezden giriş).
  function hasLeadin(b) {
    var p = b.pts;
    if (p.length < 3) return false;
    if (p.some(function(q) { return dist(q, b.start) < EPS; })) return false; // konturda delme: kontur delme noktasında kapanır
    var c0 = p[0];
    if (dist(c0, b.start) < 0.5) return false; // çok kısa giriş: rampa anlamsız
    return c0.arc || p.slice(1).some(function(q) { return dist(q, c0) < EPS; });
  }

  window.plazmaRampLeadin = function(g) {
    var lines = g.split('\n'), edits = {}, rapid = null, cur = null, done = 0;
    function finish(b) {
      if (b.plunge < 0 || b.z === undefined || !hasLeadin(b)) return;
      var fi = b.pts[0].idx;
      // dik iniş ile giriş arasında başka hareket olmamalı
      for (var k = b.plunge + 1; k < fi; k++) { if (/^\s*G0*[0-3](?!\d)/i.test(strip(lines[k]))) return; }
      var first = lines[fi];
      if (!('Z' in words(strip(first)))) first = first.replace(/(Y\s*-?[\d.]+)/i, '$1 Z' + b.z.toFixed(4));
      edits[b.plunge] = MARK + strip(lines[b.plunge]).trim();
      edits[fi] = first;
      done++;
    }
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i], code = strip(ln);
      if (!cur) {
        if (/^\s*G0*0(?!\d)/i.test(code)) { var w0 = words(code); if ('X' in w0 && 'Y' in w0) rapid = { x: w0.X, y: w0.Y }; }
        if (/;\s*Tool On/i.test(ln) && rapid) cur = { start: rapid, plunge: -1, z: undefined, pts: [] };
        continue;
      }
      if (/;\s*Tool Off/i.test(ln)) { finish(cur); cur = null; rapid = null; continue; }
      if (cur.plunge < 0 && !cur.pts.length && /Direct Plunge/i.test(ln)) { cur.plunge = i; cur.z = words(code).Z; continue; }
      // G0 (mikro bağlantı geçişi) kontura sayılmaz
      if (/^\s*G0*[123](?!\d)/i.test(code)) {
        var w = words(code);
        if ('X' in w && 'Y' in w) cur.pts.push({ idx: i, x: w.X, y: w.Y, arc: !/^\s*G0*1(?!\d)/i.test(code) });
      }
    }
    if (!done) return g;
    var out = [];
    for (var m = 0; m < lines.length; m++) out.push(m in edits ? edits[m] : lines[m]);
    return out.join('\n');
  };

  // ---------- G-code üretimine bağlanma (lead-in, malzeme, mikro bağlantı işleyicilerinden sonra) ----------
  if (typeof window.generateGcode === 'function') {
    var origGen = window.generateGcode;
    window.generateGcode = function(index) {
      var g = origGen.apply(this, arguments);
      try {
        var ud = toolpathsInScene[index] && toolpathsInScene[index].userData;
        var op = ud && String(ud.camOperation || '');
        if (typeof g === 'string' && op.indexOf('Plasma') === 0 && plazmaRampEnabled()) g = plazmaRampLeadin(g);
      } catch (e) { console.error('Plazma rampalı giriş hatası, dik inişli G-code kullanılıyor:', e); }
      return g;
    };
  }
})();
