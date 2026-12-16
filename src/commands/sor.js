const { SlashCommandBuilder, InteractionContextType, MessageFlags, escapeMarkdown } = require('discord.js');
const yapayzeka = require('../yapayzeka');
const { kullaniciYazabilirMi } = require('../yardimci');

// Sorunun cevabın üstünde gösterilen hali: tek satır, kısa ve biçimlendirmesi etkisizleştirilmiş.
// Soru botun mesajında kalın yazıyla durur ve botun mesajı bağlantı süzgecinden geçmez; bu yüzden
// içindeki adresler tıklanamaz yapılır (VGR-41).
function alinti(soru) {
  const tekSatir = yapayzeka.adresleriKir(soru.replace(/\s+/g, ' ').trim());
  return escapeMarkdown(tekSatir.length > 150 ? `${tekSatir.slice(0, 149)}…` : tekSatir, { maskedLink: true });
}

module.exports = {
  // Gemini anahtarı ve model adı .env'de yoksa komut yüklenmez
  etkin: () => yapayzeka.hazir(),

  data: new SlashCommandBuilder()
    .setName('sor')
    .setDescription('Yapay zekâya bir soru sorar (cevaplar yanlış olabilir)')
    .addStringOption((o) => o.setName('soru').setDescription('Sorun').setRequired(true).setMaxLength(yapayzeka.SORU_SINIRI))
    .addBooleanOption((o) => o.setName('gizli').setDescription('Cevabı yalnızca sen gör'))
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const soru = interaction.options.getString('soru', true);
    // Bu kanala kendisi yazamayan kişi (ör. duyuru kanalı) bot üzerinden de yazamaz: cevabı yalnızca kendisi görür
    const gizliIstendi = interaction.options.getBoolean('gizli') ?? false;
    const yazamaz = !gizliIstendi && !kullaniciYazabilirMi(interaction, interaction.channel);
    const gizli = gizliIstendi || yazamaz;

    // Sınır ve kota mesajları kanala herkese açık düşmesin diye yanıt ertelenmeden önce denetlenir
    const engel = yapayzeka.kullanimEngeli(interaction.guildId, interaction.user.id, gizli);
    if (engel) return interaction.reply({ content: engel, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

    // Modelin cevabı birkaç saniye sürer, Discord ise yanıtı 3 saniye içinde bekler: yanıt ertelenir
    await interaction.deferReply(gizli ? { flags: MessageFlags.Ephemeral } : {});
    const sonuc = await yapayzeka.sor(interaction.guildId, interaction.user.id, soru, { gizli });
    if (sonuc.hata) {
      const hata = { content: sonuc.hata, allowedMentions: { parse: [] } };
      if (gizli) return interaction.editReply(hata);
      // Hata da yalnızca sorana görünür: herkese açık bekleme mesajı silinir
      await interaction.deleteReply().catch(() => {});
      return interaction.followUp({ ...hata, flags: MessageFlags.Ephemeral });
    }

    return interaction.editReply({
      // Gizli cevap, yalnızca soranın gördüğü geçici bir mesajdır; Discord'da yanıtlanamaz
      content: `> **${alinti(soru)}**\n${sonuc.cevap}\n${yapayzeka.dipnot(sonuc.kalan, { yanitlanabilir: !gizli })}${yazamaz ? '\n-# Bu kanala yazma iznin olmadığı için cevabı yalnızca sen görüyorsun.' : ''}`,
      // Modelin yazdığı hiçbir şey kimseyi etiketleyemez; bağlantı önizlemesi de çıkmaz
      allowedMentions: { parse: [] },
      flags: MessageFlags.SuppressEmbeds,
    });
  },
};
