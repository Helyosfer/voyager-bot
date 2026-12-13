const { SlashCommandBuilder, PermissionFlagsBits, InteractionContextType, MessageFlags } = require('discord.js');
const { logGonder } = require('../yardimci');
const { temizlemeBildir } = require('../gunluk');

const GEREKLI = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ReadMessageHistory];

module.exports = {
  data: new SlashCommandBuilder()
    .setName('temizle')
    .setDescription('Bu kanaldaki son mesajları toplu siler')
    .addIntegerOption((o) =>
      o.setName('adet').setDescription('Kaç mesaj silinsin? (1-100)').setRequired(true).setMinValue(1).setMaxValue(100),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const adet = interaction.options.getInteger('adet', true);
    // Botun izni cevap ertelenmeden önce denetlenir; eksikse ne yapılacağı söylenir
    const izinler = interaction.channel.permissionsFor(interaction.guild.members.me);
    if (!izinler?.has(GEREKLI)) {
      return interaction.reply({
        content: '❌ Mesajları silebilmem için bana bu kanalda **Mesajları Yönet** ve **Mesaj Geçmişini Oku** izinlerini ver (Sunucu Ayarları → Roller → Voyager ya da kanalın izinleri).',
        flags: MessageFlags.Ephemeral,
      });
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    // Mesajlar önce alınır: kaçının 14 günden eski olduğu için atlandığı ancak böyle bilinir
    const mesajlar = await interaction.channel.messages.fetch({ limit: adet });
    // true: Discord 14 günden eski mesajların toplu silinmesine izin vermez; onlar atlanır
    temizlemeBildir(interaction.channelId);
    const silinen = await interaction.channel.bulkDelete(mesajlar, true);
    const atlanan = mesajlar.size - silinen.size;
    await interaction.editReply(
      `🧹 ${silinen.size} mesaj silindi.${atlanan ? ` ${atlanan} mesaj 14 günden eski olduğu için silinemedi; Discord bunların toplu silinmesine izin vermiyor.` : ''}`,
    );
    await logGonder(interaction.guild, {
      baslik: 'Mesajlar silindi',
      renk: 0x5865f2,
      yetkili: interaction.user,
      ek: [
        { name: 'Kanal', value: `${interaction.channel}` },
        { name: 'Adet', value: `${silinen.size} mesaj${atlanan ? ` (${atlanan} eski mesaj atlandı)` : ''}` },
      ],
    });
  },
};
