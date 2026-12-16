const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const hatirlatici = require('../hatirlatici');

const EN_FAZLA_DAKIKA = 10080; // 7 gün
const kisalt = (metin, sinir) => (metin.length > sinir ? `${metin.slice(0, sinir - 1)}…` : metin);
// Kullanıcının yazdığı metin (hatırlatma mesajı) cevapta kimseyi etiketlemesin
const cevapla = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

async function kur(interaction) {
  const dakika = hatirlatici.sureCoz(interaction.options.getString('sure', true));
  const mesaj = interaction.options.getString('mesaj', true);
  if (dakika === null) {
    return cevapla(interaction, '❌ Süreyi anlayamadım. Örnekler: `45dk`, `2sa`, `1g 3sa` ya da yalnızca dakika sayısı (`90`).');
  }
  if (dakika < 1 || dakika > EN_FAZLA_DAKIKA) return cevapla(interaction, '❌ Süre en az 1 dakika, en fazla 7 gün olabilir.');
  const zaman = Date.now() + dakika * 60_000;

  const eklendi = hatirlatici.ekle(interaction.client, {
    id: interaction.id,
    kullaniciId: interaction.user.id,
    kanalId: interaction.channelId,
    zaman,
    mesaj,
  });
  if (!eklendi) {
    return cevapla(
      interaction,
      `❌ Aynı anda en fazla ${hatirlatici.KISI_BASI_SINIR} hatırlatıcın olabilir. Biri bitince ya da \`/hatirlat iptal\` ile birini iptal edince yenisini kurabilirsin.`,
    );
  }

  // <t:...:R> Discord'da "5 dakika içinde" gibi canlı bir sayaç gösterir. Sayaç, okuyanın uygulama dilinde
  // yazıldığı için cümlenin ortasına değil sonuna konur.
  return cevapla(interaction, `⏰ Tamam, hatırlatacağım: <t:${Math.floor(zaman / 1000)}:R>\nGörmek ya da iptal etmek için \`/hatirlat liste\`.`);
}

function liste(interaction) {
  const kayitlar = hatirlatici.bekleyenler(interaction.user.id);
  if (!kayitlar.length) return cevapla(interaction, '⏰ Bekleyen hatırlatıcın yok. Kurmak için `/hatirlat kur`.');
  const satirlar = kayitlar.map((k, i) => `**${i + 1}.** <t:${Math.floor(k.zaman / 1000)}:R> · <#${k.kanalId}> · ${kisalt(k.mesaj, 150)}`);
  return cevapla(interaction, `⏰ **Bekleyen hatırlatıcıların**\n${satirlar.join('\n')}\n-# İptal etmek için \`/hatirlat iptal numara:\``);
}

function iptal(interaction) {
  const numara = interaction.options.getInteger('numara', true);
  const kayit = hatirlatici.iptal(interaction.user.id, numara);
  if (!kayit) return cevapla(interaction, `❌ ${numara} numaralı bir hatırlatıcın yok. Numaraları \`/hatirlat liste\` gösterir.`);
  return cevapla(interaction, `🗑️ Hatırlatıcı iptal edildi: ${kisalt(kayit.mesaj, 150)}`);
}

const ALT_KOMUTLAR = { kur, liste, iptal };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('hatirlat')
    .setDescription('Belirttiğin süre sonra seni etiketleyerek hatırlatır; hatırlatıcılarını listeler ve iptal eder')
    .addSubcommand((s) =>
      s
        .setName('kur')
        .setDescription('Belirttiğin süre sonra bu kanalda seni etiketleyerek hatırlatır')
        .addStringOption((o) =>
          o.setName('sure').setDescription('Ne kadar sonra? Ör. 45dk, 2sa, 1g 3sa; yalnızca sayı dakikadır (en fazla 7 gün)').setRequired(true).setMaxLength(30),
        )
        .addStringOption((o) => o.setName('mesaj').setDescription('Ne hatırlatayım?').setRequired(true).setMaxLength(500)),
    )
    .addSubcommand((s) => s.setName('liste').setDescription('Bekleyen hatırlatıcılarını gösterir'))
    .addSubcommand((s) =>
      s
        .setName('iptal')
        .setDescription('Bekleyen bir hatırlatıcını iptal eder')
        .addIntegerOption((o) =>
          o.setName('numara').setDescription('/hatirlat liste\'deki numara').setRequired(true).setMinValue(1).setMaxValue(hatirlatici.KISI_BASI_SINIR),
        ),
    )
    .setContexts(InteractionContextType.Guild),

  execute: (interaction) => ALT_KOMUTLAR[interaction.options.getSubcommand()](interaction),
};
