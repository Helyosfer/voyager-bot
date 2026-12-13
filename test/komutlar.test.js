// Bütün komutların yapısı, moderasyon komutları (/ban, /kick, /sustur, /unban, /temizle) ve
// hatırlatıcıların testleri. Çalıştırmak için: npm test
//
// guvenlik.test.js'teki gibi: bot başlatılmaz, Discord'a bağlanılmaz. Komutlar sahte (elle yazılmış)
// Discord nesneleriyle çalıştırılır. Veri geçici bir klasöre yazılır; hiçbir test ağa çıkmaz.
const { test, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const VERI = fs.mkdtempSync(path.join(os.tmpdir(), 'voyager-komut-'));
process.env.VERI_KLASORU = VERI;
// /sor ve /ozetle de yüklensin
process.env.GEMINI_API_KEY = 'test-anahtari';
process.env.GEMINI_MODEL = 'test-modeli';
after(() => fs.rmSync(VERI, { recursive: true, force: true }));

const { ApplicationCommandOptionType: T, DiscordAPIError, PermissionFlagsBits: P, PermissionsBitField } = require('discord.js');
const src = (dosya) => require(path.join(__dirname, '..', 'src', dosya));
const depo = src('depo');

const KOMUT_KLASORU = path.join(__dirname, '..', 'src', 'commands');
const komutlar = fs
  .readdirSync(KOMUT_KLASORU)
  .filter((d) => d.endsWith('.js'))
  .map((d) => ({ dosya: d, komut: require(path.join(KOMUT_KLASORU, d)) }));

// --- Komutların yapısı ---
// Discord bir komutun adı, açıklaması ve bütün seçeneklerinin ad, açıklama ve seçim metinleri için
// toplam 4000 karakter kabul eder. discord.js bunu denetlemez; aşılırsa bütün komutların yüklenmesi
// (npm run komutlar) hata verir.
function karakterSayisi(veri) {
  return (
    (veri.name?.length ?? 0) +
    (veri.description?.length ?? 0) +
    (veri.choices ?? []).reduce((t, s) => t + s.name.length + String(s.value).length, 0) +
    (veri.options ?? []).reduce((t, o) => t + karakterSayisi(o), 0)
  );
}

test('komutlar: hepsi yüklenir, adlar tekil, Discord sınırlarına sığar, yalnızca sunucuda çalışır', () => {
  assert.ok(komutlar.length >= 20, `${komutlar.length} komut bulundu`);
  const adlar = new Set();
  for (const { dosya, komut } of komutlar) {
    assert.equal(typeof komut.execute, 'function', `${dosya}: execute yok`);
    const veri = komut.data.toJSON();
    assert.equal(`${veri.name}.js`, dosya, 'komut adı dosya adıyla aynı');
    assert.ok(!adlar.has(veri.name), `/${veri.name} iki kez tanımlı`);
    adlar.add(veri.name);
    assert.ok(karakterSayisi(veri) <= 4000, `/${veri.name}: ${karakterSayisi(veri)} karakter`);
    // Komutlar sunucu üyelerine, kanallarına ve rollerine eriştiği için özel mesajda çalışamaz.
    // /yardim sunucuya dokunmaz, her yerde çalışabilir.
    if (veri.name !== 'yardim') assert.deepEqual(veri.contexts, [0], `/${veri.name} yalnızca sunucuda kullanılabilmeli`);
  }
  // 100'den fazla genel komut Discord'a yüklenemez
  assert.ok(adlar.size <= 100);
});

test('komutlar: yönetim komutları Discord tarafında yetki ister', () => {
  const gereken = {
    ban: P.BanMembers,
    unban: P.BanMembers,
    kick: P.KickMembers,
    sustur: P.ModerateMembers,
    temizle: P.ManageMessages,
    uyari: P.ModerateMembers,
  };
  const veri = Object.fromEntries(komutlar.map(({ komut }) => [komut.data.name, komut.data.toJSON()]));
  for (const [ad, izin] of Object.entries(gereken)) {
    assert.equal(veri[ad].default_member_permissions, String(izin), `/${ad}`);
  }
  // Herkese açık komutlar bilerek yetkisizdir: listede olmayan yeni bir komut yetkisiz eklenirse test bunu yakalar
  const herkeseAcik = Object.values(veri).filter((v) => !v.default_member_permissions).map((v) => v.name).sort();
  assert.deepEqual(herkeseAcik, ['hatirlat', 'ozetle', 'seviye', 'sor', 'yardim']);
});

test('/yardim: bölümlerdeki her ad gerçek bir komut; sahibe özel olmayan her komut bir bölümde', () => {
  const yardim = komutlar.find(({ komut }) => komut.data.name === 'yardim').komut;
  const { Collection } = require('discord.js');
  const hepsi = new Collection(komutlar.map(({ komut }) => [komut.data.name, komut]));
  const etkilesim = { client: { komutlar: hepsi }, memberPermissions: new PermissionsBitField(PermissionsBitField.All) };
  const bolumler = yardim.bolumleriHazirla(etkilesim);
  const diger = bolumler.find((b) => b.id === 'diger');
  assert.equal(diger, undefined, `bölümü olmayan komutlar: ${diger?.komutlar.map((k) => k.name).join(', ')}`);
  const listelenen = bolumler.flatMap((b) => b.komutlar.map((k) => k.name));
  const beklenen = komutlar.filter(({ komut }) => !komut.sahipKomutu && komut.etkin?.() !== false).map(({ komut }) => komut.data.name);
  assert.deepEqual([...listelenen].sort(), [...beklenen].sort());
  for (const ad of yardim.BOLUMLER.flatMap((b) => b.komutlar)) assert.ok(hepsi.has(ad), `/yardim'daki /${ad} diye bir komut yok`);

  // Yetkisi olmayan üye yönetim komutlarını görmez
  const uye = yardim.bolumleriHazirla({ client: { komutlar: hepsi }, memberPermissions: new PermissionsBitField() });
  assert.deepEqual(uye.map((b) => b.id), ['genel', 'topluluk']);
});

// --- Moderasyon komutları ---
const bilinmeyenUye = () => new DiscordAPIError({ code: 10007, message: 'Unknown Member' }, 10007, 404, 'GET', '/guilds/g/members/x', {});
const sira = (konum) => ({ position: konum, comparePositionTo: (diger) => konum - diger.position });

// Sahte sunucu üyesi. konum: en yüksek rolünün sıradaki yeri
function sahteUye(id, { konum = 1, yonetilebilir = true, susturulabilir = true } = {}) {
  const islemler = [];
  return {
    id,
    user: { id, tag: `${id}#0`, toString: () => `<@${id}>` },
    roles: { highest: sira(konum) },
    manageable: yonetilebilir,
    bannable: yonetilebilir,
    kickable: yonetilebilir,
    moderatable: susturulabilir,
    islemler,
    kick: async (sebep) => islemler.push(['at', sebep]),
    timeout: async (ms, sebep) => islemler.push(['sustur', ms, sebep]),
  };
}

// Komut etkileşimi sahtesi. Gönderilen cevaplar cevaplar[]'a, sunucu işlemleri islemler[]'e,
// günlük kanalına gidenler gunluk[]'e düşer. botIzinleri: botun sunucudaki (ve komutun yazıldığı kanaldaki) izinleri.
// yasakHatasi: yasak listesi okunurken Discord'un verdiği hata (verilmezse yasaklı olmayan için "Unknown Ban").
const MODERASYON_IZINLERI = [P.ViewChannel, P.ReadMessageHistory, P.ManageMessages, P.BanMembers, P.KickMembers, P.ModerateMembers];
const bilinmeyenYasak = () => new DiscordAPIError({ code: 10026, message: 'Unknown Ban' }, 10026, 404, 'GET', '/guilds/g/bans/x', {});
function etkilesim({ sunucu = 'g', secenekler = {}, kim = 'mod', konum = 5, uyeler = {}, yasaklilar = [], uyeHatasi = null, silinecek = 0, botIzinleri = MODERASYON_IZINLERI, yasakHatasi = null }) {
  const cevaplar = [];
  const islemler = [];
  const gunluk = [];
  const gunlukKanali = { isTextBased: () => true, send: async (m) => gunluk.push(m) };
  const kanal = {
    id: 'kanal',
    toString: () => '<#kanal>',
    permissionsFor: () => new PermissionsBitField(botIzinleri),
    // Kanalda istenen kadar mesaj var; yalnızca `silinecek` kadarı 14 günden yeni
    messages: { fetch: async ({ limit }) => ({ size: limit }) },
    bulkDelete: async (mesajlar, eskileriAtla) => (islemler.push(['temizle', mesajlar.size, eskileriAtla]), { size: Math.min(mesajlar.size, silinecek) }),
  };
  const guild = {
    id: sunucu,
    ownerId: 'sahip',
    members: {
      me: { id: 'bot', permissions: new PermissionsBitField(botIzinleri) },
      fetch: async (id) => {
        if (uyeHatasi) throw uyeHatasi;
        return uyeler[id] ?? Promise.reject(bilinmeyenUye());
      },
      ban: async (id, secenek) => islemler.push(['yasakla', id, secenek.reason]),
      unban: async (id, sebep) => islemler.push(['yasak-kaldir', id, sebep]),
    },
    bans: { fetch: async (id) => (yasaklilar.includes(id) ? { user: { id } } : Promise.reject(yasakHatasi ?? bilinmeyenYasak())) },
    channels: { fetch: async (id) => (id === 'gunluk' ? gunlukKanali : null) },
  };
  return {
    cevaplar,
    islemler,
    gunluk,
    guild,
    guildId: sunucu,
    channel: kanal,
    channelId: kanal.id,
    client: { user: { id: 'bot' } },
    user: { id: kim, tag: `${kim}#0`, toString: () => `<@${kim}>` },
    member: { roles: { highest: sira(konum) } },
    options: {
      getUser: (ad) => secenekler[ad] ?? null,
      getString: (ad) => secenekler[ad] ?? null,
      getInteger: (ad) => secenekler[ad] ?? null,
    },
    reply: async (m) => cevaplar.push(typeof m === 'string' ? { content: m } : m),
    deferReply: async (m) => cevaplar.push({ ertelendi: true, ...m }),
    editReply: async (m) => cevaplar.push(typeof m === 'string' ? { content: m } : m),
  };
}
const komut = (ad) => komutlar.find(({ komut: k }) => k.data.name === ad).komut;
const kullanici = (id) => ({ id, tag: `${id}#0`, toString: () => `<@${id}>` });
depo.ayarKaydet('g', 'logKanali', 'gunluk');

test('/ban, /kick, /sustur: kendine, bota, sahibe, eşit ya da üst role ve botun üstündekine işlem yapılmaz', async () => {
  const durumlar = [
    ['mod', {}, /Kendine/],
    ['bot', {}, /Bana/],
    ['sahip', {}, /Sunucu sahibine/],
    ['esit', { konum: 5 }, /aynı veya daha yüksek/],
    ['ust', { konum: 9 }, /aynı veya daha yüksek/],
    ['botun-ustu', { konum: 2, yonetilebilir: false }, /Bot rolünü/],
  ];
  for (const ad of ['ban', 'kick', 'sustur']) {
    for (const [hedef, ozellik, beklenen] of durumlar) {
      const uye = sahteUye(hedef, ozellik);
      const e = etkilesim({ secenekler: { kullanici: kullanici(hedef), dakika: 10 }, uyeler: { [hedef]: uye } });
      await komut(ad).execute(e);
      assert.match(e.cevaplar[0].content, beklenen, `/${ad} → ${hedef}`);
      assert.deepEqual([...e.islemler, ...uye.islemler], [], `/${ad} → ${hedef}: işlem yapılmamalı`);
    }
  }
});

test('/ban: üye bilgisi alınamazsa (geçici Discord hatası) rol denetimi atlanıp yasaklanmaz', async () => {
  const e = etkilesim({
    secenekler: { kullanici: kullanici('ust') },
    uyeHatasi: new DiscordAPIError({ code: 0, message: 'Internal Server Error' }, 0, 500, 'GET', '/guilds/g/members/ust', {}),
  });
  await assert.rejects(komut('ban').execute(e)); // index.js bu durumda kullanıcıya "Komut çalışırken bir hata oluştu" der
  assert.deepEqual(e.islemler, []);
});

test('/ban: sunucuda olmayan kullanıcı kimlikle yasaklanır; sebep yetkiliyle kayda ve günlüğe geçer', async () => {
  const e = etkilesim({ secenekler: { kullanici: kullanici('yabanci'), sebep: 'reklam' } });
  await komut('ban').execute(e);
  assert.deepEqual(e.islemler, [['yasakla', 'yabanci', 'mod#0: reklam']]);
  assert.match(e.cevaplar.at(-1).content, /yabanci#0\*\* yasaklandı\. Sebep: reklam/);
  const alanlar = e.gunluk[0].embeds[0].data.fields;
  assert.deepEqual(alanlar.map((a) => a.name), ['Kullanıcı', 'Yetkili', 'Sebep']);
  assert.deepEqual(e.gunluk[0].allowedMentions, { parse: [] }, 'günlükteki etiketler bildirim göndermez');
});

test('/kick ve /sustur: sunucuda olmayan üyeye işlem yapılmaz; alttaki üyeye yapılır', async () => {
  for (const ad of ['kick', 'sustur']) {
    const yok = etkilesim({ secenekler: { kullanici: kullanici('yok'), dakika: 5 } });
    await komut(ad).execute(yok);
    assert.match(yok.cevaplar[0].content, /sunucuda değil/);
  }
  const uye = sahteUye('alt');
  const at = etkilesim({ secenekler: { kullanici: kullanici('alt') }, uyeler: { alt: uye } });
  await komut('kick').execute(at);
  assert.deepEqual(uye.islemler, [['at', 'mod#0: Sebep belirtilmedi']]);
  assert.match(at.gunluk[0].embeds[0].data.title, /atıldı/);
});

test('/sustur: dakika süreye çevrilir, 0 susturmayı kaldırır; susturulamayan üyeye dokunulmaz', async () => {
  const uye = sahteUye('alt');
  const sustur = etkilesim({ secenekler: { kullanici: kullanici('alt'), dakika: 15, sebep: 'spam' }, uyeler: { alt: uye } });
  await komut('sustur').execute(sustur);
  const kaldir = etkilesim({ secenekler: { kullanici: kullanici('alt'), dakika: 0 }, uyeler: { alt: uye } });
  await komut('sustur').execute(kaldir);
  assert.deepEqual(uye.islemler, [
    ['sustur', 15 * 60_000, 'mod#0: spam'],
    ['sustur', null, 'mod#0: Sebep belirtilmedi'],
  ]);
  assert.match(sustur.cevaplar.at(-1).content, /15 dakika susturuldu/);
  assert.match(kaldir.cevaplar.at(-1).content, /artık susturulmuş değil/);
  assert.equal(kaldir.gunluk[0].embeds[0].data.title, 'Susturma kaldırıldı');

  const yonetici = sahteUye('yonetici', { susturulabilir: false });
  const e = etkilesim({ secenekler: { kullanici: kullanici('yonetici'), dakika: 5 }, uyeler: { yonetici } });
  await komut('sustur').execute(e);
  assert.match(e.cevaplar[0].content, /susturamıyorum/);
  assert.deepEqual(yonetici.islemler, []);
});

test('/unban: yalnızca yasaklı kullanıcının yasağı kaldırılır', async () => {
  const degil = etkilesim({ secenekler: { kullanici: kullanici('temiz') } });
  await komut('unban').execute(degil);
  assert.match(degil.cevaplar[0].content, /yasaklı değil/);
  assert.deepEqual(degil.islemler, []);

  const e = etkilesim({ secenekler: { kullanici: kullanici('eski'), sebep: 'af' }, yasaklilar: ['eski'] });
  await komut('unban').execute(e);
  assert.deepEqual(e.islemler, [['yasak-kaldir', 'eski', 'mod#0: af']]);
});

test('/temizle: 14 günden eski mesajlar atlanır, silinen sayı söylenir, günlükte "toplu silme" ayrıca çıkmaz', async () => {
  const gunlukModulu = src('gunluk');
  const e = etkilesim({ secenekler: { adet: 50 }, silinecek: 12 });
  // temizlemeBildir'in 10 saniyelik zamanlayıcısı testi bekletmesin
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await komut('temizle').execute(e);
    assert.deepEqual(e.islemler, [['temizle', 50, true]]);
    assert.match(e.cevaplar.at(-1).content, /12 mesaj silindi/);
    // Botun kendi temizliği günlüğe ikinci kez "toplu mesaj silindi" diye düşmez; 10 saniye sonra başkasının silmesi düşer
    const kanal = { id: 'kanal', guild: e.guild, toString: () => '<#kanal>' };
    await gunlukModulu.olaylar.topluSilindi(new Map(), kanal);
    assert.equal(e.gunluk.length, 1);
    mock.timers.tick(10_000);
    await gunlukModulu.olaylar.topluSilindi(new Map(), kanal);
    assert.equal(e.gunluk.length, 2);
  } finally {
    mock.timers.reset();
  }
  assert.deepEqual(e.gunluk[0].embeds[0].data.fields.map((a) => a.value), ['<@mod>', '<#kanal>', '12 mesaj (38 eski mesaj atlandı)']);
});

// --- Hatırlatıcılar ---
const hatirlatici = src('hatirlatici');
const bekleyenler = () => depo.oku('hatirlaticilar', []);
const turBekle = () => new Promise((coz) => setImmediate(coz));

// Sahte istemci: kanaldaki üye izinleri, kanala gönderilen mesajlar (gonderilen) ve özel mesajlar (ozel)
function hatirlaticiIstemcisi({ yazabilir = true, susturulmus = false, gonderimHatasi = null, ozelHatasi = null } = {}) {
  const gonderilen = [];
  const ozel = [];
  const kisi = (id) => ({
    id,
    send: async (m) => {
      const hata = ozelHatasi?.();
      if (hata) throw hata;
      ozel.push({ kime: id, ...m });
    },
  });
  const kanal = {
    isTextBased: () => true,
    isThread: () => false,
    guild: { members: { fetch: async (id) => ({ id, isCommunicationDisabled: () => susturulmus }) } },
    permissionsFor: () => new PermissionsBitField(yazabilir ? [P.SendMessages] : []),
    send: async (m) => {
      const hata = gonderimHatasi?.();
      if (hata) throw hata;
      gonderilen.push(m);
    },
  };
  return { gonderilen, ozel, client: { channels: { fetch: async () => kanal }, users: { fetch: async (id) => kisi(id) } } };
}

async function hatirlat(istemci, { kisi = 'k', mesaj = 'çay demle', dakika = 5 } = {}) {
  const e = {
    id: `h-${Math.random()}`,
    client: istemci.client,
    user: { id: kisi },
    channelId: 'kanal',
    options: { getSubcommand: () => 'kur', getString: (ad) => (ad === 'sure' ? String(dakika) : mesaj) },
    cevaplar: [],
    reply: async (m) => e.cevaplar.push(m),
  };
  await komut('hatirlat').execute(e);
  return e;
}

test('/hatirlat: süre dolunca yalnızca kuran kişi etiketlenir, kayıt silinir; kişi başı sınır uygulanır', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    const istemci = hatirlaticiIstemcisi();
    const e = await hatirlat(istemci, { kisi: 'ayse', mesaj: '@everyone toplantı' });
    assert.match(e.cevaplar[0].content, /hatırlatacağım: <t:\d+:R>/);
    assert.equal(bekleyenler().length, 1);

    mock.timers.tick(5 * 60_000 - 1);
    await turBekle();
    assert.equal(istemci.gonderilen.length, 0, 'süre dolmadan gönderilmez');
    mock.timers.tick(1);
    for (let i = 0; i < 5; i++) await turBekle();
    assert.equal(istemci.gonderilen.length, 1);
    assert.equal(istemci.gonderilen[0].content, '⏰ <@ayse> hatırlatma: @everyone toplantı');
    assert.deepEqual(istemci.gonderilen[0].allowedMentions, { users: ['ayse'] });
    assert.equal(bekleyenler().length, 0);

    for (let i = 0; i < hatirlatici.KISI_BASI_SINIR; i++) await hatirlat(istemci, { kisi: 'ali' });
    const fazla = await hatirlat(istemci, { kisi: 'ali' });
    assert.match(fazla.cevaplar[0].content, /en fazla 5 hatırlatıcın/);
    assert.equal(bekleyenler().length, hatirlatici.KISI_BASI_SINIR);
    // Başka bir kişinin sınırı ayrı sayılır
    assert.match((await hatirlat(istemci, { kisi: 'veli' })).cevaplar[0].content, /hatırlatacağım/);

    mock.timers.tick(5 * 60_000);
    for (let i = 0; i < 10; i++) await turBekle();
    assert.equal(bekleyenler().length, 0);
  } finally {
    mock.timers.reset();
  }
});

test('/hatirlat: kuran kişi artık kanala yazamıyorsa ya da susturulmuşsa kanala gönderilmez, özel mesajla gelir', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    for (const durum of [{ yazabilir: false }, { susturulmus: true }]) {
      const istemci = hatirlaticiIstemcisi(durum);
      await hatirlat(istemci, { kisi: `k-${Object.keys(durum)[0]}` });
      mock.timers.tick(5 * 60_000);
      for (let i = 0; i < 5; i++) await turBekle();
      assert.equal(istemci.gonderilen.length, 0, JSON.stringify(durum));
      assert.equal(istemci.ozel.length, 1, JSON.stringify(durum));
      assert.match(istemci.ozel[0].content, /^⏰ Hatırlatma: çay demle\n.*<#kanal>/);
      assert.deepEqual(istemci.ozel[0].allowedMentions, { parse: [] });
    }
    assert.equal(bekleyenler().length, 0, 'özelden gönderilen hatırlatıcı da silinir');
  } finally {
    mock.timers.reset();
  }
});

test('/hatirlat: geçici hata dakikada bir yeniden denenir; Discord kanalı da özel mesajı da reddederse denenmez', async () => {
  const asilHata = console.error;
  const hatalar = [];
  console.error = (...a) => hatalar.push(a.join(' '));
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    let deneme = 0;
    // İlk iki deneme hata verir, üçüncüsü gider
    const gecici = hatirlaticiIstemcisi({ gonderimHatasi: () => (deneme++ < 2 ? new Error('ECONNRESET') : null) });
    await hatirlat(gecici, { kisi: 'gecici' });
    mock.timers.tick(5 * 60_000);
    for (let i = 0; i < 5; i++) await turBekle();
    assert.equal(gecici.gonderilen.length, 0);
    assert.equal(bekleyenler().length, 1, 'yeniden denenecek kayıt durur');
    for (let tur = 0; tur < 2; tur++) {
      mock.timers.tick(60_000);
      for (let i = 0; i < 5; i++) await turBekle();
    }
    assert.equal(gecici.gonderilen.length, 1);
    assert.equal(bekleyenler().length, 0);

    const reddedilen = hatirlaticiIstemcisi({
      gonderimHatasi: () => new DiscordAPIError({ code: 50013, message: 'Missing Permissions' }, 50013, 403, 'POST', '/channels/kanal/messages', {}),
      ozelHatasi: () => new DiscordAPIError({ code: 50007, message: 'Cannot send messages to this user' }, 50007, 403, 'POST', '/channels/ozel/messages', {}),
    });
    await hatirlat(reddedilen, { kisi: 'red' });
    mock.timers.tick(5 * 60_000);
    for (let i = 0; i < 5; i++) await turBekle();
    assert.equal(bekleyenler().length, 0, 'kalıcı hatada yeniden denenmez');
    assert.ok(hatalar.some((h) => h.includes('Hatırlatma gönderilemedi')));
  } finally {
    mock.timers.reset();
    console.error = asilHata;
  }
});

test('hatırlatıcılar bot yeniden başlayınca kaldığı yerden kurulur; süresi geçmiş olan hemen gönderilir', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    const istemci = hatirlaticiIstemcisi();
    depo.yaz('hatirlaticilar', [
      { id: 'gecmis', kullaniciId: 'a', kanalId: 'kanal', zaman: Date.now() - 60_000, mesaj: 'kaçırılan' },
      { id: 'gelecek', kullaniciId: 'b', kanalId: 'kanal', zaman: Date.now() + 60_000, mesaj: 'sonra' },
    ]);
    hatirlatici.hepsiniYukle(istemci.client);
    mock.timers.tick(1); // setTimeout en az 1 ms bekler
    for (let i = 0; i < 5; i++) await turBekle();
    assert.deepEqual(istemci.gonderilen.map((m) => m.content), ['⏰ <@a> hatırlatma: kaçırılan']);
    mock.timers.tick(60_000);
    for (let i = 0; i < 5; i++) await turBekle();
    assert.equal(istemci.gonderilen.length, 2);
    assert.equal(bekleyenler().length, 0);
  } finally {
    mock.timers.reset();
  }
});

// --- /yardim komut sayfaları ---
const { EventEmitter } = require('node:events');
const yardimKomutu = () => komut('yardim');
const REHBER = src('yardim-rehberi');
const { Collection: KomutListesi } = require('discord.js');
const butunKomutlar = () => new KomutListesi(komutlar.map(({ komut: k }) => [k.data.name, k]));
const tumYetkiler = () => new PermissionsBitField(PermissionsBitField.All);
const veriAl = (ad) => komut(ad).data.toJSON();

// Discord'a yazıldığı haliyle "/komut alt secenek:değer secenek:değer" örneğini parçalar
function ornegiAyir(ornek) {
  const eslesme = /^\/(\S+)(?: ([a-z0-9-]+)(?=\s|$))?/.exec(ornek);
  const parcalar = [...ornek.matchAll(/(?:^|\s)([a-z0-9-]+):/g)];
  const secenekler = parcalar.map((p, i) => ({
    ad: p[1],
    deger: ornek.slice(p.index + p[0].length, parcalar[i + 1]?.index ?? ornek.length).trim(),
  }));
  return { komutAdi: eslesme[1], alt: eslesme[2] ?? null, secenekler };
}

test('/yardim rehberi: her komutun anlatımı ve örneği var; örneklerdeki alt komut, seçenek ve değerler gerçek', () => {
  const veri = Object.fromEntries(komutlar.map(({ komut: k }) => [k.data.name, k.data.toJSON()]));
  assert.deepEqual(Object.keys(REHBER).sort(), Object.keys(veri).sort(), 'rehberde her komut bir kez olmalı');
  for (const [ad, rehber] of Object.entries(REHBER)) {
    assert.ok(rehber.anlatim?.length > 40, `/${ad}: anlatım yok ya da çok kısa`);
    assert.ok(rehber.ornekler?.length, `/${ad}: örnek yok`);
    for (const ornek of rehber.ornekler) {
      const { komutAdi, alt, secenekler } = ornegiAyir(ornek);
      assert.equal(komutAdi, ad, `${ornek}: başka komutun örneği`);
      const altlar = (veri[ad].options ?? []).filter((o) => o.type === T.Subcommand);
      let tanim = veri[ad];
      if (altlar.length) {
        tanim = altlar.find((o) => o.name === alt);
        assert.ok(tanim, `${ornek}: "${alt}" diye alt komut yok`);
      }
      const tanimli = tanim.options ?? [];
      for (const { ad: secenekAdi, deger } of secenekler) {
        const s = tanimli.find((o) => o.name === secenekAdi);
        assert.ok(s, `${ornek}: "${secenekAdi}" diye seçenek yok`);
        assert.ok(deger, `${ornek}: ${secenekAdi} boş`);
        if (s.choices) assert.ok(s.choices.some((c) => c.name === deger), `${ornek}: ${secenekAdi} için "${deger}" seçeneklerde yok`);
        if (s.type === T.Boolean) assert.match(deger, /^(True|False)$/, `${ornek}: ${secenekAdi}`);
        if (s.type === T.Integer) {
          const sayi = Number(deger);
          assert.ok(Number.isInteger(sayi) && sayi >= (s.min_value ?? -Infinity) && sayi <= (s.max_value ?? Infinity), `${ornek}: ${secenekAdi}=${deger} aralık dışı`);
        }
      }
      for (const zorunlu of tanimli.filter((o) => o.required)) {
        assert.ok(secenekler.some((s) => s.ad === zorunlu.name), `${ornek}: zorunlu "${zorunlu.name}" eksik`);
      }
    }
  }
});

// Gömülü mesajın Discord'un saydığı toplam uzunluğu (sınır 6000)
const gomuluUzunluk = (e) =>
  (e.title?.length ?? 0) +
  (e.description?.length ?? 0) +
  (e.footer?.text.length ?? 0) +
  (e.fields ?? []).reduce((t, f) => t + f.name.length + f.value.length, 0);

test('/yardim komut sayfaları Discord sınırlarına kısaltılmadan sığar; yetki, seçenek ve örnekler yazar', () => {
  const yardim = yardimKomutu();
  // En uzun hal: her komut tıklanabilir bağlantıyla yazılır
  const kimlik = new Map(komutlar.map(({ komut: k }) => [k.data.name, '123456789012345678']));
  const sigar = (e, ad) => {
    assert.ok(gomuluUzunluk(e) <= 6000, `/${ad}: ${gomuluUzunluk(e)} karakter`);
    assert.ok(e.fields.length <= 25 && e.description.length <= 4096, `/${ad}`);
    for (const f of e.fields) assert.ok(f.value.length <= 1024 && !f.value.endsWith('…'), `/${ad} · ${f.name} kısaltıldı`);
  };
  for (const { komut: k } of komutlar) {
    const veri = k.data.toJSON();
    sigar(yardim.komutSayfasi(veri, kimlik).toJSON(), veri.name);
    // Her alt komutun kendi sayfası
    for (const alt of (veri.options ?? []).filter((o) => o.type === T.Subcommand)) {
      sigar(yardim.altKomutSayfasi(veri, alt.name, kimlik).toJSON(), `${veri.name} ${alt.name}`);
    }
  }

  const ban = yardim.komutSayfasi(veriAl('ban'), kimlik).toJSON();
  const alan = (ad) => ban.fields.find((f) => f.name.includes(ad))?.value;
  assert.equal(alan('Kim kullanabilir'), '**Üyeleri Yasakla** yetkisi olanlar');
  assert.ok(alan('Seçenekler').includes('› `kullanici` **(zorunlu)**: Yasaklanacak kullanıcı *(kullanıcı)*'));
  assert.ok(alan('Seçenekler').includes('› `sebep`: Yasaklama sebebi'));
  assert.ok(ban.description.includes('</ban:123456789012345678>'));
  assert.ok(alan('Örnekler').includes('`/ban kullanici:@Ali'));

  // Komut sayfası alt komutları birer satırla listeler; seçenekler alt komut sayfasında
  const koruma = yardim.komutSayfasi(veriAl('koruma'), new Map()).toJSON();
  const altlar = koruma.fields.find((f) => f.name === '▸ Alt komutlar').value;
  assert.ok(altlar.startsWith('`/koruma filtre` · '), 'komut yüklü değilse düz yazı');
  assert.equal(altlar.split('\n').length, 4);
  const filtreSayfasi = yardim.altKomutSayfasi(veriAl('koruma'), 'filtre', new Map()).toJSON();
  assert.equal(filtreSayfasi.title, '/koruma filtre');
  const filtre = filtreSayfasi.fields.find((f) => f.name === '⚙️ Seçenekler').value;
  assert.match(filtre, /`tur` \*\*\(zorunlu\)\*\*.*Spam/);
  assert.match(filtre, /`durum`: .*Açık \/ Kapalı/);
  assert.ok(filtre.includes('0-40320'));
  // Alt komut sayfası yalnızca o alt komutun örneklerini ve kendi notlarını gösterir
  const ornekler = filtreSayfasi.fields.find((f) => f.name === '💡 Örnekler').value.split('\n');
  assert.ok(ornekler.length >= 3 && ornekler.every((o) => o.startsWith('`/koruma filtre ')));
  assert.match(filtreSayfasi.fields.find((f) => f.name === '📌 Bilmen gerekenler').value, /susturma-dakika:0/);
  // Yönetici yetkisi "bütün yetkiler" diye açılmaz
  assert.equal(yardim.komutSayfasi(veriAl('kilit'), kimlik).toJSON().fields[0].value, '**Yönetici** yetkisi olanlar');
  // Seçeneği olmayan komut (şu an böyle bir komut yok; sayfa yine de doğru yazmalı)
  const seceneksiz = { name: 'deneme', description: 'Deneme komutu', options: [] };
  assert.match(yardim.komutSayfasi(seceneksiz, kimlik).toJSON().fields.find((f) => f.name.includes('Seçenekler')).value, /Seçeneği yok/);
});

// /yardim etkileşimi sahtesi: cevaplar ve menü seçimleri için toplayıcı
function yardimEtkilesimi({ izinler = tumYetkiler(), komut: istenen = null } = {}) {
  const cevaplar = [];
  const toplayici = new EventEmitter();
  return {
    cevaplar,
    toplayici,
    client: {
      komutlar: butunKomutlar(),
      user: { username: 'Voyager', displayAvatarURL: () => 'https://cdn.discordapp.com/avatar.png' },
      application: { commands: { fetch: async () => new KomutListesi([['1', { name: 'ban', id: '1' }]]) } },
    },
    memberPermissions: izinler,
    options: { getString: () => istenen },
    reply: async (m) => cevaplar.push(m),
    editReply: async (m) => cevaplar.push(m),
    fetchReply: async () => ({ createMessageComponentCollector: () => toplayici }),
  };
}
async function secimYap(e, customId, deger) {
  let guncel;
  e.toplayici.emit('collect', { customId, values: [deger], update: async (m) => (guncel = m) });
  await new Promise((coz) => setImmediate(coz));
  return guncel;
}
const menuler = (m) => m.components.map((r) => r.toJSON().components[0]);
const baslik = (m) => m.embeds[0].toJSON().title;

test('/yardim: bölüm seçince komut menüsü çıkar, komut seçince ayrıntı sayfası açılır; doğrudan açılabilir', async () => {
  const yardim = yardimKomutu();
  const e = yardimEtkilesimi();
  await yardim.execute(e);
  assert.equal(menuler(e.cevaplar[0]).length, 1, 'ana sayfada yalnızca bölüm menüsü');
  assert.ok(e.cevaplar[0].embeds[0].toJSON().description.includes('/yardim komut:ban'));

  const bolum = await secimYap(e, 'yardim-bolum', 'moderasyon');
  const [bolumMenusu, komutMenusu] = menuler(bolum);
  assert.equal(bolumMenusu.options.find((o) => o.default).value, 'moderasyon');
  assert.deepEqual(komutMenusu.options.map((o) => o.value), ['uyari', 'sustur', 'kick', 'ban', 'unban', 'temizle']);

  const sayfa = await secimYap(e, 'yardim-komut', 'ban');
  assert.equal(baslik(sayfa), '/ban');
  assert.ok(sayfa.embeds[0].toJSON().description.includes('</ban:1>'), 'yüklü komut tıklanabilir');
  assert.equal(menuler(sayfa)[1].options.find((o) => o.default).value, 'ban');
  assert.equal(sayfa.content, null);

  // Başka bölüme geçince komut seçimi sıfırlanır; bilinmeyen değer ana sayfaya döner
  assert.equal(baslik(await secimYap(e, 'yardim-bolum', 'genel')), '🧭 Genel');
  assert.equal(menuler(await secimYap(e, 'yardim-bolum', 'uydurma')).length, 1);

  const dogrudan = yardimEtkilesimi({ komut: '/Ban' });
  await yardim.execute(dogrudan);
  assert.equal(baslik(dogrudan.cevaplar[0]), '/ban');
  assert.equal(dogrudan.cevaplar[0].content, undefined);
});

test('/yardim: yetkisi olmayan yönetim komutunun sayfasını açamaz; yazdığı ad cevapta biçimlendirme yapamaz', async () => {
  const yardim = yardimKomutu();
  const uye = yardimEtkilesimi({ izinler: new PermissionsBitField(), komut: 'ban' });
  await yardim.execute(uye);
  assert.ok(uye.cevaplar[0].content.includes('`/ban` diye kullanabileceğin bir komut yok'));
  assert.notEqual(baslik(uye.cevaplar[0]), '/ban');
  // Menüden de seçilemez: bölümünde olmayan komut istenirse bölüm sayfası kalır
  await secimYap(uye, 'yardim-bolum', 'genel');
  assert.equal(baslik(await secimYap(uye, 'yardim-komut', 'ban')), '🧭 Genel');

  const garip = yardimEtkilesimi({ komut: '`@everyone` **x**' });
  await yardim.execute(garip);
  assert.ok(garip.cevaplar[0].content.startsWith('❌ `/everyone` diye'));
});

test('/yardim komut önerileri: kullanabildiği komutlardan, adı yazılanla başlayanlar önce', async () => {
  const yardim = yardimKomutu();
  const oner = async (yazilan, izinler = tumYetkiler()) => {
    let cevap;
    await yardim.autocomplete({
      client: { komutlar: butunKomutlar() },
      memberPermissions: izinler,
      options: { getFocused: () => yazilan },
      respond: async (c) => (cevap = c),
    });
    return cevap;
  };
  const ba = await oner('ba');
  assert.equal(ba[0].value, 'ban');
  assert.ok(ba.every((s) => s.name.length <= 100));
  assert.ok((await oner('')).length <= 25);
  assert.ok((await oner('/BAN')).some((s) => s.value === 'ban'));
  // Açıklamada geçen kelimeyle de bulunur
  assert.ok((await oner('çekiliş')).some((s) => s.value === 'cekilis'));
  // Yetkisi olmayan yönetim komutlarını görmez
  assert.ok(!(await oner('ba', new PermissionsBitField())).some((s) => s.value === 'ban'));
  // Alt komutlar da önerilir
  assert.deepEqual((await oner('oyun a')).map((s) => s.value), ['oyun ayar']);
  assert.ok((await oner('seviye')).some((s) => s.value === 'seviye odul'));
});

const GOREVLER = src('yardim-gorevler');

test('/yardim rehberleri: her {komut alt} gerçek; alt komut notları gerçek alt komutlara ait', () => {
  const veri = Object.fromEntries(komutlar.map(({ komut: k }) => [k.data.name, k.data.toJSON()]));
  const yardim = yardimKomutu();
  const denetle = (metin, nerede) => {
    for (const [, ad, alt] of metin.matchAll(yardim.BAGLANTI)) {
      assert.ok(veri[ad], `${nerede}: /${ad} diye komut yok`);
      const altlar = (veri[ad].options ?? []).filter((o) => o.type === T.Subcommand).map((o) => o.name);
      if (alt) assert.ok(altlar.includes(alt), `${nerede}: /${ad} ${alt} diye alt komut yok`);
      else assert.equal(altlar.length, 0, `${nerede}: /${ad} alt komutsuz yazılmış ama alt komutları var (${altlar.join(', ')})`);
    }
    assert.doesNotMatch(metin.replace(yardim.BAGLANTI, ''), /[{}]/, `${nerede}: kapanmamış {…}`);
  };
  const kimlikler = new Set();
  for (const g of GOREVLER.GOREVLER) {
    assert.ok(!kimlikler.has(g.id), `${g.id} iki kez`);
    kimlikler.add(g.id);
    assert.ok(g.ad.length <= 100 && g.simge && g.adimlar.length, g.id);
    for (const m of [...g.adimlar, ...(g.ipuclari ?? [])]) denetle(m, `rehber ${g.id}`);
  }
  assert.ok(GOREVLER.GOREVLER.length <= 25, 'rehber menüsü en fazla 25 seçenek');
  for (const m of [...GOREVLER.BASLANGIC.yonetici, ...GOREVLER.BASLANGIC.uye]) denetle(m, 'başlangıç');

  for (const [ad, r] of Object.entries(REHBER)) {
    for (const alt of Object.keys(r.altlar ?? {})) {
      assert.ok((veri[ad].options ?? []).some((o) => o.type === T.Subcommand && o.name === alt), `/${ad} ${alt}: rehberde var, komutta yok`);
      assert.ok(r.altlar[alt].anlatim?.length > 20, `/${ad} ${alt}: anlatım`);
    }
  }
});

test('/yardim rehberleri: üye yalnızca kullanabildiği komutları anlatan rehberleri görür; rehber adım adım açılır', async () => {
  const yardim = yardimKomutu();
  const hazirla = (izinler) => yardim.gorevleriHazirla(yardim.bolumleriHazirla({ client: { komutlar: butunKomutlar() }, memberPermissions: izinler }), izinler);
  const uyeRehberleri = hazirla(new PermissionsBitField());
  assert.deepEqual(uyeRehberleri.map((g) => g.id), ['sor', 'hatirlat', 'ozetle', 'seviye']);
  assert.equal(hazirla(tumYetkiler()).length, GOREVLER.GOREVLER.length);
  // Moderatör uyarı verebilir ama kural kuramaz: uyarı sistemi rehberi ona gösterilmez
  assert.ok(!hazirla(new PermissionsBitField([P.ModerateMembers])).some((g) => g.id === 'uyari'));

  const e = yardimEtkilesimi();
  await yardim.execute(e);
  const liste = await secimYap(e, 'yardim-bolum', 'gorevler');
  assert.equal(baslik(liste), '📖 Nasıl yapılır?');
  const [, gorevMenusu] = menuler(liste);
  assert.ok(gorevMenusu.options.some((o) => o.value === 'haber'));
  const haber = await secimYap(e, 'yardim-gorev', 'haber');
  const sayfa = haber.embeds[0].toJSON();
  assert.equal(sayfa.title, '📰 Haberleri konusuna göre etiketle');
  assert.match(sayfa.description, /^\*\*1\.\*\* /);
  assert.ok(sayfa.description.includes('`/haber ekle`'), 'komut yüklü değilse düz yazı');
  assert.ok(!sayfa.description.includes('{'), 'yer tutucular çevrilir');
  assert.equal(menuler(haber)[1].options.find((o) => o.default).value, 'haber');
});

test('/yardim başlangıç: yöneticiye kurulum, üyeye kullanım adımları', async () => {
  const yardim = yardimKomutu();
  const yonetici = yardimEtkilesimi();
  await yardim.execute(yonetici);
  const kurulum = (await secimYap(yonetici, 'yardim-bolum', 'baslangic')).embeds[0].toJSON();
  assert.match(kurulum.title, /Sunucuna Voyager'ı kur/);
  assert.ok(kurulum.description.includes('`/sunucukur`'));

  const uye = yardimEtkilesimi({ izinler: new PermissionsBitField() });
  await yardim.execute(uye);
  const baslangic = (await secimYap(uye, 'yardim-bolum', 'baslangic')).embeds[0].toJSON();
  assert.equal(baslangic.title, '🚀 Başlangıç');
  assert.ok(baslangic.description.includes('`/sor`') && !baslangic.description.includes('sunucukur'));
});

test('/yardim alt komut sayfaları: komut seçince üçüncü menü çıkar; /yardim komut:oyun ayar doğrudan açar', async () => {
  const yardim = yardimKomutu();
  const e = yardimEtkilesimi();
  await yardim.execute(e);
  await secimYap(e, 'yardim-bolum', 'bildirim');
  const oyun = await secimYap(e, 'yardim-komut', 'oyun');
  assert.equal(menuler(oyun).length, 3);
  assert.deepEqual(menuler(oyun)[2].options.map((o) => o.value), ['ayar', 'bedava', 'indirim', 'simdi']);
  const ayar = await secimYap(e, 'yardim-alt', 'ayar');
  assert.equal(baslik(ayar), '/oyun ayar');
  assert.equal(menuler(ayar)[2].options.find((o) => o.default).value, 'ayar');
  // Alt komutu olmayan komutta üçüncü menü yok
  await secimYap(e, 'yardim-bolum', 'moderasyon');
  assert.equal(menuler(await secimYap(e, 'yardim-komut', 'ban')).length, 2);

  const dogrudan = yardimEtkilesimi({ komut: '/Oyun AYAR' });
  await yardim.execute(dogrudan);
  assert.equal(baslik(dogrudan.cevaplar[0]), '/oyun ayar');
  // Olmayan alt komut istenirse komutun genel sayfası açılır
  const yanlis = yardimEtkilesimi({ komut: 'oyun kanal' });
  await yardim.execute(yanlis);
  assert.equal(baslik(yanlis.cevaplar[0]), '/oyun');
});
