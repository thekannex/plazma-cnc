// Uçtan uca torç denemesi: çalışan Plasma Kontrol (http://127.0.0.1:3100) sahte karta bağlanır.
// Kullanım: node tests/torch-e2e.js <socket.io-client yolu>
'use strict';
const io = require(process.argv[2] || 'socket.io-client');
const card = require('./fake-fluidnc.js')();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms, what) { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return Date.now() - t; await wait(20); } throw new Error('zaman aşımı: ' + what); }
let fails = 0;
const check = (n, v, x) => { if (!v) fails++; console.log((v ? 'GECTI ' : 'KALDI ') + n + (x ? '  [' + x + ']' : '')); };
const head = '; Operation 0: Plasma: Vector\nG21\nG90\nM3 S1000\nG4 P0.1\n';
const cuts = (n, bad) => { let s = ''; for (let i = 0; i < n; i++) s += (i === bad ? 'G1 BAD\n' : 'G1 X' + i + ' Y0 F2500 S1000\n'); return s; };
const job = (n, bad) => head + cuts(n, bad) + 'M3 S0\nG0 Z10\n';
(async () => {
  await card.listen(23);
  const so = io('http://127.0.0.1:3100', { transports: ['websocket'] });
  let st = null, msgs = [];
  so.on('status', (s) => { st = s; }); so.on('plazmaTorch', (m) => { msgs.push(m.level); console.log('   uyari:', m.level, m.text); });
  await until(() => so.connected, 5000, 'soket');
  const conn = async () => { so.emit('connectTo', { type: 'telnet', ip: '127.0.0.1' }); await until(() => st && st.comms.connectionStatus === 2 && st.machine.firmware.type === 'grbl', 15000, 'kart baglantisi'); await wait(4500 ); };
  const fresh = () => { card.lines.length = card.rt.length = card.relayLog.length = 0; msgs = []; };
  const run = (g) => so.emit('runJob', { data: g, isJob: true });
  const idle = async () => { so.emit('stop', { stop: true, jog: false, abort: false }); await wait(900); };
  await conn();

  fresh(); run(job(20)); await until(() => card.relay, 3000, 'torc yandi'); await until(() => !card.relay && card.lines.includes('G0 Z10'), 8000, 'is bitti');
  check('normal iş: torç bir kez yanar, bir kez söner, uyarı yok', card.relayLog.length === 2 && !msgs.length, card.relayLog.join());
  await wait(800);

  fresh(); run(job(60, 20)); await until(() => card.relay, 3000, 'torc'); await until(() => !card.relay, 6000, 'hatada sonme');
  await wait(700); const n = card.lines.length;
  check('kart hatası: torç söner, işin kalanı gitmez', card.lines[n - 1] === 'M3 S0' && !card.lines.includes('G1 X21 Y0 F2500 S1000') && !card.relay && msgs[0] === 'warn', 'son satır ' + card.lines[n - 1]);
  await idle();

  fresh(); run(job(200)); await until(() => card.relay, 3000, 'torc'); await wait(400); so.emit('pause'); await until(() => !card.relay, 2000, 'duraklatma');
  await wait(2500);
  check('duraklat: torç söner, 0x9E tam bir kez', !card.relay && card.rt.filter((x) => x === '9E').length === 1, card.rt.join());
  so.emit('resume'); await until(() => card.relay, 2000, 'devam'); check('devam: torç yeniden yanar', card.relay);
  await wait(300); so.emit('pause'); await until(() => !card.relay, 2000, 'ikinci duraklatma'); await wait(600);
  check('ikinci duraklatma da söndürür', !card.relay && card.rt.filter((x) => x === '9E').length === 2, card.rt.join());
  so.emit('stop', { stop: true, jog: false, abort: false }); await until(() => card.rt.includes('^X'), 2000, 'dur'); check('DUR: reset gider, torç kapalı', !card.relay); await wait(900);

  fresh(); run(head.replace('Plasma: Vector', 'Laser: Vector') + cuts(100)); await until(() => card.relay, 3000, 'lazer'); await wait(300); so.emit('pause'); await wait(1000);
  check('lazer işinde duraklatmaya karışmaz', !card.rt.includes('9E')); await idle();

  fresh(); run(job(400)); await until(() => card.relay, 3000, 'torc'); await wait(300); card.mute = true;
  const t1 = await until(() => msgs.includes('danger'), 8000, 'susma uyarisi'); await until(() => !card.relay, 6000, 'susunca sonme');
  check('kart susarsa: uyarı ve torç kapatma', !card.relay, t1 + ' ms'); card.mute = false; await wait(4500);
  check('susma sonrası kapatma onaylandı', msgs.includes('ok')); await idle();

  fresh(); run(job(400)); await until(() => card.relay, 3000, 'torc'); await wait(300); card.refuse = true; card.dropAll();
  await until(() => msgs.includes('danger'), 3000, 'kopma uyarisi'); await wait(2500); check('koptu, kart kapalıyken torç hâlâ yanık (gerçekçi)', card.relay);
  card.refuse = false; const t2 = await until(() => !card.relay, 6000, 'kurtarma'); await wait(300);
  check('bağlantı gelince torç kendiliğinden söner', !card.relay && msgs.includes('ok'), t2 + ' ms');

  fresh(); st = null; await conn(); run(job(20)); await until(() => card.lines.includes('G0 Z10'), 8000, 'yeni is'); check('yeniden bağlanınca iş normal çalışır', !msgs.length);
  card.close(); so.close(); console.log(fails ? fails + ' KALDI' : 'HEPSI GECTI'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('HATA', e.message, card.rt.join(), card.lines.slice(-5)); process.exit(1); });
