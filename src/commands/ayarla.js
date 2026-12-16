const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  InteractionContextType,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
} = require('discord.js');
const { ayarlariGetir, ayarKaydet } = require('../depo');
const { yazabilirMi, kullaniciYazabilirMi, otoRolEngeli } = require('../yardimci');
const { KATEGORILER, kategoriAcik } = require('../gunluk');
const koruma = require('../koruma');
const seviye = require('../seviye');
const uyari = require('../uyari');
const instagram = require('../instagram');
const yapayzeka = require('../yapayzeka');

// Bir ayar, ait olduğu alt komutun "kaldir" seçeneğiyle kaldırılır (bütün komutlarda aynı kural).
// seçim değeri -> depodaki anahtar, cevapta görünen ad, kaldırınca ne olacağı ve aynı anda verilemeyecek seçenek
const KALDIRMALAR = {
  gunluk: {
    kanal: { anahtar: 'logKanali', ad: 'Log kanalı', secim: 'Log kanalı (kayıtları durdurur)', sonuc: 'Olaylar artık hiçbir kanala yazılmıyor.', secenek: 'kanal' },
  },
  hosgeldin: {
    kanal: { anahtar: 'hosgeldinKanali', ad: 'Hoş geldin kanalı', secim: 'Hoş geldin kanalı (mesajı durdurur)', sonuc: 'Yeni üyelere hoş geldin mesajı atılmayacak.', secenek: 'kanal' },
    'oto-rol': { anahtar: 'otoRol', ad: 'Oto rol', secim: 'Oto rol', sonuc: 'Yeni üyelere artık rol verilmeyecek.', secenek: 'oto-rol' },
    mesaj: { anahtar: 'hosgeldinMesaji', ad: 'Özel hoş geldin mesajı', secim: 'Özel mesaj (varsayılan mesaja döner)', sonuc: 'Varsayılan mesaj kullanılacak.', secenek: 'mesaj' },
  },
};
const kaldirSecenegi = (alt) => (o) =>
  o
    .setName('kaldir')
    .setDescription('Bir ayarı kaldırır')
    .addChoices(...Object.entries(KALDIRMALAR[alt]).map(([value, { secim }]) => ({ name: secim, value })));
const kaldirilacak = (interaction, alt) => KALDIRMALAR[alt][interaction.options.getString('kaldir')] ?? null;
function kaldirUygula(sunucuId, { anahtar, ad, sonuc }) {
  ayarKaydet(sunucuId, anahtar, null);
  return `✅ ${ad} ayarı kaldırıldı. ${sonuc}`;
}

// Eski /ayarla sifirla alt komutunun seçenekleri. Alt komut artık yüklenmiyor; komutlar Discord'a yeniden
// yüklenene kadar eski biçimle gelen istekler için duruyor.
const AYARLAR = {
  'log-kanali': { anahtar: 'logKanali', ad: 'Log kanalı' },
  'hosgeldin-kanali': { anahtar: 'hosgeldinKanali', ad: 'Hoş geldin kanalı' },
  'hosgeldin-mesaji': { anahtar: 'hosgeldinMesaji', ad: 'Özel hoş geldin mesajı' },
  'oto-rol': { anahtar: 'otoRol', ad: 'Oto rol' },
};
const DURUMLAR = [
  { name: 'Açık', value: 'acik' },
  { name: 'Kapalı', value: 'kapali' },
];
// Durum yalnızca renkle anlatılmaz; yanında hep yazısı da bulunur
const durumMetni = (acik) => (acik ? '🟢 Açık' : '⚫ Kapalı');
const KULLANILAMIYOR = 'Bu özellik bu botta şu an kullanılamıyor.';
const kisalt = (metin, sinir) => (metin.length > sinir ? `${metin.slice(0, sinir - 1)}…` : metin);

// --- Hoş geldin mesajı ---
const HOSGELDIN_SINIRI = 500;
const VARSAYILAN_HOSGELDIN = '👋 Hoş geldin {uye}! Seninle birlikte **{sayi}** kişiyiz.';

// Yeni üyeye yazılacak metin. Sunucu kendi metnini ayarlamadıysa varsayılan kullanılır.
// {uye}: üyenin etiketi, {sunucu}: sunucunun adı, {sayi}: üye sayısı. Yer tutucular tek geçişte
// doldurulur; sunucu adının içindeki "{uye}" gibi bir yazı yeniden işlenmez.
function hosgeldinMetni(ayarlar, uye) {
  const degerler = { uye: `<@${uye.id}>`, sunucu: uye.guild.name, sayi: String(uye.guild.memberCount) };
  return (ayarlar.hosgeldinMesaji || VARSAYILAN_HOSGELDIN).replace(/\{(uye|sunucu|sayi)\}/g, (_, ad) => degerler[ad]).slice(0, 2000);
}

// kanal.send'e verilecek hali. Metni sunucu yöneticisi yazar: yalnızca gelen üye etiketlenir;
// metindeki @everyone, rol ve başka kullanıcı etiketleri bildirim göndermez.
const hosgeldinMesaji = (ayarlar, uye) => ({ content: hosgeldinMetni(ayarlar, uye), allowedMentions: { users: [uye.id] } });

// Bu komutun ayarları. Bütün özelliklerin durumu için bkz. genelBakis.
function ayarKarti(sunucuId) {
  const a = ayarlariGetir(sunucuId);
  return new EmbedBuilder()
    .setTitle('⚙️ Sunucu ayarları')
    .setColor(0x5865f2)
    .addFields(
      { name: 'Log kanalı', value: a.logKanali ? `<#${a.logKanali}>` : 'Ayarlanmadı', inline: true },
      { name: 'Hoş geldin kanalı', value: a.hosgeldinKanali ? `<#${a.hosgeldinKanali}>` : 'Ayarlanmadı', inline: true },
      { name: 'Oto rol', value: a.otoRol ? `<@&${a.otoRol}>` : 'Ayarlanmadı', inline: true },
      { name: 'Hoş geldin mesajı', value: a.hosgeldinMesaji ? kisalt(a.hosgeldinMesaji, 300) : `Varsayılan: ${VARSAYILAN_HOSGELDIN}` },
      { name: 'Kanal özetleri (/ozetle)', value: durumMetni(a.ozetAcik), inline: true },
      {
        name: 'Log kategorileri',
        value: Object.entries(KATEGORILER)
          .map(([k, ad]) => `${durumMetni(kategoriAcik(a, k))} · ${ad}`)
          .join('\n'),
      },
    )
    .setFooter({ text: 'Kaldırmak için: kaldir seçeneği · Bütün özelliklerin durumu ve botun eksik izinleri: /ayarla goster' });
}

// Botun işini yapabilmesi için gereken izinler ve eksikse neyin çalışmayacağı
const BOT_IZINLERI = [
  [PermissionFlagsBits.ViewChannel, 'Kanalları Görüntüle', 'hiçbir kanalı göremem'],
  [PermissionFlagsBits.SendMessages, 'Mesaj Gönder', 'bildirim ve log yazamam'],
  [PermissionFlagsBits.EmbedLinks, 'Bağlantı Yerleştir', 'log ve bildirim kartları görünmez'],
  [PermissionFlagsBits.ReadMessageHistory, 'Mesaj Geçmişini Oku', '`/temizle` ve `/ozetle` çalışmaz'],
  [PermissionFlagsBits.ManageMessages, 'Mesajları Yönet', '`/temizle` ve koruma mesaj silemez'],
  [PermissionFlagsBits.ModerateMembers, 'Üyelere Zaman Aşımı Uygula', '`/sustur`, koruma ve uyarı kuralları susturamaz'],
  [PermissionFlagsBits.KickMembers, 'Üyeleri At', '`/kick` çalışmaz'],
  [PermissionFlagsBits.BanMembers, 'Üyeleri Yasakla', '`/ban` ve `/unban` çalışmaz'],
  [PermissionFlagsBits.ManageRoles, 'Rolleri Yönet', 'oto rol, rol menüsü, seviye ödülleri ve `/kilit` çalışmaz'],
  [PermissionFlagsBits.ManageChannels, 'Kanalları Yönet', '`/sunucukur` ve `/sunucusil` çalışmaz'],
  [PermissionFlagsBits.ViewAuditLog, 'Denetim Kaydını Görüntüle', 'log kanalında işlemi kimin yaptığı yazmaz'],
];

// /ayarla goster: her özellik açık mı, botun eksik izinleri, bot genelindeki durum. Her kapalı ya da
// eksik satırın yanında nasıl düzeltileceği yazar.
function genelBakis(interaction) {
  const sunucuId = interaction.guildId;
  const a = ayarlariGetir(sunucuId);
  const k = koruma.ayarCoz(a);
  const zekaHazir = yapayzeka.hazir() && yapayzeka.izinli(sunucuId);
  const icerik = koruma.icerikOkunabilir(interaction.client);
  // ayrinti: açıkken gösterilen değer (kanal, rol…); ipucu: kapalıyken nasıl açılacağı
  const satir = (acik, ad, ayrinti, ipucu) => (acik ? `${durumMetni(true)} · ${ad}${ayrinti ? `: ${ayrinti}` : ''}` : `${durumMetni(false)} · ${ad} → ${ipucu}`);
  const kanalSatiri = (id, ad, ipucu) => satir(Boolean(id), ad, `<#${id}>`, ipucu);
  const yok = (ad) => `⚪ Kullanılamıyor · ${ad} (bu botta şu an kullanılamıyor)`;
  const kurallar = uyari.kurallar(sunucuId);

  const ozellikler = [
    kanalSatiri(a.logKanali, 'Log kanalı', '`/ayarla gunluk kanal:`'),
    kanalSatiri(a.hosgeldinKanali, 'Hoş geldin mesajı', '`/ayarla hosgeldin kanal:`'),
    satir(Boolean(a.otoRol), 'Oto rol', `<@&${a.otoRol}>`, '`/ayarla hosgeldin oto-rol:`'),
    satir(k.spam, 'Spam koruması', null, '`/koruma filtre tur:Spam durum:Açık`'),
    satir(k.kufur, 'Küfür filtresi', null, '`/koruma filtre`'),
    satir(k.baglanti, 'Zararlı bağlantı denetimi', null, '`/koruma filtre`'),
    satir(k.gorsel, 'Dolandırıcılık görseli denetimi', null, '`/koruma filtre`'),
    satir(seviye.ayarCoz(a).acik, 'Seviye sistemi', null, '`/seviye ayar durum:Açık`'),
    kanalSatiri(a.oyunKanali, 'Oyun fırsatları', '`/oyun ayar kanal:`'),
    kanalSatiri(a.yayinKanali, 'Yayın bildirimleri', '`/yayin ayar kanal:`'),
    kanalSatiri(a.haberKanali, 'Haber bildirimleri', '`/haber ayar kanal:`'),
    instagram.hazir() && instagram.izinli(sunucuId) ? kanalSatiri(a.instagramKanali, 'Instagram bildirimleri', '`/instagram ayar kanal:`') : yok('Instagram bildirimleri'),
    kanalSatiri(a.minecraftKanali, 'Minecraft sunucu bildirimleri', '`/minecraft ayar kanal:`'),
    satir(kurallar.length > 0, 'Otomatik uyarı kuralları', `${kurallar.length} kural`, '`/uyari kural`'),
    zekaHazir ? satir(a.ozetAcik === true, 'Kanal özetleri (`/ozetle`)', null, '`/ayarla ozet durum:Açık`') : yok('Kanal özetleri (`/ozetle`)'),
  ];

  const izinler = interaction.guild.members.me.permissions;
  const eksik = BOT_IZINLERI.filter(([izin]) => !izinler.has(izin)).map(([, ad, sonuc]) => `⚠️ **${ad}** yok: ${sonuc}`);

  return new EmbedBuilder()
    .setTitle('⚙️ Sunucu ayarları · genel bakış')
    .setColor(eksik.length ? 0xfee75c : 0x5865f2)
    .setDescription(ozellikler.join('\n'))
    .addFields(
      {
        name: 'Log kategorileri',
        value: Object.entries(KATEGORILER)
          .map(([kategori, ad]) => `${durumMetni(kategoriAcik(a, kategori))} · ${ad}`)
          .join('\n'),
      },
      {
        name: 'Botun izinleri',
        value: eksik.length ? `${eksik.join('\n')}\n-# Düzeltmek için: Sunucu Ayarları → Roller → Voyager` : '✅ Gereken izinlerin hepsi var.',
      },
      {
        name: 'Bot geneli (sunucudan değiştirilemez)',
        value: [
          `${durumMetni(icerik)} · Mesaj içeriğini okuma${icerik ? '' : ': küfür filtresi, bağlantı ve görsel denetimi, `/ozetle` ve silinen ya da düzenlenen mesajların içeriği çalışmaz. Bunu yalnızca botun sahibi açabilir.'}`,
          zekaHazir ? `${durumMetni(true)} · Yapay zekâ (\`/sor\`, \`/ozetle\`)` : `⚪ Kullanılamıyor · Yapay zekâ (\`/sor\`, \`/ozetle\`). ${KULLANILAMIYOR}`,
        ].join('\n'),
      },
    );
}

// /ayarla gunluk: kanal ve kategoriler. Seçeneksiz ayarları gösterir.
function gunluk(interaction) {
  const sunucuId = interaction.guildId;
  const kanal = interaction.options.getChannel('kanal');
  const kategori = interaction.options.getString('kategori');
  const durum = interaction.options.getString('durum');
  const kaldir = kaldirilacak(interaction, 'gunluk');
  if (!kanal && !kategori && !durum && !kaldir) return null;
  if (kanal && kaldir) return { hata: 'Aynı anda hem kanal seçip hem kanalı kaldıramazsın.' };
  if (kategori && !durum) return { hata: 'Kategoriyi açmak ya da kapatmak için `durum` da seç.' };
  if (kanal && !yazabilirMi(kanal, [PermissionFlagsBits.EmbedLinks])) {
    return { hata: `${kanal} kanalına yazamıyorum. Bana orada Kanalı Görüntüle, Mesaj Gönder ve Bağlantı Yerleştir izinlerini ver.` };
  }
  const satirlar = [];
  if (kaldir) satirlar.push(kaldirUygula(sunucuId, kaldir));
  if (kanal) {
    ayarKaydet(sunucuId, 'logKanali', kanal.id);
    satirlar.push(`✅ Log kanalı ${kanal} olarak ayarlandı.`);
  }
  if (durum) {
    // Kategori seçilmeden verilen durum bütün kategorilere uygulanır
    const acik = durum === 'acik';
    const secilenler = !kategori || kategori === 'hepsi' ? Object.keys(KATEGORILER) : [kategori];
    const kategoriler = { ...ayarlariGetir(sunucuId).logKategorileri };
    for (const k of secilenler) kategoriler[k] = acik;
    ayarKaydet(sunucuId, 'logKategorileri', kategoriler);
    const ad = secilenler.length > 1 ? 'Tüm kategoriler' : KATEGORILER[kategori];
    satirlar.push(`✅ ${ad}: ${acik ? 'açık' : 'kapalı'}.`);
    if (acik && !ayarlariGetir(sunucuId).logKanali) satirlar.push('Kayıtların yazılması için `/ayarla gunluk kanal:` ile bir kanal seç.');
  }
  return { satirlar };
}

// /ayarla hosgeldin: hoş geldin kanalı, mesajın metni ve yeni gelene verilecek rol. Seçeneksiz ayarları gösterir.
async function hosgeldin(interaction) {
  const sunucuId = interaction.guildId;
  const kanal = interaction.options.getChannel('kanal');
  const rol = interaction.options.getRole('oto-rol');
  const mesaj = interaction.options.getString('mesaj')?.trim() || null;
  const deneme = interaction.options.getBoolean('test') === true;
  const kaldir = kaldirilacak(interaction, 'hosgeldin');
  if (!kanal && !rol && !mesaj && !deneme && !kaldir) return null;
  if (kaldir && { kanal, 'oto-rol': rol, mesaj }[kaldir.secenek]) return { hata: `${kaldir.ad} için aynı anda hem yeni değer verip hem kaldıramazsın.` };
  if (kanal && !yazabilirMi(kanal)) return { hata: `${kanal} kanalına yazamıyorum. Bana orada Kanalı Görüntüle ve Mesaj Gönder izinlerini ver.` };
  const engel = rol && otoRolEngeli(interaction, rol);
  if (engel) return { hata: engel };

  // Mesajın gideceği kanal: bu komutta seçilen, yoksa kayıtlı olan
  const onceki = ayarlariGetir(sunucuId);
  const kanalKalkiyor = kaldir?.secenek === 'kanal';
  const hedef = kanal ?? (onceki.hosgeldinKanali && !kanalKalkiyor ? await interaction.guild.channels.fetch(onceki.hosgeldinKanali).catch(() => null) : null);
  if (deneme && !hedef) return { hata: 'Deneme mesajı için önce `kanal` ile bir hoş geldin kanalı seç.' };
  if (deneme && !yazabilirMi(hedef)) return { hata: `${hedef} kanalına yazamıyorum. Bana orada Kanalı Görüntüle ve Mesaj Gönder izinlerini ver.` };
  // Metni komutu kullanan yazar, kanala bot gönderir: kişi kendi yazamadığı bir kanala (ör. duyuru kanalı)
  // bot üzerinden yazı yazdıramasın
  const ozelMetin = Boolean(mesaj || (onceki.hosgeldinMesaji && kaldir?.secenek !== 'mesaj'));
  if (hedef && (deneme || (ozelMetin && (kanal || mesaj))) && !kullaniciYazabilirMi(interaction, hedef)) {
    return { hata: `${hedef} kanalına sen de yazamıyorsun. Özel hoş geldin mesajı yalnızca senin de yazabildiğin bir kanala gönderilebilir.` };
  }

  const satirlar = [];
  if (kaldir) satirlar.push(kaldirUygula(sunucuId, kaldir));
  if (kanal) {
    ayarKaydet(sunucuId, 'hosgeldinKanali', kanal.id);
    satirlar.push(`✅ Hoş geldin kanalı ${kanal} olarak ayarlandı.`);
  }
  if (rol) {
    ayarKaydet(sunucuId, 'otoRol', rol.id);
    satirlar.push(`✅ Yeni üyelere ${rol} rolü verilecek.`);
  }
  if (mesaj) {
    ayarKaydet(sunucuId, 'hosgeldinMesaji', mesaj);
    satirlar.push('✅ Hoş geldin mesajı kaydedildi. Varsayılana dönmek için `/ayarla hosgeldin kaldir:Özel mesaj`.');
    if (!hedef) satirlar.push('Mesajın gönderilmesi için `/ayarla hosgeldin kanal:` ile bir kanal seç.');
  }
  if (deneme) {
    // Deneme, komutu kullanan kişi yeni katılmış gibi gönderilir
    const gitti = await hedef.send(hosgeldinMesaji(ayarlariGetir(sunucuId), { id: interaction.user.id, guild: interaction.guild })).then(() => true, () => false);
    satirlar.push(gitti ? `✅ Deneme mesajı ${hedef} kanalına gönderildi.` : `⚠️ Deneme mesajı ${hedef} kanalına gönderilemedi. Oradaki izinlerimi kontrol et.`);
  }
  return { satirlar };
}

function ozet(interaction) {
  const sunucuId = interaction.guildId;
  const acik = interaction.options.getString('durum', true) === 'acik';
  // Yapay zekâyı yalnızca botun sahibi kurabilir; sunucu yöneticisinin yapabileceği bir şey yok
  if (acik && !yapayzeka.hazir()) return { hata: KULLANILAMIYOR };
  if (acik && !koruma.icerikOkunabilir(interaction.client)) {
    return { hata: 'Bu özellik bu botta şu an kullanılamıyor: özetleme mesajların metnini okuyabilmeli, bot ise mesaj içeriğini okumuyor.' };
  }
  ayarKaydet(sunucuId, 'ozetAcik', acik);
  return {
    satirlar: acik
      ? [
          '✅ Özetleme açık. Üyeler `/ozetle` ile bulundukları kanalın son mesajlarını özetletebilir.',
          'ℹ️ Özetlenen mesajlar Google\'ın yapay zekâsına gönderilir; bot mesajları saklamaz. Yalnızca kanalın mesaj geçmişini okuyabilenler özet alabilir. Özet varsayılan olarak yalnızca isteyene görünür.',
          'Her özet, kişinin günlük `/sor` hakkından bir tane kullanır.',
        ]
      : ['✅ Özetleme kapatıldı.'],
  };
}

// Eski /ayarla sifirla (bkz. AYARLAR)
function sifirla(interaction) {
  const { anahtar, ad } = AYARLAR[interaction.options.getString('ayar', true)];
  ayarKaydet(interaction.guildId, anahtar, null);
  return { satirlar: [`✅ ${ad} ayarı kaldırıldı.`] };
}

const ALT_KOMUTLAR = { gunluk, hosgeldin, ozet, sifirla, goster: () => null };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ayarla')
    .setDescription('Sunucu ayarları: log kanalı, hoş geldin, otomatik rol, kanal özetleri')
    .addSubcommand((s) =>
      s
        .setName('gunluk')
        .setDescription('Üye, mesaj, ses ve yönetim olaylarının yazılacağı log kanalı ve kategorileri')
        .addChannelOption((o) => o.setName('kanal').setDescription('Log kanalı').addChannelTypes(ChannelType.GuildText))
        .addStringOption((o) =>
          o
            .setName('kategori')
            .setDescription('Açılıp kapatılacak olay türü (boş: hepsi)')
            .addChoices({ name: 'Hepsi', value: 'hepsi' }, ...Object.entries(KATEGORILER).map(([value, name]) => ({ name, value }))),
        )
        .addStringOption((o) => o.setName('durum').setDescription('Kategori açık mı kapalı mı?').addChoices(...DURUMLAR))
        .addStringOption(kaldirSecenegi('gunluk')),
    )
    .addSubcommand((s) =>
      s
        .setName('hosgeldin')
        .setDescription('Yeni üyelere hoş geldin mesajının atılacağı kanal, mesajın metni ve otomatik verilecek rol')
        .addChannelOption((o) => o.setName('kanal').setDescription('Hoş geldin kanalı').addChannelTypes(ChannelType.GuildText))
        .addRoleOption((o) => o.setName('oto-rol').setDescription('Yeni üyelere otomatik verilecek rol'))
        .addStringOption((o) =>
          o.setName('mesaj').setDescription('Mesaj metni ({uye}, {sunucu} ve {sayi} yazdığın yere üye, sunucu adı ve üye sayısı gelir)').setMaxLength(HOSGELDIN_SINIRI),
        )
        .addBooleanOption((o) => o.setName('test').setDescription('Kanala deneme mesajı gönderilsin mi?'))
        .addStringOption(kaldirSecenegi('hosgeldin')),
    )
    .addSubcommand((s) =>
      s
        .setName('ozet')
        .setDescription('/ozetle ile kanal özetlerini açar (mesajlar özetlenmek için Google\'a gönderilir)')
        .addStringOption((o) => o.setName('durum').setDescription('Açık mı kapalı mı?').setRequired(true).addChoices(...DURUMLAR)),
    )
    .addSubcommand((s) => s.setName('goster').setDescription('Genel bakış: hangi özellik açık, botun eksik izinleri ve nasıl düzeltileceği'))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const alt = interaction.options.getSubcommand();
    // Alt komut null döndürürse (seçenek verilmedi) yalnızca ayarlar gösterilir
    const sonuc = await ALT_KOMUTLAR[alt](interaction);
    if (sonuc?.hata) return interaction.reply({ content: `❌ ${sonuc.hata}`, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    return interaction.reply({
      content: sonuc?.satirlar.join('\n') || undefined,
      embeds: [alt === 'goster' ? genelBakis(interaction) : ayarKarti(interaction.guildId)],
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  },

  // Yeni üye geldiğinde index.js kullanır
  hosgeldinMetni,
  hosgeldinMesaji,
  VARSAYILAN_HOSGELDIN,
};
