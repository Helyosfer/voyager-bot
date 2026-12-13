const { SlashCommandBuilder, PermissionFlagsBits, InteractionContextType, ChannelType, EmbedBuilder, MessageFlags } = require('discord.js');
const { ayarlariGetir, ayarKaydet } = require('../depo');
const { rolVermeEngeli, yazabilirMi, kullaniciYazabilirMi } = require('../yardimci');
const { onayIste } = require('../onay');
const seviye = require('../seviye');

const RENK = 0x57f287;
const SIRALAMA_SINIRI = 10;

const cubuk = (oran) => {
  const dolu = Math.round(oran * 10);
  return `${'▰'.repeat(dolu)}${'▱'.repeat(10 - dolu)}`;
};

function goster(interaction, ayar) {
  const hedef = interaction.options.getUser('kullanici') ?? interaction.user;
  const toplam = seviye.xp(interaction.guildId, hedef.id);
  const { seviye: sv, ilerleme, sonraki } = seviye.seviyeBul(toplam);
  const sira = seviye.siralama(interaction.guildId).findIndex(([id]) => id === hedef.id) + 1;
  const siradaki = ayar.oduller.find((o) => o.seviye > sv);
  const embed = new EmbedBuilder()
    .setAuthor({ name: hedef.username, iconURL: hedef.displayAvatarURL() })
    .setColor(RENK)
    .addFields(
      { name: 'Seviye', value: String(sv), inline: true },
      { name: 'Sıra', value: sira ? `#${sira}` : '-', inline: true },
      { name: 'Toplam XP', value: toplam.toLocaleString('tr'), inline: true },
      { name: 'Sonraki seviye', value: `${cubuk(ilerleme / sonraki)} ${ilerleme}/${sonraki} XP` },
    );
  if (siradaki) embed.setFooter({ text: `${siradaki.seviye}. seviyede bir rol ödülü var.` });
  return interaction.reply({ embeds: [embed] });
}

function siralama(interaction) {
  const liste = seviye.siralama(interaction.guildId).slice(0, SIRALAMA_SINIRI);
  if (!liste.length) return interaction.reply({ content: 'Henüz kimse XP kazanmadı.', flags: MessageFlags.Ephemeral });
  const madalya = ['🥇', '🥈', '🥉'];
  const embed = new EmbedBuilder()
    .setTitle(`🏆 ${interaction.guild.name} · Sıralama`)
    .setColor(RENK)
    .setDescription(liste.map(([id, xp], i) => `${madalya[i] ?? `**${i + 1}.**`} <@${id}> · Seviye ${seviye.seviyeBul(xp).seviye} (${xp.toLocaleString('tr')} XP)`).join('\n'));
  return interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
}

// Seçeneksiz: mevcut ayarlar. durum ve kanal verilirse yalnızca onlar değişir; kaldir:kanal duyuruları
// yeniden mesajın yazıldığı kanala döndürür.
function ayarla(interaction, ayar) {
  const durum = interaction.options.getString('durum');
  const kanal = interaction.options.getChannel('kanal');
  const kanalKaldir = interaction.options.getString('kaldir') === 'kanal';
  if (kanal && kanalKaldir) return interaction.reply({ content: '❌ Aynı anda hem kanal seçip hem kanalı kaldıramazsın.', flags: MessageFlags.Ephemeral });
  if (kanalKaldir && !durum) {
    ayarKaydet(interaction.guildId, 'seviyeKanali', null);
    return interaction.reply({ content: '✅ Duyuru kanalı ayarı kaldırıldı. Seviye atlayanlar mesajı yazdıkları kanalda duyurulur.', flags: MessageFlags.Ephemeral });
  }
  if (!durum && !kanal) {
    const embed = new EmbedBuilder()
      .setTitle('📈 Seviye sistemi')
      .setColor(RENK)
      .setDescription(
        [
          `**Durum:** ${ayar.acik ? '🟢 Açık' : '⚫ Kapalı'}`,
          `**Duyuru kanalı:** ${ayar.kanal ? `<#${ayar.kanal}>` : 'mesajın yazıldığı kanal'}`,
          `**Rol ödülleri:** ${ayar.oduller.length ? ayar.oduller.map((o) => `${o.seviye}. seviye → <@&${o.rolId}>`).join(' · ') : 'yok'}`,
        ].join('\n'),
      )
      .setFooter({ text: 'Değiştirmek için: /seviye ayar · Ödül için: /seviye odul · Kaldırmak için: kaldir seçeneği' });
    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }
  // Kendi yazamadığı bir kanala botun duyurularını yönlendiremesin
  if (kanal && !kullaniciYazabilirMi(interaction, kanal)) {
    return interaction.reply({
      content: `❌ ${kanal} kanalında **Kanalı Görüntüle** ve **Mesaj Gönder** iznin yok. Duyuruları yalnızca kendin de yazabildiğin bir kanala yönlendirebilirsin.`,
      flags: MessageFlags.Ephemeral,
    });
  }
  // Yalnızca kanal verildiyse sistemin açık/kapalı durumu değişmez
  const acik = durum ? durum === 'acik' : ayar.acik;
  ayarKaydet(interaction.guildId, 'seviyeAcik', acik);
  if (kanal) ayarKaydet(interaction.guildId, 'seviyeKanali', kanal.id);
  if (kanalKaldir) ayarKaydet(interaction.guildId, 'seviyeKanali', null);
  if (!acik) {
    const metin = durum
      ? '✅ Seviye sistemi kapatıldı. Kazanılmış XP silinmez; yeniden açınca kaldığı yerden sürer.'
      : `✅ Duyuru kanalı ${kanal} olarak kaydedildi. Seviye sistemi şu an kapalı; açmak için \`durum:Açık\` ekle.`;
    return interaction.reply({ content: metin, flags: MessageFlags.Ephemeral });
  }
  const duyuruKanali = kanal?.id ?? ayarlariGetir(interaction.guildId).seviyeKanali;
  const duyuru = duyuruKanali && `<#${duyuruKanali}>`;
  return interaction.reply({
    content: [
      '✅ Seviye sistemi açık. Üyeler mesaj yazdıkça XP kazanır (dakikada en fazla bir kez, mesaj başı 15-25 XP).',
      duyuru ? `Seviye atlayanlar ${duyuru} kanalında duyurulur.` : 'Seviye atlayanlar mesajı yazdıkları kanalda duyurulur. Ayrı bir kanal için `kanal` seçeneğini kullan.',
      kanal && !yazabilirMi(kanal) ? `⚠️ ${kanal} kanalına yazamıyorum; bana Kanalı Görüntüle ve Mesaj Gönder izinlerini ver.` : null,
      'Rol ödülleri için `/seviye odul seviye: rol:`.',
    ]
      .filter(Boolean)
      .join('\n'),
    flags: MessageFlags.Ephemeral,
  });
}

// rol verilirse ödül eklenir (aynı seviyedekinin yerine geçer); kaldir:odul o seviyenin ödülünü kaldırır.
// Seçeneksiz bırakılan rol ödülü kaldırmaz: yanlışlıkla boş gönderilen form bir ödülü silmesin.
function odul(interaction, ayar) {
  const sv = interaction.options.getInteger('seviye', true);
  const rol = interaction.options.getRole('rol');
  const kaldir = interaction.options.getString('kaldir') === 'odul';
  if (rol && kaldir) return interaction.reply({ content: '❌ Aynı anda hem rol seçip hem ödülü kaldıramazsın.', flags: MessageFlags.Ephemeral });
  if (kaldir) return odulSil(interaction, ayar, sv);
  if (!rol) {
    const mevcut = ayar.oduller.find((o) => o.seviye === sv);
    return interaction.reply({
      content: mevcut
        ? `${sv}. seviyenin ödülü: <@&${mevcut.rolId}>. Değiştirmek için \`rol\` seç, kaldırmak için \`kaldir:Bu seviyenin ödülünü kaldır\`.`
        : `❌ ${sv}. seviye için verilecek rolü \`rol\` seçeneğinde seç.`,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  }
  const engel = rolVermeEngeli(interaction, rol, { kime: 'Bu seviyeye ulaşan herkese', amac: 'Rolü ödül yapabilmen' });
  if (engel) return interaction.reply({ content: `❌ ${engel}`, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  const diger = ayar.oduller.filter((o) => o.seviye !== sv);
  if (diger.length >= seviye.ODUL_SINIRI) {
    return interaction.reply({ content: `❌ En fazla ${seviye.ODUL_SINIRI} ödül olabilir. Önce \`/seviye odul seviye: kaldir:Bu seviyenin ödülünü kaldır\` ile birini kaldır.`, flags: MessageFlags.Ephemeral });
  }
  ayarKaydet(interaction.guildId, 'seviyeOdulleri', [...diger, { seviye: sv, rolId: rol.id }].sort((a, b) => a.seviye - b.seviye));
  return interaction.reply({
    content: [
      `✅ ${sv}. seviyeye ulaşanlara ${rol} rolü verilecek.`,
      'Bu seviyeyi zaten geçmiş üyeler rolü bir sonraki seviye atlayışlarında alır.',
      interaction.guild.members.me.permissions.has(PermissionFlagsBits.ManageRoles) ? null : '⚠️ Rol verebilmem için bana Rolleri Yönet iznini ver.',
    ]
      .filter(Boolean)
      .join('\n'),
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}

function odulSil(interaction, ayar, sv) {
  const kalan = ayar.oduller.filter((o) => o.seviye !== sv);
  if (kalan.length === ayar.oduller.length) return interaction.reply({ content: `❌ ${sv}. seviye için bir ödül yok.`, flags: MessageFlags.Ephemeral });
  ayarKaydet(interaction.guildId, 'seviyeOdulleri', kalan);
  return interaction.reply({ content: `✅ ${sv}. seviye ödülü kaldırıldı. Rolü almış olanlardan geri alınmaz.`, flags: MessageFlags.Ephemeral });
}

// Geri alınamaz: önce onay istenir
async function sifirla(interaction) {
  const hedef = interaction.options.getUser('kullanici', true);
  const toplam = seviye.xp(interaction.guildId, hedef.id);
  if (!toplam) return interaction.reply({ content: `❌ **${hedef.tag}** henüz XP kazanmamış.`, flags: MessageFlags.Ephemeral });
  const secim = await onayIste(interaction, {
    metin: `⚠️ **${hedef.tag}** kişisinin ${toplam.toLocaleString('tr')} XP'si (${seviye.seviyeBul(toplam).seviye}. seviye) kalıcı olarak silinecek. Aldığı ödül rolleri geri alınmaz. Emin misin?`,
    evet: 'Evet, sıfırla',
  });
  if (!secim) return;
  const oldu = seviye.sifirla(interaction.guildId, hedef.id);
  await secim.update({ content: oldu ? `✅ **${hedef.tag}** kişisinin XP'si sıfırlandı.` : `❌ **${hedef.tag}** henüz XP kazanmamış.`, components: [] });
}

const ALT_KOMUTLAR = { goster, siralama, ayar: ayarla, odul, sifirla };
const YONETIM = new Set(['ayar', 'odul', 'sifirla']);

module.exports = {
  data: new SlashCommandBuilder()
    .setName('seviye')
    .setDescription('Mesaj yazdıkça kazanılan seviyeler, sıralama ve seviye ödülü rolleri')
    .addSubcommand((s) =>
      s
        .setName('goster')
        .setDescription('Seviyeni ya da başka bir üyenin seviyesini gösterir')
        .addUserOption((o) => o.setName('kullanici').setDescription('Kimin seviyesi? (varsayılan: sen)')),
    )
    .addSubcommand((s) => s.setName('siralama').setDescription(`En yüksek seviyedeki ${SIRALAMA_SINIRI} üyeyi gösterir`))
    .addSubcommand((s) =>
      s
        .setName('ayar')
        .setDescription('Seviye ayarlarını gösterir; seçenek verirsen değiştirir (Sunucuyu Yönet gerekir)')
        .addStringOption((o) =>
          o.setName('durum').setDescription('Açık mı kapalı mı?').addChoices({ name: 'Açık', value: 'acik' }, { name: 'Kapalı', value: 'kapali' }),
        )
        .addChannelOption((o) =>
          o.setName('kanal').setDescription('Seviye atlayanların duyurulacağı kanal (varsayılan: mesajın yazıldığı kanal)').addChannelTypes(ChannelType.GuildText),
        )
        .addStringOption((o) =>
          o.setName('kaldir').setDescription('Bir ayarı kaldırır').addChoices({ name: 'Duyuru kanalı (mesajın yazıldığı kanala döner)', value: 'kanal' }),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('odul')
        .setDescription('Bir seviyeye ulaşanlara verilecek rolü belirler ya da kaldırır')
        .addIntegerOption((o) => o.setName('seviye').setDescription('Kaçıncı seviyede?').setRequired(true).setMinValue(1).setMaxValue(200))
        .addRoleOption((o) => o.setName('rol').setDescription('Verilecek rol'))
        .addStringOption((o) =>
          o.setName('kaldir').setDescription('Bir ayarı kaldırır').addChoices({ name: 'Bu seviyenin ödülünü kaldır', value: 'odul' }),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('sifirla')
        .setDescription('Bir üyenin XP\'sini sıfırlar (Sunucuyu Yönet gerekir)')
        .addUserOption((o) => o.setName('kullanici').setDescription('XP\'si sıfırlanacak üye').setRequired(true)),
    )
    .setContexts(InteractionContextType.Guild),

  execute(interaction) {
    const alt = interaction.options.getSubcommand();
    if (YONETIM.has(alt) && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: '❌ Bunun için Sunucuyu Yönet yetkin olmalı.', flags: MessageFlags.Ephemeral });
    }
    const ayar = seviye.ayarCoz(ayarlariGetir(interaction.guildId));
    if (!YONETIM.has(alt) && !ayar.acik) {
      return interaction.reply({ content: 'Seviye sistemi bu sunucuda kapalı. Yöneticiler `/seviye ayar` ile açabilir.', flags: MessageFlags.Ephemeral });
    }
    return ALT_KOMUTLAR[alt](interaction, ayar);
  },
};
