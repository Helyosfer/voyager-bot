const { SlashCommandBuilder, PermissionFlagsBits, InteractionContextType, MessageFlags } = require('discord.js');
const { mudahaleEngeli, logGonder } = require('../yardimci');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Bir üyeyi sunucudan atar (tekrar katılabilir)')
    .addUserOption((o) => o.setName('kullanici').setDescription('Atılacak üye').setRequired(true))
    .addStringOption((o) => o.setName('sebep').setDescription('Atılma sebebi').setMaxLength(400))
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const hedef = interaction.options.getUser('kullanici', true);
    const sebep = interaction.options.getString('sebep') ?? 'Sebep belirtilmedi';
    const uye = await interaction.guild.members.fetch(hedef.id).catch(() => null);

    if (!uye) return interaction.reply({ content: '❌ Bu kullanıcı sunucuda değil.', flags: MessageFlags.Ephemeral });
    const engel = mudahaleEngeli(interaction, uye);
    if (engel) return interaction.reply({ content: `❌ ${engel}`, flags: MessageFlags.Ephemeral });
    // Botun izni cevap ertelenmeden önce denetlenir: yoksa kanalda herkese açık bir "düşünüyor…" mesajı asılı kalır
    if (!interaction.guild.members.me.permissions.has(PermissionFlagsBits.KickMembers)) {
      return interaction.reply({
        content: '❌ Atabilmem için bana **Üyeleri At** iznini ver (Sunucu Ayarları → Roller → Voyager).',
        flags: MessageFlags.Ephemeral,
      });
    }
    if (!uye.kickable) return interaction.reply({ content: '❌ Bu üyeyi atamıyorum.', flags: MessageFlags.Ephemeral });

    // Discord yanıtı 3 saniye içinde bekler; işlem uzun sürerse "Uygulama yanıt vermedi" hatası çıkmasın
    await interaction.deferReply();
    await uye.kick(`${interaction.user.tag}: ${sebep}`);
    // Sebebi moderatör yazar; içindeki etiketler kimseye bildirim göndermesin
    await interaction.editReply({ content: `👢 **${hedef.tag}** sunucudan atıldı. Sebep: ${sebep}`, allowedMentions: { parse: [] } });
    await logGonder(interaction.guild, {
      baslik: 'Üye atıldı',
      renk: 0xfee75c,
      hedef,
      yetkili: interaction.user,
      sebep,
    });
  },
};
