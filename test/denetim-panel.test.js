// Aralık 2026 denetimindeki panel ve yardım düzeltmelerinin testleri (DENETIM_2026-12.md):
// Entegrasyonlar kısıtlamaları (VGR-31, VGR-53), alt komut başına yetki (KD-04), karşılama kartı (KD-01),
// Türkçe harfli arama ve adlar (KD-10), hata cevapları (KD-02, KD-13) ve panel metinleri.
// Çalıştırmak için: npm test
//
// Bot başlatılmaz, Discord'a bağlanılmaz, hiçbir şey ağa çıkmaz.
const { test, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const VERI = fs.mkdtempSync(path.join(os.tmpdir(), 'voyager-denetim-panel-'));
process.env.VERI_KLASORU = VERI;
process.env.GEMINI_API_KEY = 'test-anahtari';
process.env.GEMINI_MODEL = 'test-modeli';
after(() => fs.rmSync(VERI, { recursive: true, force: true }));

const { ApplicationCommandPermissionType: Tur, ChannelType, Collection, ComponentType, PermissionFlagsBits: P, PermissionsBitField } = require('discord.js');
const src = (dosya) => require(path.join(__dirname, '..', 'src', dosya));
const yardimci = src('yardimci');
const depo = src('depo');
const panel = src('komut-paneli');
const ISLEMLER = src('yardim-islemler');
const yardim = src('commands/yardim');
const yapayzeka = src('yapayzeka');
const sohbet = src('sohbet');
const yukleyici = src('komutlari-yukle');

const KOMUT_KLASORU = path.join(__dirname, '..', 'src', 'commands');
const moduller = () =>
  new Collection(
    fs
      .readdirSync(KOMUT_KLASORU)
      .filter((d) => d.endsWith('.js'))
      .map((d) => require(path.join(KOMUT_KLASORU, d)))
      .map((k) => [k.data.name, k]),
  );
const izinli = (...izinler) => new PermissionsBitField(izinler);

// Sunucu kimlikleri gerçek gibi sayıdır: "tüm kanallar" kuralının kimliği sunucu kimliği - 1'dir
const SUNUCU = '1000';
const TUM_KANALLAR = '999';
const UYGULAMA = '5000';
const kural = (id, type, permission) => ({ id, type, permission });
const kurallar = (liste) => new Collection(Object.entries(liste));

beforeEach(() => yardimci.entegrasyonOnbelleginiSil());

// --- VGR-31: Entegrasyonlar kurallarının değerlendirilmesi ---
test('VGR-31 kural değerlendirme: kişi > roller > @everyone; komuta özel kural uygulama genelinden önce', () => {
  const kim = { komutId: 'k', uygulamaId: UYGULAMA, guildId: SUNUCU, kanalId: '77', kullaniciId: 'u', rolIdleri: ['r1', 'r2'] };
  const izinliMi = (liste, ek = {}) => yardimci.entegrasyonKuraliIzinli(kurallar(liste), { ...kim, ...ek });

  // Kural yoksa kısıtlama da yok
  assert.equal(izinliMi({}), true);
  // @everyone'a kapalı
  assert.equal(izinliMi({ k: [kural(SUNUCU, Tur.Role, false)] }), false);
  // @everyone'a kapalı ama rollerinden birine açık: rol önce gelir
  assert.equal(izinliMi({ k: [kural(SUNUCU, Tur.Role, false), kural('r1', Tur.Role, true)] }), true);
  // Rollerinden biri yasaklı, biri izinli: izin veren kazanır
  assert.equal(izinliMi({ k: [kural('r1', Tur.Role, false), kural('r2', Tur.Role, true)] }), true);
  // Bütün rol kuralları yasaklıyorsa @everyone'ın izni kurtarmaz
  assert.equal(izinliMi({ k: [kural('r1', Tur.Role, false), kural(SUNUCU, Tur.Role, true)] }), false);
  // Başkasının rolüne konan kural bu kişiyi etkilemez
  assert.equal(izinliMi({ k: [kural('baska', Tur.Role, false)] }), true);
  // Kişiye özel kural rollerden önce gelir (iki yönde de)
  assert.equal(izinliMi({ k: [kural('u', Tur.User, false), kural('r1', Tur.Role, true)] }), false);
  assert.equal(izinliMi({ k: [kural('u', Tur.User, true), kural('r1', Tur.Role, false), kural(SUNUCU, Tur.Role, false)] }), true);

  // Uygulama geneli kural, komuta özel kural yoksa geçerli
  assert.equal(izinliMi({ [UYGULAMA]: [kural(SUNUCU, Tur.Role, false)] }), false);
  assert.equal(izinliMi({ [UYGULAMA]: [kural('r2', Tur.Role, false)] }), false);
  // Komuta özel kural uygulama genelini ezer (iki yönde de)
  assert.equal(izinliMi({ [UYGULAMA]: [kural(SUNUCU, Tur.Role, false)], k: [kural(SUNUCU, Tur.Role, true)] }), true);
  assert.equal(izinliMi({ [UYGULAMA]: [kural(SUNUCU, Tur.Role, true)], k: [kural('r1', Tur.Role, false)] }), false);
  // Başka komutun kuralı bu komutu etkilemez
  assert.equal(izinliMi({ baska: [kural(SUNUCU, Tur.Role, false)] }), true);
});

test('VGR-31 kural değerlendirme: kanal kuralları (belirli kanal, tüm kanallar) kişi kurallarından ayrı uygulanır', () => {
  const kim = { komutId: 'k', uygulamaId: UYGULAMA, guildId: SUNUCU, kanalId: '77', kullaniciId: 'u', rolIdleri: ['r1'] };
  const izinliMi = (liste, ek = {}) => yardimci.entegrasyonKuraliIzinli(kurallar(liste), { ...kim, ...ek });

  // Bu kanala kapalı; başka kanalda açık
  assert.equal(izinliMi({ k: [kural('77', Tur.Channel, false)] }), false);
  assert.equal(izinliMi({ k: [kural('77', Tur.Channel, false)] }, { kanalId: '78' }), true);
  // Tüm kanallara kapalı, yalnızca #mod'a (77) açık
  const yalnizMod = { k: [kural(TUM_KANALLAR, Tur.Channel, false), kural('77', Tur.Channel, true)] };
  assert.equal(izinliMi(yalnizMod), true);
  assert.equal(izinliMi(yalnizMod, { kanalId: '78' }), false);
  // Kanal açık olsa da kişi yasaklıysa kapalı; kişi izinli olsa da kanal kapalıysa kapalı
  assert.equal(izinliMi({ k: [kural('77', Tur.Channel, true), kural('r1', Tur.Role, false)] }), false);
  assert.equal(izinliMi({ k: [kural('77', Tur.Channel, false), kural('u', Tur.User, true)] }), false);
  // Uygulama geneli kanal kuralı; komuta özel kanal kuralı onu ezer
  assert.equal(izinliMi({ [UYGULAMA]: [kural(TUM_KANALLAR, Tur.Channel, false)] }), false);
  assert.equal(izinliMi({ [UYGULAMA]: [kural(TUM_KANALLAR, Tur.Channel, false)], k: [kural('77', Tur.Channel, true)] }), true);
  // Komutun yalnızca kişi kuralı varsa kanal için uygulama geneline bakılır
  assert.equal(izinliMi({ [UYGULAMA]: [kural('77', Tur.Channel, false)], k: [kural('u', Tur.User, true)] }), false);
});

// Sahte sunucu: okunacak kurallar ve kaç kez okunduğu
function sahteSunucu(liste = {}, { hata = false } = {}) {
  const guild = {
    id: SUNUCU,
    okuma: 0,
    commands: {
      permissions: {
        fetch: async () => {
          guild.okuma++;
          if (hata) throw new Error('Discord cevap vermedi');
          return kurallar(liste);
        },
      },
    },
  };
  return guild;
}
const sahteIstemci = (adlar = ['sor', 'temizle']) => ({
  user: { id: 'bot' },
  application: { id: UYGULAMA, commands: { fetch: async () => new Collection(adlar.map((ad) => [`id-${ad}`, { name: ad, id: `id-${ad}` }])) } },
});
const sahteUye = (id, roller = []) => ({ id, roles: { cache: new Collection(roller.map((r) => [r, {}])) }, permissions: izinli() });
async function sessizce(islem) {
  const asil = console.error;
  console.error = () => {};
  try {
    return await islem();
  } finally {
    console.error = asil;
  }
}

test('VGR-31 komutKullanabilir: kurallar okunur ve saklanır; Yönetici etkilenmez; okunamazsa Yönetici olmayana kapalı', async () => {
  const client = sahteIstemci();
  const guild = sahteSunucu({ 'id-sor': [kural(SUNUCU, Tur.Role, false), kural('vip', Tur.Role, true)] });
  const kim = (uye, ek = {}) => ({ client, guild, uye, kanal: { id: '77' }, izinler: izinli(), ...ek });

  assert.equal(await yardimci.komutKullanabilir(kim(sahteUye('u1')), 'sor'), false);
  assert.equal(await yardimci.komutKullanabilir(kim(sahteUye('u2', ['vip'])), 'sor'), true);
  assert.equal(await yardimci.komutKullanabilir(kim(sahteUye('u1')), 'temizle'), true, 'kuralı olmayan komut açık');
  assert.equal(guild.okuma, 1, 'kurallar kısa süre saklanır, her seferinde okunmaz');
  // Yönetici yetkisi olan kurallardan etkilenmez
  assert.equal(await yardimci.komutKullanabilir(kim(sahteUye('u1'), { izinler: izinli(P.Administrator) }), 'sor'), true);
  // Konuda üst kanalın kuralı geçerli
  const konuGuild = sahteSunucu({ 'id-sor': [kural('77', Tur.Channel, false)] });
  yardimci.entegrasyonOnbelleginiSil();
  const konu = { id: '900', parentId: '77', isThread: () => true };
  assert.equal(await yardimci.komutKullanabilir({ ...kim(sahteUye('u1')), guild: konuGuild, kanal: konu }, 'sor'), false);
  // Kimliği bilinmeyen (Discord'a yüklenmemiş) komut Yönetici olmayana kapalı
  assert.equal(await yardimci.komutKullanabilir(kim(sahteUye('u1')), 'bilinmeyen'), false);

  // Okunamazsa: Yönetici olmayana kapalı, Yönetici'ye açık
  yardimci.entegrasyonOnbelleginiSil();
  const bozuk = sahteSunucu({}, { hata: true });
  await sessizce(async () => {
    assert.equal(await yardimci.komutKullanabilir({ ...kim(sahteUye('u1')), guild: bozuk }, 'temizle'), false);
    assert.equal(await yardimci.komutKullanabilir({ ...kim(sahteUye('u1'), { izinler: izinli(P.Administrator) }), guild: bozuk }, 'temizle'), true);
  });
  // Komut kimlikleri alınamazsa da kapalı
  yardimci.entegrasyonOnbelleginiSil();
  const kimliksiz = { user: { id: 'bot' }, application: { id: UYGULAMA, commands: { fetch: async () => Promise.reject(new Error('yok')) } } };
  assert.equal(await yardimci.komutKullanabilir({ ...kim(sahteUye('u1')), client: kimliksiz, guild: sahteSunucu() }, 'sor'), false);
});

// --- Panel sahtesi (test/panel.test.js'tekiyle aynı düzen) ---
function panelAc({ izinler = izinli(), kuralListesi = {}, kanalId = '77', roller = [], okumaHatasi = false, ping = 42 } = {}) {
  const cagrilar = [];
  const liste = new Collection(
    moduller().map((k, ad) => [
      ad,
      ad === 'yardim'
        ? k
        : {
            ...k,
            execute: async (etkilesim) => {
              cagrilar.push({ ad, alt: etkilesim.options.getSubcommand(false) });
              await etkilesim.reply({ content: `${ad} çalıştı` });
            },
          },
    ]),
  );
  const cevaplar = [];
  const toplayici = Object.assign(new EventEmitter(), { ended: false });
  const client = {
    komutlar: liste,
    ws: { ping },
    user: { id: 'bot', username: 'Voyager', displayAvatarURL: () => 'https://cdn.discordapp.com/avatar.png' },
    application: { id: UYGULAMA, commands: { fetch: async () => new Collection(liste.map((k, ad) => [`id-${ad}`, { name: ad, id: `id-${ad}` }])) } },
  };
  return {
    cevaplar,
    cagrilar,
    toplayici,
    client,
    guildId: SUNUCU,
    guild: sahteSunucu(kuralListesi, { hata: okumaHatasi }),
    member: sahteUye('uye-1', roller),
    channelId: kanalId,
    channel: { id: kanalId, isThread: () => false },
    memberPermissions: izinler,
    options: { getString: () => null },
    reply: async (m) => cevaplar.push(m),
    editReply: async (m) => cevaplar.push(m),
    fetchReply: async () => ({ createMessageComponentCollector: () => toplayici }),
  };
}
async function bas(e, customId, { values } = {}) {
  const sonuc = { guncel: null, cevaplar: [] };
  const secim = {
    customId,
    values,
    id: `secim-${Math.random()}`,
    user: { id: 'uye-1' },
    guildId: e.guildId,
    guild: e.guild,
    member: e.member,
    channelId: e.channelId,
    channel: e.channel,
    client: e.client,
    memberPermissions: e.memberPermissions,
    replied: false,
    deferred: false,
    update: async (m) => (sonuc.guncel = m),
    showModal: async () => {},
    awaitModalSubmit: async () => {
      throw new Error('süre doldu');
    },
    reply: async (m) => sonuc.cevaplar.push(m),
  };
  e.toplayici.emit('collect', secim);
  for (let i = 0; i < 5; i++) await new Promise((coz) => setImmediate(coz));
  return sonuc;
}
const bilesenler = (m) => m.components.flatMap((r) => r.toJSON().components);
const islemMenusu = (m) => bilesenler(m).find((b) => b.custom_id?.startsWith('yardim-islem:'));
const islemDegerleri = (m) => islemMenusu(m)?.options.map((o) => o.value) ?? [];

test('VGR-31 panel: Entegrasyonlar\'dan kapatılan komut menüde çıkmaz, uydurma düğmeyle de çalışmaz', async () => {
  // /sor herkese kapatılmış; /hatirlat açık
  const uye = panelAc({ kuralListesi: { 'id-sor': [kural(SUNUCU, Tur.Role, false)] } });
  await yardim.execute(uye);
  const genel = (await bas(uye, 'yardim-bolum', { values: ['genel'] })).guncel;
  assert.ok(!islemDegerleri(genel).includes('sor'));
  assert.ok(islemDegerleri(genel).includes('hatirlat liste'));
  await bas(uye, 'yardim-calistir:sor');
  assert.equal(uye.cagrilar.length, 0);
  // Doğrudan çalıştırma denemesi de reddedilir ve sebebi söylenir
  const red = [];
  await panel.calistir({ ...uye, reply: async (m) => red.push(m) }, uye.client.komutlar.get('sor'), { grup: null, alt: null });
  assert.equal(uye.cagrilar.length, 0);
  assert.match(red[0].content, /Entegrasyonlar/);
  // Açık komut çalışır
  await bas(uye, 'yardim-calistir:hatirlat liste');
  assert.deepEqual(uye.cagrilar, [{ ad: 'hatirlat', alt: 'liste' }]);
});

test('VGR-31 panel: /temizle yalnızca #mod\'a açıksa başka kanalda Mesajları Yönet yetkisi olan da çalıştıramaz', async () => {
  const kuralListesi = { 'id-temizle': [kural(TUM_KANALLAR, Tur.Channel, false), kural('77', Tur.Channel, true)] };
  const baskaKanal = panelAc({ izinler: izinli(P.ManageMessages), kuralListesi, kanalId: '78' });
  await yardim.execute(baskaKanal);
  assert.ok(!islemDegerleri((await bas(baskaKanal, 'yardim-bolum', { values: ['moderasyon'] })).guncel).includes('temizle'));

  yardimci.entegrasyonOnbelleginiSil();
  const modKanali = panelAc({ izinler: izinli(P.ManageMessages), kuralListesi, kanalId: '77' });
  await yardim.execute(modKanali);
  assert.ok(islemDegerleri((await bas(modKanali, 'yardim-bolum', { values: ['moderasyon'] })).guncel).includes('temizle'));
});

test('VGR-31 panel: kurallar okunamazsa Yönetici olmayan hiçbir işlemi göremez; Yönetici görür', async () => {
  await sessizce(async () => {
    const uye = panelAc({ okumaHatasi: true });
    await yardim.execute(uye);
    assert.equal(islemMenusu((await bas(uye, 'yardim-bolum', { values: ['genel'] })).guncel), undefined);
    await bas(uye, 'yardim-calistir:sor');
    assert.equal(uye.cagrilar.length, 0);

    yardimci.entegrasyonOnbelleginiSil();
    const yonetici = panelAc({ okumaHatasi: true, izinler: new PermissionsBitField(PermissionsBitField.All) });
    await yardim.execute(yonetici);
    assert.ok(islemDegerleri((await bas(yonetici, 'yardim-bolum', { values: ['genel'] })).guncel).includes('sor'));
  });
});

// --- VGR-53: "Yanıtla" ile sürdürülen sohbet ---
function sohbetMesaji({ kuralListesi = {}, okumaHatasi = false, roller = [], uyeIzinleri = izinli(), uyeYok = false } = {}) {
  const client = sahteIstemci();
  const guild = { ...sahteSunucu(kuralListesi, { hata: okumaHatasi }), members: { me: { id: 'bot' }, fetch: async () => null } };
  const cevaplar = [];
  const kanal = {
    id: '77',
    guild,
    isThread: () => false,
    permissionsFor: () => izinli(P.ViewChannel, P.SendMessages, P.ReadMessageHistory),
  };
  const botCevabi = { author: { id: 'bot' }, content: `> **İlk soru**\nİlk cevap\n${yapayzeka.dipnot(5)}`, reference: null };
  const mesaj = {
    client,
    guild,
    channel: kanal,
    author: { id: 'u1', bot: false },
    member: uyeYok ? null : { ...sahteUye('u1', roller), permissions: uyeIzinleri },
    content: 'peki ya sonra?',
    reference: { messageId: 'm1' },
    mentions: { repliedUser: { id: 'bot' } },
    fetchReference: async () => botCevabi,
    reply: async (m) => cevaplar.push(m),
  };
  return { mesaj, cevaplar };
}

test('VGR-53 sohbet: /sor kendisine ya da kanala kapalı olan üyenin yanıtı cevaplanmaz; okunamazsa da cevaplanmaz', async (t) => {
  let sorulan = 0;
  t.mock.method(yapayzeka, 'sor', async () => {
    sorulan++;
    return { cevap: 'Devamı', kalan: 4 };
  });

  // Kısıtlama yok: cevap verilir
  const acik = sohbetMesaji();
  await sohbet.mesajGeldi(acik.mesaj);
  assert.equal(sorulan, 1);
  assert.match(acik.cevaplar[0].content, /^Devamı/);

  // /sor herkese kapalı, yalnızca "vip" rolüne açık
  const vipKurali = { 'id-sor': [kural(SUNUCU, Tur.Role, false), kural('vip', Tur.Role, true)] };
  yardimci.entegrasyonOnbelleginiSil();
  const kapali = sohbetMesaji({ kuralListesi: vipKurali });
  await sohbet.mesajGeldi(kapali.mesaj);
  assert.equal(sorulan, 1, 'yapay zekâya gidilmez');
  assert.deepEqual(kapali.cevaplar, []);
  const vip = sohbetMesaji({ kuralListesi: vipKurali, roller: ['vip'] });
  await sohbet.mesajGeldi(vip.mesaj);
  assert.equal(sorulan, 2);

  // /sor bu kanala kapalı
  yardimci.entegrasyonOnbelleginiSil();
  const kanalaKapali = sohbetMesaji({ kuralListesi: { 'id-sor': [kural('77', Tur.Channel, false)] } });
  await sohbet.mesajGeldi(kanalaKapali.mesaj);
  assert.equal(sorulan, 2);
  // Yönetici kurallardan etkilenmez
  const yonetici = sohbetMesaji({ kuralListesi: { 'id-sor': [kural('77', Tur.Channel, false)] }, uyeIzinleri: izinli(P.Administrator) });
  await sohbet.mesajGeldi(yonetici.mesaj);
  assert.equal(sorulan, 3);

  // Kurallar okunamazsa ya da üye bulunamazsa cevap verilmez
  yardimci.entegrasyonOnbelleginiSil();
  await sessizce(async () => {
    const bozuk = sohbetMesaji({ okumaHatasi: true });
    await sohbet.mesajGeldi(bozuk.mesaj);
    assert.deepEqual(bozuk.cevaplar, []);
  });
  yardimci.entegrasyonOnbelleginiSil();
  const uyesiz = sohbetMesaji({ uyeYok: true });
  await sohbet.mesajGeldi(uyesiz.mesaj);
  assert.equal(sorulan, 3);
});

// --- KD-04: alt komut başına yetki ---
test('KD-04 panel: Sunucuyu Yönet isteyen işlemler yetkisi olmayana gösterilmez ve çalıştırılamaz', async () => {
  for (const anahtar of ['seviye ayar', 'seviye odul', 'seviye sifirla', 'uyari kural']) assert.equal(ISLEMLER[anahtar].yetki, 'ManageGuild', anahtar);
  for (const [anahtar, i] of Object.entries(ISLEMLER)) assert.ok(!i.yetki || P[i.yetki], `${anahtar}: bilinmeyen yetki`);

  const uye = panelAc();
  await yardim.execute(uye);
  const topluluk = (await bas(uye, 'yardim-bolum', { values: ['topluluk'] })).guncel;
  assert.deepEqual(islemDegerleri(topluluk), ['seviye goster', 'seviye siralama']);
  // Komut sayfasındaki düğmelerde de yok
  const seviye = (await bas(uye, 'yardim-komut', { values: ['seviye'] })).guncel;
  const dugmeler = bilesenler(seviye).filter((b) => b.type === ComponentType.Button).map((b) => b.custom_id);
  assert.deepEqual(dugmeler, ['yardim-calistir:seviye goster', 'yardim-calistir:seviye siralama']);
  for (const uydurma of ['yardim-calistir:seviye ayar', 'yardim-onay:seviye sifirla', 'yardim-bos:seviye ayar']) await bas(uye, uydurma);
  assert.equal(uye.cagrilar.length, 0);

  // Moderatör uyarı verir ama kural değiştiremez
  const mod = panelAc({ izinler: izinli(P.ModerateMembers) });
  await yardim.execute(mod);
  const moderasyon = islemDegerleri((await bas(mod, 'yardim-bolum', { values: ['moderasyon'] })).guncel);
  assert.ok(moderasyon.includes('uyari ver') && moderasyon.includes('uyari liste'));
  assert.ok(!moderasyon.includes('uyari kural'));

  // Sunucuyu Yönet yetkisi olan hepsini görür
  const yonetici = panelAc({ izinler: izinli(P.ManageGuild, P.ModerateMembers) });
  await yardim.execute(yonetici);
  assert.ok(islemDegerleri((await bas(yonetici, 'yardim-bolum', { values: ['topluluk'] })).guncel).includes('seviye sifirla'));
  assert.ok(islemDegerleri((await bas(yonetici, 'yardim-bolum', { values: ['moderasyon'] })).guncel).includes('uyari kural'));
});

// --- KD-10: Türkçe harfler ---
test('KD-10: aramada ı/ğ/ü/ş/ö/ç sadeleşir; /yardim komut: Türkçe harfle yazılan komutu bulur', async () => {
  assert.equal(yardim.sade('ÇEKİLİŞ ığüşöç IŞIK'), 'cekilis igusoc isik');

  const oner = async (yazilan) => {
    let cevap;
    await yardim.autocomplete({
      client: { komutlar: moduller() },
      memberPermissions: new PermissionsBitField(PermissionsBitField.All),
      options: { getFocused: () => yazilan },
      respond: async (c) => (cevap = c),
    });
    return cevap.map((s) => s.value);
  };
  assert.equal((await oner('uyarı'))[0], 'uyari');
  assert.equal((await oner('/Çekiliş'))[0], 'cekilis');
  assert.equal((await oner('YARDIM'))[0], 'yardim');
  assert.equal((await oner('hatırlat'))[0], 'hatirlat');
  // Açıklamadaki Türkçe kelime şapkasız yazılınca da bulunur
  assert.ok((await oner('yasagi')).includes('unban'));

  const ac = async (istenen) => {
    const e = { ...panelAc({ izinler: new PermissionsBitField(PermissionsBitField.All) }), options: { getString: () => istenen } };
    await yardim.execute(e);
    return e.cevaplar[0];
  };
  assert.equal((await ac('Çekiliş')).embeds[0].toJSON().title, '/cekilis');
  assert.equal((await ac('/uyarı kural')).embeds[0].toJSON().title, '/uyari kural');
  assert.equal((await ac('KICK')).embeds[0].toJSON().title, '/kick');
});

test('KD-10: Türkçe ad yerelleştirmeleri gerçek komutlara ait, Discord kurallarına uygun ve yalnızca farklı olanlar', () => {
  const liste = moduller();
  for (const [ad, tr] of Object.entries(yukleyici.TR_ADLAR)) {
    assert.ok(liste.has(ad), `/${ad} diye komut yok`);
    assert.notEqual(tr, ad);
    assert.match(tr, /^[-_'\p{L}\p{N}]{1,32}$/u, tr);
    assert.equal(tr, tr.toLocaleLowerCase('tr'), `${tr} küçük harf olmalı`);
    assert.equal(yardim.sade(tr), ad, `${tr} sadeleşince /${ad} olmalı`);
  }
  const yerelAdlar = Object.values(yukleyici.TR_ADLAR);
  assert.equal(new Set(yerelAdlar).size, yerelAdlar.length);
  for (const tr of yerelAdlar) assert.ok(!liste.has(tr), `${tr} başka bir komutun adı`);

  const yardimKaydi = yukleyici.kayit(liste.get('yardim'));
  assert.deepEqual(yardimKaydi.name_localizations, { tr: 'yardım' });
  assert.equal(yardimKaydi.name, 'yardim');
  assert.deepEqual(yardimKaydi.integration_types, [0]);
  // Türkçe yazımı aynı olan komuta yerelleştirme eklenmez
  assert.equal(yukleyici.kayit(liste.get('ban')).name_localizations, undefined);
});

// --- KD-01: karşılama kartı ---
function yeniSunucu({ botIzinleri = new PermissionsBitField(PermissionsBitField.All), sistemKanali = true, kanalIzinleri = null, gonderimHatasi = false, katilim = Date.now() } = {}) {
  const gonderilen = [];
  const guild = { id: SUNUCU, name: 'Deneme', joinedTimestamp: katilim, members: { me: { id: 'bot', permissions: botIzinleri } } };
  const kanal = (id, izinler, rawPosition = 0) => ({
    id,
    guild,
    type: ChannelType.GuildText,
    rawPosition,
    permissionsFor: () => izinler,
    send: async (m) => {
      if (gonderimHatasi) throw new Error('Missing Access');
      gonderilen.push({ kanal: id, ...m });
    },
  });
  const yazilabilir = kanalIzinleri ?? izinli(P.ViewChannel, P.SendMessages, P.EmbedLinks);
  guild.systemChannel = sistemKanali ? kanal('sistem', yazilabilir) : null;
  guild.channels = {
    cache: new Collection([
      ['ses', { id: 'ses', guild, type: ChannelType.GuildVoice, rawPosition: 0, permissionsFor: () => yazilabilir }],
      ['kapali', kanal('kapali', izinli(P.ViewChannel), 1)],
      ['sohbet', kanal('sohbet', yazilabilir, 2)],
      ['genel', kanal('genel', yazilabilir, 3)],
    ]),
  };
  return { guild, gonderilen };
}

test('KD-01 karşılama kartı: sistem kanalına gider, /yardim → Başlangıç\'ı gösterir, eksik izinleri adıyla listeler', async () => {
  const tam = yeniSunucu();
  assert.equal((await yardimci.karsilamaGonder(tam.guild)).id, 'sistem');
  const kart = tam.gonderilen[0];
  assert.equal(kart.kanal, 'sistem');
  assert.deepEqual(kart.allowedMentions, { parse: [] });
  const metin = kart.embeds[0].toJSON().description;
  assert.match(metin, /teşekkürler/);
  assert.ok(metin.includes('`/yardim`') && metin.includes('🚀 Başlangıç'));
  assert.match(metin, /Gereken bütün izinlerim var/);
  assert.ok(!/@everyone|@here/.test(metin), 'toplu etiket yok');

  // Rolleri Yönet ve Üyeleri Yasakla verilmemiş
  const eksik = yeniSunucu({ botIzinleri: new PermissionsBitField(PermissionsBitField.All).remove(P.Administrator, P.ManageRoles, P.BanMembers) });
  assert.deepEqual(yardimci.eksikIzinler(eksik.guild), ['Üyeleri Yasakla', 'Rolleri Yönet']);
  await yardimci.karsilamaGonder(eksik.guild);
  assert.match(eksik.gonderilen[0].embeds[0].toJSON().description, /izinlerim eksik.*\*\*Üyeleri Yasakla, Rolleri Yönet\*\*/);
});

test('KD-01 karşılama kartı: yazabildiği ilk metin kanalını bulur; hata fırlatmaz; eski sunucuya göndermez', async () => {
  // Sistem kanalı yok: konuma göre yazılabilen ilk metin kanalı
  const sistemsiz = yeniSunucu({ sistemKanali: false });
  assert.equal((await yardimci.karsilamaGonder(sistemsiz.guild)).id, 'sohbet');
  assert.equal(sistemsiz.gonderilen[0].kanal, 'sohbet');

  // Bağlantı Yerleştir izni yoksa düz yazı
  const kartsiz = yeniSunucu({ kanalIzinleri: izinli(P.ViewChannel, P.SendMessages) });
  await yardimci.karsilamaGonder(kartsiz.guild);
  assert.equal(kartsiz.gonderilen[0].embeds, undefined);
  assert.match(kartsiz.gonderilen[0].content, /teşekkürler/);

  // Hiçbir kanala yazamıyorsa sessizce vazgeçer
  const yazamaz = yeniSunucu({ kanalIzinleri: izinli(P.ViewChannel) });
  assert.equal(await yardimci.karsilamaGonder(yazamaz.guild), null);
  assert.deepEqual(yazamaz.gonderilen, []);

  // Gönderim hatası ve bozuk sunucu nesnesi dışarı sızmaz
  await sessizce(async () => {
    assert.equal(await yardimci.karsilamaGonder(yeniSunucu({ gonderimHatasi: true }).guild), null);
    assert.equal(await yardimci.karsilamaGonder({ id: 'x', joinedTimestamp: Date.now() }), null);
    assert.equal(await yardimci.karsilamaGonder(null), null);
  });

  // Açılışta zaten bulunduğu (çoktan katıldığı) sunucu için olay yeniden gelirse kart gönderilmez
  const eski = yeniSunucu({ katilim: Date.now() - 24 * 60 * 60_000 });
  assert.equal(await yardimci.karsilamaGonder(eski.guild), null);
  assert.deepEqual(eski.gonderilen, []);
});

// --- KD-06, KD-35, KD-38: /yardim'ın açılışı ve metinleri ---
test('KD-06 /yardim: hiçbir şey ayarlanmamış sunucuda yöneticiye Başlangıç sayfasıyla açılır', async () => {
  const baslik = (e) => e.cevaplar[0].embeds[0].toJSON().title;
  const yonetici = panelAc({ izinler: izinli(P.ManageGuild) });
  await yardim.execute(yonetici);
  assert.match(baslik(yonetici), /Başlangıç · Sunucuna Voyager'ı kur/);
  // Üyeye ana sayfa
  const uye = panelAc();
  await yardim.execute(uye);
  assert.equal(baslik(uye), 'Voyager · Yardım');
  // Belirli bir komut istenirse o sayfa
  const dogrudan = { ...panelAc({ izinler: izinli(P.ManageGuild, P.BanMembers) }), options: { getString: () => 'ban' } };
  await yardim.execute(dogrudan);
  assert.equal(baslik(dogrudan), '/ban');

  // Bir ayar yapıldıktan sonra ana sayfa
  depo.ayarKaydet(SUNUCU, 'logKanali', '123');
  try {
    const ayarli = panelAc({ izinler: izinli(P.ManageGuild) });
    await yardim.execute(ayarli);
    assert.equal(baslik(ayarli), 'Voyager · Yardım');
  } finally {
    depo.yaz('ayarlar', {});
  }
});

test('KD-38 /yardim: "Gecikme" yalnızca Sunucuyu Yönet yetkisi olana gösterilir', async () => {
  depo.ayarKaydet(SUNUCU, 'logKanali', '123'); // Yönetici de ana sayfayı görsün
  try {
    const altBilgi = async (izinler) => {
      const e = panelAc({ izinler });
      await yardim.execute(e);
      return e.cevaplar[0].embeds[0].toJSON().footer.text;
    };
    assert.match(await altBilgi(izinli(P.ManageGuild)), /Gecikme: 42 ms/);
    assert.doesNotMatch(await altBilgi(izinli()), /Gecikme/);
    assert.doesNotMatch(await altBilgi(izinli(P.ModerateMembers)), /Gecikme/);
  } finally {
    depo.yaz('ayarlar', {});
  }
});

test('KD-35, KD-36 /yardim: menülerin yer tutucuları birbirinden farklı; işlem adları açık', async () => {
  const e = panelAc({ izinler: new PermissionsBitField(PermissionsBitField.All) });
  await yardim.execute(e);
  await bas(e, 'yardim-bolum', { values: ['bildirim'] });
  const sayfa = (await bas(e, 'yardim-komut', { values: ['oyun'] })).guncel;
  const yerTutucular = bilesenler(sayfa).filter((b) => b.type === ComponentType.StringSelect).map((b) => b.placeholder);
  assert.equal(yerTutucular.length, 4);
  assert.equal(new Set(yerTutucular).size, 4, yerTutucular.join(' | '));
  const rehberler = (await bas(e, 'yardim-bolum', { values: ['gorevler'] })).guncel;
  const rehberYerTutuculari = bilesenler(rehberler).map((b) => b.placeholder);
  assert.equal(new Set(rehberYerTutuculari).size, 2);
  assert.ok(!yerTutucular.some((y) => rehberYerTutuculari.slice(1).includes(y)));

  assert.equal(ISLEMLER['uyari liste'].ad, 'Üyenin uyarılarını gör');
  assert.equal(ISLEMLER['seviye goster'].ad, 'Seviyeni gör');
});

// --- KD-02, KD-13: hata cevapları ---
test('KD-13: yetki hatası gereken yetkiyi adıyla söyler; genel hata ne yapılacağını söyler', async () => {
  const liste = moduller();
  assert.equal(yardimci.yetkiEksikMetni(liste.get('kilit')), '❌ Bu komut **Yönetici** yetkisi ister.');
  assert.equal(yardimci.yetkiEksikMetni(liste.get('ban')), '❌ Bu komut **Üyeleri Yasakla** yetkisi ister.');
  assert.match(yardimci.GENEL_HATA, /gerekli izinleri olduğundan emin ol ve biraz sonra yeniden dene/);

  // Panelde yetkisi yetmeyen üyeye de yetkinin adı söylenir
  const uye = panelAc();
  const red = [];
  await panel.calistir({ ...uye, reply: async (m) => red.push(m) }, liste.get('ban'), { grup: null, alt: null });
  assert.equal(red[0].content, '❌ Bu komut **Üyeleri Yasakla** yetkisi ister.');
});

test('KD-02 hata cevabı: ertelenmiş cevap hata metniyle değiştirilir, olmazsa ayrı mesaj gönderilir', async () => {
  const etkilesim = (durum, { duzenlemeHatasi = false } = {}) => {
    const e = {
      ...durum,
      yapilan: [],
      reply: async (m) => e.yapilan.push(['reply', m]),
      followUp: async (m) => e.yapilan.push(['followUp', m]),
      editReply: async (m) => {
        if (duzenlemeHatasi) throw new Error('Unknown Message');
        e.yapilan.push(['editReply', m]);
      },
    };
    return e;
  };
  // Ertelenmiş, henüz cevaplanmamış: "düşünüyor…" mesajı düzenlenir
  const ertelenmis = etkilesim({ deferred: true, replied: false });
  await yardimci.hataCevapla(ertelenmis, { duzenle: true });
  assert.deepEqual(ertelenmis.yapilan, [['editReply', { content: yardimci.GENEL_HATA }]]);
  // Düzenlenemezse ayrı, gizli bir mesaj
  const duzenlenemez = etkilesim({ deferred: true, replied: false }, { duzenlemeHatasi: true });
  await yardimci.hataCevapla(duzenlenemez, { duzenle: true });
  assert.deepEqual(duzenlenemez.yapilan.map((y) => y[0]), ['followUp']);
  // Cevap verilmişse üstüne yazılmaz
  const cevapli = etkilesim({ deferred: true, replied: true });
  await yardimci.hataCevapla(cevapli, { duzenle: true });
  assert.deepEqual(cevapli.yapilan.map((y) => y[0]), ['followUp']);
  // Hiç cevap verilmemişse gizli cevap
  const cevapsiz = etkilesim({ deferred: false, replied: false });
  await yardimci.hataCevapla(cevapsiz, { duzenle: true });
  assert.equal(cevapsiz.yapilan[0][0], 'reply');
  assert.equal(cevapsiz.yapilan[0][1].content, yardimci.GENEL_HATA);
  // Düğme ve menülerde (duzenle verilmez) ertelenmiş cevap düğmenin durduğu mesajdır; ona dokunulmaz
  const dugme = etkilesim({ deferred: true, replied: false });
  await yardimci.hataCevapla(dugme);
  assert.deepEqual(dugme.yapilan.map((y) => y[0]), ['followUp']);

  // Panelden çalışan komut cevabı erteledikten sonra hata verirse asılı mesaj düzenlenir
  const uye = panelAc({ izinler: new PermissionsBitField(PermissionsBitField.All) });
  const panelden = etkilesim({ ...uye, deferred: false, replied: false });
  const bozuk = {
    ...uye.client.komutlar.get('sor'),
    execute: async (i) => {
      i.deferred = true;
      throw new Error('patladı');
    },
  };
  await sessizce(() => panel.calistir(panelden, bozuk, { grup: null, alt: null }));
  assert.deepEqual(panelden.yapilan, [['editReply', { content: yardimci.GENEL_HATA }]]);
});

// --- KD-09, KD-40: /kilit adları ---
test('KD-09 /kilit: alt komutlar baslat ve bitir; açıklamalar ne yaptığını söyler; eski adlar hiçbir rehberde kalmadı', () => {
  const veri = moduller().get('kilit').data.toJSON();
  assert.deepEqual(veri.options.map((o) => o.name), ['baslat', 'bitir']);
  assert.match(veri.options[0].description, /^Sunucuyu kilitler/);
  assert.match(veri.options[1].description, /^Kilidi kaldırır/);
  assert.ok(ISLEMLER['kilit baslat'].tehlikeli && !ISLEMLER['kilit bitir'].tehlikeli);
  for (const dosya of ['yardim-gorevler.js', 'yardim-rehberi.js', 'yardim-islemler.js', 'commands/yardim.js', 'commands/kilit.js']) {
    const metin = fs.readFileSync(path.join(__dirname, '..', 'src', dosya), 'utf8');
    assert.doesNotMatch(metin, /kilit (kapat|ac)\b/, dosya);
  }
});
