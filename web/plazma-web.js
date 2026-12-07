// Plasma Kontrol — tarayıcı sürümü uyarlaması (yalnızca web derlemesine eklenir, masaüstü programda yok)
// Web'de makineye bağlanan CONTROL yoktur:
//  - CONTROL'e giden istekler (artık saclar, G-code gönderme) hiç yapılmaz; ziyaretçinin tarayıcısı yerel ağa
//    (localhost:3100) bağlanmaya çalışmaz, izin sormaz.
//  - "CONTROL'e Gönder" gizlenir; G-code "Save G-Code" ile indirilip masaüstü programda açılır.
// jQuery'den hemen sonra yüklenir.
(function() {
  'use strict';
  window.PLAZMA_WEB = true;
  // CONTROL'e ve OpenBuilds sunucularına (çatal listesi, mymachine) giden istekler
  function toControl(url) { return /:3100(\/|$)|\/api\/plazma\/|\/upload(\?|$)|openbuilds\.com|api\.github\.com\/repos\/OpenBuilds/i.test(String(url || '')); }

  var origFetch = window.fetch;
  if (origFetch) window.fetch = function(input) {
    var url = typeof input === 'string' ? input : input && input.url;
    if (toControl(url)) return Promise.reject(new Error('Tarayıcı sürümünde CONTROL yok'));
    return origFetch.apply(this, arguments);
  };
  $.ajaxPrefilter(function(opts, orig, xhr) { if (toControl(opts.url)) xhr.abort(); });

  $(function() {
    $('#plazmaSendBtn').hide();
    setTimeout(function() {
      if (window.Metro) Metro.toast.create('Tarayıcı sürümü: çizim, nesting ve G-code. Makineye göndermek için G-code\'u <b>Save G-Code</b> ile indirip Plasma Kontrol masaüstü programında açın.', null, 9000, 'bg-orange fg-white');
    }, 2500);
  });
})();
