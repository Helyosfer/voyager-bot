const { SlashCommandBuilder, PermissionFlagsBits, InteractionContextType, EmbedBuilder, MessageFlags } = require('discord.js');
const { ayarlariGetir, ayarKaydet } = require('../depo');
const { duzAd } = require('../yardimci');
const minecraft = require('../minecraft');
const ortak = require('../bildirim-ayar');

const ANAHTARLAR = { kanal: 'minecraftKanali', rol: 'minecraftRol' };
const RENK = 0x57f287;

const sunucuSecenegi = (aciklama, zorunlu) => (o) =>
  o.setName('sunucu').setDescription(aciklama).setRequired(zorunlu).setMaxLength(260).setAutocomplete(true);

const BULUNAMADI = 'Listede böyle bir Minecraft sunucusu yok. Takip edilenleri `/minecraft ayar` gösterir.';

// Son bilinen durumu tek satır: 🟢 Açık / ⚫ Kapalı / ⚪ Henüz bilinmiyor
function durumSatiri(kayit, bilinen) {
  const durum = bilinen[kayit.adres];
  const simge = durum ? (durum.acik ? '🟢' : '⚫') : '⚪';
  return `${simge} **${duzAd(kayit.ad)}** · \`${kayit.adres}\`${ortak.rolEtiketi(kayit.rol)}`;
}

// Mevcut ayarlar ve takip listesi
function kart(sunucuId) {
  const ayar = ayarlariGetir(sunucuId);
  const kayitlar = minecraft.liste(sunucuId);
  const bilinen = minecraft.durumlar();
  return new EmbedBuilder()
    .setTitle('⛏️ Minecraft sunucu bildirimleri')
    .setColor(RENK)
    .setDescription(
      [
        `**Kanal:** ${ayar.minecraftKanali ? `<#${ayar.minecraftKanali}>` : 'ayarlanmadı (bildirimler kapalı)'}`,
        `**Açılışta etiketlenecek rol:** ${ayar.minecraftRol ? `<@&${ayar.minecraftRol}>` : 'yok'}`,
        `**Kapanınca da haber ver:** ${ayar.minecraftKapanis === false ? 'kapalı' : 'açık'}`,
        'Kendi rolü olan sunucu (→ ile gösterilir) genel rol yerine onu etiketler. Sunucuya rol vermek için: `/minecraft rol`.',
      ].join('\n'),
    )
    .addFields({
      name: `Sunucular · ${kayitlar.length}/${minecraft.SUNUCU_BASI_SINIR}`,
      value: kayitlar.map((k) => durumSatiri(k, bilinen)).join('\n').slice(0, 1000) || 'Henüz sunucu eklenmemiş. `/minecraft ekle` ile ekle.',
    })
    .setFooter({ text: `Sunucular dakikada bir kontrol edilir · Değiştirmek için: /minecraft ayar · /minecraft rol · ${ortak.KALDIRMA_IPUCU}` });
}

// Tek bir sunucunun rolü: /minecraft rol sunucu:<adres> rol:<rol> ya da kaldir:rol
function sunucuRolu(interaction, girdi) {
  const rol = interaction.options.getRole('rol');
  const kaldir = interaction.options.getString('kaldir');
  if (rol && kaldir === 'rol') return { hata: 'Aynı anda hem rol seçip hem rolü kaldıramazsın.' };
  if (!rol && kaldir !== 'rol') return { hata: 'Sunucuya ne yapılacağını seç: `rol` ile bir rol ver ya da `kaldir:Kendi rolünü kaldır` ile genel role döndür.' };
  const durum = rol ? ortak.rolDenetle(interaction, rol) : {};
  if (durum.engel) return { hata: durum.engel };
  const kayit = minecraft.rolAyarla(interaction.guildId, girdi, rol?.id ?? null);
  if (!kayit) return { hata: BULUNAMADI };
  const ad = `**${duzAd(kayit.ad)}**`;
  if (!rol) return { satirlar: [`✅ ${ad} artık genel Minecraft rolünü kullanacak.`] };
  return { satirlar: [durum.uyari ? `⚠️ ${durum.uyari}` : `✅ ${ad} açılınca ${rol} etiketlenecek.`] };
}

// Kanal, rol, kaldır ve kapanış ayarları
function ayarlar(interaction) {
  const sonuc = ortak.kanalVeRol(interaction, ANAHTARLAR, 'Minecraft bildirimleri');
  if (sonuc.hata) return sonuc;
  const kapanis = interaction.options.getString('kapanis');
  if (kapanis) {
    ayarKaydet(interaction.guildId, 'minecraftKapanis', kapanis === 'acik');
    sonuc.satirlar.push(kapanis === 'acik' ? '✅ Sunucu kapanınca da haber verilecek.' : '✅ Yalnızca sunucu açılınca haber verilecek.');
  }
  return sonuc;
}

// Bildirim kanalına örnek bir açılış bildirimi gönderir; olanı anlatan satır döndürür
async function deneme(interaction) {
  const { minecraftKanali } = ayarlariGetir(interaction.guildId);
  if (!minecraftKanali) return '❌ Deneme bildirimi için önce bir kanal seç (`kanal` seçeneği).';
  const kanal = await interaction.guild.channels.fetch(minecraftKanali).catch(() => null);
  if (!kanal?.isTextBased()) return '❌ Bildirim kanalı bulunamadı; `kanal` seçeneğiyle yeniden seç.';
  await kanal.send(
    minecraft.bildirimMesaji({ ad: 'Örnek Sunucu', adres: 'oyun.ornek.com' }, 'acildi', { motd: 'Bu bir deneme bildirimidir', oyuncu: 3, enFazla: 20, surum: '1.21' }),
  );
  return `✅ ${kanal} kanalına deneme bildirimi gönderildi (kimse etiketlenmedi).`;
}

// Anlık durum: /minecraft durum. Sunucu seçilmezse listedekilerin hepsi sorgulanır.
async function durumGoster(interaction) {
  const kayitlar = minecraft.liste(interaction.guildId);
  const girdi = interaction.options.getString('sunucu');
  const secilen = girdi ? [kayitlar[minecraft.bul(kayitlar, girdi)]].filter(Boolean) : kayitlar;
  if (!secilen.length) {
    return interaction.reply({ content: `❌ ${girdi ? BULUNAMADI : 'Henüz sunucu eklenmemiş. `/minecraft ekle` ile ekle.'}`, flags: MessageFlags.Ephemeral });
  }
  // Sunuculara bağlanıldığı için 3 saniyeyi aşabilir
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const satirlar = await Promise.all(
    secilen.map(async (k) => {
      const d = await minecraft.sorgula(k.adres).catch(() => null);
      const bas = `**${duzAd(k.ad)}** · \`${k.adres}\``;
      if (!d?.acik) return `⚫ ${bas}\nKapalı ya da ulaşılamıyor.`;
      const oyuncu = d.oyuncu === null ? null : `${d.oyuncu}${d.enFazla ? `/${d.enFazla}` : ''} oyuncu`;
      return `🟢 ${bas}\n${[oyuncu, d.surum && duzAd(d.surum), `${d.gecikme} ms`].filter(Boolean).join(' · ')}`;
    }),
  );
  return interaction.editReply({
    embeds: [new EmbedBuilder().setTitle('⛏️ Minecraft sunucuları · şu an').setColor(RENK).setDescription(satirlar.join('\n\n').slice(0, 4000))],
    allowedMentions: { parse: [] },
  });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('minecraft')
    .setDescription('Minecraft sunucusu açılınca (istersen kapanınca da) bir kanala haber verir')
    .addSubcommand((s) =>
      s
        .setName('ekle')
        .setDescription('Takip edilecek bir Minecraft (Java) sunucusu ekler')
        .addStringOption((o) => o.setName('adres').setDescription('Sunucu adresi, ör. oyun.ornek.com ya da oyun.ornek.com:25570').setRequired(true).setMaxLength(260))
        .addStringOption((o) => o.setName('ad').setDescription('Bildirimde görünecek ad (boş: adres)').setMaxLength(minecraft.AD_SINIRI))
        .addRoleOption((o) => o.setName('rol').setDescription('Bu sunucu açılınca etiketlenecek rol (boş: genel rol)')),
    )
    .addSubcommand((s) => s.setName('cikar').setDescription('Bir sunucuyu takipten çıkarır').addStringOption(sunucuSecenegi('Çıkarılacak sunucu', true)))
    .addSubcommand((s) =>
      s
        .setName('ayar')
        .setDescription('Ayarları ve sunucuları gösterir; seçenek verirsen yalnızca onları değiştirir')
        .addChannelOption(ortak.kanalSecenegi('Bildirimlerin gönderileceği kanal'))
        .addRoleOption(ortak.rolSecenegi('Sunucu açılınca etiketlenecek genel rol (tek sunucu için: /minecraft rol)'))
        .addStringOption((o) =>
          o
            .setName('kapanis')
            .setDescription('Sunucu kapanınca da haber verilsin mi? (varsayılan: açık; kapanışta kimse etiketlenmez)')
            .addChoices({ name: 'Açık', value: 'acik' }, { name: 'Kapalı', value: 'kapali' }),
        )
        .addStringOption(ortak.kaldirSecenegi)
        .addBooleanOption((o) => o.setName('test').setDescription('Bildirim kanalına örnek bir bildirim gönderilsin mi?')),
    )
    .addSubcommand((s) =>
      s
        .setName('rol')
        .setDescription('Bir sunucuya genel rol yerine kendi rolünü verir ya da kaldırır')
        .addStringOption(sunucuSecenegi('Rolü değiştirilecek sunucu', true))
        .addRoleOption((o) => o.setName('rol').setDescription('Bu sunucu açılınca etiketlenecek rol'))
        .addStringOption(ortak.ogeKaldirSecenegi),
    )
    .addSubcommand((s) =>
      s.setName('durum').setDescription('Sunucuların şu an açık olup olmadığını ve oyuncu sayısını gösterir').addStringOption(sunucuSecenegi('Hangi sunucu? (boş: hepsi)', false)),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild),

  // sunucu seçeneğine yazarken takip edilenler önerilir
  async autocomplete(interaction) {
    const yazilan = interaction.options.getFocused().trim().toLocaleLowerCase('tr');
    const oneriler = minecraft
      .liste(interaction.guildId)
      .filter((k) => k.ad.toLocaleLowerCase('tr').includes(yazilan) || k.adres.includes(yazilan.toLowerCase()))
      .slice(0, 25)
      .map((k) => ({ name: (k.ad === k.adres ? k.adres : `${k.ad} · ${k.adres}`).slice(0, 100), value: k.adres.slice(0, 100) }));
    await interaction.respond(oneriler);
  },

  async execute(interaction) {
    const alt = interaction.options.getSubcommand();
    const sunucuId = interaction.guildId;
    const cevapla = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

    if (alt === 'ayar' || alt === 'rol') {
      const { hata, satirlar } = alt === 'rol' ? sunucuRolu(interaction, interaction.options.getString('sunucu', true)) : ayarlar(interaction);
      if (hata) return cevapla(`❌ ${hata}`);
      if (alt === 'ayar' && interaction.options.getBoolean('test')) satirlar.push(await deneme(interaction));
      return ortak.ayarCevabi(interaction, satirlar, kart(sunucuId));
    }

    if (alt === 'durum') return durumGoster(interaction);

    if (alt === 'ekle') {
      const rol = interaction.options.getRole('rol');
      const rolDurumu = rol ? ortak.rolDenetle(interaction, rol) : {};
      if (rolDurumu.engel) return cevapla(`❌ ${rolDurumu.engel}`);
      // Sunucuya bağlanıldığı için 3 saniyeyi aşabilir
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      let sonuc;
      try {
        sonuc = await minecraft.ekle(sunucuId, interaction.options.getString('adres', true), { ad: interaction.options.getString('ad') });
      } catch (hata) {
        console.error('/minecraft ekle hatası:', hata.message);
        return interaction.editReply('❌ Sunucu eklenirken bir hata oluştu. Biraz sonra yeniden dene.');
      }
      if (sonuc.hata) return interaction.editReply(`❌ ${sonuc.hata}`);
      if (rol) minecraft.rolAyarla(sunucuId, sonuc.kayit.adres, rol.id);
      const ad = `**${duzAd(sonuc.kayit.ad)}** (\`${sonuc.kayit.adres}\`)`;
      return interaction.editReply({
        content: [
          `✅ ${ad} takibe alındı.`,
          sonuc.durum?.acik
            ? '🟢 Sunucu şu an açık. Kapanıp yeniden açıldığında haber vereceğim.'
            : '⚫ Sunucu şu an kapalı ya da ulaşılamıyor. Açıldığı anda (en geç bir dakika içinde) haber vereceğim.',
          rol && (rolDurumu.uyari ? `⚠️ ${rolDurumu.uyari}` : `Açılınca ${rol} etiketlenecek.`),
          ortak.kanalVarsay(interaction, ANAHTARLAR.kanal, 'minecraft'),
        ]
          .filter(Boolean)
          .join('\n'),
        allowedMentions: { parse: [] },
      });
    }

    // cikar
    const silinen = minecraft.cikar(sunucuId, interaction.options.getString('sunucu', true));
    if (!silinen) return cevapla(`❌ ${BULUNAMADI}`);
    return cevapla(`✅ **${duzAd(silinen.ad)}** (\`${silinen.adres}\`) takipten çıkarıldı.`);
  },
};
