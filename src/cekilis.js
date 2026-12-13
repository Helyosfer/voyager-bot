// Çekilişler: /cekilis ile kanala düğmeli bir mesaj konur, üyeler düğmeyle katılır, süre dolunca
// kazananlar rastgele seçilip duyurulur. Bot yeniden başlarsa bekleyen çekilişler kaldığı yerden sürer.
// Kayıt: cekilisler/<sunucuId>.json → [{ id (mesaj kimliği), sunucuId, kanalId, odul, kazananSayisi, bitis,
//   baslatanId, gerekenRol, katilanlar: [], bitti, kazananlar: [] }]
// Her sunucunun kendi dosyası vardır: bir "Katıl" tıklaması yalnızca o sunucunun kayıtlarını okuyup yazar.
// (Eskiden hepsi tek bir cekilisler.json'daydı; o dosya ilk kullanımda sunucu dosyalarına taşınır.)
const crypto = require('node:crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } = require('discord.js');
const { oku, yaz, sil, altKayitlar } = require('./depo');
const { beklemeSayaci, hataMetni, neZaman } = require('./yardimci');

const SUNUCU_BASI_SINIR = 10; // Bir sunucuda aynı anda sürebilecek en fazla çekiliş
// Bir sunucuda saklanan (süren + biten) en fazla kayıt. Dolunca en eski biten çekiliş atılır;
// yoksa bitenler 7 gün boyunca sınırsız birikir ve her tıklamada okunan dosya büyür.
const KAYIT_SINIRI = 30;
const BASLATMA_ARALIGI = 15_000; // Bir sunucuda iki çekiliş başlatma arasında beklenecek süre
const KATILIMCI_SINIRI = 5000;
const EN_UZUN = 14 * 24 * 60; // dakika. setTimeout en fazla ~24 gün bekleyebilir; bu sınır onun altında kalır
const SAKLAMA = 7 * 24 * 60 * 60_000; // Biten çekiliş, kazanan yeniden seçilebilsin diye bu kadar süre saklanır
const KART_ARALIGI = 5_000; // Karttaki katılımcı sayısı en sık bu aralıkla güncellenir
const DUGME = 'ck:katil';
const RENK = 0xeb459e;

const zamanlayicilar = new Map();
const tiklama = beklemeSayaci(1500);
const baslatma = beklemeSayaci(BASLATMA_ARALIGI);

// Sunucu kimliği dosya adına girer; beklenmedik bir değer klasörün dışına yazdıramasın
const gecerliSunucu = (sunucuId) => typeof sunucuId === 'string' && /^[\w-]{1,32}$/.test(sunucuId);
function dosya(sunucuId) {
  if (!gecerliSunucu(sunucuId)) throw new Error('Geçersiz sunucu kimliği');
  return `cekilisler/${sunucuId}`;
}
const okuListe = (sunucuId) => oku(dosya(sunucuId), []);
const yazListe = (sunucuId, liste) => (liste.length ? yaz(dosya(sunucuId), liste) : sil(dosya(sunucuId)));

// Eski tek dosyadaki kayıtlar sunucu dosyalarına dağıtılır. Yarıda kesilirse eski dosya durur ve
// sonraki açılışta yeniden denenir; aynı kayıt iki kez eklenmez.
function eskiDosyayiTasi() {
  const eski = oku('cekilisler', null);
  if (!Array.isArray(eski)) return;
  const gruplar = new Map();
  for (const c of eski) {
    if (!c?.id || !gecerliSunucu(c.sunucuId)) continue;
    gruplar.set(c.sunucuId, [...(gruplar.get(c.sunucuId) ?? []), c]);
  }
  for (const [sunucuId, kayitlar] of gruplar) {
    const mevcut = okuListe(sunucuId);
    yazListe(sunucuId, [...mevcut, ...kayitlar.filter((c) => !mevcut.some((m) => m.id === c.id))]);
  }
  sil('cekilisler');
}

// Çekiliş (mesaj) kimliği → sunucu kimliği. Süre dolunca ya da komutla yalnızca mesaj kimliği bilinir;
// kaydın hangi dosyada olduğu buradan bulunur. İlk kullanımda dosyalardan kurulur.
let yerler = null;
function dizin() {
  if (yerler) return yerler;
  eskiDosyayiTasi();
  yerler = new Map();
  for (const sunucuId of altKayitlar('cekilisler').filter(gecerliSunucu)) {
    for (const c of okuListe(sunucuId)) yerler.set(c.id, sunucuId);
  }
  return yerler;
}

// Bir sunucunun bütün (süren ve saklanan biten) çekilişleri
function liste(sunucuId) {
  dizin(); // Eski dosya taşınmadan okunmasın
  return okuListe(sunucuId);
}

function bul(id) {
  const sunucuId = dizin().get(id);
  return sunucuId ? (okuListe(sunucuId).find((c) => c.id === id) ?? null) : null;
}

// Kaydı değiştirip yazar; degistir(kayit) kaydı yerinde değiştirir. Kayıt yoksa null döner.
function guncelle(id, degistir) {
  const sunucuId = dizin().get(id);
  if (!sunucuId) return null;
  const kayitlar = okuListe(sunucuId);
  const kayit = kayitlar.find((c) => c.id === id);
  if (!kayit) return null;
  degistir(kayit);
  yazListe(sunucuId, kayitlar);
  return kayit;
}

const suren = (sunucuId) => liste(sunucuId).filter((c) => !c.bitti);

// Yeni çekiliş için yer ayırır. Mesaj gönderilirken (await) geçen sürede gelen ikinci bir komut sınırı
// aşamasın diye yer, beklemeden önce ve eşzamanlı olarak ayrılır. { hata } ya da { birak() } döner;
// birak(), çekiliş kaydedilince ya da mesaj gönderilemeyince çağrılır.
const ayrilan = new Map(); // sunucuId → mesajı henüz gönderilmemiş çekiliş sayısı
function yerAyir(sunucuId) {
  const kalan = baslatma.bekle(sunucuId);
  if (kalan) return { hata: `⏳ Bu sunucuda az önce bir çekiliş başlatıldı. Yenisini başlatabileceğin zaman: ${neZaman(kalan)}` };
  if (suren(sunucuId).length + (ayrilan.get(sunucuId) ?? 0) >= SUNUCU_BASI_SINIR) {
    return { hata: `❌ Aynı anda en fazla ${SUNUCU_BASI_SINIR} çekiliş sürebilir. Biri bitince yenisini başlatabilirsin.` };
  }
  baslatma.isaretle(sunucuId);
  ayrilan.set(sunucuId, (ayrilan.get(sunucuId) ?? 0) + 1);
  let birakildi = false;
  return {
    birak() {
      if (birakildi) return;
      birakildi = true;
      const kalanYer = ayrilan.get(sunucuId) - 1;
      if (kalanYer > 0) ayrilan.set(sunucuId, kalanYer);
      else ayrilan.delete(sunucuId);
    },
  };
}

function kart(c) {
  const embed = new EmbedBuilder()
    .setTitle(c.bitti ? '🎉 Çekiliş bitti' : '🎉 Çekiliş')
    .setColor(c.bitti ? 0x99aab5 : RENK)
    .setDescription(
      [
        `**Ödül:** ${c.odul}`,
        `**Kazanan sayısı:** ${c.kazananSayisi}`,
        c.gerekenRol && `**Katılma şartı:** <@&${c.gerekenRol}> rolü`,
        `**Başlatan:** <@${c.baslatanId}>`,
        c.bitti
          ? `**Kazananlar:** ${c.kazananlar.length ? c.kazananlar.map((k) => `<@${k}>`).join(', ') : 'Kimse katılmadı'}`
          : `**Bitiş:** <t:${Math.floor(c.bitis / 1000)}:R>`,
        `**Katılan:** ${c.katilanlar.length} kişi`,
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .setFooter({ text: c.bitti ? 'Çekiliş sona erdi.' : 'Katılmak için düğmeye bas; yeniden basarsan çekilirsin.' });
  const dugme = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(DUGME).setLabel('Katıl').setEmoji('🎉').setStyle(ButtonStyle.Primary));
  return { embeds: [embed], components: c.bitti ? [] : [dugme], allowedMentions: { parse: [] } };
}

// Adaylar arasından, hâlâ sunucuda olan en fazla `adet` kişiyi rastgele seçer. Katılma şartı olan rol
// çekilişte yeniden denetlenir: katıldıktan sonra rolü bırakan (ya da rolü alınan) kişi kazanamaz.
// Rol sunucudan silinmişse şart artık aranmaz.
async function sec(guild, adaylar, adet, gerekenRol = null) {
  const sart = gerekenRol && guild.roles.cache.has(gerekenRol) ? gerekenRol : null;
  const kalan = [...adaylar];
  const secilen = [];
  while (secilen.length < adet && kalan.length) {
    const [id] = kalan.splice(crypto.randomInt(kalan.length), 1);
    const uye = await guild.members.fetch(id).catch(() => null);
    if (uye && (!sart || uye.roles.cache.has(sart))) secilen.push(id);
  }
  return secilen;
}

async function mesajiBul(client, c) {
  const kanal = await client.channels.fetch(c.kanalId).catch(() => null);
  const mesaj = kanal?.isTextBased() ? await kanal.messages.fetch(c.id).catch(() => null) : null;
  return { kanal, mesaj };
}

async function duyur(kanal, c, kazananlar, yeniden = false) {
  if (!kanal) return;
  const icerik = kazananlar.length
    ? `🎉 ${yeniden ? 'Yeniden çekildi! ' : ''}Tebrikler ${kazananlar.map((k) => `<@${k}>`).join(', ')}! **${c.odul}** ${kazananlar.length > 1 ? 'kazandınız' : 'kazandın'}.`
    : `🎉 **${c.odul}** çekilişi bitti, ama ${yeniden ? 'seçilebilecek başka katılımcı kalmadı' : 'kimse katılmadı'}.`;
  await kanal.send({ content: icerik, allowedMentions: { users: kazananlar }, reply: { messageReference: c.id, failIfNotExists: false } }).catch(() => {});
}

// Çekilişi bitirir ve kazananları duyurur. Zaten bittiyse ya da yoksa null döndürür.
async function bitir(client, id) {
  clearTimeout(zamanlayicilar.get(id));
  zamanlayicilar.delete(id);
  // Süre dolarken aynı anda /cekilis bitir de gelirse yalnızca biri sonuçlansın: çekiliş önce işaretlenir
  let ilk = false;
  const kayit = guncelle(id, (c) => {
    ilk = !c.bitti;
    c.bitti = true;
  });
  if (!kayit || !ilk) return null;

  const guild = client.guilds.cache.get(kayit.sunucuId);
  const kazananlar = guild ? await sec(guild, kayit.katilanlar, kayit.kazananSayisi, kayit.gerekenRol) : [];
  const son = guncelle(id, (c) => {
    c.kazananlar = kazananlar;
    c.bitis = Date.now();
  });
  if (!son) return null; // Kazananlar seçilirken kayıt silinmiş
  const { kanal, mesaj } = await mesajiBul(client, son);
  await mesaj?.edit(kart(son)).catch(() => {});
  await duyur(kanal, son, kazananlar);
  return son;
}

// Aynı çekiliş için işleri sıraya koyar: iki eşzamanlı /cekilis yeniden aynı kişiyi seçmesin
const sirada = new Map();
function sirayla(id, is) {
  const sonraki = (sirada.get(id) ?? Promise.resolve()).then(is, is);
  sirada.set(id, sonraki);
  const temizle = () => sirada.get(id) === sonraki && sirada.delete(id);
  sonraki.then(temizle, temizle);
  return sonraki;
}

// Biten çekilişte daha önce kazanmamış katılımcılar arasından yeniden seçer
function yenidenCek(client, id, adet) {
  return sirayla(id, async () => {
    const kayit = bul(id);
    if (!kayit?.bitti) return null;
    const guild = client.guilds.cache.get(kayit.sunucuId);
    const adaylar = kayit.katilanlar.filter((k) => !kayit.kazananlar.includes(k));
    const yeni = guild ? await sec(guild, adaylar, adet, kayit.gerekenRol) : [];
    const son = guncelle(id, (c) => c.kazananlar.push(...yeni.filter((k) => !c.kazananlar.includes(k))));
    if (!son) return null; // Seçim sürerken kayıt silinmiş
    const { kanal, mesaj } = await mesajiBul(client, son);
    await mesaj?.edit(kart(son)).catch(() => {});
    await duyur(kanal, son, yeni, true);
    return yeni;
  });
}

// Süren çekilişi kimseyi seçmeden kaldırır. Çekiliş yoksa ya da bitmişse (kazananlar duyurulmuş;
// "iptal edildi" diye yeniden etiketlenmez) null döndürür.
async function iptal(client, id) {
  const sunucuId = dizin().get(id);
  const kayitlar = sunucuId ? okuListe(sunucuId) : [];
  const kayit = kayitlar.find((c) => c.id === id);
  if (!kayit || kayit.bitti) return null;
  clearTimeout(zamanlayicilar.get(id));
  zamanlayicilar.delete(id);
  yazListe(sunucuId, kayitlar.filter((c) => c.id !== id));
  yerler.delete(id);
  const { mesaj } = await mesajiBul(client, kayit);
  await mesaj?.edit({ embeds: [kart(kayit).embeds[0].setTitle('🚫 Çekiliş iptal edildi').setColor(0x99aab5).setFooter(null)], components: [] }).catch(() => {});
  return kayit;
}

function kur(client, c) {
  clearTimeout(zamanlayicilar.get(c.id));
  zamanlayicilar.set(
    c.id,
    setTimeout(() => {
      // Zamanlayıcının içinde yakalanmayan bir hata botu bütün sunucularda kapatır
      bitir(client, c.id).catch((hata) => console.error(`Çekiliş bitirilemedi (${c.id}):`, hataMetni(hata)));
    }, Math.max(c.bitis - Date.now(), 0)),
  );
}

// Saklama süresi geçen bitmiş çekilişler atılır; kayıt sayısı sınırı aşıyorsa en eski bitenler de
function guncelleri(kayitlar, sinir = KAYIT_SINIRI) {
  const kalan = kayitlar.filter((c) => !c.bitti || Date.now() - c.bitis < SAKLAMA);
  const fazla = kalan.length - sinir;
  if (fazla <= 0) return kalan;
  const atilacak = new Set(kalan.filter((c) => c.bitti).sort((a, b) => a.bitis - b.bitis).slice(0, fazla));
  return kalan.filter((c) => !atilacak.has(c));
}

// Sunucunun kayıtlarını budayıp yazar; atılanlar dizinden de çıkar
function budaVeYaz(sunucuId, eski, yeni) {
  yazListe(sunucuId, yeni);
  for (const c of eski) if (!yeni.includes(c)) yerler.delete(c.id);
}

function ekle(client, kayit) {
  const eski = liste(kayit.sunucuId);
  // Yeni kayda yer açılır
  budaVeYaz(kayit.sunucuId, eski, [...guncelleri(eski, KAYIT_SINIRI - 1), kayit]);
  yerler.set(kayit.id, kayit.sunucuId);
  kur(client, kayit);
}

// Bot açıldığında süren çekilişleri yeniden kurar
function hepsiniYukle(client) {
  for (const sunucuId of new Set(dizin().values())) {
    const eski = okuListe(sunucuId);
    const kalan = guncelleri(eski);
    if (kalan.length !== eski.length) budaVeYaz(sunucuId, eski, kalan);
    for (const c of kalan) if (!c.bitti) kur(client, c);
  }
}

// Karttaki katılımcı sayısını günceller. Her tıklamada mesaj düzenlenmesin diye çekiliş başına en sık
// KART_ARALIGI'nda bir yapılır; aradaki tıklamalar sürenin sonunda tek düzenlemeyle yansır.
const kartSonu = new Map(); // çekiliş kimliği → son düzenleme zamanı
const kartBekleyen = new Map(); // çekiliş kimliği → bekleyen düzenlemenin zamanlayıcısı
function kartiYenile(mesaj, id) {
  if (kartBekleyen.has(id)) return;
  const yenile = () => {
    kartBekleyen.delete(id);
    kartSonu.set(id, Date.now());
    if (kartSonu.size > 1000) for (const [k, zaman] of kartSonu) if (Date.now() - zaman > KART_ARALIGI) kartSonu.delete(k);
    let c = null;
    try {
      c = bul(id);
    } catch (hata) {
      console.error('Çekiliş kartı yenilenemedi:', hata.message); // Zamanlayıcıdaki hata bütün botu kapatırdı
      return;
    }
    // Bitmişse kartı bitir() zaten yazdı
    if (c && !c.bitti) Promise.resolve().then(() => mesaj.edit(kart(c))).catch(() => {});
  };
  const kalan = (kartSonu.get(id) ?? 0) + KART_ARALIGI - Date.now();
  if (kalan <= 0) return yenile();
  const zamanlayici = setTimeout(yenile, kalan);
  zamanlayici.unref(); // Yalnızca görünümü günceller; botun kapanmasını bekletmesin
  kartBekleyen.set(id, zamanlayici);
}

// index.js, customId'si "ck:" ile başlayan etkileşimleri buraya yönlendirir.
async function etkilesim(interaction) {
  if (!interaction.isButton() || interaction.customId !== DUGME) return;
  const cevapla = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  const anahtar = `${interaction.guildId}:${interaction.user.id}`;
  if (tiklama.bekle(anahtar)) return cevapla('⏳ Biraz yavaş; bir saniye sonra yeniden dene.');
  tiklama.isaretle(anahtar);

  const kayit = bul(interaction.message.id);
  if (!kayit || kayit.bitti) return cevapla('❌ Bu çekiliş bitti.');
  if (kayit.gerekenRol && !interaction.member.roles.cache.has(kayit.gerekenRol)) {
    return cevapla(`❌ Bu çekilişe katılmak için <@&${kayit.gerekenRol}> rolün olmalı.`);
  }

  let durum;
  guncelle(kayit.id, (c) => {
    if (c.katilanlar.includes(interaction.user.id)) {
      c.katilanlar = c.katilanlar.filter((k) => k !== interaction.user.id);
      durum = 'cikti';
    } else if (c.katilanlar.length >= KATILIMCI_SINIRI) {
      durum = 'dolu';
    } else {
      c.katilanlar.push(interaction.user.id);
      durum = 'katildi';
    }
  });
  if (durum === 'dolu') return cevapla(`❌ Çekiliş dolu (en fazla ${KATILIMCI_SINIRI} kişi).`);
  if (durum) kartiYenile(interaction.message, kayit.id);
  return cevapla(durum === 'katildi' ? '🎉 Çekilişe katıldın. Bol şans!' : '👋 Çekilişten çekildin.');
}

module.exports = { SUNUCU_BASI_SINIR, KAYIT_SINIRI, KATILIMCI_SINIRI, EN_UZUN, kart, bul, liste, suren, yerAyir, ekle, bitir, yenidenCek, iptal, hepsiniYukle, etkilesim };
