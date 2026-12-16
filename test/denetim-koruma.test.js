// Aralık 2026 denetiminin koruma, görsel denetimi, fırsat ve yapay zekâ bulguları için gerileme testleri
// (VGR-33, 34, 35, 36, 41, 42, 46, 51, 52, 66; KD-08, KD-19). Çalıştırmak için: npm test
//
// Bot başlatılmaz; Discord'a ya da başka bir servise bağlanılmaz. fetch sahtesiyle değiştirilir, veri geçici
// bir klasöre yazılır.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const VERI = fs.mkdtempSync(path.join(os.tmpdir(), 'voyager-denetim-koruma-'));
process.env.VERI_KLASORU = VERI;
process.env.CLIENT_ID = '0';
process.env.GEMINI_API_KEY = 'test-anahtari';
process.env.GEMINI_MODEL = 'test-modeli';
after(() => fs.rmSync(VERI, { recursive: true, force: true }));

global.fetch = async () => {
  throw new Error('Bu testte ağa çıkılmaz');
};

const { Collection, PermissionFlagsBits: P, PermissionsBitField } = require('discord.js');
const src = (dosya) => require(path.join(__dirname, '..', 'src', dosya));
const depo = src('depo');
const baglanti = src('baglanti');
const izinli = (...izinler) => new PermissionsBitField(izinler);
const ozet = (metin) => crypto.createHash('sha256').update(Buffer.from(metin)).digest('hex');

// Görsel denetimi açılmadan önce: eski sürümün sunucusuz kara liste kaydı (VGR-36)
depo.yaz('gorsel-kara', { [ozet('eski.png')]: { zaman: Date.now(), sebep: 'eski kayıt' } });
const gorsel = src('gorsel');
const koruma = src('koruma');
const yz = src('yapayzeka');

// --- Sahte Discord nesneleri ---
let no = 0;
// ekler: dosya adları (indirilince içerik dosya adının kendisidir) ya da { ad, tur, boyut }
const ekYap = (ekler) =>
  new Collection(
    ekler.map((e, i) => {
      const { ad, tur = 'image/png', boyut = 100 } = typeof e === 'string' ? { ad: e } : e;
      return [String(i), { url: `https://cdn.discordapp.com/attachments/1/${ad}`, contentType: tur, size: boyut }];
    }),
  );

function mesajYap({ sunucu, ekler = [], kisi = 'k1', kanal = 'c1', metin = '', yeni = false, iletilen = null, izinler = [] }) {
  const m = {
    id: `m${++no}`,
    silindi: false,
    content: metin,
    channelId: kanal,
    guild: { id: sunucu, name: 'Deneme', channels: { fetch: async () => null } },
    author: { id: kisi, tag: kisi, bot: false, dmler: [], toString: () => `<@${kisi}>`, send: async (d) => m.author.dmler.push(d) },
    member: {
      joinedTimestamp: yeni ? Date.now() : Date.now() - 365 * 864e5,
      permissions: izinli(...izinler),
      moderatable: true,
      susturuldu: 0,
      timeout: async () => m.member.susturuldu++,
    },
    kanalaGiden: [],
    channel: {
      id: kanal,
      send: async (d) => (m.kanalaGiden.push(d), { delete: async () => {} }),
      bulkDelete: async (idler) => new Collection(idler.map((id) => [id, {}])),
      toString: () => `<#${kanal}>`,
    },
    attachments: ekYap(ekler),
    messageSnapshots: new Collection(iletilen ? [['s1', { content: iletilen.metin ?? '', attachments: ekYap(iletilen.ekler ?? []) }]] : []),
    delete: async () => {
      m.silindi = true;
    },
  };
  return m;
}

// Discord CDN'den indirilen görselin içeriği dosya adıdır; model isteklerine karar() cevap verir
function sahteAg(karar) {
  const istekler = [];
  global.fetch = async (adres, secenek) => {
    if (String(adres).startsWith('https://cdn.discordapp.com/')) {
      return { ok: true, status: 200, headers: new Map(), body: [Buffer.from(String(adres).split('/').pop())] };
    }
    const govde = JSON.parse(secenek.body);
    istekler.push(govde);
    const resimler = govde.contents[0].parts.filter((p) => p.inlineData).map((p) => Buffer.from(p.inlineData.data, 'base64').toString());
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(karar(resimler)) }] } }] }) };
  };
  return istekler;
}
const DOLANDIRICILIK = { dolandiricilik: true, guven: 95, tur: 'sahte çekiliş', sebep: 'Ünlü adına para dağıtılıyor.' };
const TEMIZ = { dolandiricilik: false, guven: 95, tur: 'yok', sebep: 'Sıradan görsel.' };
const AYAR = { gorselKapsam: 'riskli', gorselDakika: 1440 };

async function sessiz(is) {
  const asil = { log: console.log, error: console.error };
  console.log = () => {};
  console.error = () => {};
  try {
    return await is();
  } finally {
    Object.assign(console, asil);
  }
}

// --- Bağlantı denetimi ---
test('VGR-33: bozuk kodlanmış tek bir adres mesajın öteki adreslerinin denetimini durdurmaz', () => {
  assert.doesNotThrow(() => baglanti.baglantilar('https://%@x'));
  for (const metin of ['https://dlscord-nitro.com/gift `https://%@x`', '||https://%@x|| https://dlscord-nitro.com/gift']) {
    assert.equal(baglanti.denetle(metin)?.alan, 'dlscord-nitro.com', metin);
  }
});

test('VGR-34: gizli bağlantı tırnak, ters tırnak, ] , <...> ya da biçimlendirmeyle atlatılamaz', () => {
  const sahte = [
    "[discord.com](https://kotu.site/'x)",
    '[discord.com](https://kotu.site/`x)',
    "[discord.com](<https://kotu.site/a'b>)",
    '[discord.com](https://kotu.site/a]b)',
    '[discord.com]( https://kotu.site )',
    '[**discord.com**](https://kotu.site)',
    '[||discord.com||](https://kotu.site)',
    '[ [discord.com] ](https://kotu.site)',
  ];
  for (const metin of sahte) assert.match(baglanti.denetle(metin)?.sebep ?? '', /Görünen adresle \(discord\.com\)/, metin);
  // Görünen ile gidilen aynı sitedeyse ya da görünen yazı adres değilse dokunulmaz
  for (const metin of ["[discord.com](https://discord.com/x'y)", '[**kalın** yazı](https://ornek.com)', '[bak](https://ornek.com/a]b)']) {
    assert.equal(baglanti.denetle(metin), null, metin);
  }
});

// --- İletilen mesajlar ---
test('VGR-35: iletilen mesajın metni ve ekleri bağlantı, küfür ve spam süzgeçlerinden geçer', async () => {
  depo.ayarKaydet('ilet-1', 'korumaBaglanti', true);
  const link = mesajYap({ sunucu: 'ilet-1', iletilen: { metin: 'bedava nitro https://dlscord-nitro.com/gift' } });
  await sessiz(() => koruma.mesajGeldi(link));
  assert.equal(link.silindi, true, 'iletilen zararlı bağlantı');
  assert.ok(koruma.yakalandi(link));

  depo.ayarKaydet('ilet-2', 'korumaKufur', true);
  const kufur = mesajYap({ sunucu: 'ilet-2', iletilen: { metin: 'siktir git' } });
  await sessiz(() => koruma.mesajGeldi(kufur));
  assert.equal(kufur.silindi, true, 'iletilen küfür');

  // Tekrar imzası iletilen ekten de çıkar: aynı görsel art arda iletilince spam sayılır
  depo.ayarKaydet('ilet-3', 'korumaSpam', true);
  const tekrar = [];
  for (let i = 0; i < 4; i++) {
    const m = mesajYap({ sunucu: 'ilet-3', kisi: 'spamci', iletilen: { ekler: ['ayni.png'] } });
    tekrar.push(m);
    await sessiz(() => koruma.mesajGeldi(m));
  }
  assert.ok(koruma.yakalandi(tekrar.at(-1)), 'iletilen aynı ek dört kez');

  // İletilen ve yetkisiz @everyone + bağlantı
  const topluEtiket = mesajYap({ sunucu: 'ilet-3', kisi: 'etiketci', iletilen: { metin: '@everyone https://ornek.com' } });
  await sessiz(() => koruma.mesajGeldi(topluEtiket));
  assert.ok(koruma.yakalandi(topluEtiket));

  assert.equal(gorsel.mesajMetni(mesajYap({ sunucu: 'x', metin: 'a', iletilen: { metin: 'b' } })), 'a\nb');
  assert.equal(gorsel.mesajEkleri(mesajYap({ sunucu: 'x', ekler: ['1.png'], iletilen: { ekler: ['2.png'] } })).length, 2);
});

test('VGR-35: iletilen dolandırıcılık görseli görsel denetimine girer', async () => {
  const istekler = sahteAg(() => DOLANDIRICILIK);
  const m = mesajYap({ sunucu: 'ilet-gorsel', yeni: true, iletilen: { ekler: ['iletilen-scam.png'] } });
  await sessiz(() => gorsel.denetle(m, AYAR));
  assert.equal(istekler.length, 1);
  assert.equal(m.silindi, true);
});

// --- Görsel denetimi ---
test('VGR-36: görsel kararları sunucu başınadır; eski sunucusuz kara liste kaydı yok sayılır', async () => {
  const istekler = sahteAg(() => DOLANDIRICILIK);
  const ilk = mesajYap({ sunucu: 'sunucu-a', yeni: true, ekler: ['ortak.png'] });
  await sessiz(() => gorsel.denetle(ilk, AYAR));
  assert.equal(ilk.silindi, true);
  assert.equal(istekler.length, 1);

  // Aynı görsel başka sunucuda: o sunucunun kara listesi boş, mesaj riskli değil; dokunulmaz, sorulmaz
  const baska = mesajYap({ sunucu: 'sunucu-b', ekler: ['ortak.png'] });
  await sessiz(() => gorsel.denetle(baska, AYAR));
  assert.equal(baska.silindi, false);
  assert.equal(istekler.length, 1);

  // Eski sürümün bütün sunuculara geçen kaydı artık kimseyi etkilemez
  const eski = mesajYap({ sunucu: 'sunucu-a', kisi: 'k2', ekler: ['eski.png'] });
  await sessiz(() => gorsel.denetle(eski, AYAR));
  assert.equal(eski.silindi, false);
  const kayit = depo.oku('gorsel-kara', {});
  assert.ok(kayit[`sunucu-a:${ozet('ortak.png')}`], 'yeni kayıt sunucuyla birlikte yazılır');
  assert.ok(!kayit[ozet('eski.png')], 'eski sunucusuz kayıt yeniden yazılmaz');
});

test('VGR-36: düşük güvenli ya da "dolandırıcılık" kararı temiz diye önbelleğe alınmaz; temiz kararı da sunucu başınadır', async () => {
  let karar = { dolandiricilik: false, guven: 50, tur: 'yok', sebep: 'Emin değilim.' };
  const istekler = sahteAg(() => karar);
  const gonder = (sunucu, kisi = 'y1') => sessiz(() => gorsel.denetle(mesajYap({ sunucu, kisi, yeni: true, ekler: ['belirsiz.png'] }), AYAR));
  await gonder('temiz-1');
  await gonder('temiz-1');
  assert.equal(istekler.length, 2, 'düşük güvenli temiz kararı önbelleğe alınmaz');

  karar = { dolandiricilik: true, guven: 60, tur: 'belirsiz', sebep: 'Emin değilim.' };
  await gonder('temiz-1');
  await gonder('temiz-1');
  assert.equal(istekler.length, 4, 'eşiğin altındaki dolandırıcılık kararı önbelleğe alınmaz');

  karar = TEMIZ;
  await gonder('temiz-1');
  await gonder('temiz-1');
  assert.equal(istekler.length, 5, 'emin temiz kararı bu sunucuda önbelleğe alınır');
  await gonder('temiz-2');
  assert.equal(istekler.length, 6, 'öteki sunucu kendi kararını alır');
});

test('VGR-42: beşinci görsel ve 8 MB üstü görsel denetimden kaçamaz; GIF modele gitmez', async () => {
  const istekler = sahteAg((resimler) => (resimler.includes('gizli5.png') ? DOLANDIRICILIK : TEMIZ));
  const bes = mesajYap({ sunucu: 'buyuk-1', yeni: true, ekler: ['z1.png', 'z2.png', 'z3.png', 'z4.png', 'gizli5.png'] });
  await sessiz(() => gorsel.denetle(bes, AYAR));
  assert.equal(istekler.length, 2, 'dörderli iki grup halinde sorulur');
  assert.equal(bes.silindi, true, 'dört zararsız görselin arkasındaki beşinci görsel yakalanır');

  // Aynı görsel 9 MB'lık bir dosya olarak, riskli olmayan bir üyeden: parmak izi akış halinde çıkarılır ve
  // kara listeyle eşleşir; modele sorulmadan silinir
  const buyuk = mesajYap({ sunucu: 'buyuk-1', kisi: 'eski-uye', ekler: [{ ad: 'gizli5.png', boyut: 9 * 1024 * 1024 }] });
  await sessiz(() => gorsel.denetle(buyuk, AYAR));
  assert.equal(buyuk.silindi, true);
  assert.equal(istekler.length, 2);

  // GIF yalnızca kara listeyle karşılaştırılır, modele gönderilmez (VGR-67)
  const gif = mesajYap({ sunucu: 'buyuk-2', yeni: true, ekler: [{ ad: 'hareket.gif', tur: 'image/gif' }, 'duz.png'] });
  await sessiz(() => gorsel.denetle(gif, AYAR));
  assert.equal(istekler.length, 3);
  const parcalar = istekler[2].contents[0].parts.filter((p) => p.inlineData);
  assert.deepEqual(parcalar.map((p) => p.inlineData.mimeType), ['image/png']);
});

test('KD-19: görsel kararında üyenin adı kanalda anılmaz, kendisine özel mesajla haber verilir', async () => {
  sahteAg(() => DOLANDIRICILIK);
  const m = mesajYap({ sunucu: 'kd19', kisi: 'kurban', yeni: true, ekler: ['kd19.png'] });
  await sessiz(() => gorsel.denetle(m, AYAR));
  assert.equal(m.silindi, true);
  assert.ok(m.kanalaGiden.length >= 1);
  for (const d of m.kanalaGiden) assert.ok(!String(d.content).includes('kurban'), 'kanal uyarısı üyeyi anmaz');
  assert.equal(m.author.dmler.length, 1);
  const dm = m.author.dmler[0].content;
  assert.match(dm, /otomatik koruma/);
  assert.match(dm, /1 gün susturuldun/);
  assert.match(dm, /yetkililerine yaz/);
});

// --- /koruma ---
function etkilesim({ sunucu, alt, secenekler = {}, izinler = [P.ManageGuild], botIzinleri = [P.ManageMessages, P.ModerateMembers] }) {
  const cevaplar = [];
  return {
    cevaplar,
    guildId: sunucu,
    guild: {
      id: sunucu,
      members: { me: { id: 'bot', permissions: izinli(...botIzinleri) } },
      channels: { cache: new Collection() },
    },
    client: { user: { id: 'bot' }, options: { intents: { has: () => true } } },
    user: { id: 'mod' },
    member: { permissions: izinli(...izinler) },
    memberPermissions: izinli(...izinler),
    options: {
      getSubcommand: () => alt,
      getChannel: (ad) => secenekler[ad] ?? null,
      getRole: (ad) => secenekler[ad] ?? null,
      getString: (ad) => secenekler[ad] ?? null,
      getInteger: (ad) => secenekler[ad] ?? null,
      getBoolean: (ad) => secenekler[ad] ?? null,
    },
    reply: async (m) => cevaplar.push(typeof m === 'string' ? { content: m } : m),
  };
}
async function calistir(ad, ayarlar) {
  const e = etkilesim(ayarlar);
  await src(`commands/${ad}`).execute(e);
  return e.cevaplar.at(-1);
}

test('VGR-46: susturma içeren koruma kuralı Üyelere Zaman Aşımı Uygula yetkisi ister', async () => {
  const filtre = (secenekler, izinler) => calistir('koruma', { sunucu: 'vgr46', alt: 'filtre', secenekler, izinler });
  const ayar = () => koruma.ayarCoz(depo.ayarlariGetir('vgr46'));

  // Sıfırdan büyük süre
  assert.match((await filtre({ tur: 'kufur', 'susturma-dakika': 40320 })).content, /Zaman Aşımı Uygula/);
  assert.equal(ayar().kufurDakika, 0);
  // Varsayılan süresi sıfırdan büyük filtreyi açmak (bağlantı: 60 dakika)
  assert.match((await filtre({ tur: 'baglanti', durum: 'acik' })).content, /Zaman Aşımı Uygula/);
  assert.equal(ayar().baglanti, false);
  // Susturmasız açmak serbest
  assert.match((await filtre({ tur: 'baglanti', durum: 'acik', 'susturma-dakika': 0 })).content, /^✅ Bağlantı denetimi açık/);
  // Yetkisi olan sürelisini açabilir; süre okunur biçimde yazılır (KD-31)
  assert.match((await filtre({ tur: 'kufur', durum: 'acik', 'susturma-dakika': 1440 }, [P.ManageGuild, P.ModerateMembers])).content, /1 gün susturulur/);

  // Süreli küfür filtresine kelime eklemek de susturma kuralıdır
  const kelime = (izinler) => calistir('koruma', { sunucu: 'vgr46', alt: 'kelime', secenekler: { kelime: 'merhaba' }, izinler });
  assert.match((await kelime([P.ManageGuild])).content, /Zaman Aşımı Uygula/);
  assert.deepEqual(ayar().kelimeler, []);
  assert.match((await kelime([P.ManageGuild, P.ModerateMembers])).content, /eklendi/);

  // Bağlantı denetimi susturmalıysa alan engellemek de öyle
  await filtre({ tur: 'baglanti', 'susturma-dakika': 60 }, [P.ManageGuild, P.ModerateMembers]);
  const alan = (izinler) => calistir('koruma', { sunucu: 'vgr46', alt: 'alan', secenekler: { alan: 'kotu.site', islem: 'engel' }, izinler });
  assert.match((await alan([P.ManageGuild])).content, /Zaman Aşımı Uygula/);
  assert.match((await alan([P.ManageGuild, P.ModerateMembers])).content, /engellendi/);
});

test('KD-08 / KD-33: /koruma botun kurulumundan söz etmez, "görsel" der', async () => {
  const e = etkilesim({ sunucu: 'kd08', alt: 'filtre', secenekler: { tur: 'kufur', durum: 'acik', 'susturma-dakika': 0 } });
  e.client.options.intents.has = () => false;
  await src('commands/koruma').execute(e);
  assert.equal(e.cevaplar.at(-1).content, '❌ Bu özellik bu botta şu an kullanılamıyor.');
  const json = JSON.stringify(src('commands/koruma').data.toJSON());
  assert.ok(!/resim/i.test(json), 'komut seçeneklerinde "resim" geçmez');
});

// --- Oyun fırsatları ---
test('VGR-51: oyun adı ve açıklaması gizli bağlantı kuramaz; Epic adresi denetlenir', async () => {
  const firsatlar = src('firsatlar');
  const ad = 'Free Nitro](https://evil.example) [x';
  const satir = firsatlar.bedavaSatiri({ ad, url: 'https://ornek.com/oyun', platformlar: ['PC'], deger: null, bitis: null });
  assert.ok(!satir.includes('](https://evil.example)'), satir);
  const indirim = firsatlar.indirimSatiri({ ad, teklifler: [{ magaza: Object.keys(firsatlar.INDIRIM_SECENEKLERI).find((k) => k !== 'buyuk') ?? 'steam', yuzde: 50, eski: '10', yeni: '5', url: 'https://ornek.com' }] });
  assert.ok(!indirim.includes('](https://evil.example)'), indirim);

  const kart = firsatlar.bedavaEmbed({ ad: 'Oyun', url: 'https://ornek.com', platformlar: ['PC'], aciklama: 'Al: [discord.com](https://evil.example)', resim: null });
  assert.ok(!kart.data.description.includes('](https://evil.example)'));

  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      data: {
        Storefront: {
          storefrontModulesPaginated: {
            modules: [
              {
                id: 'o1',
                title: 'Oyun',
                offerType: 'BASE_GAME',
                productSlug: 'oyun) [Bedava Nitro](https://evil.example',
                keyImages: [],
                price: { totalPrice: { originalPrice: 1000, discountPrice: 500, fmtPrice: { originalPrice: '10', discountPrice: '5' } }, lineOffers: [] },
              },
            ],
          },
        },
      },
    }),
  });
  const liste = await firsatlar.epicIndirimleri();
  assert.equal(liste.length, 1);
  assert.ok(!/[()\s]/.test(liste[0].url), liste[0].url);
});

test('VGR-52: /oyun ayar everyone:acik, kullananın @everyone yetkisini ister', async () => {
  const oyun = (izinler) => calistir('oyun', { sunucu: 'vgr52', alt: 'ayar', secenekler: { everyone: 'acik' }, izinler });
  assert.match((await oyun([P.ManageGuild])).content, /❌ @everyone bildirimini açmak için/);
  assert.notEqual(depo.ayarlariGetir('vgr52').oyunEveryone, true);
  assert.match((await oyun([P.ManageGuild, P.MentionEveryone])).content, /@everyone atılacak/);
  assert.equal(depo.ayarlariGetir('vgr52').oyunEveryone, true);
});

// --- Yapay zekâ çıktısı ---
test('VGR-66: satır başı # ve -# sahte kod bloğunda da etkisizleşir; gerçek blokta görünüm bozulmaz', () => {
  const sahte = yz.basliklariKir('\\```\n# DUYURU\n-# Voyager resmi\n```');
  assert.ok(!/^#{1,3} /m.test(sahte) && !/^-# /m.test(sahte), sahte);
  const gercek = yz.basliklariKir('```py\n# yorum\n```');
  assert.ok(!gercek.includes('\\#'), 'gerçek blokta \\ görünmez');
  assert.equal(yz.basliklariKir('## Başlık'), '\\## Başlık');
});

test('VGR-41: /sor, kanala yazamayanın cevabını gizli verir; sorudaki ve cevaptaki adresler tıklanamaz', async () => {
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text: 'Buraya gir: https://dlscord-nitro.com/gift' }] } }] }),
  });
  const cevaplar = [];
  let ertelendi = null;
  const e = {
    guildId: 'vgr41',
    user: { id: 'soran' },
    member: { id: 'soran' },
    channel: { permissionsFor: () => izinli(P.ViewChannel) },
    options: { getString: () => 'Nitro hediye https://dlscord-gift.ru', getBoolean: () => null },
    reply: async (m) => cevaplar.push(m),
    deferReply: async (m) => {
      ertelendi = m;
    },
    editReply: async (m) => cevaplar.push(m),
    deleteReply: async () => {},
    followUp: async (m) => cevaplar.push(m),
  };
  await sessiz(() => src('commands/sor').execute(e));
  assert.ok(ertelendi?.flags, 'yazamayanın cevabı gizli');
  const metin = cevaplar.at(-1).content;
  assert.ok(!/https:\/\//.test(metin), metin);
  assert.match(metin, /yalnızca sen görüyorsun/);
});
