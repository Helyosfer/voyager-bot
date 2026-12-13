const { SlashCommandBuilder, PermissionFlagsBits, InteractionContextType, MessageFlags, RESTJSONErrorCodes } = require('discord.js');
const { mudahaleEngeli, logGonder } = require('../yardimci');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Bir kullanıcıyı sunucudan yasaklar')
    .addUserOption((o) => o.setName('kullanici').setDescription('Yasaklanacak kullanıcı').setRequired(true))
    .addStringOption((o) => o.setName('sebep').setDescription('Yasaklama sebebi').setMaxLength(400))
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const hedef = interaction.options.getUser('kullanici', true);
    const sebep = interaction.options.getString('sebep') ?? 'Sebep belirtilmedi';
    // Kullanıcı yalnızca Discord "üye yok" derse sunucuda değil sayılır (kimlikle yasaklama; rol denetimi gerekmez).
    // Başka bir hatada (Discord arızası, zaman aşımı) rol denetimi atlanıp daha üst roldeki biri yasaklanmasın.
    const uye = await interaction.guild.members
      .fetch(hedef.id)
      .catch((hata) => (hata.code === RESTJSONErrorCodes.UnknownMember ? null : Promise.reject(hata)));

    const engel = mudahaleEngeli(interaction, uye);
    if (engel) return interaction.reply({ content: `❌ ${engel}`, flags: MessageFlags.Ephemeral });
    // Botun izni cevap ertelenmeden önce denetlenir: yoksa kanalda herkese açık bir "düşünüyor…" mesajı asılı kalır
    if (!interaction.guild.members.me.permissions.has(PermissionFlagsBits.BanMembers)) {
      return interaction.reply({
        content: '❌ Yasaklayabilmem için bana **Üyeleri Yasakla** iznini ver (Sunucu Ayarları → Roller → Voyager).',
        flags: MessageFlags.Ephemeral,
      });
    }
    if (uye && !uye.bannable) return interaction.reply({ content: '❌ Bu üyeyi yasaklayamıyorum.', flags: MessageFlags.Ephemeral });

    // Discord yanıtı 3 saniye içinde bekler; işlem uzun sürerse "Uygulama yanıt vermedi" hatası çıkmasın
    await interaction.deferReply();
    await interaction.guild.members.ban(hedef.id, { reason: `${interaction.user.tag}: ${sebep}` });
    // Sebebi moderatör yazar; içindeki etiketler kimseye bildirim göndermesin
    await interaction.editReply({
      content: `🔨 **${hedef.tag}** yasaklandı. Sebep: ${sebep}\nGeri almak için \`/unban\`.`,
      allowedMentions: { parse: [] },
    });
    await logGonder(interaction.guild, {
      baslik: 'Üye yasaklandı',
      renk: 0xed4245,
      hedef,
      yetkili: interaction.user,
      sebep,
    });
  },
};
