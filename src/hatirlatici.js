const { PermissionFlagsBits, DiscordAPIError } = require('discord.js');
const { oku, yaz } = require('./depo');

// Bir kişinin aynı anda bekleyen en fazla hatırlatıcı sayısı
const KISI_BASI_SINIR = 5;

// Gönderim geçici bir hatayla (ağ kopması, Discord arızası) başarısız olursa
// bu aralıkla, en fazla bu kadar kez denenir.
const TEKRAR_BEKLEME = 60_000;
const EN_FAZLA_DENEME = 5;

// "45dk", "2sa", "1g 3sa" gibi bir süreyi dakikaya çevirir; yalnızca sayı yazılırsa dakika sayılır.
// Anlaşılmayan metinde null döner. Alt ve üst sınırı çağıran denetler.
const BIRIMLER = { g: 1440, gun: 1440, gün: 1440, sa: 60, saat: 60, dk: 1, dak: 1, dakika: 1 };
function sureCoz(metin) {
  // Önce Türkçe küçültme (İ → i), sonra "ı" → "i": büyük harfle yazılan "DAKIKA" da "dakika" olur
  const yazi = String(metin).trim().toLocaleLowerCase('tr').replace(/ı/g, 'i');
  if (/^\d{1,6}$/.test(yazi)) return Number(yazi);
  let dakika = 0;
  // Her "sayı birim" parçası toplanır; geriye bir şey kalıyorsa metin süre değildir
  const kalan = yazi.replace(/(\d{1,6})\s*(gün|gun|g|saat|sa|dakika|dak|dk)(?![a-zçğıöşü])/g, (_, sayi, birim) => {
    dakika += Number(sayi) * BIRIMLER[birim];
    return '';
  });
  return kalan.trim() || !dakika ? null : dakika;
}

// Geçici olmayan hata: Discord isteği reddetmiş (kanal silinmiş, üye ayrılmış, yetki yok).
// Yeniden denenince düzelmez; diğer hatalar (ağ kopması, Discord arızası) geçici olabilir.
const kalici = (hata) => hata instanceof DiscordAPIError && hata.status < 500;
// Kalıcı hatayı "yok" sayar, geçici hatayı yukarı bırakır (yeniden denensin)
const yoksa = (deger) => (hata) => (kalici(hata) ? deger : Promise.reject(hata));

// Hatırlatıcıyı kuran kişi hâlâ bu kanala yazabiliyor mu? Sunucudan ayrılmış,
// yasaklanmış ya da susturulmuşsa mesajı bot üzerinden gönderemez.
async function halaYazabilir(kanal, kullaniciId) {
  if (!kanal.guild) return false;
  const uye = await kanal.guild.members.fetch(kullaniciId);
  if (uye.isCommunicationDisabled()) return false;
  const izin = kanal.isThread() ? PermissionFlagsBits.SendMessagesInThreads : PermissionFlagsBits.SendMessages;
  return kanal.permissionsFor(uye)?.has(izin) ?? false;
}

// Kanala gönderildiyse true döner. Kanal silinmişse, kişi oraya artık yazamıyorsa ya da bot yazamıyorsa false.
async function kanalaGonder(client, kayit) {
  const kanal = await client.channels.fetch(kayit.kanalId).catch(yoksa(null));
  if (!kanal?.isTextBased() || !(await halaYazabilir(kanal, kayit.kullaniciId).catch(yoksa(false)))) return false;
  return kanal
    .send({
      content: `⏰ <@${kayit.kullaniciId}> hatırlatma: ${kayit.mesaj}`,
      // Mesajın içine @everyone yazılsa bile yalnızca hatırlatıcının sahibi etiketlenir
      allowedMentions: { users: [kayit.kullaniciId] },
    })
    .then(() => true, yoksa(false));
}

// Hatırlatma kanala yazılamıyorsa sessizce kaybolmaz: kişiye özel mesajla gönderilir.
// Kişi yazamadığı kanala bot üzerinden yine yazamaz; mesajı yalnızca kendisi görür.
async function gonder(client, kayit) {
  if (await kanalaGonder(client, kayit)) return;
  const kullanici = await client.users.fetch(kayit.kullaniciId);
  await kullanici.send({
    content: `⏰ Hatırlatma: ${kayit.mesaj}\n-# <#${kayit.kanalId}> kanalına yazamadığım için özelden gönderdim.`,
    allowedMentions: { parse: [] },
  });
}

function kur(client, kayit, deneme = 1) {
  const kalan = deneme === 1 ? Math.max(kayit.zaman - Date.now(), 0) : TEKRAR_BEKLEME;
  setTimeout(async () => {
    try {
      // Kayıt artık yoksa /hatirlat iptal ile iptal edilmiştir
      if (!oku('hatirlaticilar', []).some((h) => h.id === kayit.id)) return;
      await gonder(client, kayit);
    } catch (hata) {
      if (!kalici(hata) && deneme < EN_FAZLA_DENEME) return kur(client, kayit, deneme + 1);
      // Özel mesaj da gönderilemediyse (kişi özel mesajları kapatmış olabilir) yapılacak bir şey kalmaz
      console.error(`Hatırlatma gönderilemedi (${kayit.id}):`, hata.message);
    }
    // Zamanlayıcının içinde yakalanmayan bir hata (ör. dosya yazılamazsa) botu bütün sunucularda kapatır
    try {
      yaz('hatirlaticilar', oku('hatirlaticilar', []).filter((h) => h.id !== kayit.id));
    } catch (hata) {
      console.error(`Hatırlatıcı kaydı silinemedi (${kayit.id}):`, hata.message);
    }
  }, kalan);
}

// Kişinin sınırı dolduysa eklemez ve false döndürür.
function ekle(client, kayit) {
  const hepsi = oku('hatirlaticilar', []);
  if (hepsi.filter((h) => h.kullaniciId === kayit.kullaniciId).length >= KISI_BASI_SINIR) return false;
  yaz('hatirlaticilar', [...hepsi, kayit]);
  kur(client, kayit);
  return true;
}

// Kişinin bekleyen hatırlatıcıları, en yakın olan başta. /hatirlat liste ve iptal'deki numaralar bu sıradır.
function bekleyenler(kullaniciId) {
  return oku('hatirlaticilar', [])
    .filter((h) => h.kullaniciId === kullaniciId)
    .sort((a, b) => a.zaman - b.zaman);
}

// numara: listede görünen, 1'den başlayan sıra numarası. İptal edilen kaydı döndürür, yoksa null.
// Zamanlayıcı durdurulmaz; süresi dolunca kaydı bulamaz ve bir şey göndermez (bkz. kur).
function iptal(kullaniciId, numara) {
  const kayit = bekleyenler(kullaniciId)[numara - 1] ?? null;
  if (kayit) yaz('hatirlaticilar', oku('hatirlaticilar', []).filter((h) => h.id !== kayit.id));
  return kayit;
}

// Bot açıldığında, kapalıyken bekleyen hatırlatıcıları yeniden kurar.
function hepsiniYukle(client) {
  for (const kayit of oku('hatirlaticilar', [])) kur(client, kayit);
}

module.exports = { ekle, hepsiniYukle, bekleyenler, iptal, sureCoz, KISI_BASI_SINIR };
