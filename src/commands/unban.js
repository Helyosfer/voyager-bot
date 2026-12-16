const { SlashCommandBuilder, PermissionFlagsBits, InteractionContextType, MessageFlags, RESTJSONErrorCodes } = require('discord.js');
const { logGonder } = require('../yardimci');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unban')
    .setDescription('Bir kullanıcının yasağını kaldırır')
    .addUserOption((o) =>
      o.setName('kullanici').setDescription('Yasağı kaldırılacak kullanıcı (ID yapıştırabilirsin)').setRequired(true),
    )
    .addStringOption((o) => o.setName('sebep').setDescription('Yasağı kaldırma sebebi').setMaxLength(400))
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const hedef = interaction.options.getUser('kullanici', true);
    const sebep = interaction.options.getString('sebep') ?? 'Sebep belirtilmedi';

    const cevapla = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

    // Yalnızca Discord "böyle bir yasak yok" derse kullanıcı yasaklı değil sayılır. Eksik izin ayrıca söylenir;
    // başka bir hata (Discord arızası, zaman aşımı) "yasaklı değil" diye gösterilmez.
    const izinYok = () => cevapla('❌ Yasak listesini göremiyorum; bana **Üyeleri Yasakla** iznini ver (Sunucu Ayarları → Roller → Voyager).');
    if (!interaction.guild.members.me.permissions.has(PermissionFlagsBits.BanMembers)) return izinYok();
    let yasak;
    try {
      yasak = await interaction.guild.bans.fetch(hedef.id);
    } catch (hata) {
      if (hata.code === RESTJSONErrorCodes.MissingPermissions) return izinYok();
      if (hata.code !== RESTJSONErrorCodes.UnknownBan) throw hata;
    }
    if (!yasak) return cevapla('❌ Bu kullanıcı yasaklı değil.');

    // Discord yanıtı 3 saniye içinde bekler; işlem uzun sürerse "Uygulama yanıt vermedi" hatası çıkmasın
    await interaction.deferReply();
    await interaction.guild.members.unban(hedef.id, `${interaction.user.tag}: ${sebep}`);
    // Sebebi moderatör yazar; içindeki etiketler kimseye bildirim göndermesin
    await interaction.editReply({ content: `🔓 **${hedef.tag}** kullanıcısının yasağı kaldırıldı. Sebep: ${sebep}`, allowedMentions: { parse: [] } });
    await logGonder(interaction.guild, {
      baslik: 'Yasak kaldırıldı',
      renk: 0x57f287,
      hedef,
      yetkili: interaction.user,
      sebep,
    });
  },
};
