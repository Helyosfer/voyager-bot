// Geri alınamayan işlemlerden önce sorulan "Emin misin?" adımı (/sunucusil'deki akışın kısa hali).
// Soru yalnızca komutu kullanana görünür; düğmelere yalnızca o basabilir.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');

const ONAY_SURESI = 30_000;

// Onaylanırsa basılan düğmenin etkileşimini döndürür; sonucu onunla yaz: secim.update({ content, components: [] }).
// Vazgeçilirse ya da süre dolarsa bunu kendisi yazar ve null döndürür.
// Komutlar /yardim panelinden de çalıştırılır (düğme ya da form etkileşimi); bu yüzden yalnızca her
// cevaplanabilir etkileşimde bulunan deferReply ve editReply kullanılır.
async function onayIste(interaction, { metin, evet = 'Evet', sure = ONAY_SURESI }) {
  const dugmeler = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('onay-evet').setLabel(evet).setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('onay-vazgec').setLabel('Vazgeç').setStyle(ButtonStyle.Secondary),
  );
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const mesaj = await interaction.editReply({ content: metin, components: [dugmeler], allowedMentions: { parse: [] } });
  const secim = await mesaj.awaitMessageComponent({ filter: (i) => i.user.id === interaction.user.id, time: sure }).catch(() => null);
  if (secim?.customId === 'onay-evet') return secim;

  const sonuc = { content: secim ? 'Vazgeçildi; hiçbir şey değişmedi.' : 'Süre doldu; hiçbir şey değişmedi.', components: [] };
  await (secim ? secim.update(sonuc) : interaction.editReply(sonuc)).catch(() => {});
  return null;
}

module.exports = { onayIste, ONAY_SURESI };
