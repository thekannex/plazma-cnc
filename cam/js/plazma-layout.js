// Plazma CONTROL — Yerleşim araçları (ek özellik, orijinal CAM kodunu değiştirmez)
//  - X / Y aynalama, 90° / açı ile döndürme
//  - 9 noktadan referans seçip "Sıfıra Taşı"
//  - "Torca Hizala": referans noktasını torcun şu anki iş koordinatına taşır (CONTROL'den okunur)
// Seçili çizgi varsa sadece onları içeren dokümanlar, yoksa tüm dokümanlar işlenir.
(function() {
  'use strict';

  var ANCHORS = [
    ['tl', 'Sol Üst'], ['tc', 'Üst Orta'], ['tr', 'Sağ Üst'],
    ['ml', 'Sol Orta'], ['mc', 'Merkez'], ['mr', 'Sağ Orta'],
    ['bl', 'Sol Alt'], ['bc', 'Alt Orta'], ['br', 'Sağ Alt']
  ];

  // İş sıfırı köşesi (Settings) → varsayılan referans noktası
  var CORNER_ANCHOR = { fl: 'bl', fr: 'br', bl: 'tl', br: 'tr' };
  function cornerAnchor() { return CORNER_ANCHOR[localStorage.getItem('plazmaZeroCorner')] || 'bl'; }
  function getAnchor() {
    var a = localStorage.getItem('plazmaAnchor');
    return ANCHORS.some(function(x) { return x[0] === a; }) ? a : cornerAnchor();
  }
  // Ayarlarda sıfır köşesi değişince Sıfır Noktası aracının referansı da o köşeye geçer
  $(function() {
    var last = localStorage.getItem('plazmaZeroCorner') || 'fl';
    $('#savesettings').on('click', function() {
      setTimeout(function() {
        var c = localStorage.getItem('plazmaZeroCorner') || 'fl';
        if (c !== last) { localStorage.setItem('plazmaAnchor', cornerAnchor()); last = c; if (typeof redrawGrid === 'function') redrawGrid(); }
      }, 0);
    });
  });

  // Çalışma alanı ızgarası iş sıfırı köşesine göre: X0 Y0 seçilen köşede, makine alanı o köşeden içeri doğru
  // (sağ ön: X ≤ 0, Y ≥ 0 ...). Izgara aynalanır; cetvel sayıları sıfırdan uzaklığı gösterir.
  function zeroCorner() { var c = localStorage.getItem('plazmaZeroCorner'); return CORNER_ANCHOR[c] ? c : 'fl'; }
  if (typeof window.redrawGrid === 'function') {
    var origRedrawGrid = window.redrawGrid;
    window.redrawGrid = function() {
      var r = origRedrawGrid.apply(this, arguments);
      try {
        var c = zeroCorner();
        var sx = c.charAt(1) === 'r' ? -1 : 1, sy = c.charAt(0) === 'b' ? -1 : 1;
        gridsystem.scale.set(sx, sy, 1);
        // Cetvel yazıları aynalanmasın: yazı sprite'larını ters yönde çevir
        gridsystem.traverse(function(o) {
          if (o.type === 'Sprite') o.scale.set(Math.abs(o.scale.x) * sx, Math.abs(o.scale.y) * sy, o.scale.z);
        });
        gridsystem.updateMatrixWorld(true);
      } catch (e) { console.error('Plazma ızgara köşesi:', e); }
      return r;
    };
    $(function() { try { redrawGrid(); } catch (e) {} });
  }

  // Açılan çizim tamamen sıfır köşesinin çeyreğinin dışındaysa (ör. sağ ön sıfırda X > 0 tarafında) kesilemez:
  // çizimin o köşesi X0 Y0'a taşınır. Sol ön köşede DXF/SVG zaten X ≥ 0, Y ≥ 0'dadır, dokunulmaz.
  function fitNewDocsToCorner() {
    var c = zeroCorner();
    if (c === 'fl' || (window.PlazmaNest && PlazmaNest.active)) return;
    var right = c.charAt(1) === 'r', back = c.charAt(0) === 'b', moved = [];
    objectsInScene.forEach(function(doc) {
      if (doc.userData.plazmaCornerChecked || doc.userData.plazmaSheet) return;
      doc.userData.plazmaCornerChecked = true;
      doc.updateMatrixWorld(true);
      var b = new THREE.Box3().setFromObject(doc);
      if (b.isEmpty()) return;
      var outX = right ? b.min.x > 1e-6 : b.max.x < -1e-6, outY = back ? b.min.y > 1e-6 : b.max.y < -1e-6;
      if (!outX && !outY) return;
      var dx = outX ? -(right ? b.max.x : b.min.x) : 0, dy = outY ? -(back ? b.max.y : b.min.y) : 0;
      doc.position.x += dx; doc.position.y += dy;
      moved.push(doc.name || 'çizim');
    });
    if (moved.length) {
      clearSceneFlag = true;
      toast(moved.join(', ') + ': iş sıfırı ' + { fr: 'sağ ön', bl: 'sol arka', br: 'sağ arka' }[c] + ' köşede olduğu için çizim o köşeye (X0 Y0) taşındı', 'bg-orange fg-white', 6000);
      setTimeout(function() { resetView(); }, 100);
    }
  }
  if (typeof window.fillTree === 'function') {
    var origFillTree = window.fillTree;
    window.fillTree = function() {
      try { fitNewDocsToCorner(); } catch (e) { console.error('Plazma köşe yerleşimi:', e); }
      return origFillTree.apply(this, arguments);
    };
  }
  if (typeof window.drawDXF === 'function') { // DXF açılışı fillTree'yi çağırmıyor
    var origDrawDXF = window.drawDXF;
    window.drawDXF = function() {
      var r = origDrawDXF.apply(this, arguments);
      try { fitNewDocsToCorner(); } catch (e) { console.error('Plazma köşe yerleşimi:', e); }
      return r;
    };
  }

  function toast(msg, cls, ms) {
    Metro.toast.create(msg, null, ms || 3000, cls || 'bg-green fg-white');
  }

  // İşlenecek dokümanlar: seçili çizgisi olanlar, hiç seçim yoksa hepsi
  function targetDocs() {
    var sel = objectsInScene.filter(function(doc) {
      return doc.children.some(function(c) { return c.userData.selected; });
    });
    return sel.length ? sel : objectsInScene.slice();
  }

  function bboxOf(docs) {
    var box = new THREE.Box3();
    docs.forEach(function(doc) {
      doc.updateMatrixWorld(true);
      box.expandByObject(doc);
    });
    return box;
  }

  function anchorPoint(box, a) {
    var x = a[1] === 'l' ? box.min.x : a[1] === 'r' ? box.max.x : (box.min.x + box.max.x) / 2;
    var y = a[0] === 'b' ? box.min.y : a[0] === 't' ? box.max.y : (box.min.y + box.max.y) / 2;
    return { x: x, y: y };
  }

  // Doküman çizgilerinin tüm noktalarına fn uygular. reverse: çizgi yönünü korumak için (aynalamada)
  function transformDocs(docs, fn, reverse) {
    docs.forEach(function(doc) {
      doc.children.forEach(function(line) {
        if (!line.geometry || !line.geometry.vertices) return;
        line.geometry.vertices.forEach(fn);
        if (reverse) line.geometry.vertices.reverse();
        line.geometry.verticesNeedUpdate = true;
        line.geometry.computeBoundingBox();
        line.geometry.computeBoundingSphere();
      });
    });
  }

  // Toolpath'ler dokümanların kopyasını tutar; geometri uuid'si ile yeniden bağla ve yeniden hesapla
  function refreshToolpaths() {
    var byUuid = {};
    objectsInScene.forEach(function(doc) {
      doc.children.forEach(function(line) {
        if (line.geometry) byUuid[line.geometry.uuid] = line.geometry;
      });
    });
    var hadGcode = false;
    toolpathsInScene.forEach(function(tp, i) {
      if (typeof tp.userData.gcode === 'string' && tp.userData.gcode.length) hadGcode = true;
      tp.children.slice().forEach(function(child) {
        if (child.geometry && byUuid[child.geometry.uuid]) {
          child.geometry = byUuid[child.geometry.uuid];
          child.position.set(0, 0, 0);
        } else if (child.geometry) {
          tp.remove(child); // çizimden silinmiş (ör. kırpılmış) çizgi kesilmesin
        }
      });
      if (tp.userData.camOperation) toolpathPreview(i);
    });
    if (hadGcode) {
      setTimeout(function() { makeGcode(); }, 600);
    }
  }

  window.plazmaRefreshToolpaths = refreshToolpaths; // çizim/düzenleme araçları da kullanır

  function finish(msg) {
    hoverShapesinScene.length = 0;
    refreshToolpaths();
    fillTree();
    resetView();
    clearSceneFlag = true;
    if (msg) toast(msg);
  }

  function prepare() {
    if (!objectsInScene.length) {
      toast('Önce bir çizim açın (DXF / SVG)', 'bg-red fg-white');
      return null;
    }
    if (window.plazmaFixDocs) plazmaFixDocs(); // DXF ortak nokta/açık daire düzeltmesi
    storeUndo(true);
    changePositionToGeoTranslate(); // konumları geometriye işler
    return targetDocs();
  }

  window.plazmaMirror = function(axis) {
    var docs = prepare();
    if (!docs) return;
    var box = bboxOf(docs);
    var cx = box.min.x + box.max.x, cy = box.min.y + box.max.y;
    transformDocs(docs, function(v) {
      if (axis === 'x') v.x = cx - v.x; else v.y = cy - v.y;
    }, true);
    finish(axis === 'x' ? 'Yatay aynalandı (sol ↔ sağ)' : 'Dikey aynalandı (üst ↔ alt)');
  };

  // Döndürülecek çizgiler: seçili çizgiler + seçili kapalı konturların içinde kalan çizgiler (parçanın
  // delikleri de onunla döner). Seçim yoksa tüm çizgiler.
  function inPoly(p, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var a = poly[i], b = poly[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }
  function rotateTargets() {
    var all = [];
    objectsInScene.forEach(function(doc) { doc.children.forEach(function(l) { if (l.geometry && l.geometry.vertices && l.geometry.vertices.length) all.push(l); }); });
    var sel = all.filter(function(l) { return l.userData.selected; });
    if (!sel.length) return { lines: all, part: false };
    var closed = sel.filter(function(l) { var v = l.geometry.vertices; return v.length > 3 && v[0].distanceTo(v[v.length - 1]) < 0.1; });
    var lines = sel.slice();
    all.forEach(function(l) {
      if (lines.indexOf(l) >= 0) return;
      var v = l.geometry.vertices;
      if (closed.some(function(c) { return inPoly(v[0], c.geometry.vertices) && inPoly(v[Math.floor(v.length / 2)], c.geometry.vertices); })) lines.push(l);
    });
    return { lines: lines, part: true };
  }
  function linesBox(lines) {
    var b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    lines.forEach(function(l) { l.geometry.vertices.forEach(function(v) {
      if (v.x < b.x0) b.x0 = v.x; if (v.x > b.x1) b.x1 = v.x; if (v.y < b.y0) b.y0 = v.y; if (v.y > b.y1) b.y1 = v.y;
    }); });
    return b;
  }
  function eachVertex(lines, fn) {
    lines.forEach(function(l) {
      l.geometry.vertices.forEach(fn);
      l.geometry.verticesNeedUpdate = true;
      l.geometry.computeBoundingBox();
      l.geometry.computeBoundingSphere();
    });
  }

  // Döndürme (derece, + = saat yönünün tersi). Seçili parça varsa sadece o (delikleriyle) kendi merkezi
  // etrafında döner; seçim yoksa tüm çizim döner ve sol alt köşesi yerinde kalır (iş sıfırdan kaymaz).
  window.plazmaRotate = function(deg) {
    deg = parseFloat(deg);
    if (!deg) return;
    if (window.PlazmaNest && PlazmaNest.active) {
      toast('Sac kesim modunda döndürülmez. "Çizimlere dön" deyip çizimi döndürün.', 'bg-orange fg-white', 5000);
      return;
    }
    if (!prepare()) return; // konumlar geometriye işlenir, geri alma kaydı
    var t = rotateTargets(), box = linesBox(t.lines);
    var cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
    var a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    if (Math.abs(c) < 1e-12) c = 0; if (Math.abs(s) < 1e-12) s = 0; // 90° adımlarda tam sayı kalsın
    eachVertex(t.lines, function(v) {
      var x = v.x - cx, y = v.y - cy;
      v.x = cx + x * c - y * s;
      v.y = cy + x * s + y * c;
    });
    if (!t.part) {
      var nb = linesBox(t.lines), dx = box.x0 - nb.x0, dy = box.y0 - nb.y0;
      eachVertex(t.lines, function(v) { v.x += dx; v.y += dy; });
    }
    finish((t.part ? 'Seçili parça' : 'Tüm çizim') + ' döndürüldü: ' + Math.abs(deg) + '° ' + (deg > 0 ? 'saat yönünün tersine' : 'saat yönünde'));
  };

  window.plazmaRotateDialog = function() {
    var last = localStorage.getItem('plazmaRotDeg') || '45';
    Metro.dialog.create({
      title: '<i class="fas fa-sync-alt"></i> Açı ile Döndür',
      width: 360,
      content: '<div class="text-small mb-2">Seçili parça (delikleriyle) kendi merkezi etrafında döner. Seçim yoksa tüm çizim döner, sol alt köşesi yerinde kalır.</div>' +
        '<div class="row"><div class="cell-6">Açı (°)</div><div class="cell-6"><input type="number" step="any" id="plazmaRotDeg" value="' + last + '"></div></div>',
      actions: [
        { caption: '↺ Saat yönü tersi', cls: 'js-dialog-close success', onclick: function() { go(1); } },
        { caption: '↻ Saat yönü', cls: 'js-dialog-close success', onclick: function() { go(-1); } },
        { caption: 'Vazgeç', cls: 'js-dialog-close' }
      ]
    });
    setTimeout(function() { $('#plazmaRotDeg').focus().select(); }, 200);
    function go(dir) {
      var v = parseFloat($('#plazmaRotDeg').val());
      if (!isFinite(v) || !v) return;
      localStorage.setItem('plazmaRotDeg', v);
      plazmaRotate(dir * v);
    }
  };

  // Şeritte "Plazma Yerleşim" grubuna döndürme düğmeleri (index.html değişmez)
  $(function() {
    var grp = $('button[onclick="plazmaMirror(\'x\');"]').closest('.ribbon-group');
    if (!grp.length || $('#plazmaRotGroup').length) return;
    function btn(fn, icon, cap, title) {
      return '<button class="ribbon-icon-button" onclick="' + fn + '" title="' + title + '"><span class="icon"><span class="fas ' + icon + '"></span></span><span class="caption">' + cap + '</span></button>';
    }
    grp.after('<div class="ribbon-group" id="plazmaRotGroup">' +
      btn('plazmaRotate(90);', 'fa-undo', 'Döndür 90° ↺', 'Seçili parçayı (yoksa tüm çizimi) 90° saat yönünün tersine döndür') + '<br>' +
      btn('plazmaRotate(-90);', 'fa-redo', 'Döndür 90° ↻', 'Seçili parçayı (yoksa tüm çizimi) 90° saat yönünde döndür') + '<br>' +
      btn('plazmaRotateDialog();', 'fa-sync-alt', 'Açı ile Döndür', 'İstediğiniz açıyla döndür') +
      '</div>');
  });

  // Seçilen referans noktasını (tx, ty) koordinatına taşır
  function moveAnchorTo(tx, ty, anchor) {
    var docs = prepare();
    if (!docs) return;
    var p = anchorPoint(bboxOf(docs), anchor || getAnchor());
    var dx = tx - p.x, dy = ty - p.y;
    transformDocs(docs, function(v) { v.x += dx; v.y += dy; }, false);
    finish('Taşındı: referans → X' + tx.toFixed(2) + ' Y' + ty.toFixed(2));
  }

  window.plazmaMoveToZero = function() {
    var ox = parseFloat(localStorage.getItem('plazmaZeroOffX')) || 0;
    var oy = parseFloat(localStorage.getItem('plazmaZeroOffY')) || 0;
    moveAnchorTo(ox, oy);
  };

  window.plazmaAlignToTorch = function() {
    var url = (typeof plazmaControlUrl === 'function' ? plazmaControlUrl() : 'http://localhost:3100') + '/api/plazma/status';
    fetch(url, { cache: 'no-store' })
      .then(function(r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function(st) {
        if (!st || st.connectionStatus < 2) throw new Error('CONTROL makineye bağlı değil');
        moveAnchorTo(parseFloat(st.work.x) || 0, parseFloat(st.work.y) || 0);
      })
      .catch(function(e) {
        toast('Torç konumu okunamadı: ' + e.message, 'bg-red fg-white', 5000);
      });
  };

  window.plazmaAnchorDialog = function() {
    var cur = getAnchor();
    var ox = localStorage.getItem('plazmaZeroOffX') || 0;
    var oy = localStorage.getItem('plazmaZeroOffY') || 0;
    var grid = '<div style="display:grid; grid-template-columns:repeat(3,44px); gap:6px; border:2px dashed #888; padding:8px; width:max-content; margin:0 auto 10px;">';
    ANCHORS.forEach(function(a) {
      grid += '<label title="' + a[1] + '" style="display:flex; align-items:center; justify-content:center; height:36px; cursor:pointer; border-radius:4px;" class="plazma-anchor-cell">' +
        '<input type="radio" name="plazmaAnchor" value="' + a[0] + '"' + (a[0] === cur ? ' checked' : '') + ' style="width:18px; height:18px; cursor:pointer;"></label>';
    });
    grid += '</div>';
    Metro.dialog.create({
      title: '<i class="fas fa-crosshairs"></i> Sıfır Noktası / Hizalama',
      width: 420,
      content:
        '<div class="text-small mb-2">İşin hangi noktası referans alınsın? (Seçili parça varsa sadece o, yoksa tüm iş)</div>' +
        grid +
        '<div id="plazmaAnchorName" class="text-center text-bold mb-2"></div>' +
        '<div class="row mb-1"><div class="cell-6">Hedef X (mm)</div><div class="cell-6"><input type="number" step="0.1" id="plazmaZeroOffX" value="' + ox + '"></div></div>' +
        '<div class="row mb-2"><div class="cell-6">Hedef Y (mm)</div><div class="cell-6"><input type="number" step="0.1" id="plazmaZeroOffY" value="' + oy + '"></div></div>' +
        '<div class="text-small fg-gray">"Sıfıra Taşı": referans noktası hedef X/Y\'ye gider (genelde 0,0).<br>"Torca Hizala": referans noktası torcun şu anki konumuna gider (CONTROL bağlı olmalı).</div>',
      actions: [
        { caption: '<i class="fas fa-bullseye"></i> Sıfıra Taşı', cls: 'js-dialog-close success', onclick: function() { save(); plazmaMoveToZero(); } },
        { caption: '<i class="fas fa-fire"></i> Torca Hizala', cls: 'js-dialog-close warning', onclick: function() { save(); plazmaAlignToTorch(); } },
        { caption: 'Kapat', cls: 'js-dialog-close', onclick: function() { save(); } }
      ],
      onShow: function() { showName(); }
    });
    function showName() {
      var v = $('input[name=plazmaAnchor]:checked').val();
      var n = ANCHORS.filter(function(a) { return a[0] === v; })[0];
      $('#plazmaAnchorName').text(n ? 'Referans: ' + n[1] : '');
    }
    $(document).off('change.plazmaAnchor').on('change.plazmaAnchor', 'input[name=plazmaAnchor]', showName);
    setTimeout(showName, 50);
    function save() {
      var v = $('input[name=plazmaAnchor]:checked').val();
      if (v) localStorage.setItem('plazmaAnchor', v);
      localStorage.setItem('plazmaZeroOffX', parseFloat($('#plazmaZeroOffX').val()) || 0);
      localStorage.setItem('plazmaZeroOffY', parseFloat($('#plazmaZeroOffY').val()) || 0);
    }
  };
})();
