const { SlashCommandBuilder, PermissionFlagsBits, InteractionContextType, EmbedBuilder, MessageFlags, RESTJSONErrorCodes } = require('discord.js');
const { mudahaleEngeli, logGonder, sureMetni } = require('../yardimci');
const { onayIste } = require('../onay');
const uyari = require('../uyari');

const RENK = 0xfee75c;
const LISTE_SINIRI = 15; // /uyari liste en son bu kadar uyarıyı gösterir
const SEBEP_SINIRI = 200; // Listede sebebin gösterilen en fazla uzunluğu (tamamı log kanalında durur)

const kullaniciSecenegi = (aciklama) => (o) => o.setName('kullanici').setDescription(aciklama).setRequired(true);

// Kural eşiğe gelince uygulanan işlem. Sonucu okunur metin olarak döndürür.
async function kuraliUygula(interaction, uye, kural) {
  const { ad, yetki } = uyari.ISLEMLER[kural.islem];
  if (!interaction.memberPermissions?.has(yetki)) {
    return `${ad} uygulanmadı: bunun için senin de bu yetkiye sahip olman gerekir. Yetkisi olan biri elle uygulamalı.`;
  }
  const sebep = `${interaction.user.tag}: ${kural.esik}. uyarı (otomatik)`;
  try {
    if (kural.islem === 'sustur') {
      if (!uye.moderatable) return 'Susturma uygulanamadı: bu üyeyi susturamıyorum.';
      await uye.timeout(kural.dakika * 60_000, sebep);
      return `Üye ${sureMetni(kural.dakika)} susturuldu.`;
    }
    if (kural.islem === 'at') {
      if (!uye.kickable) return 'Atma uygulanamadı: bu üyeyi atamıyorum.';
      await uye.kick(sebep);
      return 'Üye sunucudan atıldı.';
    }
    if (!uye.bannable) return 'Yasaklama uygulanamadı: bu üyeyi yasaklayamıyorum.';
    await interaction.guild.members.ban(uye.id, { reason: sebep });
    return 'Üye yasaklandı.';
  } catch (hata) {
    console.error(`Uyarı kuralı uygulanamadı (${interaction.guildId}):`, hata.message);
    return `${ad} uygulanamadı (Discord isteği reddetti).`;
  }
}

async function ver(interaction) {
  const hedef = interaction.options.getUser('kullanici', true);
  const sebep = interaction.options.getString('sebep', true);
  const uye = await interaction.guild.members.fetch(hedef.id).catch(() => null);
  if (!uye) return interaction.reply({ content: '❌ Bu kullanıcı sunucuda değil.', flags: MessageFlags.Ephemeral });
  if (hedef.bot) return interaction.reply({ content: '❌ Botlara uyarı verilmez.', flags: MessageFlags.Ephemeral });
  const engel = mudahaleEngeli(interaction, uye);
  if (engel) return interaction.reply({ content: `❌ ${engel}`, flags: MessageFlags.Ephemeral });

  // Discord yanıtı 3 saniye içinde bekler; işlem uzun sürerse "Uygulama yanıt vermedi" hatası çıkmasın
  await interaction.deferReply();
  const liste = uyari.ekle(interaction.guildId, hedef.id, { id: interaction.id, sebep, yetkiliId: interaction.user.id, zaman: Date.now() });
  const sayi = liste.length;

  // Üyeye atılmadan ya da yasaklanmadan önce haber verilir; sonrasında botla ortak sunucusu kalmaz.
  // Üye özel mesajları kapatmışsa gönderilemez.
  const ulasti = await hedef
    .send({ content: `⚠️ **${interaction.guild.name}** sunucusunda uyarı aldın (toplam ${sayi}).\nSebep: ${sebep}`, allowedMentions: { parse: [] } })
    .then(() => true, () => false);

  const kural = uyari.tetiklenen(interaction.guildId, sayi);
  const sonuc = kural ? await kuraliUygula(interaction, uye, kural) : null;

  await interaction.editReply({
    content: [
      `⚠️ **${hedef.tag}** uyarıldı (toplam ${sayi} uyarı). Sebep: ${sebep}`,
      sonuc && `🤖 Otomatik işlem (${uyari.kuralMetni(kural)}): ${sonuc}`,
      !ulasti && 'ℹ️ Üyeye özel mesaj gönderilemedi (özel mesajları kapalı olabilir).',
    ]
      .filter(Boolean)
      .join('\n'),
    // Sebebi moderatör yazar; içindeki etiketler kimseye bildirim göndermesin
    allowedMentions: { parse: [] },
  });
  await logGonder(interaction.guild, {
    baslik: 'Üye uyarıldı',
    renk: RENK,
    hedef,
    yetkili: interaction.user,
    sebep,
    ek: [{ name: 'Uyarı sayısı', value: String(sayi) }, ...(sonuc ? [{ name: 'Otomatik işlem', value: sonuc }] : [])],
  });
}

function liste(interaction) {
  const hedef = interaction.options.getUser('kullanici', true);
  const kayitlar = uyari.uyarilar(interaction.guildId, hedef.id);
  if (!kayitlar.length) return interaction.reply({ content: `✅ **${hedef.tag}** hiç uyarı almamış.`, flags: MessageFlags.Ephemeral });

  // En yeniden geriye doğru: en fazla LISTE_SINIRI uyarı, kart açıklamasının sınırına (4096 karakter) sığdığı kadar
  const satirlar = [];
  let uzunluk = 0;
  for (let i = kayitlar.length - 1; i >= 0 && satirlar.length < LISTE_SINIRI; i--) {
    const k = kayitlar[i];
    const sebep = k.sebep.length > SEBEP_SINIRI ? `${k.sebep.slice(0, SEBEP_SINIRI - 1)}…` : k.sebep;
    const satir = `**${i + 1}.** ${sebep}\n-# <@${k.yetkiliId}> · <t:${Math.floor(k.zaman / 1000)}:R>`;
    if (uzunluk + satir.length + 1 > 4000) break;
    satirlar.unshift(satir);
    uzunluk += satir.length + 1;
  }
  const embed = new EmbedBuilder()
    .setTitle(`⚠️ ${hedef.tag} · ${kayitlar.length} uyarı`)
    .setColor(RENK)
    .setDescription(satirlar.join('\n'))
    .setFooter({ text: satirlar.length < kayitlar.length ? `Son ${satirlar.length} uyarı gösteriliyor. Silmek için /uyari sil.` : 'Silmek için /uyari sil.' });
  return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
}

// Uyarı silmede kim engellenir: kendisi, sunucu sahibi ve rolü kullananınkiyle aynı ya da daha yüksek olan
function silmeEngeli(interaction, uye) {
  if (uye.id === interaction.user.id) return 'Kendi uyarını silemezsin.';
  if (uye.id === interaction.guild.ownerId) return 'Sunucu sahibinin uyarısı silinemez.';
  if (interaction.user.id === interaction.guild.ownerId) return null;
  if (interaction.member.roles.highest.comparePositionTo(uye.roles.highest) <= 0) return 'Bu üyenin rolü seninkiyle aynı veya daha yüksek.';
  return null;
}

// Tek bir uyarıyı (numara) ya da bütün uyarıları (hepsi) siler
async function sil(interaction) {
  const hedef = interaction.options.getUser('kullanici', true);
  const numara = interaction.options.getInteger('numara');
  const hepsi = interaction.options.getBoolean('hepsi');
  const cevapla = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
  if (numara && hepsi) return cevapla('❌ Ya `numara` ver ya da `hepsi:True` seç; ikisi birden olmaz.');
  if (!numara && !hepsi) return cevapla('❌ Hangi uyarı silinsin? `numara` ver (numaraları `/uyari liste` gösterir) ya da hepsini silmek için `hepsi:True` seç.');

  // Uyarı silmek de bir moderasyon işlemidir: kimse kendi uyarısını ya da kendinden üst roldekinin uyarısını silemez.
  // Kullanıcı yalnızca Discord "üye yok" derse sunucuda değil sayılır (ayrılmış birinin uyarıları silinebilir);
  // başka bir hatada denetim atlanmaz (bkz. ban.js).
  const uye = await interaction.guild.members
    .fetch(hedef.id)
    .catch((hata) => (hata.code === RESTJSONErrorCodes.UnknownMember ? null : Promise.reject(hata)));
  // mudahaleEngeli'nin "botun rolü yetmiyor" denetimi burada geçerli değil: uyarı silmek üyeye bot üzerinden
  // bir şey yapmaz, bu yüzden botun üstündeki bir üyenin uyarısı da silinebilir.
  const engel = uye ? silmeEngeli(interaction, uye) : null;
  if (engel) return cevapla(`❌ ${engel}`);

  if (hepsi) return temizle(interaction, hedef);
  const silinen = uyari.sil(interaction.guildId, hedef.id, numara);
  if (!silinen) return cevapla(`❌ **${hedef.tag}** için ${numara} numaralı uyarı yok. Numaraları \`/uyari liste\` gösterir.`);
  await cevapla(`🗑️ **${hedef.tag}** kişisinin ${numara}. uyarısı silindi.`);
  await logGonder(interaction.guild, { baslik: 'Uyarı silindi', renk: RENK, hedef, yetkili: interaction.user, sebep: silinen.sebep });
}

// Bütün uyarıları silmek geri alınamaz ve otomatik ceza kurallarının saydığı sayıyı sıfırlar; önce onay sorulur
async function temizle(interaction, hedef) {
  const bekleyen = uyari.uyarilar(interaction.guildId, hedef.id).length;
  if (!bekleyen) return interaction.reply({ content: `✅ **${hedef.tag}** zaten hiç uyarı almamış.`, flags: MessageFlags.Ephemeral });
  const secim = await onayIste(interaction, {
    metin: `⚠️ **${hedef.tag}** kişisinin ${bekleyen} uyarısı kalıcı olarak silinecek ve otomatik ceza sayacı sıfırlanacak. Emin misin?`,
    evet: `Evet, sil (${bekleyen} uyarı)`,
  });
  if (!secim) return;
  // Onay beklenirken yeni uyarı eklenmiş ya da silinmiş olabilir; gerçekten silinen sayı yazılır
  const adet = uyari.temizle(interaction.guildId, hedef.id);
  await secim.update({ content: `🗑️ **${hedef.tag}** kişisinin ${adet} uyarısı silindi.`, components: [] });
  await logGonder(interaction.guild, {
    baslik: 'Uyarılar temizlendi',
    renk: RENK,
    hedef,
    yetkili: interaction.user,
    ek: { name: 'Silinen', value: `${adet} uyarı` },
  });
}

// /uyari kural: seçeneksiz kuralları gösterir; esik ve islem verilirse kural ekler, esik ve kaldir:kural verilirse
// o eşikteki kuralı kaldırır. islem:kaldir, eski biçimle (komutlar Discord'a yeniden yüklenene kadar) gelen istekler içindir.
// Kural değiştirmek sunucunun ceza düzenini değiştirdiği için Sunucuyu Yönet ister.
function kural(interaction) {
  const esik = interaction.options.getInteger('esik');
  const islem = interaction.options.getString('islem');
  const kaldir = interaction.options.getString('kaldir') === 'kural' || islem === 'kaldir';
  const cevapla = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
  if (!esik && !islem && !kaldir) return kurallar(interaction);
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return cevapla('❌ Kuralları değiştirmek için Sunucuyu Yönet yetkin olmalı.');
  if (kaldir && islem && islem !== 'kaldir') return cevapla('❌ Aynı anda hem kural ekleyip hem kaldıramazsın: `islem` ya da `kaldir` seçeneklerinden birini seç.');
  if (kaldir && !esik) return cevapla('❌ Hangi kuralın kaldırılacağını `esik` seçeneğiyle seç (kaçıncı uyarıdaki kural).');
  if (kaldir) {
    const silindi = uyari.kuralSil(interaction.guildId, esik);
    return cevapla(silindi ? `✅ ${esik} uyarı kuralı kaldırıldı.` : `❌ ${esik} uyarı için bir kural yok.`);
  }
  if (!esik || !islem) return cevapla('❌ Kural için hem `esik` (kaçıncı uyarıda) hem `islem` (ne yapılsın) gerekir. Kuralı kaldırmak için `esik` ile `kaldir:Bu eşikteki kuralı kaldır` seç.');

  // Kuralı ekleyen, kuralın uyguladığı işlemi kendisi de yapabiliyor olmalı
  const dakika = interaction.options.getInteger('dakika') ?? 60;
  const { ad, yetki } = uyari.ISLEMLER[islem];
  if (!interaction.memberPermissions?.has(yetki)) return cevapla(`❌ ${ad} kuralı ekleyebilmek için bu işlemi senin de yapabiliyor olman gerekir.`);
  const yeni = { esik, islem, ...(islem === 'sustur' ? { dakika } : {}) };
  if (!uyari.kuralEkle(interaction.guildId, yeni)) {
    return cevapla(`❌ En fazla ${uyari.KURAL_SINIRI} kural olabilir. Önce \`/uyari kural esik: kaldir:Bu eşikteki kuralı kaldır\` ile birini kaldır.`);
  }
  const izin = { sustur: 'Üyelere Zaman Aşımı Uygula', at: 'Üyeleri At', yasakla: 'Üyeleri Yasakla' }[islem];
  return cevapla(
    [
      `✅ Kural kaydedildi: ${uyari.kuralMetni(yeni)}.`,
      'Kural, üyenin uyarı sayısı tam bu sayıya geldiğinde bir kez uygulanır. Uyarıyı veren yetkili bu işlemi kendisi yapamıyorsa işlem uygulanmaz ve log kanalına yazılır.',
      interaction.guild.members.me.permissions.has(yetki) ? null : `⚠️ Bunun çalışması için bana ${izin} iznini ver.`,
    ]
      .filter(Boolean)
      .join('\n'),
  );
}

function kurallar(interaction) {
  const liste = uyari.kurallar(interaction.guildId);
  return interaction.reply({
    content: liste.length
      ? `📋 **Uyarı kuralları**\n${liste.map((k) => `• ${uyari.kuralMetni(k)}`).join('\n')}\n-# Kaldırmak için: \`/uyari kural esik: kaldir:Bu eşikteki kuralı kaldır\``
      : '📋 Henüz kural yok. Uyarılar yalnızca kaydedilir. Otomatik işlem için `/uyari kural esik: islem:` kullan (ör. 3. uyarıda 1 saat susturma).',
    flags: MessageFlags.Ephemeral,
  });
}

const ALT_KOMUTLAR = { ver, liste, sil, kural };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('uyari')
    .setDescription('Üyelere kalıcı uyarı verir; uyarı sayısına göre otomatik susturma, atma ya da yasaklama')
    .addSubcommand((s) =>
      s
        .setName('ver')
        .setDescription('Bir üyeye uyarı verir')
        .addUserOption(kullaniciSecenegi('Uyarılacak üye'))
        .addStringOption((o) => o.setName('sebep').setDescription('Uyarı sebebi (üyeye de gönderilir)').setRequired(true).setMaxLength(400)),
    )
    .addSubcommand((s) => s.setName('liste').setDescription('Bir üyenin uyarılarını gösterir').addUserOption(kullaniciSecenegi('Uyarıları gösterilecek üye')))
    .addSubcommand((s) =>
      s
        .setName('sil')
        .setDescription('Bir uyarıyı ya da bir üyenin bütün uyarılarını siler')
        .addUserOption(kullaniciSecenegi('Uyarısı silinecek üye'))
        .addIntegerOption((o) => o.setName('numara').setDescription('/uyari liste\'deki numara').setMinValue(1).setMaxValue(uyari.KISI_BASI_SINIR))
        .addBooleanOption((o) => o.setName('hepsi').setDescription('Üyenin bütün uyarıları silinsin mi?')),
    )
    .addSubcommand((s) =>
      s
        .setName('kural')
        .setDescription('Uyarı kurallarını gösterir; eşik ve işlem verirsen kural ekler, kaldir ile kaldırır')
        .addIntegerOption((o) => o.setName('esik').setDescription('Kaçıncı uyarıda?').setMinValue(1).setMaxValue(uyari.ESIK_SINIRI))
        .addStringOption((o) =>
          o
            .setName('islem')
            .setDescription('Ne yapılsın? (Sunucuyu Yönet gerekir)')
            .addChoices({ name: 'Sustur', value: 'sustur' }, { name: 'At', value: 'at' }, { name: 'Yasakla', value: 'yasakla' }),
        )
        .addIntegerOption((o) => o.setName('dakika').setDescription('Susturma kaç dakika? (varsayılan 60)').setMinValue(1).setMaxValue(40320))
        .addStringOption((o) =>
          o.setName('kaldir').setDescription('Bir ayarı kaldırır (Sunucuyu Yönet gerekir)').addChoices({ name: 'Bu eşikteki kuralı kaldır', value: 'kural' }),
        ),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .setContexts(InteractionContextType.Guild),

  execute: (interaction) => ALT_KOMUTLAR[interaction.options.getSubcommand()](interaction),
};
