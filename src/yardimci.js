const { ApplicationCommandPermissionType, ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits, PermissionsBitField, escapeMarkdown } = require('discord.js');
const { gunlukGonder } = require('./gunluk');

// Komutu kullanan kişi bu üyeye işlem yapabilir mi? Yapamazsa sebebini döndürür.
function mudahaleEngeli(interaction, uye) {
  if (!uye) return null; // Üye sunucuda değil (ör. kimlikle yasaklama); rol denetimi gerekmez
  if (uye.id === interaction.user.id) return 'Kendine işlem yapamazsın.';
  if (uye.id === interaction.client.user.id) return 'Bana işlem yapamazsın.';
  if (uye.id === interaction.guild.ownerId) return 'Sunucu sahibine işlem yapılamaz.';

  const sahipMi = interaction.user.id === interaction.guild.ownerId;
  if (!sahipMi && interaction.member.roles.highest.comparePositionTo(uye.roles.highest) <= 0) {
    return 'Bu üyenin rolü seninkiyle aynı veya daha yüksek.';
  }
  if (!uye.manageable) {
    return 'Bu üyenin rolü benim rolümden yüksek. Bot rolünü rol listesinde yukarı taşı.';
  }
  return null;
}

// Bot bu kanala yazabiliyor mu? Yazamıyorsa mesajlar sessizce kaybolur; bu yüzden en baştan söylenir.
function yazabilirMi(kanal, ekIzinler = []) {
  const izinler = kanal.permissionsFor(kanal.guild.members.me);
  return izinler?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, ...ekIzinler]) ?? false;
}

// Komutu kullanan kişi bu kanalı görüp oraya yazabiliyor mu? Bot üzerinden, kendi yazamadığı bir kanala
// (ör. duyuru kanalı) mesaj attıramasın diye kullanılır (VGR-41, VGR-45).
// Konularda (thread) Discord, Mesaj Gönder yerine Konularda Mesaj Gönder iznine bakar.
function kullaniciYazabilirMi(interaction, kanal) {
  const izinler = kanal?.permissionsFor?.(interaction.member);
  const gonder = kanal?.isThread?.() ? PermissionFlagsBits.SendMessagesInThreads : PermissionFlagsBits.SendMessages;
  return izinler?.has([PermissionFlagsBits.ViewChannel, gonder]) ?? false;
}

// Moderasyon işlemini log kanalına yazar (ayarlanmışsa).
// hedef ve sebep isteğe bağlıdır (ör. /temizle'de ikisi de yok).
async function logGonder(guild, { baslik, renk, hedef, yetkili, sebep, ek }) {
  const embed = new EmbedBuilder().setTitle(baslik).setColor(renk);
  if (hedef) embed.addFields({ name: 'Kullanıcı', value: `${hedef} (${hedef.id})` });
  embed.addFields({ name: 'Yetkili', value: `${yetkili}` });
  if (sebep) embed.addFields({ name: 'Sebep', value: sebep });
  if (ek) embed.addFields(ek);

  await gunlukGonder(guild, 'moderasyon', embed);
}

// Yeni gelen herkese kendiliğinden verilmemesi gereken, yönetim yetkisi taşıyan izinler
const YONETIM_IZINLERI = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageWebhooks,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.ManageThreads,
  PermissionFlagsBits.ManageNicknames,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.MuteMembers,
  PermissionFlagsBits.DeafenMembers,
  PermissionFlagsBits.MoveMembers,
  PermissionFlagsBits.MentionEveryone,
  PermissionFlagsBits.ViewAuditLog,
];
const yonetimRolu = (rol) => rol.permissions.any(YONETIM_IZINLERI);

// Bu rol bot üzerinden üyelere verilebilir mi (oto rol, rol menüsü)? Verilemezse sebebini döndürür.
// Rolü bot verir; bu yüzden komutu kullanan kişinin o rolü kendisinin de verebiliyor olması
// gerekir. Yoksa yalnızca Sunucuyu Yönet yetkisi olan biri, kendi veremeyeceği bir rolü
// (ör. moderatör rolünü) yeni gelen herkese, yani kendi ikinci hesabına da verdirebilir.
// kime: rolü kimin alacağı ("Yeni gelen herkese"); amac: cümle başı, "Oto rol yapabilmen" gibi.
function rolVermeEngeli(interaction, rol, { kime, amac }) {
  const { guild, member } = interaction;
  if (rol.managed || rol.id === guild.id) return 'Bu rol bot tarafından verilemez.';
  if (yonetimRolu(rol)) {
    return `Bu rol yönetim yetkisi taşıyor (ör. üye atma, mesaj ya da rol yönetme). ${kime} verilmesi güvenli değil; yetkisiz bir rol seç.`;
  }
  if (rol.position >= guild.members.me.roles.highest.position) {
    return 'Bu rol benim rolümden yüksek. Bot rolünü rol listesinde bu rolün üstüne taşı.';
  }
  const sahipMi = interaction.user.id === guild.ownerId;
  if (!sahipMi && (!member.permissions.has(PermissionFlagsBits.ManageRoles) || rol.position >= member.roles.highest.position)) {
    return `Bu rolü sen de veremiyorsun. ${amac} için Rolleri Yönet yetkin olmalı ve rol senin en yüksek rolünden aşağıda olmalı.`;
  }
  return null;
}
const otoRolEngeli = (interaction, rol) => rolVermeEngeli(interaction, rol, { kime: 'Yeni gelen herkese', amac: 'Oto rol yapabilmen' });

// Oto rolü yeni üyeye verir. Rol ayarlandıktan sonra ona yönetim yetkisi eklenmişse vermez;
// sessizce durmasın diye kayda ve log kanalına (en sık saatte bir) uyarı yazar.
const otoRolUyarisi = beklemeSayaci(60 * 60_000);
async function otoRolVer(uye, rolId) {
  const rol = uye.guild.roles.cache.get(rolId);
  if (!rol) return; // Rol silinmiş
  if (!yonetimRolu(rol)) {
    await uye.roles.add(rol).catch((h) => console.error('Oto rol verilemedi:', h.message));
    return;
  }
  if (otoRolUyarisi.bekle(uye.guild.id)) return;
  otoRolUyarisi.isaretle(uye.guild.id);
  console.error(`Oto rol verilmedi (${uye.guild.id}): rol yönetim yetkisi taşıyor`);
  await gunlukGonder(
    uye.guild,
    'uyeler',
    new EmbedBuilder()
      .setTitle('⚠️ Oto rol verilmiyor')
      .setColor(0xfee75c)
      .setDescription(`${rol} rolü yönetim yetkisi taşıdığı için yeni gelenlere verilmiyor. Rolün yetkilerini kaldır ya da \`/ayarla hosgeldin oto-rol:\` ile başka bir rol seç.`),
  );
}

// Komutun bildirdiği yetki, komutu kullanan kişide var mı? Bu denetimi normalde Discord yapar,
// ama sunucu yöneticileri kuralı Sunucu Ayarları → Entegrasyonlar bölümünden gevşetebilir.
// "kesinYetki" işaretli komutlarda bot yetkiyi ayrıca kendisi de denetler (bkz. index.js).
function komutYetkisiVar(interaction, komut) {
  const gereken = komut.data.toJSON().default_member_permissions;
  return !gereken || Boolean(interaction.memberPermissions?.has(BigInt(gereken)));
}

// Yetkilerin Discord'daki Türkçe adları (komutların istediği yetkiler ve botun gereken izinleri)
const YETKI_ADLARI = {
  Administrator: 'Yönetici',
  ManageGuild: 'Sunucuyu Yönet',
  ManageRoles: 'Rolleri Yönet',
  ManageChannels: 'Kanalları Yönet',
  ManageMessages: 'Mesajları Yönet',
  BanMembers: 'Üyeleri Yasakla',
  KickMembers: 'Üyeleri At',
  ModerateMembers: 'Üyelere Zaman Aşımı Uygula',
  ViewAuditLog: 'Denetim Kaydını Görüntüle',
  ViewChannel: 'Kanalları Görüntüle',
  SendMessages: 'Mesaj Gönder',
  SendMessagesInThreads: 'Konularda Mesaj Gönder',
  CreatePublicThreads: 'Herkese Açık Konular Oluştur',
  CreatePrivateThreads: 'Özel Konular Oluştur',
  EmbedLinks: 'Bağlantı Yerleştir',
  AttachFiles: 'Dosya Ekle',
  AddReactions: 'Tepki Ekle',
  ReadMessageHistory: 'Mesaj Geçmişini Oku',
  MentionEveryone: '@everyone, @here ve Tüm Rollerden Bahset',
  Connect: 'Bağlan',
  Speak: 'Konuş',
  Stream: 'Video',
  MoveMembers: 'Üyeleri Taşı',
};
// false: Yönetici yetkisi bütün yetkileri içeriyor sayılmasın, yalnızca istenen yazılsın
const yetkiAdlari = (bitler) => new PermissionsBitField(BigInt(bitler)).toArray(false).map((ad) => YETKI_ADLARI[ad] ?? ad);

// Yetkisi yetmeyen kişiye gösterilen cevap; hangi yetkinin gerektiğini adıyla söyler
function yetkiEksikMetni(komut) {
  const gereken = komut.data.toJSON().default_member_permissions;
  return gereken ? `❌ Bu komut **${yetkiAdlari(gereken).join(', ')}** yetkisi ister.` : '❌ Bu komutu kullanmak için gereken yetkin yok.';
}

// --- Entegrasyonlar'daki komut kısıtlamaları (VGR-31, VGR-53) ---
// Sunucu yöneticileri Sunucu Ayarları → Entegrasyonlar bölümünden bir komutu belirli rollere, kişilere
// ya da kanallara kapatabilir. Discord bu kuralları yalnızca komut yazılınca uygular; komutu başka bir
// yoldan (/yardim paneli, /sor cevabını yanıtlama) çalıştırırken aynı kuralları bot uygular.

// Komut adı → Discord'daki komut kimliği. Alınamazsa boş döner ve bir dahaki sefere yeniden denenir.
// Discord etkileşime 3 saniye içinde cevap bekler. Kural ve kimlik okumaları bundan uzun sürerse beklenmez:
// o anki istek "okunamadı" sayılır (yönetici olmayanlara kapalı), okuma arka planda sürer ve sonucu saklanır.
const OKUMA_BEKLEME = 1500;
const enFazlaBekle = (soz) => Promise.race([soz, new Promise((coz) => setTimeout(coz, OKUMA_BEKLEME).unref?.())]);
// Süren okuma ve son başarısız okumanın zamanı istemci başına tutulur: aynı anda gelen istekler tek okumayı
// paylaşır, hata üst üste her tıklamada yeniden denenmez.
const kimlikDurumu = new WeakMap(); // istemci → { okuma, hataZamani }
async function komutKimlikleri(client) {
  if (client.komutKimlikleri) return client.komutKimlikleri;
  const durum = kimlikDurumu.get(client) ?? { okuma: null, hataZamani: 0 };
  kimlikDurumu.set(client, durum);
  if (!durum.okuma && Date.now() - durum.hataZamani > ENTEGRASYON_HATA_SURESI) {
    durum.okuma = Promise.resolve()
      .then(() => client.application.commands.fetch())
      .then((yuklu) => {
        client.komutKimlikleri = new Map(yuklu.map((k) => [k.name, k.id]));
      })
      .catch((hata) => {
        durum.hataZamani = Date.now();
        console.error('Komut kimlikleri okunamadı:', hataMetni(hata));
      })
      .finally(() => {
        durum.okuma = null;
      });
  }
  if (durum.okuma) await enFazlaBekle(durum.okuma);
  return client.komutKimlikleri ?? new Map();
}

// Kurallar bu kişiye bu kanalda komutu yasaklıyor mu? Discord'un sırasıyla değerlendirilir:
// komuta özel kural, uygulama geneli kuraldan önce gelir. Kanalda: o kanalın kuralı, yoksa "tüm
// kanallar" kuralı. Kişide: kendi kuralı, yoksa rollerinin kuralları (biri izin veriyorsa izinli), yoksa
// @everyone kuralı. Kanal ya da kişi tarafından biri yasaklıyorsa komut kapalıdır.
// kurallar: komut kimliği (uygulama geneli için uygulama kimliği) → [{ id, type, permission }]
// İzin veren kural komutun kendi yetkisini aşmaya yaramaz; o ayrıca denetlenir (bkz. komutYetkisiVar).
function entegrasyonKuraliIzinli(kurallar, { komutId, uygulamaId, guildId, kanalId, kullaniciId, rolIdleri = [] }) {
  const { Role, User, Channel } = ApplicationCommandPermissionType;
  // "Tüm kanallar" kuralının kimliği: sunucu kimliği - 1
  const tumKanallar = /^\d+$/.test(String(guildId)) ? String(BigInt(guildId) - 1n) : null;
  const bul = (liste, tur, id) => (id == null ? undefined : liste.find((k) => k.type === tur && k.id === id));
  const kanalKarari = (liste) => (bul(liste, Channel, kanalId) ?? bul(liste, Channel, tumKanallar))?.permission;
  const kisiKarari = (liste) => {
    const kisi = bul(liste, User, kullaniciId);
    if (kisi) return kisi.permission;
    const roller = liste.filter((k) => k.type === Role && k.id !== guildId && rolIdleri.includes(k.id));
    if (roller.length) return roller.some((k) => k.permission);
    return bul(liste, Role, guildId)?.permission;
  };
  const komutaOzel = kurallar.get(komutId) ?? [];
  const genel = kurallar.get(uygulamaId) ?? [];
  return [kanalKarari, kisiKarari].every((karar) => (karar(komutaOzel) ?? karar(genel)) !== false);
}

// Sunucu başına son okunan kurallar. Okunamadıysa kurallar null olur ve daha kısa süre saklanır.
const ENTEGRASYON_SURESI = 60_000;
const ENTEGRASYON_HATA_SURESI = 10_000;
const entegrasyonOnbellegi = new Map();
const kuralOkumalari = new Map(); // sunucu kimliği → süren okuma (aynı anda gelen istekler paylaşır)
const entegrasyonOnbelleginiSil = (guildId) => (guildId ? entegrasyonOnbellegi.delete(guildId) : entegrasyonOnbellegi.clear());

// Sunucunun komut kurallarını (ve komut kimliklerini) okur; bot jetonuyla okunabilir. Sonuç kısa süre saklanır.
async function entegrasyonIzinleriniYukle(client, guild) {
  if (!client || !guild?.id) return;
  await komutKimlikleri(client);
  const eski = entegrasyonOnbellegi.get(guild.id);
  if (eski && Date.now() - eski.zaman < (eski.kurallar ? ENTEGRASYON_SURESI : ENTEGRASYON_HATA_SURESI)) return;
  let okuma = kuralOkumalari.get(guild.id);
  if (!okuma) {
    okuma = Promise.resolve()
      .then(() => guild.commands.permissions.fetch())
      .catch((hata) => {
        console.error(`Komut izinleri okunamadı (${guild.id}):`, hataMetni(hata));
        return null;
      })
      .then((kurallar) => {
        entegrasyonOnbellegi.set(guild.id, { zaman: Date.now(), kurallar });
      })
      .finally(() => kuralOkumalari.delete(guild.id));
    kuralOkumalari.set(guild.id, okuma);
  }
  await enFazlaBekle(okuma);
}

// Entegrasyonlar kuralları bu kişinin komutu bu kanalda kullanmasına izin veriyor mu? Son okunan kurallara
// bakar (önce entegrasyonIzinleriniYukle çağrılmalı). Yönetici yetkisi olanlar kurallardan etkilenmez.
// Kurallar ya da komutun kimliği okunamadıysa izin verilmez.
// kim: { client, guild, uye, kanal, izinler } · uye: GuildMember · izinler: kişinin yetkileri
function entegrasyonIzniVar({ client, guild, uye, kanal, izinler }, komutAdi) {
  if (izinler?.has(PermissionFlagsBits.Administrator)) return true;
  const kurallar = guild?.id ? entegrasyonOnbellegi.get(guild.id)?.kurallar : null;
  const komutId = client?.komutKimlikleri?.get(komutAdi);
  const kullaniciId = uye?.id ?? uye?.user?.id;
  if (!kurallar || !komutId || !kullaniciId || !kanal?.id) return false;
  const roller = uye.roles?.cache ? [...uye.roles.cache.keys()] : Array.isArray(uye.roles) ? uye.roles : [];
  return entegrasyonKuraliIzinli(kurallar, {
    komutId,
    uygulamaId: client.application?.id ?? client.user?.id,
    guildId: guild.id,
    // Konularda üst kanalın kuralı geçerlidir
    kanalId: (kanal?.isThread?.() ? kanal.parentId : kanal?.id) ?? null,
    kullaniciId,
    rolIdleri: roller,
  });
}

// Kuralları okuyup denetler; okunamadıysa izin verilmez
async function komutKullanabilir(kim, komutAdi) {
  await entegrasyonIzinleriniYukle(kim.client, kim.guild);
  return entegrasyonIzniVar(kim, komutAdi);
}

// hepsi: { [sunucuId]: [kayıtlar] }. Bu sunucunun sahibine ait bütün sunuculardaki kayıt sayısını
// döndürür. Bot herkese açıkken, birkaç sunucusu olan tek kişi bütün sunucuların paylaştığı
// kapasiteyi (ör. toplam haber kaynağı sayısı) tek başına dolduramasın diye kullanılır.
function sahibinToplami(client, hepsi, sunucuId) {
  const sahip = client?.guilds.cache.get(sunucuId)?.ownerId;
  if (!sahip) return 0;
  return Object.entries(hepsi).reduce(
    (toplam, [id, kayitlar]) => toplam + (client.guilds.cache.get(id)?.ownerId === sahip ? kayitlar.length : 0),
    0,
  );
}

// Bildirimlerde etiketlenecek rolü seçen kişi o rolü kendisi de etiketleyebiliyor olmalı;
// yoksa kendi etiketleyemediği bir rolü bot üzerinden etiketletmiş olur.
function etiketEngeli(interaction, rol) {
  if (rol.mentionable || interaction.memberPermissions?.has(PermissionFlagsBits.MentionEveryone)) return null;
  return `${rol} rolünü etiketleme yetkin yok. Rol ayarlarından "Bu rolden herkesin bahsetmesine izin ver" seçeneğini aç ya da başka bir rol seç.`;
}

// Dışarıdan gelen metin (haber özeti, gönderi açıklaması) kart içinde [yazı](adres) biçiminde
// gizli bağlantı oluşturamasın
const baglantisiz = (metin) => metin.replace(/\]\(/g, ']\\(');

// Dışarıdan gelen ad (haber kaynağı, yayıncı, Instagram hesabı) cevapta ya da [ad](adres) içinde
// biçimlendirme ve gizli bağlantı oluşturamasın. escapeMarkdown tek başına [yazı](adres) yazımını kaçırmaz;
// Sıra önemlidir: escapeMarkdown sonra yapılırsa baglantisiz'in eklediği \ de kaçırılır ve metinde görünür.
const duzAd = (ad) => baglantisiz(escapeMarkdown(String(ad)));

// Hatanın kayda yazılacak hali. Hata nesnesinin tamamı yazılmaz: Discord hatalarında
// gönderilen isteğin gövdesi, yani kullanıcının yazdığı metin (ör. yasaklama sebebi) de bulunur.
const hataMetni = (hata) => hata?.stack ?? String(hata);

// Komut ya da işlem hata verdiğinde kullanıcıya gösterilen cevap
const GENEL_HATA = '❌ Bir şeyler ters gitti. Botun bu kanalda gerekli izinleri olduğundan emin ol ve biraz sonra yeniden dene.';
// duzenle: komut cevabı ertelediyse (deferReply) "düşünüyor…" mesajı asılı kalmasın diye o mesaj hata
// metniyle değiştirilir. Düğme ve menülerde kullanılmaz: orada ertelenen cevap, düğmenin durduğu mesajdır.
async function hataCevapla(interaction, { duzenle = false } = {}) {
  if (duzenle && interaction.deferred && !interaction.replied) {
    const duzenlendi = await interaction.editReply({ content: GENEL_HATA }).then(() => true, () => false);
    if (duzenlendi) return;
  }
  const cevap = { content: GENEL_HATA, flags: MessageFlags.Ephemeral };
  if (interaction.replied || interaction.deferred) await interaction.followUp(cevap).catch(() => {});
  else await interaction.reply(cevap).catch(() => {});
}

// --- Bot sunucuya eklenince gönderilen karşılama kartı (KD-01) ---
// Davet bağlantısının istediği izinler (bkz. site.js); eksik olanlar kartta listelenir
const GEREKEN_IZINLER = [
  'ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles', 'AddReactions', 'ReadMessageHistory', 'ManageMessages',
  'KickMembers', 'BanMembers', 'ModerateMembers', 'ManageRoles', 'ManageChannels', 'ViewAuditLog', 'MentionEveryone',
  'CreatePublicThreads', 'CreatePrivateThreads', 'SendMessagesInThreads', 'Connect', 'Speak', 'Stream', 'MoveMembers',
];
const eksikIzinler = (guild) => {
  const bende = guild.members.me?.permissions;
  return GEREKEN_IZINLER.filter((ad) => !bende?.has(PermissionFlagsBits[ad])).map((ad) => YETKI_ADLARI[ad] ?? ad);
};

function karsilamaMetni(guild) {
  const eksik = eksikIzinler(guild);
  return [
    '👋 **Voyager\'ı eklediğin için teşekkürler!**',
    'Başlamak için `/yardim` yaz ve **🚀 Başlangıç**\'ı seç; kurulum adımları orada. Komut yazmana gerek yok: işlerini aynı panelin menülerinden yapabilirsin.',
    '',
    eksik.length
      ? `⚠️ Şu izinlerim eksik, bazı özellikler çalışmayabilir: **${eksik.join(', ')}**. Sunucu Ayarları → Roller → Voyager bölümünden açabilirsin.`
      : '✅ Gereken bütün izinlerim var.',
  ].join('\n');
}

// Kartı sistem kanalına, yazamıyorsa yazabildiği ilk metin kanalına gönderir. Hiçbir durumda hata fırlatmaz.
// Discord, bağlantı kopup yeniden kurulunca eski sunucular için de "eklendi" olayı gönderebilir; bu yüzden
// yalnızca bot sunucuya az önce katıldıysa gönderilir.
const YENI_KATILIM = 5 * 60_000;
async function karsilamaGonder(guild) {
  try {
    if (Date.now() - (guild.joinedTimestamp ?? 0) > YENI_KATILIM) return null;
    const yazilabilir = (k) => Boolean(k) && yazabilirMi(k);
    const kanal = yazilabilir(guild.systemChannel)
      ? guild.systemChannel
      : [...guild.channels.cache.values()]
          .filter((k) => k.type === ChannelType.GuildText)
          .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0))
          .find(yazilabilir);
    if (!kanal) return null;
    const metin = karsilamaMetni(guild);
    // Bağlantı Yerleştir izni yoksa kart görünmez; o durumda düz yazı gönderilir
    const kartli = kanal.permissionsFor(guild.members.me)?.has(PermissionFlagsBits.EmbedLinks);
    const icerik = kartli ? { embeds: [new EmbedBuilder().setColor(0x5865f2).setDescription(metin)] } : { content: metin };
    await kanal.send({ ...icerik, allowedMentions: { parse: [] } });
    return kanal;
  } catch (hata) {
    console.error(`Karşılama kartı gönderilemedi (${guild?.id}):`, hataMetni(hata));
    return null;
  }
}

// Bir işlemin sunucu ya da kişi başına ne sıklıkla yapılabileceğini izler (bellekte tutulur,
// bot yeniden başlayınca sıfırlanır). bekle(anahtar): beklenecek milisaniye, serbestse 0.
function beklemeSayaci(aralik) {
  const sonlar = new Map();
  return {
    bekle: (anahtar) => Math.max((sonlar.get(anahtar) ?? 0) + aralik - Date.now(), 0),
    isaretle(anahtar) {
      sonlar.set(anahtar, Date.now());
      if (sonlar.size > 5000) {
        for (const [a, zaman] of sonlar) if (Date.now() - zaman > aralik) sonlar.delete(a);
      }
    },
  };
}

// "<t:...:R>" Discord'da "5 dakika içinde" gibi canlı bir sayaç gösterir
const neZaman = (ms) => `<t:${Math.ceil((Date.now() + ms) / 1000)}:R>`;

// Dakikayı okunur süreye çevirir: 1440 → "1 gün", 120 → "2 saat", 90 → "90 dakika"
function sureMetni(dakika) {
  if (dakika > 0 && dakika % 1440 === 0) return `${dakika / 1440} gün`;
  if (dakika > 0 && dakika % 60 === 0) return `${dakika / 60} saat`;
  return `${dakika} dakika`;
}

module.exports = {
  mudahaleEngeli, logGonder, yazabilirMi, kullaniciYazabilirMi, rolVermeEngeli, otoRolEngeli, otoRolVer, yonetimRolu, komutYetkisiVar, etiketEngeli,
  baglantisiz, duzAd, hataMetni, beklemeSayaci, neZaman, sureMetni, sahibinToplami,
  YETKI_ADLARI, yetkiAdlari, yetkiEksikMetni, GENEL_HATA, hataCevapla,
  komutKimlikleri, entegrasyonKuraliIzinli, entegrasyonIzinleriniYukle, entegrasyonIzniVar, entegrasyonOnbelleginiSil, komutKullanabilir,
  eksikIzinler, karsilamaMetni, karsilamaGonder,
};
