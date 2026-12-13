// Botun tanıtım sayfası: tek sayfa, ortasında "Sunucuna ekle" düğmesi.
// Ayrı bir web sunucusu gerekmesin diye botun HTTP sunucusu üzerinden verilir.
const fs = require('node:fs');
const path = require('node:path');
const instagram = require('./instagram');
const yapayzeka = require('./yapayzeka');
const { SABLONLAR } = require('./sablonlar');
const { GOREVLER } = require('./yardim-gorevler');
// yayin/index.js değil platform dosyaları: index.js bu dosyayı yüklediği için döngü olmasın
const YAYIN_PLATFORMLARI = [
  { modul: require('./yayin/twitch'), ad: 'Twitch', anlik: true },
  { modul: require('./yayin/kick'), ad: 'Kick', anlik: true },
  { modul: require('./yayin/youtube'), ad: 'YouTube', anlik: false },
];

// Davet bağlantısı izinleri ve "bot" kapsamını açıkça taşır. Yalnızca client_id içeren kısa
// bağlantı Developer Portal'daki varsayılan kurulum ayarlarına bağlıdır; orada "bot"
// kapsamı seçili değilse komutlar eklenir ama botun kendisi sunucuya girmez.
// Sayfada tek davet var: bot bütün özellikleri için gereken izinlerle eklenir, kullanıcı izin seçmekle
// uğraşmaz. Yönetici (Administrator) bilerek istenmez: bot yalnızca kullandığı izinleri alır.
// İzinler: Kanalları Gör, Mesaj Gönder, Bağlantı Yerleştir, Dosya Ekle, Tepki Ekle, Mesaj Geçmişini Oku,
// Mesajları Yönet, Üyeleri At, Üyeleri Yasakla, Zaman Aşımı Uygula, Rolleri Yönet, Denetim Kaydını
// Görüntüle; /sunucukur için Kanalları Yönet; /oyun everyone ve etiketlenemeyen rolleri etiketlemek için
// @everyone, @here ve Tüm Rollerden Bahset. /kilit bir izni ancak botta da varsa kilitleyebildiği için
// ayrıca: konu izinleri, Bağlan, Konuş, Video, Üyeleri Taşı.
const IZINLER = '1477757365974';
const DEPO = 'https://github.com/Helyosfer/voyager-bot';
// CLIENT_ID yoksa davet bağlantısı kırık çıkar (client_id boş): düğmeler o durumda kurulum belgesine gider
function davet() {
  const kimlik = (process.env.CLIENT_ID ?? '').trim();
  return /^\d{15,22}$/.test(kimlik)
    ? { adres: `https://discord.com/oauth2/authorize?client_id=${kimlik}&scope=bot+applications.commands&permissions=${IZINLER}`, yazi: 'Sunucuna ekle' }
    : { adres: `${DEPO}#kendi-botunu-%C3%A7al%C4%B1%C5%9Ft%C4%B1rmak`, yazi: 'Kendi botunu kur' };
}

// Sayfadaki <!--ad--> ... <!--/ad--> arası yalnızca o özellik açıkken, <!--ad-yok--> ... <!--/ad-yok--> arası
// yalnızca kapalıyken kalır; işaretlerin kendisi çıkarılır. Sayfa botta olmayan bir şeyi tanıtmasın diye:
//   instagram : bağlantısı kurulmuş (/instagram o zaman yüklenir)
//   yz        : yapay zekâ kurulu (GEMINI_API_KEY ve GEMINI_MODEL; /sor, /ozetle, incelemeler)
//   icerik    : mesaj içeriği okunuyor (MESAJ_ICERIGI=1; küfür ve bağlantı filtreleri)
//   gorsel    : ikisi birden (dolandırıcılık görseli denetimi)
const kisim = (ad) => new RegExp(`[ \\t]*<!--${ad}-->\\r?\\n?([\\s\\S]*?)[ \\t]*<!--/${ad}-->\\r?\\n?`, 'g');
const kosullu = (sayfa, ad, acik) => sayfa.replace(kisim(ad), acik ? '$1' : '').replace(kisim(`${ad}-yok`), acik ? '' : '$1');
function kosullar(sayfa) {
  const yz = yapayzeka.hazir();
  const icerik = process.env.MESAJ_ICERIGI === '1';
  // Önce yz: içindeki gorsel kısımları onunla birlikte gider
  const durum = { instagram: instagram.hazir(), yz, gorsel: yz && icerik, icerik };
  return Object.entries(durum).reduce((s, [ad, acik]) => kosullu(s, ad, acik), sayfa);
}

const html = (metin) => metin.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
// "A", "A ve B", "A, B ve C"
const birlestir = (adlar) => (adlar.length < 2 ? adlar.join('') : `${adlar.slice(0, -1).join(', ')} ve ${adlar.at(-1)}`);

// /sunucukur vitrini şablonlardan hesaplanır; şablon eklenince ya da değişince sayfa eskimez
function sablonBilgileri() {
  const sablonlar = Object.values(SABLONLAR);
  return {
    '{{SABLON_SAYISI}}': String(sablonlar.length),
    '{{EN_COK_ROL}}': String(Math.max(...sablonlar.map((s) => s.roller.length))),
    '{{EN_COK_KANAL}}': String(Math.max(...sablonlar.map((s) => s.kategoriler.reduce((t, k) => t + k.kanallar.length, 0)))),
    '{{SABLON_ADLARI}}': sablonlar.map((s) => `          <li>${html(s.ad)}</li>`).join('\n'),
  };
}

// Sayfa yalnızca bot sahibinin kurduğu yayın platformlarını anlatır (Twitch anahtarı yoksa Twitch geçmez).
// Hiçbiri kurulu değilse hepsi anlatılır: /yayin komutu yine yüklenir.
function yayinBilgileri() {
  const kurulu = YAYIN_PLATFORMLARI.filter((p) => p.modul.hazir());
  const platformlar = kurulu.length ? kurulu : YAYIN_PLATFORMLARI;
  const anlik = platformlar.filter((p) => p.anlik).map((p) => p.ad);
  const yavas = platformlar.filter((p) => !p.anlik).map((p) => p.ad);
  // Bütün adlar sessiz harfle bitiyor ve sonu ince sesli: Twitch'te, Kick'te; YouTube'da
  const hiz = [anlik.length ? `${birlestir(anlik)}'te anında` : null, yavas.length ? `${birlestir(yavas)}'da birkaç dakika içinde` : null];
  return {
    '{{YAYIN_ETIKET}}': platformlar.map((p) => p.ad).join(' · '),
    '{{YAYIN_HIZ}}': hiz.filter(Boolean).join(', '),
  };
}

// Sunucularda görünen komutlar: sahibe özel ve yüklenmeyen (ör. kurulmamış /instagram) komutlar sayılmaz
function komutlar() {
  const klasor = path.join(__dirname, 'commands');
  return fs
    .readdirSync(klasor)
    .filter((d) => d.endsWith('.js'))
    .map((d) => require(path.join(klasor, d)))
    .filter((k) => !k.sahipKomutu && k.etkin?.() !== false);
}

// Komut listesi komut dosyalarından üretilir: komut eklenince ya da açıklaması değişince sayfa eskimez
function komutListesi(liste) {
  return liste
    .map((k) => k.data)
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
    .map((k) => `          <li><code>/${html(k.name)}</code><span>${html(k.description)}</span></li>`)
    .join('\n');
}

// Paylaşım görseli tam adres ister. Site botun HTTP sunucusundan verildiği için adresi YAYIN_ADRESI'dir;
// o yoksa görsel etiketi konmaz (göreli adres paylaşım kartlarında çalışmaz).
function paylasimEtiketleri() {
  let adres = null;
  try {
    const u = new URL((process.env.YAYIN_ADRESI ?? '').trim());
    if (u.protocol === 'https:' || u.protocol === 'http:') adres = html(u.href.replace(/\/+$/, ''));
  } catch {
    // Adres yok ya da geçersiz
  }
  if (!adres) return '<meta name="twitter:card" content="summary">';
  return [
    `<meta property="og:url" content="${adres}/">`,
    `<meta property="og:image" content="${adres}/paylasim.jpg">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta name="twitter:card" content="summary_large_image">',
  ].join('\n');
}

function doldur(dosya, degerler) {
  let sayfa = kosullar(fs.readFileSync(path.join(__dirname, 'site', dosya), 'utf8'));
  for (const [yer, deger] of Object.entries(degerler)) sayfa = sayfa.replaceAll(yer, deger);
  return sayfa;
}

function sayfaUret() {
  const { adres, yazi } = davet();
  const liste = komutlar();
  const sayfa = doldur('index.html', {
    '{{DAVET}}': html(adres),
    '{{DAVET_YAZI}}': yazi,
    '{{PAYLASIM}}': paylasimEtiketleri(),
    // "Özellikler" ve "Neler yapar" ilk bölüme iner; yapay zekâ bölümü yoksa o bölüm "Kur"dur
    '{{ILK_BOLUM}}': yapayzeka.hazir() ? '#yz' : '#kur',
    '{{REHBER_SAYISI}}': String(GOREVLER.length),
    '{{KOMUT_SAYISI}}': String(liste.length),
    '{{KOMUT_LISTESI}}': komutListesi(liste),
    ...sablonBilgileri(),
    ...yayinBilgileri(),
  });
  // Bölüm numaraları: bir bölüm çıkarılınca (yapay zekâ kurulu değilse) sıra atlamasın
  let sira = 0;
  return sayfa.replace(/<span class="num">\d+<\/span>/g, () => `<span class="num">${String(++sira).padStart(2, '0')}</span>`);
}

// Gizlilik ve kullanım şartları sayfası: aynı koşullu kısımlarla (kurulu olmayan özelliğin verisi anlatılmaz)
const gizlilikUret = () => doldur('gizlilik.html', {});

// İlk istekte üretilir: komut listesi için komut dosyaları yüklenir, onlar da (ör. /yayin → yayin/index.js →
// bu dosya) yükleme sırasında bu dosyaya döner; açılışta üretilseydi döngü yarım modül verirdi.
const SAYFALAR = new Map([
  ['', sayfaUret],
  ['/index.html', sayfaUret],
  ['/gizlilik', gizlilikUret],
]);
const uretilen = new Map(); // üretici → sayfa
// Sayfanın kendi betikleri (CSP satır içi betiğe izin vermez; ikisi de 'self' olarak buradan verilir)
const BETIKLER = new Map(['film.js', 'sahne.js'].map((ad) => [`/${ad}`, fs.readFileSync(path.join(__dirname, 'site', ad), 'utf8')]));

// Paylaşım görseli (og:image): filmin 4. saniyesindeki kare, 1200×630. film.jpg filmin siyah ilk karesidir,
// paylaşım kartında boş görünürdü; bu küçük dosya (~30 KB) bellekten verilir.
const GORSELLER = new Map([['/paylasim.jpg', fs.readFileSync(path.join(__dirname, 'site', 'paylasim.jpg'))]]);

const BASLIKLAR = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-cache',
  // Yalnızca kendi betiğini çalıştırır; dışarıdan hiçbir şey yüklemez (yazı tipi de sistemden gelir). Arka plan
  // filmi (/film.mp4, /film.jpg) aynı alan adından gelir; onları web sunucusu verir (README). film.js filmi
  // fetch ile indirip bellekten (blob:) oynatır; connect-src ve media-src'deki blob: bunun için.
  // Cloudflare "Web Analytics" açıksa sayfaya kendi betiğini (static.cloudflareinsights.com/beacon.min.js) ekler;
  // bu kural onu bilerek engeller (ziyaretçi verisi üçüncü tarafa gitmesin). Konsoldaki CSP hatasının çözümü
  // buraya izin eklemek değil, Cloudflare panelinde bu alan adı için Web Analytics / RUM'u kapatmaktır.
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; media-src 'self' blob:; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // Site bir kez https ile açıldıysa tarayıcı bir yıl boyunca bu alan adında http kullanmaz.
  // Yalnızca bu alan adı için geçerlidir (alt alan adlarını kapsamaz); http üzerinden gelen cevapta yok sayılır.
  'Strict-Transport-Security': 'max-age=31536000',
};

// yol: sondaki / işareti atılmış adres yolu ("" ana sayfadır)
function sun(istek, yanit, yol) {
  const okuma = istek.method === 'GET' || istek.method === 'HEAD';
  if (okuma && BETIKLER.has(yol)) {
    yanit
      .writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' })
      .end(istek.method === 'HEAD' ? undefined : BETIKLER.get(yol));
    return;
  }
  if (okuma && GORSELLER.has(yol)) {
    yanit
      .writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' })
      .end(istek.method === 'HEAD' ? undefined : GORSELLER.get(yol));
    return;
  }
  const uret = okuma ? SAYFALAR.get(yol) : null;
  if (!uret) {
    yanit.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Bulunamadı');
    return;
  }
  if (!uretilen.has(uret)) uretilen.set(uret, uret());
  yanit.writeHead(200, BASLIKLAR).end(istek.method === 'HEAD' ? undefined : uretilen.get(uret));
}

module.exports = { sun, sayfaUret, gizlilikUret, IZINLER };
