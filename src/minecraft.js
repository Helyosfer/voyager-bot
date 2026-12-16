// Minecraft (Java sürümü) sunucularını izler: takip edilen bir sunucu açılınca seçilen kanala duyurur,
// istenirse kapanınca da haber verir.
//
// Sunucunun açık olup olmadığı, oyunun sunucu listesinde kullandığı durum sorgusuyla (Server List Ping)
// öğrenilir: hesap ya da anahtar gerekmez, sunucuya oyuncu olarak girilmez, sunucunun kayıtlarında da
// yalnızca bir "durum sorgusu" görünür.
//
// Adresi sunucu yöneticileri verir, bağlantıyı bot kendi makinesinden kurar. Botun bulunduğu makinenin
// iç servislerine ya da özel ağlara bağlantı kurdurulamasın diye yalnızca herkese açık adreslere ve
// 1024'ten büyük portlara bağlanılır; DNS'in verdiği adresler denetlenip bağlantı doğrudan o adrese kurulur.
const dns = require('node:dns').promises;
const net = require('node:net');
const { EmbedBuilder } = require('discord.js');
const { oku, yaz, ayarlariGetir } = require('./depo');
const { agHatasi, herkeseAcik } = require('./ag');
const { duzAd, sahibinToplami } = require('./yardimci');

const KONTROL_ARALIGI = 60_000;
const SUNUCU_BASI_SINIR = 10;
// Bir sahibin bütün sunucularında toplam (aynı kişi botu çok sayıda sunucuya ekleyip sınırı aşamasın)
const SAHIP_BASI_SINIR = 2 * SUNUCU_BASI_SINIR;
// Botun izlediği farklı adres sayısı: her biri dakikada bir bağlantı demek
const TOPLAM_SINIR = 3_000;
const VARSAYILAN_PORT = 25565;
const EN_KUCUK_PORT = 1024;
const SORGU_SURESI = 5_000;
const EN_FAZLA_CEVAP = 128 * 1024; // Durum cevabı sunucu simgesini de taşır; vanilya sınırı ~100 KB
const PROTOKOL = -1; // Durum sorgusunda sürüm önemsiz; -1 "bilmiyorum" demek
const KAPANMA_ESIGI = 3; // Art arda bu kadar başarısız sorgudan sonra sunucu kapandı sayılır (anlık kopmalar duyurulmasın)
const AYNI_ANDA = 16;
const AD_SINIRI = 40;

let client = null;

// --- Adres ---
// "oyun.ornek.com", "oyun.ornek.com:25570", "1.2.3.4", "[2001:db8::1]:25565". Port verilmezse önce
// sunucunun SRV kaydına (_minecraft._tcp), yoksa 25565'e bakılır; oyun da böyle yapar.
// { host, port (yoksa null), anahtar } ya da { hata } döndürür. anahtar: listede saklanan tekil biçim.
function adresCoz(girdi) {
  const metin = String(girdi ?? '').trim().toLowerCase().replace(/^minecraft:\/\//, '').replace(/\/+$/, '');
  const v6 = /^\[([0-9a-f:.]+)\](?::(\d{1,5}))?$/.exec(metin);
  const duz = v6 ? null : /^([a-z0-9.-]+)(?::(\d{1,5}))?$/.exec(metin);
  const [, host, portMetni] = v6 ?? duz ?? [];
  const alanAdi = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
  if (!host || (v6 ? net.isIP(host) !== 6 : !net.isIP(host) && !alanAdi.test(host))) {
    return { hata: 'Geçerli bir sunucu adresi yaz: ör. `oyun.ornek.com` ya da `oyun.ornek.com:25570`.' };
  }
  const port = portMetni ? Number(portMetni) : null;
  if (port !== null && (port < EN_KUCUK_PORT || port > 65535)) return { hata: `Port ${EN_KUCUK_PORT} ile 65535 arasında olmalı.` };
  const goruntu = v6 ? `[${host}]` : host;
  return { host, port, anahtar: port ? `${goruntu}:${port}` : goruntu };
}

// Bağlanılacak { ip, port, hostAdi }. Adres herkese açık değilse ya da bulunamazsa hata fırlatır;
// hata.kullanici, kullanıcıya gösterilebilecek açıklamadır.
const kullaniciHatasi = (metin) => Object.assign(new Error(metin), { kullanici: metin });

async function hedefBul({ host, port }) {
  let hedefHost = host;
  let hedefPort = port ?? VARSAYILAN_PORT;
  if (port === null && !net.isIP(host)) {
    const kayitlar = await dns.resolveSrv(`_minecraft._tcp.${host}`).catch(() => []);
    const [srv] = kayitlar.sort((a, b) => a.priority - b.priority || b.weight - a.weight);
    if (srv) {
      hedefHost = srv.name.toLowerCase().replace(/\.$/, '');
      hedefPort = srv.port;
    }
  }
  if (hedefPort < EN_KUCUK_PORT) throw kullaniciHatasi(`Sunucunun portu ${EN_KUCUK_PORT}'ten küçük; bu portlara bağlanmıyorum.`);
  const adresler = net.isIP(hedefHost)
    ? [{ address: hedefHost, family: net.isIP(hedefHost) }]
    : await dns.lookup(hedefHost, { all: true }).catch(() => {
        throw kullaniciHatasi('Bu adres bulunamadı. Yazımını kontrol et.');
      });
  // Adreslerden biri bile iç ağı gösteriyorsa hiçbirine bağlanılmaz
  if (!adresler.length || !adresler.every((a) => herkeseAcik(a.address, a.family))) {
    throw kullaniciHatasi('Bu adrese bağlanılamıyor: yalnızca internetten erişilebilen sunucular takip edilebilir.');
  }
  return { ip: adresler[0].address, port: hedefPort, hostAdi: hedefHost };
}

// --- Durum sorgusu (Server List Ping) ---
function varint(sayi) {
  const baytlar = [];
  let deger = sayi >>> 0;
  do {
    let bayt = deger & 0x7f;
    deger >>>= 7;
    if (deger) bayt |= 0x80;
    baytlar.push(bayt);
  } while (deger);
  return Buffer.from(baytlar);
}

// tampon[konum]'dan bir varint okur: { deger, uzunluk }; tampon henüz yetmiyorsa null
function varintOku(tampon, konum) {
  let deger = 0;
  for (let i = 0; i < 5; i++) {
    if (konum + i >= tampon.length) return null;
    const bayt = tampon[konum + i];
    deger |= (bayt & 0x7f) << (7 * i);
    if (!(bayt & 0x80)) return { deger, uzunluk: i + 1 };
  }
  throw new Error('Geçersiz cevap');
}

const dize = (metin) => {
  const baytlar = Buffer.from(metin, 'utf8');
  return Buffer.concat([varint(baytlar.length), baytlar]);
};
const paket = (kimlik, parcalar) => {
  const govde = Buffer.concat([varint(kimlik), ...parcalar]);
  return Buffer.concat([varint(govde.length), govde]);
};

// El sıkışma (sonraki durum: 1 = durum) ve durum isteği
function istekPaketi(hostAdi, port) {
  const portBaytlari = Buffer.alloc(2);
  portBaytlari.writeUInt16BE(port);
  return Buffer.concat([paket(0x00, [varint(PROTOKOL), dize(hostAdi), portBaytlari, varint(1)]), paket(0x00, [])]);
}

// Gelen baytlardan durum cevabının JSON metnini çıkarır; cevap henüz tamamlanmadıysa null
function cevapCoz(tampon) {
  const uzunluk = varintOku(tampon, 0);
  if (!uzunluk) return null;
  if (uzunluk.deger <= 0 || uzunluk.deger > EN_FAZLA_CEVAP) throw new Error('Geçersiz cevap');
  const bas = uzunluk.uzunluk;
  if (tampon.length < bas + uzunluk.deger) return null;
  const govde = tampon.subarray(bas, bas + uzunluk.deger);
  const kimlik = varintOku(govde, 0);
  if (!kimlik || kimlik.deger !== 0x00) throw new Error('Geçersiz cevap');
  const metinUzunlugu = varintOku(govde, kimlik.uzunluk);
  if (!metinUzunlugu) throw new Error('Geçersiz cevap');
  const metinBasi = kimlik.uzunluk + metinUzunlugu.uzunluk;
  if (metinUzunlugu.deger < 0 || metinBasi + metinUzunlugu.deger > govde.length) throw new Error('Geçersiz cevap');
  return govde.subarray(metinBasi, metinBasi + metinUzunlugu.deger).toString('utf8');
}

// ip:port'a bağlanıp durum cevabının JSON metnini döndürür. hostAdi el sıkışmada sunucuya iletilir
// (aynı makinede birden çok sunucu barındıran ağ geçitleri bununla ayırır).
function durumSorgula(ip, port, hostAdi, sure = SORGU_SURESI) {
  return new Promise((coz, reddet) => {
    const basladi = Date.now();
    const parcalar = [];
    let boyut = 0;
    let bitti = false;
    const soket = net.connect({ host: ip, port });
    const bitir = (hata, sonuc) => {
      if (bitti) return;
      bitti = true;
      clearTimeout(zaman);
      soket.destroy();
      if (hata) reddet(hata);
      else coz(sonuc);
    };
    const zaman = setTimeout(() => bitir(new Error('Zaman aşımı')), sure);
    soket.on('connect', () => soket.write(istekPaketi(hostAdi, port)));
    soket.on('data', (veri) => {
      boyut += veri.length;
      if (boyut > EN_FAZLA_CEVAP + 16) return bitir(new Error('Cevap çok büyük'));
      parcalar.push(veri);
      try {
        const json = cevapCoz(Buffer.concat(parcalar));
        if (json !== null) bitir(null, { json, gecikme: Date.now() - basladi });
      } catch (hata) {
        bitir(hata);
      }
    });
    soket.on('error', (hata) => bitir(hata));
    soket.on('close', () => bitir(new Error('Bağlantı cevapsız kapandı')));
  });
}

// --- Cevabı okuma ---
const kisalt = (metin, sinir) => (metin.length > sinir ? `${metin.slice(0, sinir - 1)}…` : metin);
// Renk ve biçim kodları (§a, §l…) ile fazla boşluklar atılır
const renksiz = (metin) => String(metin).replace(/§[0-9a-fk-orx]/gi, '').replace(/§/g, '').replace(/\s+/g, ' ').trim();

// Sunucu açıklaması düz metin ya da sohbet bileşeni ({ text, extra: [...] }) olabilir
function motdMetni(deger, derinlik = 0) {
  if (typeof deger === 'string') return deger;
  if (!deger || typeof deger !== 'object' || derinlik > 8) return '';
  if (Array.isArray(deger)) return deger.slice(0, 100).map((d) => motdMetni(d, derinlik + 1)).join('');
  const metin = typeof deger.text === 'string' ? deger.text : '';
  return metin + (Array.isArray(deger.extra) ? deger.extra.slice(0, 100).map((d) => motdMetni(d, derinlik + 1)).join('') : '');
}

// Bazı barındırma servisleri (ör. Aternos) sunucu kapalıyken de cevap verir ve sürüm yerine "Offline"
// yazar; bunlar kapalı sayılır.
const KAPALI_SURUM = /offline|çevrimdışı|kapalı|sleeping|starting|başlatılıyor/i;

function durumCoz(json) {
  let veri;
  try {
    veri = JSON.parse(json);
  } catch {
    throw new Error('Geçersiz cevap');
  }
  if (!veri || typeof veri !== 'object') throw new Error('Geçersiz cevap');
  const surum = kisalt(renksiz(typeof veri.version?.name === 'string' ? veri.version.name : ''), 60);
  const sayi = (d) => (Number.isInteger(d) && d >= 0 ? d : null);
  const oyuncu = sayi(veri.players?.online);
  const enFazla = sayi(veri.players?.max);
  return {
    acik: !KAPALI_SURUM.test(surum) && veri.version?.protocol !== -1 && enFazla !== 0,
    surum,
    oyuncu,
    enFazla,
    motd: kisalt(renksiz(motdMetni(veri.description)), 200),
  };
}

// Adresi çözüp sorgular: { acik, surum, oyuncu, enFazla, motd, gecikme }. Ulaşılamazsa hata fırlatır.
async function sorgula(anahtar) {
  const adres = adresCoz(anahtar);
  if (adres.hata) throw kullaniciHatasi(adres.hata);
  const { ip, port, hostAdi } = await hedefBul(adres);
  const { json, gecikme } = await durumSorgula(ip, port, hostAdi);
  return { ...durumCoz(json), gecikme };
}

// --- Takip listesi: { [sunucuId]: [{ adres, ad, rol? }] } ---
const liste = (sunucuId) => oku('minecraft', {})[sunucuId] ?? [];
const takipEdilenler = () => [...new Set(Object.values(oku('minecraft', {})).flat().map((k) => k.adres))];

// Son bilinen durumlar: { [adres]: { acik, zaman } }. Dosyada tutulur: bot yeniden başlayınca zaten açık
// olan sunucu yeniden "açıldı" diye duyurulmasın.
const durumlar = () => oku('minecraft-durum', {});
const basarisiz = new Map(); // adres -> art arda başarısız sorgu sayısı

// Başarılıysa { kayit, durum } (durum: o an sorgulanan, ulaşılamadıysa null), değilse { hata }.
// sorgulayici: testlerde sorgula'nın yerine verilir.
async function ekle(sunucuId, girdi, { ad, sorgulayici = sorgula } = {}) {
  const adres = adresCoz(girdi);
  if (adres.hata) return { hata: adres.hata };
  const dolu = { hata: `Bir sunucu en fazla ${SUNUCU_BASI_SINIR} Minecraft sunucusu takip edebilir.` };
  const sahipDolu = { hata: `Bu sunucunun sahibine ait sunucular toplamda en fazla ${SAHIP_BASI_SINIR} Minecraft sunucusu takip edebilir.` };
  const kontrol = (hepsi) => {
    const kayitlar = hepsi[sunucuId] ?? [];
    if (kayitlar.some((k) => k.adres === adres.anahtar)) return { hata: `\`${adres.anahtar}\` zaten listede.` };
    if (kayitlar.length >= SUNUCU_BASI_SINIR) return dolu;
    if (sahibinToplami(client, hepsi, sunucuId) >= SAHIP_BASI_SINIR) return sahipDolu;
    const takipte = takipEdilenler();
    if (!takipte.includes(adres.anahtar) && takipte.length >= TOPLAM_SINIR) return { hata: 'Botun Minecraft kapasitesi doldu; şu an yeni sunucu eklenemiyor.' };
    return null;
  };
  const engel = kontrol(oku('minecraft', {}));
  if (engel) return engel;

  // Sunucu kapalıyken de eklenebilir (açılınca haber vermek için eklenir); yalnızca adres hatalıysa reddedilir
  let durum = null;
  try {
    durum = await sorgulayici(adres.anahtar);
  } catch (hata) {
    if (hata.kullanici) return { hata: hata.kullanici };
  }

  // Liste sorgu sırasında değişmiş olabilir: yeniden okunup yeniden denetlenir
  const hepsi = oku('minecraft', {});
  const sonEngel = kontrol(hepsi);
  if (sonEngel) return sonEngel;
  const temizAd = String(ad ?? '').replace(/\s+/g, ' ').trim().slice(0, AD_SINIRI);
  const kayit = { adres: adres.anahtar, ad: temizAd || adres.anahtar };
  (hepsi[sunucuId] ??= []).push(kayit);
  yaz('minecraft', hepsi);
  // Bilinen bir durumu yoksa şimdiki durum başlangıç sayılır: eklenir eklenmez "açıldı" denmesin
  const kayitli = durumlar();
  if (!(adres.anahtar in kayitli)) {
    kayitli[adres.anahtar] = { acik: Boolean(durum?.acik), zaman: Date.now() };
    yaz('minecraft-durum', kayitli);
  }
  return { kayit, durum };
}

// girdi: tam adres (komut önerileri bunu gönderir), listedeki sıra numarası ya da adın/adresin bir parçası
function bul(kayitlar, girdi) {
  const metin = String(girdi).trim();
  const adres = metin.toLowerCase(); // Adresler ASCII: Türkçe küçültme "I"yı "ı" yapardı
  const ad = metin.toLocaleLowerCase('tr');
  const tam = kayitlar.findIndex((k) => k.adres === adres);
  if (tam !== -1) return tam;
  const sira = /^\d+$/.test(metin) ? Number(metin) - 1 : -1;
  if (kayitlar[sira]) return sira;
  return kayitlar.findIndex((k) => k.ad.toLocaleLowerCase('tr').includes(ad) || k.adres.includes(adres));
}

function cikar(sunucuId, girdi) {
  const hepsi = oku('minecraft', {});
  const kayitlar = hepsi[sunucuId] ?? [];
  const sira = bul(kayitlar, girdi);
  if (sira === -1) return null;
  const [silinen] = kayitlar.splice(sira, 1);
  yaz('minecraft', hepsi);
  return silinen;
}

// Bir sunucunun açılışında etiketlenecek rol (rolId null: genel Minecraft rolü). Güncellenen kayıt ya da null.
function rolAyarla(sunucuId, girdi, rolId) {
  const hepsi = oku('minecraft', {});
  const kayitlar = hepsi[sunucuId] ?? [];
  const kayit = kayitlar[bul(kayitlar, girdi)];
  if (!kayit) return null;
  if (rolId) kayit.rol = rolId;
  else delete kayit.rol;
  yaz('minecraft', hepsi);
  return kayit;
}

// --- Bildirim ---
// tur: 'acildi' | 'kapandi'. Açılışta rol etiketlenir, kapanışta kimse etiketlenmez.
function bildirimMesaji(kayit, tur, durum = null, rol = null) {
  const acildi = tur === 'acildi';
  const embed = new EmbedBuilder()
    .setTitle(kisalt(`${acildi ? '🟢' : '🔴'} ${duzAd(kayit.ad)} ${acildi ? 'açıldı' : 'kapandı'}`, 256))
    .setColor(acildi ? 0x57f287 : 0x747f8d)
    .setTimestamp(Date.now());
  // Açıklama ve sürüm sunucunun kendi metni: biçimlendirme ve bağlantı taşımasın
  if (acildi && durum?.motd) embed.setDescription(duzAd(durum.motd));
  const alanlar = [{ name: 'Adres', value: `\`${kayit.adres}\``, inline: true }];
  if (acildi && durum?.oyuncu !== null && durum?.oyuncu !== undefined) {
    alanlar.push({ name: 'Oyuncular', value: durum.enFazla ? `${durum.oyuncu}/${durum.enFazla}` : String(durum.oyuncu), inline: true });
  }
  if (acildi && durum?.surum) alanlar.push({ name: 'Sürüm', value: duzAd(durum.surum), inline: true });
  embed.addFields(alanlar);
  if (!acildi) embed.setDescription('Sunucuya şu an ulaşılamıyor. Yeniden açılınca haber vereceğim.');
  const etiket = acildi && rol;
  return {
    content: etiket ? `<@&${rol}>` : undefined,
    embeds: [embed],
    allowedMentions: etiket ? { roles: [rol] } : { parse: [] },
  };
}

async function duyur(adres, tur, durum) {
  for (const [sunucuId, kayitlar] of Object.entries(oku('minecraft', {}))) {
    const kayit = kayitlar.find((k) => k.adres === adres);
    if (!kayit) continue;
    const ayar = ayarlariGetir(sunucuId);
    if (!ayar.minecraftKanali || (tur === 'kapandi' && ayar.minecraftKapanis === false)) continue;
    const guild = client?.guilds.cache.get(sunucuId);
    if (!guild) continue;
    try {
      const kanal = await guild.channels.fetch(ayar.minecraftKanali);
      if (kanal?.isTextBased()) await kanal.send(bildirimMesaji(kayit, tur, durum, kayit.rol ?? ayar.minecraftRol));
    } catch (hata) {
      console.error(`Minecraft bildirimi gönderilemedi (${sunucuId}):`, hata.message);
    }
  }
}

// --- Kontrol döngüsü ---
// Bir adresin sorgusunun sonucuna göre durumu günceller; değiştiyse duyurur.
// Dönen: durum dosyasının değişip değişmediği.
async function adresiIsle(adres, sorgulayici, kayitli) {
  let durum = null;
  let hata = null;
  try {
    durum = await sorgulayici(adres);
  } catch (e) {
    hata = e;
  }
  const onceki = kayitli[adres]?.acik;
  if (durum?.acik) {
    basarisiz.delete(adres);
    if (onceki === true) return false;
    kayitli[adres] = { acik: true, zaman: Date.now() };
    // Daha önce durumu hiç bilinmeyen sunucu duyurulmaz (ör. eski bir kurulumdan kalan kayıt)
    if (onceki === false) await duyur(adres, 'acildi', durum);
    return true;
  }
  // Ulaşılamadı ya da sunucu cevap verdi ama kapalı olduğunu söyledi (ör. Aternos'un bekleme sayfası)
  const sayi = (basarisiz.get(adres) ?? 0) + 1;
  basarisiz.set(adres, sayi);
  // Sürekli kapalı sunucu kayıtları doldurmasın: ilk hatada ve sonra seyrek (6 saatte bir) yazılır
  if (hata && (sayi === 1 || sayi % 360 === 0)) console.log(`Minecraft sunucusuna ulaşılamadı (${adres}, ${sayi}. kez):`, agHatasi(hata));
  if (onceki === false || sayi < KAPANMA_ESIGI) return false;
  kayitli[adres] = { acik: false, zaman: Date.now() };
  if (onceki === true) await duyur(adres, 'kapandi', null);
  return true;
}

async function kontrolEt(sorgulayici = sorgula) {
  const takipte = takipEdilenler();
  const takipKumesi = new Set(takipte);
  for (const adres of basarisiz.keys()) if (!takipKumesi.has(adres)) basarisiz.delete(adres);
  const kayitli = durumlar();
  let degisti = false;
  // Artık izlenmeyen adreslerin durumu silinir; yoksa dosya eklenip çıkarılan her adresle büyür
  for (const adres of Object.keys(kayitli)) {
    if (!takipKumesi.has(adres)) {
      delete kayitli[adres];
      degisti = true;
    }
  }
  let siradaki = 0;
  const isci = async () => {
    while (siradaki < takipte.length) {
      const adres = takipte[siradaki++];
      // Bir adresteki beklenmedik hata diğerlerini durdurmasın
      const sonuc = await adresiIsle(adres, sorgulayici, kayitli).catch((hata) => {
        console.error(`Minecraft sunucusu işlenemedi (${adres}):`, hata.message);
        return false;
      });
      degisti ||= sonuc;
    }
  };
  await Promise.all(Array.from({ length: AYNI_ANDA }, isci));
  if (degisti) {
    // Dosya yeniden okunur: sorgular sürerken eklenen sunucuların başlangıç durumu silinmesin
    const guncel = durumlar();
    for (const adres of takipte) if (kayitli[adres]) guncel[adres] = kayitli[adres];
    const simdiTakipte = new Set(takipEdilenler());
    for (const adres of Object.keys(guncel)) if (!simdiTakipte.has(adres)) delete guncel[adres];
    yaz('minecraft-durum', guncel);
  }
}

function baslat(discordClient) {
  client = discordClient;
  let calisiyor = false;
  const calistir = async () => {
    if (calisiyor) return;
    calisiyor = true;
    try {
      await kontrolEt();
    } catch (hata) {
      console.error('Minecraft kontrolü başarısız:', hata.message);
    } finally {
      calisiyor = false;
    }
  };
  setTimeout(calistir, 20_000);
  setInterval(calistir, KONTROL_ARALIGI);
}

// Testler client yerine sahte bir istemci verir
const istemciAyarla = (yeni) => {
  client = yeni;
};

module.exports = {
  baslat, liste, ekle, cikar, bul, rolAyarla, sorgula, kontrolEt, bildirimMesaji, adresCoz, durumlar,
  SUNUCU_BASI_SINIR, SAHIP_BASI_SINIR, KONTROL_ARALIGI, KAPANMA_ESIGI, AD_SINIRI,
  // Yalnızca testler kullanır
  hedefBul, durumSorgula, durumCoz, cevapCoz, istekPaketi, varint, istemciAyarla,
};
