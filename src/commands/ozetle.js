const { SlashCommandBuilder, PermissionFlagsBits, InteractionContextType, MessageFlags } = require('discord.js');
const { ayarlariGetir } = require('../depo');
const { icerikOkunabilir } = require('../koruma');
const yapayzeka = require('../yapayzeka');
const { kullaniciYazabilirMi } = require('../yardimci');

const MESAJ_SINIRI = 400; // karakter; tek mesajın dökümde kapladığı en fazla yer

// Mesajın modele giden hali tek satırdır: "Ad: içerik". Etiketler adlara çevrilir (cleanContent).
function satir(mesaj) {
  const ad = mesaj.member?.displayName ?? mesaj.author.username;
  const metin = mesaj.cleanContent.replace(/\s+/g, ' ').trim();
  const kisa = metin.length > MESAJ_SINIRI ? `${metin.slice(0, MESAJ_SINIRI - 1)}…` : metin;
  return `${ad}: ${[kisa, mesaj.attachments.size ? '[ek dosya]' : null].filter(Boolean).join(' ')}`;
}

module.exports = {
  // Gemini anahtarı ve model adı .env'de yoksa komut yüklenmez
  etkin: () => yapayzeka.hazir(),

  data: new SlashCommandBuilder()
    .setName('ozetle')
    .setDescription('Bu kanaldaki son mesajları yapay zekâyla özetler (özet yanlış olabilir)')
    .addIntegerOption((o) => o.setName('adet').setDescription('Son kaç mesaj? (10-100, varsayılan 50)').setMinValue(10).setMaxValue(100))
    .addBooleanOption((o) => o.setName('paylas').setDescription('Özeti kanala yaz (varsayılan: yalnızca sen görürsün)'))
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const cevapla = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
    const { channel: kanal } = interaction;
    // Bu kanala kendisi yazamayan kişi bot üzerinden de yazamaz: özeti yalnızca kendisi görür
    const paylasIstendi = interaction.options.getBoolean('paylas') ?? false;
    const paylas = paylasIstendi && kullaniciYazabilirMi(interaction, kanal);

    // Başkalarının mesajları Google'a gönderildiği için bu özelliği sunucu bilerek açmalı
    if (!ayarlariGetir(interaction.guildId).ozetAcik) {
      return cevapla('Özetleme bu sunucuda kapalı. Yöneticiler `/ayarla ozet` ile açabilir.');
    }
    if (!icerikOkunabilir(interaction.client)) {
      // Botun kurulumundaki eksik sunucu yöneticisinin düzeltebileceği bir şey değil: ayrıntı verilmez (KD-08)
      return cevapla('❌ Bu özellik bu botta şu an kullanılamıyor.');
    }
    if (!kanal?.isTextBased()) return cevapla('❌ Bu kanal özetlenemez.');
    // Yaş sınırlı kanalların içeriği dışarıya (Google'a) gönderilmez
    if (kanal.nsfw || kanal.parent?.nsfw) return cevapla('❌ Yaş sınırlı kanallar özetlenemez.');
    // Kanalın geçmişini okuma izni olmayan biri, göremediği mesajların özetini bu yoldan alamasın
    const okuma = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory];
    if (!kanal.permissionsFor(interaction.member)?.has(okuma)) {
      return cevapla('❌ Bu kanalın mesaj geçmişini okuma yetkin yok.');
    }
    if (!kanal.permissionsFor(interaction.guild.members.me)?.has(okuma)) {
      return cevapla('❌ Bu kanalın mesaj geçmişini okuyamıyorum. Bana Kanalı Gör ve Mesaj Geçmişini Oku izinlerini ver.');
    }

    // Sınır ve kota mesajları kanala herkese açık düşmesin diye yanıt ertelenmeden önce denetlenir
    const engel = yapayzeka.kullanimEngeli(interaction.guildId, interaction.user.id, !paylas);
    if (engel) return cevapla(engel);

    // Modelin cevabı birkaç saniye sürer, Discord ise yanıtı 3 saniye içinde bekler: yanıt ertelenir
    await interaction.deferReply(paylas ? {} : { flags: MessageFlags.Ephemeral });
    // Hatalar yalnızca komutu kullanana görünür: özet paylaşılacaksa herkese açık bekleme mesajı silinir
    const hata = async (content) => {
      if (!paylas) return interaction.editReply({ content, allowedMentions: { parse: [] } });
      await interaction.deleteReply().catch(() => {});
      return interaction.followUp({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    };
    const alinan = await kanal.messages.fetch({ limit: interaction.options.getInteger('adet') ?? 50 });
    const mesajlar = [...alinan.values()]
      .filter((m) => !m.author.bot && !m.system && (m.content.trim() || m.attachments.size))
      .reverse(); // Discord mesajları yeniden eskiye sıralı verir
    if (mesajlar.length < 3) return hata('Özetlenecek kadar mesaj yok.');

    const sonuc = await yapayzeka.ozetle(interaction.guildId, interaction.user.id, mesajlar.map(satir), { gizli: !paylas });
    if (sonuc.hata) return hata(sonuc.hata);

    return interaction.editReply({
      content: `📝 **${kanal} · son ${sonuc.adet} mesajın özeti**\n${sonuc.cevap}\n-# Yapay zekâ özetidir, yanlış olabilir · mesajlar özet için Google Gemini'ye gönderildi · bugün kalan hakkın (/sor ile ortak): ${sonuc.kalan}${paylasIstendi && !paylas ? '\n-# Bu kanala yazma iznin olmadığı için özeti yalnızca sen görüyorsun.' : ''}`,
      // Modelin yazdığı hiçbir şey kimseyi etiketleyemez; bağlantı önizlemesi de çıkmaz
      allowedMentions: { parse: [] },
      flags: MessageFlags.SuppressEmbeds,
    });
  },
};
