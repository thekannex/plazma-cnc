// Plasma Kontrol — Ağdaki FluidNC makinelerini otomatik bulma (arayüz; tarama plazma-netscan.js / Node tarafında)
//  - Program açılınca ve makine bağlantısı kopunca ağ kendiliğinden taranır (bağlıyken taranmaz).
//  - "Ağı Tara" düğmesi (eski "Scan Network": IP aralığı sorup telnet portunu tarıyordu) tek tıkla tarar.
//  - Bulunan makineler adı ve sürümüyle bağlantı listesinde "Network Ports" altında görünür; son bağlanılan
//    makine (yoksa ilk bulunan) seçili gelir, Connect'e basmak yeterli.
(function() {
  'use strict';
  var scanning = false, found = [], hooked = false, lastConn = null;

  function toast(m, c, ms) { Metro.toast.create(m, null, ms || 4000, c || 'bg-green fg-white'); }
  function connected() { return typeof laststatus !== 'undefined' && laststatus && laststatus.comms && laststatus.comms.connectionStatus > 0; }
  function label(d) { return (d.hostname || 'FluidNC') + ' (' + d.ip + ')'; }

  function setButton() {
    $('#scanBtn').html(scanning ? '<i class="fas fa-spinner fa-spin"></i> Taranıyor… ' + (found.length ? found.length + ' bulundu' : '') : '<i class="fas fa-network-wired"></i> Ağı Tara')
      .prop('disabled', scanning).attr('title', 'Ağdaki FluidNC makinelerini bul');
  }

  // Liste (populatePortsMenu) durum güncellemesiyle yenilenir; makine listeye düşünce seç
  function selectWhenListed(ip, tries) {
    var sel = $('#portUSB').data('select');
    if (sel && $('#portUSB option[value="' + ip + '"]').length) { sel.val(ip); return; }
    if ((tries || 0) < 20) setTimeout(function() { selectWhenListed(ip, (tries || 0) + 1); }, 300);
  }

  window.plazmaScanNetwork = function(quiet) {
    if (scanning || typeof socket === 'undefined' || !socket.connected) return;
    scanning = true; found = []; setButton();
    socket.emit('plazmaScanFluidNC');
    window.plazmaScanNetwork.quiet = !!quiet;
  };
  window.scanNetwork = function() { plazmaScanNetwork(false); }; // OpenBuilds "Scan Network" düğmesi

  function hook() {
    if (hooked || typeof socket === 'undefined') return;
    hooked = true;
    socket.on('plazmaScan', function(m) {
      if (m.state === 'start') { scanning = true; found = []; setButton(); }
      else if (m.state === 'found') { found.push(m.dev); setButton(); }
      else if (m.state === 'done' || m.state === 'error') {
        scanning = false; setButton();
        var quiet = window.plazmaScanNetwork.quiet;
        if (m.state === 'error') { toast('Ağ taraması yapılamadı: ' + m.message, 'bg-red fg-white'); return; }
        found = m.found || [];
        if (typeof printLog === 'function') printLog('[ağ] ' + (m.prefixes || []).map(function(p) { return p + '.x'; }).join(', ') + ' tarandı: ' + (found.length ? found.map(label).join(', ') : 'FluidNC bulunamadı'));
        if (!found.length) {
          if (!quiet) toast('Ağda FluidNC makine bulunamadı. Makine açık ve bilgisayarla aynı ağda mı?', 'bg-orange fg-white', 6000);
          return;
        }
        if (!connected()) {
          var last = localStorage.getItem('lastip');
          var pick = found.filter(function(d) { return d.ip === last; })[0] || found[0];
          selectWhenListed(pick.ip);
          toast(found.length === 1 ? 'Makine bulundu: <b>' + label(pick) + '</b>. Bağlanmak için Connect\'e basın.'
            : found.length + ' makine bulundu: ' + found.map(label).join(', ') + '. Listeden seçip Connect\'e basın.', 'bg-green fg-white', 6000);
        } else if (!quiet) {
          toast(found.length + ' makine bulundu: ' + found.map(label).join(', '));
        }
      }
    });
    socket.on('connect', function() { setTimeout(autoScan, 1500); });
    if (socket.connected) setTimeout(autoScan, 1500);
  }

  // Bağlı değilken açılışta ve bağlantı kopunca otomatik (sessiz) tarama
  function autoScan() { if (!connected()) plazmaScanNetwork(true); }
  setInterval(function() {
    hook();
    if (typeof laststatus === 'undefined' || !laststatus || !laststatus.comms) return;
    var c = connected();
    if (lastConn === true && !c) setTimeout(autoScan, 2000);
    lastConn = c;
  }, 1000);

  $(function() { setButton(); });
})();
