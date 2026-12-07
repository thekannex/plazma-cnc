// Plasma Kontrol — Yay çevirici (ek özellik)
// CAM daire ve yayları çok sayıda kısa G1 çizgisine böler (ör. 7 mm delik = 128 satır × 0,15 mm). FluidNC'ye
// ağ üzerinden saniyede yüzlerce satır yetişmez: makine küçük deliklerde tıkır tıkır, durup kalkarak gider,
// torç yanmaya devam ettiği için delik genişler ve cüruf artar. Bu işleyici bir daire üzerindeki ardışık
// kısa çizgileri tek bir G2/G3 yay komutuna çevirir (en fazla 180°). FluidNC yayı kendi içinde akıcı yürütür.
// Sadece torç açıkken ve aynı F / Z / S değerli, notsuz G1 satırları birleştirilir. Düz çizgiler, lead-in yayı,
// bindirme ve mikro bağlantı notlu satırlar olduğu gibi kalır. Uç noktalar değişmez; noktalar yaya en fazla TOL mm uzak.
// Ayar: Settings → Advanced → Plasma: Yay Komutları (plazmaArcFit). Kapalıyken çıktı birebir aynı.
// Script sırası cam/index.html'de leadio → material → joints → ramp → arcs olmalıdır (öncekiler düz çizgi bekler).
(function() {
  'use strict';
  var TOL = 0.02;          // noktanın yaydan en fazla sapması (mm)
  var SAG = 0.05;          // çizgi ortasının yaydan en fazla sapması (kiriş sehimi): gerçek çokgenler yaya dönmez
  var MIN_PTS = 4;         // en az 3 çizgi (4 nokta) yaya çevrilir
  var MAX_STEP = Math.PI / 6; // tek çizginin merkezden gördüğü açı en fazla 30°
  var MAX_SWEEP = Math.PI; // bir yay en fazla 180°
  var MIN_R = 0.5, MAX_R = 2000;

  function f4(v) { return v.toFixed(4); }
  // Sadece "G1 X.. Y.. [Z..] [F..] [S..]" biçimindeki notsuz satırlar
  function parseG1(ln) {
    if (ln.indexOf(';') >= 0 || ln.indexOf('(') >= 0) return null;
    var code = ln.trim();
    if (!/^G0*1(?![\d.])/i.test(code)) return null;
    var rest = code.replace(/^G0*1/i, ''), w = {}, ok = true;
    rest.replace(/([A-Z])\s*(-?[\d.]+)|(\S)/gi, function(m, l, v, bad) {
      if (bad) { ok = false; return m; }
      l = l.toUpperCase();
      if ('XYZFS'.indexOf(l) < 0 || l in w) ok = false;
      w[l] = l === 'X' || l === 'Y' ? parseFloat(v) : v;
      return m;
    });
    if (!ok || !('X' in w) || !('Y' in w)) return null;
    w.key = (w.Z || '') + '|' + (w.F || '') + '|' + (w.S || '');
    return w;
  }

  // Üç noktadan geçen çember
  function circle(a, b, c) {
    var d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    if (Math.abs(d) < 1e-9) return null;
    var a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
    var x = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
    var y = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
    return { x: x, y: y, r: Math.hypot(a.x - x, a.y - y) };
  }

  // pts[0..n-1] tek yay olabilir mi? Olursa { c, sweep } döner
  function fit(pts) {
    var n = pts.length;
    if (n < MIN_PTS) return null;
    var c = circle(pts[0], pts[n >> 1], pts[n - 1]);
    if (!c || c.r < MIN_R || c.r > MAX_R) return null;
    var sweep = 0, sign = 0, prev = Math.atan2(pts[0].y - c.y, pts[0].x - c.x);
    for (var i = 0; i < n; i++) {
      if (Math.abs(Math.hypot(pts[i].x - c.x, pts[i].y - c.y) - c.r) > TOL) return null;
      if (!i) continue;
      var a = Math.atan2(pts[i].y - c.y, pts[i].x - c.x), d = a - prev;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      if (Math.abs(d) < 1e-6 || Math.abs(d) > MAX_STEP) return null;
      var s = d > 0 ? 1 : -1;
      if (sign && s !== sign) return null; // yön değişiyor: yay değil
      sign = s; sweep += d; prev = a;
      // çizginin ortası da yaya yakın olmalı (kirişin sehimi)
      var m = { x: (pts[i].x + pts[i - 1].x) / 2, y: (pts[i].y + pts[i - 1].y) / 2 };
      if (Math.abs(Math.hypot(m.x - c.x, m.y - c.y) - c.r) > SAG) return null;
    }
    if (Math.abs(sweep) > MAX_SWEEP + 1e-9) return null;
    return { c: c, sweep: sweep };
  }

  window.plazmaArcFitEnabled = function() {
    var v = (typeof $ === 'function' && $('#plazmaArcFit').val()) || localStorage.getItem('plazmaArcFit') || 'on';
    return String(v) !== 'off';
  };

  window.plazmaArcFit = function(g) {
    var lines = g.split('\n'), out = [], on = false, last = null, changed = false;
    var i = 0;
    while (i < lines.length) {
      var ln = lines[i];
      if (/;\s*Tool On/i.test(ln)) on = true;
      else if (/;\s*Tool Off/i.test(ln)) on = false;
      var w = on ? parseG1(ln) : null;
      if (!w || !last) {
        out.push(ln);
        // bir sonraki satır için başlangıç noktası (her X/Y'li hareket)
        var mx = /X\s*(-?[\d.]+)/i.exec(ln.replace(/[;(].*$/, '')), my = /Y\s*(-?[\d.]+)/i.exec(ln.replace(/[;(].*$/, ''));
        if (/^\s*G0*[0-3](?![\d.])/i.test(ln) && mx && my) last = { x: parseFloat(mx[1]), y: parseFloat(my[1]) };
        i++;
        continue;
      }
      // aynı F/Z/S ile devam eden G1 satırlarını topla
      var run = [{ x: last.x, y: last.y }], ws = [], j = i;
      while (j < lines.length) {
        var wj = parseG1(lines[j]);
        if (!wj || wj.key !== w.key) break;
        run.push({ x: wj.X, y: wj.Y }); ws.push(wj); j++;
      }
      // açgözlü: her noktadan sığabilen en uzun yayı al
      var k = 0;
      while (k < ws.length) {
        var best = null, bestEnd = -1;
        for (var e = k + MIN_PTS - 1; e <= ws.length; e++) {
          var f = fit(run.slice(k, e + 1));
          if (f) { best = f; bestEnd = e; } else break; // en kısa hali bile yay değilse ya da yay bittiyse dur
        }
        if (best) {
          var s = run[k], en = run[bestEnd], wk = ws[bestEnd - 1];
          out.push((best.sweep < 0 ? 'G2' : 'G3') + (wk.F ? ' F' + wk.F : '') + ' X' + f4(en.x) + ' Y' + f4(en.y) +
            ' I' + f4(best.c.x - s.x) + ' J' + f4(best.c.y - s.y) + (wk.Z ? ' Z' + wk.Z : '') + (wk.S ? ' S' + wk.S : ''));
          k = bestEnd;
          changed = true;
        } else {
          out.push(lines[i + k]);
          k++;
        }
      }
      last = run[run.length - 1];
      i = j;
    }
    return changed ? out.join('\n') : g;
  };

  // ---------- G-code üretimine bağlanma (rampalı giriş dahil diğer işleyicilerden sonra) ----------
  if (typeof window.generateGcode === 'function') {
    var origGen = window.generateGcode;
    window.generateGcode = function(index) {
      var g = origGen.apply(this, arguments);
      try {
        var ud = toolpathsInScene[index] && toolpathsInScene[index].userData;
        var op = ud && String(ud.camOperation || '');
        if (typeof g === 'string' && op.indexOf('Plasma') === 0 && plazmaArcFitEnabled()) g = plazmaArcFit(g);
      } catch (e) { console.error('Plazma yay çevirici hatası, çizgili G-code kullanılıyor:', e); }
      return g;
    };
  }
})();
