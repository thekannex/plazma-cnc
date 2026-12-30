// Plasma Kontrol — Torç uyarısı (ek özellik): sunucudaki torç bekçisinin (plazma-torch.js) mesajlarını gösterir.
(function() {
  'use strict';
  var COLORS = { danger: '#c62828', warn: '#ef6c00', ok: '#2e7d32' };
  function show(d) {
    var el = document.getElementById('plazmaTorchWarn');
    if (!el) {
      el = document.createElement('div');
      el.id = 'plazmaTorchWarn';
      el.style.cssText = 'position:fixed;left:50%;top:60px;transform:translateX(-50%);z-index:9999;width:640px;max-width:92vw;color:#fff;border-radius:6px;box-shadow:0 6px 30px rgba(0,0,0,.5);padding:14px 16px;font-size:17px;font-weight:700;line-height:1.35;display:flex;gap:12px;align-items:center';
      el.innerHTML = '<span style="flex:1"></span><button style="border:0;border-radius:4px;padding:8px 14px;font-weight:700;cursor:pointer;color:#222;background:#fff">Tamam</button>';
      el.lastChild.onclick = function() { el.remove(); };
      document.body.appendChild(el);
    }
    el.style.background = COLORS[d.level] || COLORS.warn;
    el.firstChild.textContent = d.text;
  }
  var t = setInterval(function() {
    if (typeof socket === 'undefined' || !socket || !socket.on) return;
    clearInterval(t);
    socket.on('plazmaTorch', show);
  }, 300);
})();
