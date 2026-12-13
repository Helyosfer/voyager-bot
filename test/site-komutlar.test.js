// Tanıtım sayfasında anılan komutların botun gerçek komutlarıyla uyumu. Çalıştırmak için: npm test
//
// Sayfa komutları kart etiketlerinde ve satır içinde (<code>) anar; geri kalanları için /yardim'a yönlendirir.
// Bir komut ya da alt komut kaldırılır veya adı değişirse bu test sayfanın unutulmasını yakalar.
// Bot başlatılmaz, hiçbir şey ağa çıkmaz.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Yapay zekâ komutları (/sor, /ozetle) anahtar yoksa yüklenmez; liste onlarla birlikte denensin
process.env.GEMINI_API_KEY = 'test-anahtari';
process.env.GEMINI_MODEL = 'test-modeli';

const KOMUT_KLASORU = path.join(__dirname, '..', 'src', 'commands');
const komutlar = new Map(
  fs
    .readdirSync(KOMUT_KLASORU)
    .filter((d) => d.endsWith('.js'))
    .map((d) => require(path.join(KOMUT_KLASORU, d)))
    // Sahibe özel komutlar (/sunucular) sayfada tanıtılmaz; /yardim da göstermez
    .filter((k) => !k.sahipKomutu)
    .map((k) => [k.data.name, k.data.toJSON()]),
);
const altKomutlar = (ad) => (komutlar.get(ad).options ?? []).filter((o) => o.type === 1 || o.type === 2).map((o) => o.name);

const SAYFA = fs.readFileSync(path.join(__dirname, '..', 'src', 'site', 'index.html'), 'utf8');
// Kart etiketleri: "/kilit baslat · bitir", "/ban · /kick · /sustur" gibi
const ETIKETLER = [...SAYFA.matchAll(/<p class="tag">([^<]*)<\/p>/g)].map((m) => m[1]);
// Satır içi anılanlar: <code>/sor</code>, adımlardaki <span>/ayarla</span>
const SATIR_ICI = [...SAYFA.matchAll(/<(?:code|span)[^>]*>\/([a-z]+)<\/(?:code|span)>/g)].map((m) => m[1]);

test('sayfada anılan her komut botta var', () => {
  const anilanlar = new Set(SATIR_ICI);
  for (const etiket of ETIKETLER) for (const m of etiket.matchAll(/\/([a-z]+)/g)) anilanlar.add(m[1]);
  assert.ok(anilanlar.size >= 10, 'sayfa komutları anmalı');
  for (const ad of anilanlar) assert.ok(komutlar.has(ad), `/${ad} botta yok`);
});

test('etiketteki alt komutlar botta var', () => {
  for (const etiket of ETIKETLER) {
    // "/komut alt1 · alt2" biçimi: komuttan sonraki sözcükler alt komut olmalı (alt komutu olan komutlarda)
    const m = etiket.match(/^\/([a-z]+) ([a-z]+(?: · [a-z]+)*)$/);
    if (!m || !komutlar.has(m[1])) continue;
    const gercek = altKomutlar(m[1]);
    if (!gercek.length) continue;
    for (const alt of m[2].split(' · ')) assert.ok(gercek.includes(alt), `/${m[1]} ${alt} botta yok`);
  }
});

test("sayfa geri kalan komutlar için /yardim'a yönlendirir", () => {
  assert.ok(SAYFA.includes('<code class="buyuk">/yardim</code>'));
  assert.ok(SAYFA.includes('<span>/yardim</span>'));
});
