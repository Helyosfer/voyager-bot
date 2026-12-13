// Aralık 2026 denetiminin tanıtım sayfası düzeltmeleri (KD-05, KD-22 … KD-25, KD-42, KD-43, VGR-78).
// Bot başlatılmaz, hiçbir şey ağa çıkmaz.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const site = require('../src/site');
const yapayzeka = require('../src/yapayzeka');

const DEGISKENLER = ['CLIENT_ID', 'MESAJ_ICERIGI', 'YAYIN_ADRESI'];
// Sayfayı verilen ayarlarla üretir; ortamı ve yapayzeka.hazir'ı eski haline döndürür
function sayfa({ yz = false, icerik = false, kimlik, adres, uret = site.sayfaUret } = {}) {
  const eski = Object.fromEntries(DEGISKENLER.map((ad) => [ad, process.env[ad]]));
  const eskiHazir = yapayzeka.hazir;
  const ayarla = (ad, deger) => (deger === undefined ? delete process.env[ad] : (process.env[ad] = deger));
  ayarla('CLIENT_ID', kimlik);
  ayarla('MESAJ_ICERIGI', icerik ? '1' : undefined);
  ayarla('YAYIN_ADRESI', adres);
  yapayzeka.hazir = () => yz;
  try {
    return uret();
  } finally {
    yapayzeka.hazir = eskiHazir;
    for (const ad of DEGISKENLER) ayarla(ad, eski[ad]);
  }
}
// Sayfanın kendi iddiaları: stil ve komut listesi dışı. Listedeki açıklamalar botun Discord'da gösterdiği
// açıklamalardır; komut yüklüyse ayardan bağımsız aynen yazılır.
const iddialar = (s) => s.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<ul class="komut-listesi">[\s\S]*?<\/ul>/, '');
const DURUMLAR = [
  { yz: true, icerik: true },
  { yz: true, icerik: false },
  { yz: false, icerik: true },
  { yz: false, icerik: false },
];

function istek(yol, method = 'GET') {
  const yanit = {
    writeHead(durum, basliklar) {
      Object.assign(this, { durum, basliklar });
      return this;
    },
    end(govde) {
      this.govde = govde;
    },
  };
  site.sun({ method }, yanit, yol);
  return yanit;
}

test('her durumda: yer tutucu ve koşul işareti kalmaz, bölüm numaraları sıralıdır', () => {
  for (const durum of DURUMLAR) {
    for (const uret of [site.sayfaUret, site.gizlilikUret]) {
      const s = sayfa({ ...durum, uret });
      assert.equal(s.match(/\{\{[A-Z_]+\}\}/g), null);
      assert.equal(s.match(/<!--\/?(yz|icerik|gorsel|instagram)(-yok)?-->/g), null);
      assert.equal(s.match(/<title>/g).length, 1);
      assert.equal(s.match(/<meta name="description"/g).length, 1);
    }
    const numaralar = [...sayfa(durum).matchAll(/<span class="num">(\d+)<\/span>/g)].map((m) => Number(m[1]));
    assert.deepEqual(numaralar, numaralar.map((_, i) => i + 1));
    assert.equal(numaralar.length, durum.yz ? 6 : 5);
  }
});

test('KD-05: sayfa içi her bağlantının hedefi var; bölümler sabit üst çubuğun altında kalmaz', () => {
  for (const durum of DURUMLAR) {
    const s = sayfa(durum);
    const hedefler = [...s.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    assert.ok(hedefler.length >= 3);
    for (const hedef of hedefler) assert.ok(s.includes(`id="${hedef}"`), `#${hedef} sayfada yok (${JSON.stringify(durum)})`);
  }
  const s = sayfa();
  assert.match(s, /scroll-margin-top: 64px/);
  const gizlilik = sayfa({ uret: site.gizlilikUret });
  for (const m of s.matchAll(/href="\/gizlilik#([^"]+)"/g)) assert.ok(gizlilik.includes(`id="${m[1]}"`));
  // Bağlantıyla gelinen sahneyi açılmış haliyle gösteren kod yerinde
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'src', 'site', 'sahne.js'), 'utf8'), /hashchange/);
});

test('KD-23: soluk başlık rengi okunur; yüksek karşıtlık kuralı var', () => {
  const s = sayfa();
  const renk = s.match(/h2 \.dim \{ color: #([0-9a-f]{6}); \}/)[1];
  const kanal = (i) => {
    const c = parseInt(renk.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const parlaklik = 0.2126 * kanal(0) + 0.7152 * kanal(2) + 0.0722 * kanal(4);
  assert.ok((parlaklik + 0.05) / 0.05 >= 4.5, 'siyah üstünde en az 4,5:1');
  assert.match(s, /@media \(forced-colors: active\) \{[^}]*h1, \.logo, \.sayilar b, \.son h2 \{[^}]*color: CanvasText/);
});

test('KD-22: durdurma düğmesi var; film küçük ekranda indirilmez; satır içi betik yok', () => {
  const s = sayfa({ yz: true, icerik: true });
  assert.match(s, /<button class="film-dugme" id="film-dugme" type="button" aria-pressed="false" hidden>Animasyonu durdur<\/button>/);
  assert.equal(s.match(/<script(?![^>]*\ssrc=)[^>]*>/g), null, 'satır içi betik CSP ile çalışmaz');
  assert.equal(s.match(/\son[a-z]+\s*=\s*["']/g), null, 'satır içi olay işleyici CSP ile çalışmaz');
  const film = fs.readFileSync(path.join(__dirname, '..', 'src', 'site', 'film.js'), 'utf8');
  assert.match(film, /\(max-width: 760px\)/);
  assert.match(film, /Animasyonu oynat/);
});

test('KD-24: yapay zekâ kurulu değilse sayfa onu anlatmaz', () => {
  const s = sayfa({ yz: false, icerik: true });
  assert.ok(!/yapay zek|Gemini|\/sor|\/ozetle|id="yz"/i.test(iddialar(s)));
  assert.ok(!/<code>\/(sor|ozetle)<\/code>/.test(s), 'yüklenmeyen komut listede de olmaz');
  assert.ok(s.includes('href="#kur">Özellikler'));
  const gizlilik = sayfa({ yz: false, icerik: true, uret: site.gizlilikUret });
  assert.ok(!/Gemini|\/sor|\/ozetle/.test(gizlilik));

  const acik = sayfa({ yz: true, icerik: true });
  assert.ok(acik.includes('id="yz"') && acik.includes('href="#yz">Özellikler'));
  assert.ok(acik.includes('/koruma filtre · görsel'));
  assert.ok(sayfa({ yz: true, icerik: true, uret: site.gizlilikUret }).includes("Google'a ne gider"));
});

test('KD-24: mesaj içeriği kapalıysa ona bağlı iddialar çıkar', () => {
  const kapali = sayfa({ yz: true, icerik: false });
  assert.ok(!/küfür|sahte bağlantı|görsel|\/ozetle/i.test(iddialar(kapali)));
  assert.ok(kapali.includes('<p class="tag">/koruma filtre</p>'));
  assert.ok(kapali.includes('<p class="tag">/sor</p>'), '/sor mesaj içeriği istemez');
  const acik = sayfa({ yz: false, icerik: true });
  assert.ok(acik.includes('/koruma filtre · kelime · alan') && acik.includes('küfürleri'));
  assert.ok(sayfa({ icerik: false, uret: site.gizlilikUret }).includes('okuma kapalı'));
  assert.ok(sayfa({ icerik: true, uret: site.gizlilikUret }).includes('okuma açık'));
});

test('KD-25: paylaşım görseli JPEG olarak verilir, siyah ilk kare değildir', async () => {
  const site = require('../src/site');
  let durum; let basliklar; let govde;
  const yanit = { writeHead(k, b) { durum = k; basliklar = b; return this; }, end(g) { govde = g; } };
  site.sun({ method: 'GET' }, yanit, '/paylasim.jpg');
  assert.equal(durum, 200);
  assert.equal(basliklar['Content-Type'], 'image/jpeg');
  assert.ok(Buffer.isBuffer(govde) && govde.length > 10_000 && govde[0] === 0xff && govde[1] === 0xd8);
  site.sun({ method: 'POST' }, yanit, '/paylasim.jpg');
  assert.equal(durum, 404);
});

test('KD-24: /yardim örneğinin başlığı gerçeğiyle aynı', () => {
  assert.ok(sayfa().includes('<p class="baslik">Voyager · Yardım</p>'));
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'src', 'commands', 'yardim.js'), 'utf8'), /\.setTitle\(`\$\{interaction\.client\.user\.username\} · Yardım`\)/);
});

test('KD-25: paylaşım görseli yalnızca açık adres varsa ve tam adresle', () => {
  const s = sayfa({ adres: 'https://voyager.ornek.com/' });
  assert.ok(s.includes('<meta property="og:image" content="https://voyager.ornek.com/paylasim.jpg">'));
  assert.ok(s.includes('<meta property="og:url" content="https://voyager.ornek.com/">'));
  assert.ok(s.includes('<meta name="twitter:card" content="summary_large_image">'));
  for (const adres of [undefined, '', 'javascript:alert(1)', 'ornek']) {
    const yok = sayfa({ adres });
    assert.ok(!yok.includes('og:image') && yok.includes('<meta name="twitter:card" content="summary">'), String(adres));
  }
  assert.ok(sayfa({ adres: 'https://a.ornek/"><script>' }).match(/<script(?![^>]*\ssrc=)/g) === null);
});

test('KD-25: komut listesi komut dosyalarından üretilir', () => {
  const s = sayfa({ yz: false });
  const klasor = path.join(__dirname, '..', 'src', 'commands');
  const komutlar = fs.readdirSync(klasor).filter((d) => d.endsWith('.js')).map((d) => require(path.join(klasor, d)));
  const listede = (k) => s.includes(`<li><code>/${k.data.name}</code><span>`);
  let gorunen = 0;
  for (const k of komutlar) {
    const beklenen = !k.sahipKomutu && k.etkin?.() !== false;
    assert.equal(listede(k), beklenen, `/${k.data.name}`);
    if (beklenen) gorunen++;
  }
  assert.ok(gorunen >= 15);
  assert.ok(s.includes(`<p class="tag">${gorunen} komut</p>`));
  assert.ok(komutlar.some((k) => k.sahipKomutu), 'sahibe özel komut örneği olmalı');
  // Açıklamalar kaçışlanır
  assert.equal(s.match(/<li><code>[^<]*<\/code><span>[^<]*<(?!\/span>)/g), null);
});

test('KD-25: izin açıklaması, gizlilik, şartlar ve destek bağlantıları', () => {
  const s = sayfa({ kimlik: '123456789012345678' });
  assert.ok(s.includes('id="izinler"') && s.includes('Yönetici (Administrator) izni istemez'));
  assert.equal(BigInt(site.IZINLER) & 8n, 0n, 'davet Yönetici iznini istememeli');
  assert.ok(s.includes('<a href="/gizlilik">Gizlilik</a>'));
  assert.ok(s.includes('<a href="/gizlilik#sartlar">Kullanım şartları</a>'));
  assert.ok(s.includes('<a href="https://github.com/Helyosfer/voyager-bot/issues" rel="noopener">Destek</a>'));
});

test('KD-25: /gizlilik sunulur; başka yollar 404', () => {
  const y = istek('/gizlilik');
  assert.equal(y.durum, 200);
  assert.match(y.basliklar['Content-Type'], /^text\/html/);
  assert.ok(y.govde.includes('<html lang="tr">') && y.govde.includes('id="sartlar"'));
  assert.equal(istek('/gizlilik', 'HEAD').govde, undefined);
  assert.equal(istek('/gizlilik', 'POST').durum, 404);
  assert.equal(istek('/gizlilik.html').durum, 404);
  assert.equal(istek('/yok').durum, 404);
  assert.equal(istek('').durum, 200);
  assert.equal(istek('/film.js').durum, 200);
});

test('KD-42, VGR-78: dışarıdan hiçbir şey yüklenmez; CSP üçüncü tarafa izin vermez', () => {
  const csp = istek('').basliklar['Content-Security-Policy'];
  assert.ok(!/https?:|googleapis|gstatic|cloudflareinsights/.test(csp), csp);
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  for (const uret of [site.sayfaUret, site.gizlilikUret]) {
    const s = sayfa({ yz: true, icerik: true, uret });
    assert.ok(!/fonts\.(googleapis|gstatic)/.test(s));
    assert.equal(s.match(/<link[^>]+rel="(stylesheet|preconnect|preload)"/g), null);
    assert.equal(s.match(/\ssrc="(?!\/)[^"]*"/g), null, 'betik ve medya yalnızca kendi alan adından');
  }
});

test('KD-43: CLIENT_ID yoksa kırık davet bağlantısı çıkmaz', () => {
  for (const kimlik of [undefined, '', '  ', 'abc']) {
    const s = sayfa({ kimlik });
    assert.ok(!s.includes('discord.com/oauth2'), String(kimlik));
    assert.ok(s.includes('Kendi botunu kur</a>'));
    assert.ok(s.includes('href="https://github.com/Helyosfer/voyager-bot#kendi-botunu-'));
  }
  const s = sayfa({ kimlik: '123456789012345678' });
  const davet = `https://discord.com/oauth2/authorize?client_id=123456789012345678&amp;scope=bot+applications.commands&amp;permissions=${site.IZINLER}`;
  assert.equal(s.split(`href="${davet}"`).length - 1, 3);
  assert.ok(!s.includes('Kendi botunu kur'));
});

test('KD-43: telefonlarda sahneler düz akar', () => {
  const sahne = fs.readFileSync(path.join(__dirname, '..', 'src', 'site', 'sahne.js'), 'utf8');
  assert.match(sahne, /duzAkis = matchMedia\('[^']*\(max-width: 760px\)'\)/);
});
