// Basit, dosyaya dayalı kayıt. Ayarlar ve hatırlatıcılar data/ klasöründe
// JSON olarak tutulur; böylece bot yeniden başlasa da kaybolmazlar.
const fs = require('node:fs');
const path = require('node:path');

// VERI_KLASORU yalnızca testler içindir: testler gerçek data/ klasörüne dokunmadan geçici bir klasöre yazar
const KLASOR = process.env.VERI_KLASORU || path.join(__dirname, '..', 'data');

// Kayıtları yalnızca botun kendi kullanıcısı okuyabilsin (ayarlar, imza anahtarı).
// Klasör henüz yoksa yaz() onu doğru izinle oluşturur.
try {
  fs.chmodSync(KLASOR, 0o700);
} catch {
  // Klasör henüz yok
}

function oku(ad, varsayilan) {
  const dosya = path.join(KLASOR, `${ad}.json`);
  let icerik;
  try {
    icerik = fs.readFileSync(dosya, 'utf8');
  } catch (hata) {
    if (hata.code === 'ENOENT') return varsayilan; // Henüz hiç kaydedilmemiş
    throw hata;
  }

  try {
    return JSON.parse(icerik);
  } catch {
    // Bozuk dosya kenara alınır; yoksa bir sonraki kayıt üzerine yazıp içindekileri yok eder
    const yedek = `${dosya}.bozuk-${Date.now()}`;
    fs.renameSync(dosya, yedek);
    console.error(`${ad}.json okunamadı, varsayılan değerlerle devam ediliyor. Bozuk dosya: ${yedek}`);
    return varsayilan;
  }
}

// Windows'ta virüs tarayıcısı ya da arama dizini yeni yazılan dosyayı kısa bir süre açık
// tutabilir; o sırada dosyayı yerine taşımak EPERM/EACCES/EBUSY hatası verir. Kısa aralarla birkaç kez denenir.
// (Linux'ta bu hatalar oluşmaz.)
const TASIMA_DENEMESI = 5;
const kisaBekle = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function tasi(kaynak, hedef) {
  for (let deneme = 1; ; deneme++) {
    try {
      return fs.renameSync(kaynak, hedef);
    } catch (hata) {
      if (deneme >= TASIMA_DENEMESI || !['EPERM', 'EACCES', 'EBUSY'].includes(hata.code)) throw hata;
      kisaBekle(20 * deneme);
    }
  }
}

// Klasör girdisi (yeniden adlandırma) de diske insin. Windows klasörde fsync desteklemez
// (EPERM/EISDIR); orada ve başka bir hatada sessizce geçilir: veri zaten yerine taşınmıştır.
function klasoruEsitle(klasor) {
  if (process.platform === 'win32') return;
  let fd;
  try {
    fd = fs.openSync(klasor, 'r');
    fs.fsyncSync(fd);
  } catch {
    // Dosya sistemi desteklemiyor
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// ad bir alt klasör içerebilir ("cekilisler/<sunucuId>"): sunucu başına ayrı dosyalar için
function yaz(ad, veri) {
  const dosya = path.join(KLASOR, `${ad}.json`);
  const klasor = path.dirname(dosya);
  fs.mkdirSync(klasor, { recursive: true, mode: 0o700 });
  // Önce geçici dosyaya yazılır, sonra yerine taşınır: yazma yarıda kesilirse eski dosya sağlam kalır.
  // Taşımadan önce fsync: yoksa ani bir elektrik kesintisinde yerine taşınmış ama içi boş bir dosya kalabilir.
  const gecici = `${dosya}.tmp`;
  const fd = fs.openSync(gecici, 'w', 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(veri, null, 2));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  tasi(gecici, dosya);
  klasoruEsitle(klasor);
  if (ad === 'ayarlar') ayarOnbellegi = null;
}

// Kaydı siler (yoksa bir şey yapmaz)
function sil(ad) {
  fs.rmSync(path.join(KLASOR, `${ad}.json`), { force: true });
}

// Bir alt klasördeki kayıtların adları: altKayitlar('cekilisler') → ['123', '456']
function altKayitlar(klasor) {
  try {
    return fs.readdirSync(path.join(KLASOR, klasor)).filter((d) => d.endsWith('.json')).map((d) => d.slice(0, -'.json'.length));
  } catch (hata) {
    if (hata.code === 'ENOENT') return [];
    throw hata;
  }
}

// Ayarlar her mesajda birkaç kez okunur (koruma, seviye, günlük). Dosya her seferinde baştan okunup
// ayrıştırılmasın diye ayrıştırılmış hali bellekte tutulur. Önbellek yaz() ile ve dosya dışarıdan
// değişirse (zaman damgası ya da boyut farkı) geçersiz olur. Önbellekteki nesne dışarı verilmez.
let ayarOnbellegi = null; // { imza, veri }

function butunAyarlar() {
  let imza;
  try {
    const durum = fs.statSync(path.join(KLASOR, 'ayarlar.json'));
    imza = `${durum.mtimeMs}:${durum.size}:${durum.ino}`;
  } catch (hata) {
    if (hata.code !== 'ENOENT') throw hata;
    ayarOnbellegi = null;
    return {};
  }
  if (ayarOnbellegi?.imza !== imza) ayarOnbellegi = { imza, veri: oku('ayarlar', {}) };
  return ayarOnbellegi.veri;
}

// Sunucu başına ayarlar: { [sunucuId]: { logKanali, hosgeldinKanali, otoRol } }
// Dönen nesne kopyadır: çağıran değiştirse de önbellek bozulmaz.
function ayarlariGetir(sunucuId) {
  const ayar = butunAyarlar()[sunucuId];
  return ayar ? structuredClone(ayar) : {};
}

function ayarKaydet(sunucuId, anahtar, deger) {
  // Önbellekteki nesne değiştirilmez: yazma başarısız olursa bellekte kaydedilmemiş bir değer kalmasın
  const hepsi = { ...butunAyarlar() };
  hepsi[sunucuId] = { ...hepsi[sunucuId], [anahtar]: deger };
  yaz('ayarlar', hepsi);
}

module.exports = { oku, yaz, sil, altKayitlar, ayarlariGetir, ayarKaydet };
