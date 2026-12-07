// Plasma Kontrol — Tarayıcı sürümü (yalnızca Çizim / CAM) derleme betiği
// Son commit'teki cam/ klasörünü dist-web/ içine çıkarır (commit edilmemiş değişiklikler girmez),
// OpenBuilds analitik etiketlerini kaldırır ve web uyarlamasını (js/plazma-web.js) ekler.
// Kullanım (proje kökünde): node web/build-web.js
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist-web');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
// göreli yol: Git Bash'in tar'ı "D:" önekini uzak sunucu sanıyor
execSync('git archive --format=tar -o dist-web.tar HEAD:cam', { cwd: root });
execSync('tar -xf ../dist-web.tar', { cwd: out });
fs.rmSync(path.join(root, 'dist-web.tar'), { force: true });

const idx = path.join(out, 'index.html');
let html = fs.readFileSync(idx, 'utf8');
// OpenBuilds'in Google Analytics etiketleri (bizim sitemizden onlara veri gitmesin)
html = html.replace(/\s*<script async src="https:\/\/www\.googletagmanager\.com[^]*?<\/script>\s*<script>[^]*?gtag\('config'[^]*?<\/script>/g, '');
if (/googletagmanager/.test(html)) throw new Error('Analitik etiketi kaldırılamadı');
// jQuery'den hemen sonra: CONTROL isteklerini diğer betikler başlamadan engeller
const jq = '<script type="text/javascript" src="lib/jquery/jquery.min.js"></script>';
if (html.indexOf(jq) < 0) throw new Error('jQuery etiketi bulunamadı');
html = html.replace(jq, jq + '\n\t<script type="text/javascript" src="js/plazma-web.js"></script>');
fs.writeFileSync(idx, html);
fs.copyFileSync(path.join(__dirname, 'plazma-web.js'), path.join(out, 'js', 'plazma-web.js'));

let n = 0;
(function count(d) { fs.readdirSync(d, { withFileTypes: true }).forEach(e => e.isDirectory() ? count(path.join(d, e.name)) : n++); })(out);
console.log('dist-web hazır: ' + n + ' dosya (' + execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim() + ')');
