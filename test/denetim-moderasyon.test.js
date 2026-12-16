// Aralık 2026 denetiminin moderasyon, kilit, hatırlatıcı ve /ayarla bulgularının regresyon testleri
// (VGR-32, VGR-40, VGR-63, VGR-65, KD-02, KD-07, KD-14, KD-17, KD-18, KD-20). Çalıştırmak için: npm test
//
// komutlar.test.js'teki gibi: bot başlatılmaz, Discord'a bağlanılmaz. Komutlar sahte (elle yazılmış)
// Discord nesneleriyle çalıştırılır. Veri geçici bir klasöre yazılır; hiçbir test ağa çıkmaz.
const { test, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const VERI = fs.mkdtempSync(path.join(os.tmpdir(), 'voyager-denetim-mod-'));
process.env.VERI_KLASORU = VERI;
// Yapay zekâ ve Instagram bilerek kurulmaz: "kullanılamıyor" hali denenir
for (const ad of ['GEMINI_API_KEY', 'GEMINI_MODEL', 'META_APP_ID', 'META_APP_SECRET', 'INSTAGRAM_TOKEN']) delete process.env[ad];
after(() => fs.rmSync(VERI, { recursive: true, force: true }));

const { Collection, DiscordAPIError, IntentsBitField, MessageFlags, PermissionFlagsBits: P, PermissionsBitField } = require('discord.js');
const src = (dosya) => require(path.join(__dirname, '..', 'src', dosya));
const depo = src('depo');
const komut = (ad) => src(`commands/${ad}`);
const turBekle = () => new Promise((coz) => setImmediate(coz));

// --- Sahte Discord nesneleri ---
const discordHatasi = (kod, durum, mesaj) => new DiscordAPIError({ code: kod, message: mesaj }, kod, durum, 'GET', '/deneme', {});
const sira = (konum) => ({ position: konum, comparePositionTo: (diger) => konum - diger.position });
const kullanici = (id, ek = {}) => ({ id, tag: `${id}#0`, bot: false, toString: () => `<@${id}>`, send: async () => {}, ...ek });

// Sahte sunucu üyesi. konum: en yüksek rolünün sıradaki yeri
function sahteUye(id, { konum = 1, yonetilebilir = true } = {}) {
  const islemler = [];
  return {
    id,
    roles: { highest: sira(konum) },
    manageable: yonetilebilir,
    bannable: yonetilebilir,
    kickable: yonetilebilir,
    moderatable: yonetilebilir,
    islemler,
    kick: async () => islemler.push('at'),
    timeout: async (ms) => islemler.push(['sustur', ms]),
  };
}

const TUM_IZINLER = [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory, P.ManageMessages, P.BanMembers, P.KickMembers, P.ModerateMembers];

// Komut etkileşimi sahtesi. Cevaplar cevaplar[]'a (ertelemeler { ertelendi: true } ile), sunucu işlemleri islemler[]'e düşer.
// onay: "Emin misin?" sorusuna verilen cevap: 'evet', 'vazgec' ya da 'sure' (kimse basmadı, süre doldu).
// Sorunun düğme süzgeci ve süresi e.onay'a yazılır.
function etkilesim({
  sunucu = 'g', alt = null, secenekler = {}, kim = 'mod', konum = 5, izinler = [P.ManageGuild, P.ModerateMembers], uyeler = {}, uyeHatasi = null,
  botIzinleri = TUM_IZINLER, yasakHatasi = null, kanaldaki = 0, yeni = 0, onay = 'evet', kanallar = {}, intents = [],
} = {}) {
  const cevaplar = [];
  const islemler = [];
  const ben = { id: 'bot', permissions: new PermissionsBitField(botIzinleri), roles: { highest: sira(10) } };
  const kanal = {
    id: 'kanal',
    toString: () => '<#kanal>',
    permissionsFor: () => new PermissionsBitField(botIzinleri),
    // Kanalda `kanaldaki` mesaj var; yalnızca `yeni` kadarı 14 günden yeni
    messages: { fetch: async ({ limit }) => ({ size: Math.min(limit, kanaldaki) }) },
    bulkDelete: async (mesajlar, eskileriAtla) => (islemler.push(['temizle', mesajlar.size, eskileriAtla]), { size: Math.min(mesajlar.size, yeni) }),
  };
  const guild = {
    id: sunucu,
    name: 'Deneme Sunucusu',
    memberCount: 42,
    ownerId: 'sahip',
    members: {
      me: ben,
      fetch: async (id) => {
        if (uyeHatasi) throw uyeHatasi;
        return uyeler[id] ?? Promise.reject(discordHatasi(10007, 404, 'Unknown Member'));
      },
      ban: async (id) => islemler.push(['yasakla', id]),
      unban: async (id) => islemler.push(['yasak-kaldir', id]),
    },
    bans: { fetch: async () => (yasakHatasi ? Promise.reject(yasakHatasi) : { user: {} }) },
    channels: { fetch: async (id) => kanallar[id] ?? null },
  };
  const e = {
    cevaplar,
    islemler,
    onay: {},
    id: `e-${Math.random()}`,
    guild,
    guildId: sunucu,
    channel: kanal,
    channelId: kanal.id,
    client: { user: { id: 'bot' }, options: { intents: new IntentsBitField(intents) } },
    user: kullanici(kim),
    member: { id: kim, roles: { highest: sira(konum) }, permissions: new PermissionsBitField(izinler) },
    memberPermissions: new PermissionsBitField(izinler),
    options: {
      getSubcommand: () => alt,
      getUser: (ad) => secenekler[ad] ?? null,
      getString: (ad) => secenekler[ad] ?? null,
      getInteger: (ad) => secenekler[ad] ?? null,
      getBoolean: (ad) => secenekler[ad] ?? null,
      getChannel: (ad) => secenekler[ad] ?? null,
      getRole: (ad) => secenekler[ad] ?? null,
    },
    reply: async (m) => cevaplar.push(typeof m === 'string' ? { content: m } : m),
    deferReply: async (m) => cevaplar.push({ ertelendi: true, ...m }),
    editReply: async (m) => {
      cevaplar.push(typeof m === 'string' ? { content: m } : m);
      // Cevap mesajı: onay düğmeleri bu mesajın üzerinde beklenir
      return {
        awaitMessageComponent: async ({ filter, time }) => {
          Object.assign(e.onay, { filter, time });
          if (onay === 'sure') throw new Error('time');
          return { customId: onay === 'evet' ? 'onay-evet' : 'onay-vazgec', user: e.user, update: async (g) => cevaplar.push({ guncelleme: true, ...g }) };
        },
      };
    },
  };
  return e;
}
const son = (e) => e.cevaplar.at(-1);
const ertelendi = (e) => e.cevaplar.some((c) => c.ertelendi);
const dugmeler = (cevap) => cevap.components[0].toJSON().components.map((d) => d.label);

// Sahte metin kanalı: botun ve komutu kullananın izinleri ayrı verilir
function sahteKanal(id, e, { bot = [P.ViewChannel, P.SendMessages], uye = [P.ViewChannel, P.SendMessages] } = {}) {
  const gonderilen = [];
  return {
    id,
    gonderilen,
    guild: e.guild,
    toString: () => `<#${id}>`,
    isTextBased: () => true,
    permissionsFor: (kim) => new PermissionsBitField(kim === e.guild.members.me ? bot : uye),
    send: async (m) => gonderilen.push(m),
  };
}

// --- VGR-32, VGR-63: acil durum kilidi ---
const kilit = src('kilit');
const yapan = { id: 'yonetici', tag: 'yonetici#0', toString: () => '<@yonetici>' };
// Tek kanallı sahte sunucu; izinler geri yüklenirken `geriYukle` çalışır
const kilitliSunucu = (id, geriYukle) => ({
  id,
  roles: { cache: new Collection() },
  channels: { cache: new Collection([[`${id}-kanal`, { id: `${id}-kanal`, name: 'genel', type: 0, permissionOverwrites: { set: geriYukle } }]]) },
});
function kilitKaydi(id) {
  depo.yaz('kilit', { ...depo.oku('kilit', {}), [id]: { [`${id}-kanal`]: [] } });
  depo.ayarKaydet(id, 'kilit', { zaman: 1, yapan: 'yonetici' });
}

test('VGR-32: bir sunucunun kilidi açılırken kilitlenen başka sunucunun yedeği silinmez', async () => {
  kilitKaydi('A');
  // A'nın izinleri geri yüklenirken (Discord'a giden istekler sürerken) B sunucusu kilitlenir
  const guild = kilitliSunucu('A', async () => kilitKaydi('B'));
  const sonuc = await kilit.ac(guild, yapan);
  assert.deepEqual([sonuc.acilan, sonuc.basarisiz], [1, 0]);

  const yedekler = depo.oku('kilit', {});
  assert.equal(yedekler.A, undefined, 'açılan sunucunun yedeği silinir');
  assert.deepEqual(yedekler.B, { 'B-kanal': [] }, 'bu arada kilitlenen sunucunun yedeği durur');
  assert.equal(kilit.kilitli('A'), false);
  assert.equal(kilit.kilitli('B'), true);

  // B kendi kilidini açınca kanalları gerçekten geri yüklenir ("0 kanal açıldı" demez)
  let geriYuklendi = 0;
  const b = await kilit.ac(kilitliSunucu('B', async () => geriYuklendi++), yapan);
  assert.deepEqual([b.acilan, geriYuklendi], [1, 1]);
  assert.deepEqual(depo.oku('kilit', {}), {});
});

test('VGR-32: açılamayan kanal kalırsa da yalnızca o sunucunun girdisi yazılır', async () => {
  kilitKaydi('C');
  const hatalar = mock.method(console, 'error', () => {});
  try {
    const sonuc = await kilit.ac(
      kilitliSunucu('C', async () => {
        kilitKaydi('D');
        throw Object.assign(new Error('Missing Permissions'), { code: 50013 });
      }),
      yapan,
    );
    assert.deepEqual([sonuc.acilan, sonuc.basarisiz, sonuc.sebepler], [0, 1, ['Yetkim yetmedi (1 kanal)']]);
  } finally {
    hatalar.mock.restore();
  }
  assert.deepEqual(depo.oku('kilit', {}), { C: { 'C-kanal': [] }, D: { 'D-kanal': [] } });
  assert.equal(kilit.kilitli('C'), true, 'açılamayan kanal varken sunucu kilitli sayılır');
});

test('VGR-63: kilit hatalarında iç hata metni kullanıcıya gösterilmez, kayda yazılır', async () => {
  kilitKaydi('E');
  const hatalar = mock.method(console, 'error', () => {});
  try {
    const sonuc = await kilit.ac(kilitliSunucu('E', async () => Promise.reject(new Error('getaddrinfo ENOTFOUND gizli-sunucu.ic'))), yapan);
    assert.deepEqual(sonuc.sebepler, ['Beklenmeyen bir hata (1 kanal)']);
    assert.ok(hatalar.mock.calls.some((c) => c.arguments.join(' ').includes('ENOTFOUND')), 'ayrıntı kayıtta durur');
  } finally {
    hatalar.mock.restore();
  }
});

// --- VGR-40: /uyari sil hiyerarşi denetimi ---
const uyari = src('uyari');
const uyariEkle = (sunucu, id, adet) => {
  for (let i = 0; i < adet; i++) uyari.ekle(sunucu, id, { id: `${id}-${i}`, sebep: `sebep ${i}`, yetkiliId: 'baska-mod', zaman: 1 });
};

test('VGR-40: /uyari sil kendi uyarısını, sahibin ya da eşit ve üst roldekinin uyarısını silmez', async () => {
  const sunucu = 'vgr40';
  const durumlar = [
    ['mod', {}, /Kendi uyarını/],
    ['sahip', {}, /Sunucu sahibinin/],
    ['esit', { konum: 5 }, /aynı veya daha yüksek/],
    ['ust', { konum: 9 }, /aynı veya daha yüksek/],
  ];
  for (const [hedef, ozellik, beklenen] of durumlar) {
    uyariEkle(sunucu, hedef, 2);
    for (const secenek of [{ numara: 1 }, { hepsi: true }]) {
      const e = etkilesim({ sunucu, alt: 'sil', secenekler: { kullanici: kullanici(hedef), ...secenek }, uyeler: { [hedef]: sahteUye(hedef, ozellik) } });
      await komut('uyari').execute(e);
      assert.match(e.cevaplar[0].content, beklenen, `${hedef} ${JSON.stringify(secenek)}`);
      assert.equal(e.cevaplar[0].flags, MessageFlags.Ephemeral);
      assert.equal(e.cevaplar.length, 1, 'onay sorulmaz');
      assert.equal(uyari.uyarilar(sunucu, hedef).length, 2, `${hedef}: uyarı silinmemeli`);
    }
  }

  // Alt roldeki üyenin ve sunucudan ayrılmış birinin uyarısı silinir
  uyariEkle(sunucu, 'alt', 2);
  uyariEkle(sunucu, 'ayrilan', 1);
  const alt = etkilesim({ sunucu, alt: 'sil', secenekler: { kullanici: kullanici('alt'), numara: 1 }, uyeler: { alt: sahteUye('alt') } });
  await komut('uyari').execute(alt);
  assert.match(son(alt).content, /1\. uyarısı silindi/);
  const ayrilan = etkilesim({ sunucu, alt: 'sil', secenekler: { kullanici: kullanici('ayrilan'), numara: 1 } });
  await komut('uyari').execute(ayrilan);
  assert.equal(uyari.uyarilar(sunucu, 'ayrilan').length, 0);

  // Üye bilgisi geçici bir hatayla alınamazsa denetim atlanmaz
  const arizali = etkilesim({ sunucu, alt: 'sil', secenekler: { kullanici: kullanici('ust'), numara: 1 }, uyeHatasi: discordHatasi(0, 500, 'Internal Server Error') });
  await assert.rejects(komut('uyari').execute(arizali));
  assert.equal(uyari.uyarilar(sunucu, 'ust').length, 2);
});

// --- KD-18: kalıcı silmelerde onay ---
test('KD-18: /uyari sil hepsi önce onay ister; yalnızca "Evet" siler', async () => {
  const sunucu = 'kd18';
  uyariEkle(sunucu, 'ali', 7);
  const calistir = async (onay) => {
    const e = etkilesim({ sunucu, alt: 'sil', secenekler: { kullanici: kullanici('ali'), hepsi: true }, uyeler: { ali: sahteUye('ali') }, onay });
    await komut('uyari').execute(e);
    return e;
  };

  const vazgec = await calistir('vazgec');
  assert.equal(vazgec.cevaplar[0].flags, MessageFlags.Ephemeral, 'soru yalnızca komutu kullanana görünür');
  assert.equal(vazgec.cevaplar[1].content, '⚠️ **ali#0** kişisinin 7 uyarısı kalıcı olarak silinecek ve otomatik ceza sayacı sıfırlanacak. Emin misin?');
  assert.deepEqual(dugmeler(vazgec.cevaplar[1]), ['Evet, sil (7 uyarı)', 'Vazgeç']);
  assert.deepEqual(vazgec.cevaplar[1].allowedMentions, { parse: [] });
  assert.equal(vazgec.onay.time, 30_000);
  assert.equal(vazgec.onay.filter({ user: { id: 'mod' } }), true);
  assert.equal(vazgec.onay.filter({ user: { id: 'baskasi' } }), false, 'düğmeye yalnızca komutu kullanan basabilir');
  assert.deepEqual([son(vazgec).content, son(vazgec).components], ['Vazgeçildi; hiçbir şey değişmedi.', []]);
  assert.equal(uyari.uyarilar(sunucu, 'ali').length, 7);

  const sure = await calistir('sure');
  assert.deepEqual([son(sure).content, son(sure).components], ['Süre doldu; hiçbir şey değişmedi.', []]);
  assert.equal(uyari.uyarilar(sunucu, 'ali').length, 7);

  const evet = await calistir('evet');
  assert.deepEqual([son(evet).content, son(evet).components], ['🗑️ **ali#0** kişisinin 7 uyarısı silindi.', []]);
  assert.equal(uyari.uyarilar(sunucu, 'ali').length, 0);

  // Uyarısı olmayana onay sorulmaz
  const bos = await calistir('evet');
  assert.match(bos.cevaplar[0].content, /zaten hiç uyarı almamış/);
  assert.equal(bos.cevaplar.length, 1);
});

test('KD-18: onay adımı /yardim panelinden (düğme ya da form etkileşimiyle) çalıştırılınca da işler', async () => {
  const panel = src('komut-paneli');
  const sunucu = 'kd18-panel';
  uyariEkle(sunucu, 'veli', 3);
  // Panel, komutu asıl etkileşimin etrafındaki bir vekille (Proxy) çalıştırır; seçenekler formdan gelir
  const asil = etkilesim({ sunucu, uyeler: { veli: sahteUye('veli') }, onay: 'evet' });
  const hedef = panel.hedefBul(komut('uyari').data.toJSON(), 'sil');
  const degerler = new Map([['kullanici', kullanici('veli')], ['hepsi', true]]);
  await komut('uyari').execute(panel.komutEtkilesimi(asil, 'uyari', panel.secenekCozucu(hedef, degerler)));
  assert.match(asil.cevaplar[1].content, /3 uyarısı kalıcı olarak silinecek/);
  assert.equal(son(asil).content, '🗑️ **veli#0** kişisinin 3 uyarısı silindi.');
  assert.equal(uyari.uyarilar(sunucu, 'veli').length, 0);
});

test('KD-18: /sunucular ayril önce onay ister', async () => {
  const calistir = async (onay) => {
    const ayrildi = [];
    const e = etkilesim({ alt: 'ayril', secenekler: { id: 'hedef' }, onay });
    e.client.application = { fetch: async () => ({ owner: { id: 'mod' } }) };
    e.client.guilds = { cache: new Collection([['hedef', { id: 'hedef', name: 'Uzak *Sunucu*', memberCount: 12, leave: async () => ayrildi.push('hedef') }]]) };
    await komut('sunucular').execute(e);
    return { e, ayrildi };
  };
  const vazgec = await calistir('vazgec');
  assert.match(vazgec.e.cevaplar[1].content, /^⚠️ Bot \*\*Uzak \\\*Sunucu\\\*\*\* sunucusundan \(12 üye\) çıkarılacak\..*Emin misin\?$/);
  assert.deepEqual(dugmeler(vazgec.e.cevaplar[1]), ['Evet, çıkar', 'Vazgeç']);
  assert.deepEqual(vazgec.ayrildi, []);
  assert.deepEqual((await calistir('sure')).ayrildi, []);

  const evet = await calistir('evet');
  assert.deepEqual(evet.ayrildi, ['hedef']);
  assert.match(son(evet.e).content, /^✅ Bot .* sunucusundan çıkarıldı\.$/);
});

// --- KD-02: izin eksikse ertelemeden, ne yapılacağını söyleyen gizli cevap ---
test('KD-02: /ban, /kick, /sustur, /temizle botun izni yoksa cevabı ertelemeden ne yapılacağını söyler', async () => {
  const durumlar = [
    ['ban', /^❌ Yasaklayabilmem için bana \*\*Üyeleri Yasakla\*\* iznini ver \(Sunucu Ayarları → Roller → Voyager\)\.$/],
    ['kick', /^❌ Atabilmem için bana \*\*Üyeleri At\*\* iznini ver/],
    ['sustur', /^❌ Susturabilmem için bana \*\*Üyelere Zaman Aşımı Uygula\*\* iznini ver/],
    ['temizle', /^❌ Mesajları silebilmem için bana bu kanalda \*\*Mesajları Yönet\*\*/],
  ];
  for (const [ad, beklenen] of durumlar) {
    const uye = sahteUye('alt');
    const e = etkilesim({ secenekler: { kullanici: kullanici('alt'), dakika: 10, adet: 5 }, uyeler: { alt: uye }, botIzinleri: [P.ViewChannel, P.SendMessages], kanaldaki: 5, yeni: 5 });
    await komut(ad).execute(e);
    assert.match(e.cevaplar[0].content, beklenen, `/${ad}`);
    assert.equal(e.cevaplar[0].flags, MessageFlags.Ephemeral, `/${ad}: cevap gizli`);
    assert.equal(ertelendi(e), false, `/${ad}: herkese açık "düşünüyor…" mesajı çıkmamalı`);
    assert.deepEqual([...e.islemler, ...uye.islemler], [], `/${ad}: işlem yapılmamalı`);
  }

  // İzin varken ama üye yine de yasaklanamıyor ya da atılamıyorsa da ertelenmez
  for (const [ad, ozellik] of [['ban', 'bannable'], ['kick', 'kickable']]) {
    const uye = { ...sahteUye('alt'), [ozellik]: false };
    const e = etkilesim({ secenekler: { kullanici: kullanici('alt') }, uyeler: { alt: uye } });
    await komut(ad).execute(e);
    assert.match(e.cevaplar[0].content, /^❌ Bu üyeyi (yasaklayamıyorum|atamıyorum)\.$/);
    assert.equal(ertelendi(e), false);
  }
});

test('KD-02: /unban eksik izni "yasaklı değil" diye göstermez; hata kodlarını ayırır', async () => {
  const calistir = async (ayar) => {
    const e = etkilesim({ secenekler: { kullanici: kullanici('eski') }, ...ayar });
    await komut('unban').execute(e);
    return e;
  };
  const izinMesaji = /^❌ Yasak listesini göremiyorum; bana \*\*Üyeleri Yasakla\*\* iznini ver/;

  // İzin baştan yoksa Discord'a hiç sorulmaz
  const izinsiz = await calistir({ botIzinleri: [] });
  assert.match(izinsiz.cevaplar[0].content, izinMesaji);
  // İzin var görünüyor ama Discord 50013 (Missing Permissions) döndü
  const reddedildi = await calistir({ yasakHatasi: discordHatasi(50013, 403, 'Missing Permissions') });
  assert.match(reddedildi.cevaplar[0].content, izinMesaji);
  const degil = await calistir({ yasakHatasi: discordHatasi(10026, 404, 'Unknown Ban') });
  assert.equal(degil.cevaplar[0].content, '❌ Bu kullanıcı yasaklı değil.');
  for (const e of [izinsiz, reddedildi, degil]) {
    assert.equal(e.cevaplar[0].flags, MessageFlags.Ephemeral);
    assert.equal(ertelendi(e), false);
    assert.deepEqual(e.islemler, []);
  }

  // Başka bir hata (Discord arızası) "yasaklı değil" sayılmaz; genel hata yakalayıcıya gider
  await assert.rejects(calistir({ yasakHatasi: discordHatasi(0, 500, 'Internal Server Error') }));

  const yasakli = await calistir({});
  assert.deepEqual(yasakli.islemler, [['yasak-kaldir', 'eski']]);
});

// --- VGR-65, KD-31 ve geri alma ipuçları ---
test('VGR-65: sebebi yankılayan moderasyon cevapları kimseyi etiketlemez; geri alma yolu yazar', async () => {
  const sebep = '<@&123> @everyone <@999> spam';
  const calistir = async (ad, ayar = {}) => {
    const e = etkilesim({ alt: ayar.alt, secenekler: { kullanici: kullanici('alt'), sebep, dakika: ayar.dakika }, uyeler: { alt: sahteUye('alt') } });
    await komut(ad).execute(e);
    assert.ok(son(e).content.includes(sebep), `/${ad}: sebep cevapta`);
    assert.deepEqual(son(e).allowedMentions, { parse: [] }, `/${ad}`);
    return son(e).content;
  };
  assert.match(await calistir('ban'), /\nGeri almak için `\/unban`\.$/);
  await calistir('kick');
  await calistir('unban');
  await calistir('uyari', { alt: 'ver' });
  // KD-31: süre "1440 dakika" değil "1 gün" diye yazılır
  assert.match(await calistir('sustur', { dakika: 1440 }), /\*\*alt#0\*\* 1 gün susturuldu\..*\nKaldırmak için `\/sustur` ile süreyi 0 yap\.$/);
});

// --- KD-14: /temizle atlanan eski mesajları söyler ---
test('KD-14: /temizle 14 günden eski olduğu için silinemeyen mesajların sayısını söyler', async () => {
  // temizlemeBildir'in 10 saniyelik zamanlayıcısı testi bekletmesin
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const eskili = etkilesim({ secenekler: { adet: 50 }, kanaldaki: 50, yeni: 12 });
    await komut('temizle').execute(eskili);
    assert.deepEqual(eskili.islemler, [['temizle', 50, true]]);
    assert.equal(son(eskili).content, '🧹 12 mesaj silindi. 38 mesaj 14 günden eski olduğu için silinemedi; Discord bunların toplu silinmesine izin vermiyor.');

    // Kanalda istenenden az mesaj varsa aradaki fark "eski" sayılmaz
    const az = etkilesim({ secenekler: { adet: 50 }, kanaldaki: 7, yeni: 7 });
    await komut('temizle').execute(az);
    assert.equal(son(az).content, '🧹 7 mesaj silindi.');
  } finally {
    mock.timers.reset();
  }
});

// --- KD-17: /hatirlat süre yazımı, liste, iptal, özel mesaj ---
const hatirlatici = src('hatirlatici');

test('KD-17: süre "45dk", "2sa", "1g 3sa" gibi yazılabilir; yalnızca sayı dakikadır', () => {
  const beklenen = {
    90: 90, '45dk': 45, '45 dk': 45, '2sa': 120, '2 SAAT': 120, '1g': 1440, '1g 3sa': 1620, '1 gün 2 saat 5 dakika': 1565, '3sa30dk': 210, ' 10 dak ': 10,
  };
  for (const [metin, dakika] of Object.entries(beklenen)) assert.equal(hatirlatici.sureCoz(metin), dakika, metin);
  for (const metin of ['', 'yarın', '5x', 'sa', '1gx', '10 dkk', '2 hafta', '-5', '1.5sa']) assert.equal(hatirlatici.sureCoz(metin), null, metin);
});

// Sahte istemci: kanala gidenler kanal.gonderilen'e, özel mesajlar ozel[]'e düşer. kanal null ise kanal silinmiştir.
function hatirlaticiIstemcisi({ kanalVar = true } = {}) {
  const gonderilen = [];
  const ozel = [];
  const kanal = {
    isTextBased: () => true,
    isThread: () => false,
    guild: { members: { fetch: async (id) => ({ id, isCommunicationDisabled: () => false }) } },
    permissionsFor: () => new PermissionsBitField([P.SendMessages]),
    send: async (m) => gonderilen.push(m),
  };
  const client = {
    channels: { fetch: async () => (kanalVar ? kanal : Promise.reject(discordHatasi(10003, 404, 'Unknown Channel'))) },
    users: { fetch: async (id) => ({ id, send: async (m) => ozel.push({ kime: id, ...m }) }) },
  };
  return { client, gonderilen, ozel };
}
async function hatirlat(istemci, alt, secenekler = {}, kisi = 'ayse') {
  const e = etkilesim({ alt, secenekler, kim: kisi });
  e.client = istemci.client;
  await komut('hatirlat').execute(e);
  return son(e);
}

test('KD-17: /hatirlat kur, liste ve iptal; iptal edilen hatırlatıcı gönderilmez', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000_000 });
  try {
    const istemci = hatirlaticiIstemcisi();
    assert.match((await hatirlat(istemci, 'liste')).content, /Bekleyen hatırlatıcın yok/);

    const kuruldu = await hatirlat(istemci, 'kur', { sure: '1g 3sa', mesaj: 'toplantı' });
    assert.match(kuruldu.content, /^⏰ Tamam, hatırlatacağım: <t:\d+:R>\n.*`\/hatirlat liste`/);
    assert.equal(kuruldu.flags, MessageFlags.Ephemeral);
    await hatirlat(istemci, 'kur', { sure: '5', mesaj: '@everyone çay' });
    await hatirlat(istemci, 'kur', { sure: '2sa', mesaj: 'başkasının işi' }, 'veli');
    assert.deepEqual(hatirlatici.bekleyenler('ayse').map((k) => [k.mesaj, k.zaman - Date.now()]), [['@everyone çay', 5 * 60_000], ['toplantı', 1620 * 60_000]]);

    // Anlaşılmayan ya da sınır dışı süre kaydedilmez
    assert.match((await hatirlat(istemci, 'kur', { sure: 'yarın', mesaj: 'x' })).content, /^❌ Süreyi anlayamadım\. Örnekler: `45dk`, `2sa`, `1g 3sa`/);
    for (const sure of ['0', '8g', '10081']) assert.match((await hatirlat(istemci, 'kur', { sure, mesaj: 'x' })).content, /^❌ Süre en az 1 dakika, en fazla 7 gün/, sure);
    assert.equal(hatirlatici.bekleyenler('ayse').length, 2);

    // Liste: yalnızca kişinin kendi hatırlatıcıları, en yakını başta; yazdığı metin kimseyi etiketlemez
    const liste = await hatirlat(istemci, 'liste');
    assert.match(liste.content, /^⏰ \*\*Bekleyen hatırlatıcıların\*\*\n\*\*1\.\*\* <t:\d+:R> · <#kanal> · @everyone çay\n\*\*2\.\*\* <t:\d+:R> · <#kanal> · toplantı\n/);
    assert.doesNotMatch(liste.content, /başkasının işi/);
    assert.deepEqual([liste.flags, liste.allowedMentions], [MessageFlags.Ephemeral, { parse: [] }]);

    // İptal: numara listedeki sıradır; başkasının hatırlatıcısına dokunulmaz
    assert.match((await hatirlat(istemci, 'iptal', { numara: 3 })).content, /^❌ 3 numaralı bir hatırlatıcın yok/);
    assert.equal((await hatirlat(istemci, 'iptal', { numara: 1 })).content, '🗑️ Hatırlatıcı iptal edildi: @everyone çay');
    assert.deepEqual(hatirlatici.bekleyenler('ayse').map((k) => k.mesaj), ['toplantı']);
    assert.equal(hatirlatici.bekleyenler('veli').length, 1);

    // İptal edilenin süresi dolunca hiçbir şey gönderilmez; diğerleri zamanında gider
    mock.timers.tick(5 * 60_000);
    for (let i = 0; i < 5; i++) await turBekle();
    assert.deepEqual([istemci.gonderilen.length, istemci.ozel.length], [0, 0]);
    mock.timers.tick(115 * 60_000);
    for (let i = 0; i < 5; i++) await turBekle();
    assert.deepEqual(istemci.gonderilen.map((m) => m.content), ['⏰ <@veli> hatırlatma: başkasının işi']);
    mock.timers.tick(1500 * 60_000);
    for (let i = 0; i < 5; i++) await turBekle();
    assert.equal(istemci.gonderilen.length, 2);
    assert.deepEqual(depo.oku('hatirlaticilar', []), []);
  } finally {
    mock.timers.reset();
  }
});

test('KD-17: kanal silinmişse hatırlatma sessizce kaybolmaz, özel mesajla gelir', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000_000 });
  try {
    const istemci = hatirlaticiIstemcisi({ kanalVar: false });
    await hatirlat(istemci, 'kur', { sure: '45dk', mesaj: '@everyone fırını kapat' });
    mock.timers.tick(45 * 60_000);
    for (let i = 0; i < 5; i++) await turBekle();
    assert.equal(istemci.gonderilen.length, 0);
    assert.equal(istemci.ozel.length, 1);
    assert.equal(istemci.ozel[0].kime, 'ayse');
    assert.match(istemci.ozel[0].content, /^⏰ Hatırlatma: @everyone fırını kapat\n-# <#kanal> kanalına yazamadığım için özelden gönderdim\.$/);
    assert.deepEqual(istemci.ozel[0].allowedMentions, { parse: [] });
    assert.deepEqual(depo.oku('hatirlaticilar', []), []);
  } finally {
    mock.timers.reset();
  }
});

// --- KD-20: özel hoş geldin mesajı ---
const ayarla = komut('ayarla');
const ayar = (sunucu) => depo.ayarlariGetir(sunucu);

test('KD-20: hosgeldinMetni yer tutucuları doldurur; yalnızca gelen üye etiketlenir', () => {
  const uye = { id: '42', guild: { name: 'Kafe {uye}', memberCount: 128 } };
  assert.equal(ayarla.hosgeldinMetni({}, uye), '👋 Hoş geldin <@42>! Seninle birlikte **128** kişiyiz.', 'ayarlanmadıysa eski metin');
  const ozel = { hosgeldinMesaji: 'Selam {uye}! {sunucu} artık {sayi} kişi. @everyone <@&1> <@7> {bilinmeyen} {uye}' };
  // Sunucu adındaki "{uye}" yeniden işlenmez; bilinmeyen yer tutucu olduğu gibi kalır
  assert.equal(ayarla.hosgeldinMetni(ozel, uye), 'Selam <@42>! Kafe {uye} artık 128 kişi. @everyone <@&1> <@7> {bilinmeyen} <@42>');
  assert.deepEqual(ayarla.hosgeldinMesaji(ozel, uye), { content: ayarla.hosgeldinMetni(ozel, uye), allowedMentions: { users: ['42'] } });
  // Çok uzun sunucu adı tekrarlanınca Discord'un 2000 karakter sınırı aşılmaz
  const uzun = ayarla.hosgeldinMetni({ hosgeldinMesaji: '{sunucu}'.repeat(60) }, { id: '1', guild: { name: 'x'.repeat(100), memberCount: 1 } });
  assert.equal(uzun.length, 2000);

  const secenek = ayarla.data.toJSON().options.find((o) => o.name === 'hosgeldin').options.find((o) => o.name === 'mesaj');
  assert.equal(secenek.max_length, 500);
});

test('KD-20: /ayarla hosgeldin mesaj ve test: metin kaydedilir, deneme kanala gider, sıfırlanabilir', async () => {
  const sunucu = 'kd20';
  const calistir = async (alt, secenekler, kanalAyari) => {
    const e = etkilesim({ sunucu, alt, secenekler: {}, izinler: [P.ManageGuild] });
    const kanal = sahteKanal('hg', e, kanalAyari);
    e.guild.channels.fetch = async (id) => (id === 'hg' ? kanal : null);
    Object.assign(secenekler, secenekler.kanal ? { kanal } : {});
    e.options.getString = e.options.getBoolean = e.options.getChannel = (ad) => secenekler[ad] ?? null;
    await ayarla.execute(e);
    return { cevap: son(e), kanal };
  };

  // Kanal seçilmeden deneme yapılamaz; metin yine de kaydedilebilir
  assert.match((await calistir('hosgeldin', { test: true })).cevap.content, /^❌ Deneme mesajı için önce `kanal`/);
  const yalnizMetin = await calistir('hosgeldin', { mesaj: '  Selam {uye}, {sunucu} sunucusuna hoş geldin! ({sayi}. üye) @everyone  ' });
  assert.match(yalnizMetin.cevap.content, /^✅ Hoş geldin mesajı kaydedildi\..*\n.*`\/ayarla hosgeldin kanal:` ile bir kanal seç/);
  assert.equal(ayar(sunucu).hosgeldinMesaji, 'Selam {uye}, {sunucu} sunucusuna hoş geldin! ({sayi}. üye) @everyone');

  // Komutu kullanan kendi yazamadığı kanala (ör. duyuru kanalı) bot üzerinden metin yazdıramaz
  const yazamaz = await calistir('hosgeldin', { kanal: true, test: true }, { uye: [P.ViewChannel] });
  assert.match(yazamaz.cevap.content, /^❌ <#hg> kanalına sen de yazamıyorsun/);
  assert.equal(ayar(sunucu).hosgeldinKanali, undefined);
  assert.equal(yazamaz.kanal.gonderilen.length, 0);

  // Kanal ve deneme: komutu kullanan yeni katılmış gibi gönderilir, yalnızca o etiketlenir
  const deneme = await calistir('hosgeldin', { kanal: true, test: true });
  assert.equal(deneme.cevap.content, '✅ Hoş geldin kanalı <#hg> olarak ayarlandı.\n✅ Deneme mesajı <#hg> kanalına gönderildi.');
  assert.deepEqual(deneme.kanal.gonderilen, [
    { content: 'Selam <@mod>, Deneme Sunucusu sunucusuna hoş geldin! (42. üye) @everyone', allowedMentions: { users: ['mod'] } },
  ]);
  assert.match(deneme.cevap.embeds[0].data.fields.find((a) => a.name === 'Hoş geldin mesajı').value, /^Selam \{uye\}/);
  // Kayıtlı kanala yalnızca deneme
  assert.equal((await calistir('hosgeldin', { test: true })).kanal.gonderilen.length, 1);

  // Sıfırlayınca varsayılan metne dönülür (KD-30: cevapta ayarın okunur adı)
  assert.equal((await calistir('sifirla', { ayar: 'hosgeldin-mesaji' })).cevap.content, '✅ Özel hoş geldin mesajı ayarı kaldırıldı.');
  assert.equal(ayarla.hosgeldinMetni(ayar(sunucu), { id: '1', guild: { name: 'S', memberCount: 2 } }), '👋 Hoş geldin <@1>! Seninle birlikte **2** kişiyiz.');
});

// --- KD-07: /ayarla goster genel bakış ---
test('KD-07: /ayarla goster her özelliğin durumunu, eksik izinleri ve nasıl düzeltileceğini gösterir', async () => {
  const goster = async (sunucu, ayarlar = {}) => {
    const e = etkilesim({ sunucu, alt: 'goster', izinler: [P.ManageGuild], ...ayarlar });
    await ayarla.execute(e);
    const kart = son(e).embeds[0].toJSON();
    assert.equal(son(e).flags, MessageFlags.Ephemeral);
    assert.ok(kart.description.length <= 4096 && kart.fields.every((a) => a.value.length <= 1024), 'kart Discord sınırlarına sığar');
    return { satirlar: kart.description.split('\n'), alan: (ad) => kart.fields.find((a) => a.name.startsWith(ad)).value };
  };

  // Hiçbir şey ayarlanmamış, botun yalnızca yazma izni var, mesaj içeriği ve yapay zekâ kapalı
  const bos = await goster('kd07-bos', { botIzinleri: [P.ViewChannel, P.SendMessages, P.EmbedLinks] });
  assert.equal(bos.satirlar.length, 15);
  assert.ok(bos.satirlar.includes('⚫ Kapalı · Minecraft sunucu bildirimleri → `/minecraft ayar kanal:`'));
  for (const s of bos.satirlar) assert.match(s, /^(⚫ Kapalı · .+ → `\/.+`|⚪ Kullanılamıyor · .+)$/, 'kapalı her satırda nasıl açılacağı yazar');
  assert.ok(bos.satirlar.includes('⚫ Kapalı · Log kanalı → `/ayarla gunluk kanal:`'));
  assert.ok(bos.satirlar.includes('⚫ Kapalı · Seviye sistemi → `/seviye ayar durum:Açık`'));
  assert.ok(bos.satirlar.includes('⚪ Kullanılamıyor · Instagram bildirimleri (bu botta şu an kullanılamıyor)'));
  assert.match(bos.alan('Botun izinleri'), /⚠️ \*\*Üyeleri Yasakla\*\* yok: `\/ban` ve `\/unban` çalışmaz/);
  assert.match(bos.alan('Botun izinleri'), /Sunucu Ayarları → Roller → Voyager/);
  assert.doesNotMatch(bos.alan('Botun izinleri'), /Mesaj Gönder/, 'var olan izin eksik diye yazılmaz');
  assert.match(bos.alan('Bot geneli'), /^⚫ Kapalı · Mesaj içeriğini okuma: .*yalnızca botun sahibi açabilir\.\n⚪ Kullanılamıyor · Yapay zekâ/);
  assert.doesNotMatch(JSON.stringify(bos), /\.env|GEMINI|MESAJ_ICERIGI/, 'sunucu yöneticisine .env anlatılmaz');
  assert.ok(bos.alan('Log kategorileri').split('\n').every((s) => s.startsWith('🟢 Açık · ')));

  // Ayarlar yapılmış, bot yönetici, mesaj içeriği ve yapay zekâ açık
  const sunucu = 'kd07-dolu';
  for (const [anahtar, deger] of Object.entries({
    logKanali: 'l', hosgeldinKanali: 'h', otoRol: 'r', korumaSpam: true, seviyeAcik: true, oyunKanali: 'o', haberKanali: 'n', ozetAcik: true,
    logKategorileri: { ses: false }, uyariKurallari: [{ esik: 3, islem: 'sustur', dakika: 60 }],
  })) depo.ayarKaydet(sunucu, anahtar, deger);
  const yapayzeka = src('yapayzeka');
  const hazir = mock.method(yapayzeka, 'hazir', () => true);
  try {
    const dolu = await goster(sunucu, { botIzinleri: [P.Administrator], intents: [IntentsBitField.Flags.MessageContent] });
    for (const beklenen of [
      '🟢 Açık · Log kanalı: <#l>', '🟢 Açık · Hoş geldin mesajı: <#h>', '🟢 Açık · Oto rol: <@&r>', '🟢 Açık · Spam koruması', '🟢 Açık · Seviye sistemi',
      '🟢 Açık · Oyun fırsatları: <#o>', '🟢 Açık · Haber bildirimleri: <#n>', '🟢 Açık · Otomatik uyarı kuralları: 1 kural', '🟢 Açık · Kanal özetleri (`/ozetle`)',
      '⚫ Kapalı · Küfür filtresi → `/koruma filtre`', '⚫ Kapalı · Yayın bildirimleri → `/yayin ayar kanal:`',
    ]) assert.ok(dolu.satirlar.includes(beklenen), beklenen);
    assert.equal(dolu.alan('Botun izinleri'), '✅ Gereken izinlerin hepsi var.');
    assert.equal(dolu.alan('Bot geneli'), '🟢 Açık · Mesaj içeriğini okuma\n🟢 Açık · Yapay zekâ (`/sor`, `/ozetle`)');
    assert.match(dolu.alan('Log kategorileri'), /⚫ Kapalı · Ses kanalları/);
  } finally {
    hazir.mock.restore();
  }
});

test('VGR-40: botun rolünden üstteki (ama kullananın altındaki) üyenin uyarısı silinebilir', async () => {
  const sunucu = 'vgr40-bot-ustu';
  uyariEkle(sunucu, 'ust-uye', 1);
  const uye = { ...sahteUye('ust-uye', { konum: 2 }), manageable: false };
  const e = etkilesim({ sunucu, alt: 'sil', secenekler: { kullanici: kullanici('ust-uye'), numara: 1 }, uyeler: { 'ust-uye': uye } });
  await komut('uyari').execute(e);
  assert.match(e.cevaplar[0].content, /uyarısı silindi/);
  assert.equal(uyari.uyarilar(sunucu, 'ust-uye').length, 0);
});
