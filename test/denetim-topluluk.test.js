// Aralık 2026 denetimindeki (DENETIM_2026-12.md) topluluk, çekiliş, rol menüsü, haber ve depo bulgularının
// gerileme testleri. Çalıştırmak için: npm test
//
// Öteki test dosyalarındaki gibi: bot başlatılmaz, Discord'a bağlanılmaz; sahte (elle yazılmış) Discord
// nesneleri kullanılır. Veri geçici bir klasöre yazılır, hiçbir test ağa çıkmaz.
const { test, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const VERI = fs.mkdtempSync(path.join(os.tmpdir(), 'voyager-denetim-topluluk-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
process.env.VERI_KLASORU = VERI;
process.env.YAYIN_PORT = String(PORT);
// Twitch "kurulmuş" sayılsın: webhook yolu gövde sınırını denetleyebilsin (hiçbir istek Twitch'e gitmez)
Object.assign(process.env, { TWITCH_CLIENT_ID: 'deneme', TWITCH_CLIENT_SECRET: 'deneme', YAYIN_ADRESI: 'https://ornek.test' });
after(() => fs.rmSync(VERI, { recursive: true, force: true }));

const { ChannelType, Collection, GatewayIntentBits, IntentsBitField, PermissionFlagsBits: P, PermissionsBitField } = require('discord.js');
const src = (dosya) => require(path.join(__dirname, '..', 'src', dosya));
const izinli = (...izinler) => new PermissionsBitField(izinler);
const depo = src('depo');

// Eski sürümün tek dosyası: çekiliş modülü ilk kullanımda sunucu dosyalarına taşımalı (aşağıda denenir)
const eskiKayit = (id, sunucuId, ek = {}) => ({
  id, sunucuId, kanalId: 'k', odul: 'Nitro', kazananSayisi: 1, bitis: Date.now() + 3_600_000, baslatanId: 'mod', gerekenRol: null, katilanlar: [], bitti: false, kazananlar: [], ...ek,
});
depo.yaz('cekilisler', [eskiKayit('200000000000000001', 'eski-a', { katilanlar: ['x'] }), eskiKayit('200000000000000002', 'eski-b', { bitti: true, bitis: Date.now() - 1000 })]);

const topluluk = src('topluluk');
const sunucukur = src('commands/sunucukur');
const sunucusil = src('commands/sunucusil');
const rolmenu = src('rolmenu');
const rolmenuKomutu = src('commands/rolmenu');
const cekilis = src('cekilis');
const cekilisKomutu = src('commands/cekilis');
const bildirimAyar = src('bildirim-ayar');
const haber = src('haber');

// ---------------------------------------------------------------------------
// Depo: fsync ve ayar önbelleği (VGR-60, VGR-71)
// ---------------------------------------------------------------------------
test('depo: geçici dosya yerine taşınmadan önce diske eşitlenir', () => {
  const sira = [];
  const { fsyncSync, renameSync } = fs;
  mock.method(fs, 'fsyncSync', (...a) => (sira.push('fsync'), fsyncSync(...a)));
  mock.method(fs, 'renameSync', (...a) => (sira.push('tasi'), renameSync(...a)));
  try {
    depo.yaz('fsync-deneme', { a: 1 });
  } finally {
    mock.restoreAll();
  }
  assert.deepEqual(sira.slice(0, 2), ['fsync', 'tasi']);
  assert.deepEqual(depo.oku('fsync-deneme', null), { a: 1 });
  assert.ok(!fs.existsSync(path.join(VERI, 'fsync-deneme.json.tmp')), 'geçici dosya kalmaz');
});

test('depo: ayarlar bellekten okunur; yazınca, dosya dışarıdan değişince ve dönen nesne değiştirilince doğru kalır', () => {
  depo.ayarKaydet('onb-1', 'logKanali', '111');
  depo.ayarKaydet('onb-1', 'kurulanlar', { roller: ['r1'], kanallar: [] });
  assert.equal(depo.ayarlariGetir('onb-1').logKanali, '111'); // Önbellek bu okumayla dolar

  const okuma = mock.method(fs, 'readFileSync');
  try {
    for (let i = 0; i < 5; i++) assert.equal(depo.ayarlariGetir('onb-1').logKanali, '111');
    assert.equal(okuma.mock.callCount(), 0, 'art arda okumalar dosyayı yeniden okumaz');
  } finally {
    mock.restoreAll();
  }

  // Dönen nesne kopyadır: çağıranın değişikliği sonraki okumalara sızmaz
  const kopya = depo.ayarlariGetir('onb-1');
  kopya.logKanali = 'bozuk';
  kopya.kurulanlar.roller.push('sizinti');
  assert.equal(depo.ayarlariGetir('onb-1').logKanali, '111');
  assert.deepEqual(depo.ayarlariGetir('onb-1').kurulanlar.roller, ['r1']);

  // Yazma önbelleği geçersiz kılar; undefined yazılan anahtar kaybolur
  depo.ayarKaydet('onb-1', 'logKanali', undefined);
  assert.equal('logKanali' in depo.ayarlariGetir('onb-1'), false);
  assert.deepEqual(depo.ayarlariGetir('onb-2'), {});

  // Dosya deponun haberi olmadan değişirse (ör. elle düzeltme) yeni içerik okunur
  fs.writeFileSync(path.join(VERI, 'ayarlar.json'), JSON.stringify({ 'onb-1': { logKanali: 'disaridan-yazildi' } }));
  assert.equal(depo.ayarlariGetir('onb-1').logKanali, 'disaridan-yazildi');
  fs.rmSync(path.join(VERI, 'ayarlar.json'));
  assert.deepEqual(depo.ayarlariGetir('onb-1'), {});
});

test('depo: alt klasördeki kayıtlar yazılır, listelenir ve silinir', () => {
  depo.yaz('alt-deneme/123', [1]);
  depo.yaz('alt-deneme/456', [2]);
  assert.deepEqual(depo.altKayitlar('alt-deneme').sort(), ['123', '456']);
  assert.deepEqual(depo.oku('alt-deneme/456', null), [2]);
  depo.sil('alt-deneme/123');
  depo.sil('alt-deneme/hic-olmadi');
  assert.deepEqual(depo.altKayitlar('alt-deneme'), ['456']);
  assert.deepEqual(depo.altKayitlar('boyle-klasor-yok'), []);
});

// ---------------------------------------------------------------------------
// Haber: kimlik özeti (VGR-38)
// ---------------------------------------------------------------------------
test('haber: görülen kimliklerin özeti saklanır; eski ham kayıtlar yeniden duyurulmaz; dev kimlik dosyayı şişirmez', async () => {
  const sunucu = 'haber-ozet';
  const adres = 'https://kaynak.test/rss';
  const gonderilen = [];
  const kanal = { isTextBased: () => true, send: async (m) => gonderilen.push(m) };
  const dev = 'x'.repeat(58_000); // Denetimde ölçülen kimlik boyutu
  depo.yaz('haber', { [sunucu]: [{ adres, ad: 'Kaynak' }] });
  depo.ayarKaydet(sunucu, 'haberKanali', 'haberler');
  // Önceki sürümün yazdığı durum: ham kimlikler. Artık takip edilmeyen bir kaynağın listesi de duruyor.
  depo.yaz('haber-durum', { [adres]: ['eski-1', dev], 'https://birakilan.test/rss': ['a', 'b'] });
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  try {
    haber.baslat({ guilds: { cache: new Collection([[sunucu, { channels: { fetch: async () => kanal } }]]) } });
  } finally {
    mock.timers.reset();
  }
  const h = (kimlik, baslik) => ({ kimlik, baslik, url: `https://kaynak.test/${baslik}` });
  let haberler = [h('yeni-1', 'yeni'), h('eski-1', 'eski'), h(dev, 'dev')];
  const okuyucu = async () => ({ besleme: { ad: 'Kaynak', haberler } });

  await haber.kontrolEt(okuyucu);
  assert.deepEqual(gonderilen.map((m) => m.embeds[0].data.title), ['yeni'], 'ham kayıtlı eski haberler yeniden duyurulmaz');

  const durum = depo.oku('haber-durum', {});
  assert.equal(durum[adres].length, 3);
  for (const kayit of durum[adres]) assert.match(kayit, /^h:[0-9a-f]{24}$/);
  assert.ok(durum[adres].includes(haber.kimlikOzeti('eski-1')));
  assert.equal(durum['https://birakilan.test/rss'], undefined, 'takip edilmeyen kaynağın listesi silinir');
  assert.ok(fs.statSync(path.join(VERI, 'haber-durum.json')).size < 1000, 'dev kimlik dosyada durmaz');

  // Sonraki turda yalnızca gerçekten yeni olan duyurulur; yeni dev kimlik de kısalır
  haberler = [h('y'.repeat(58_000), 'ikinci'), ...haberler];
  await haber.kontrolEt(okuyucu);
  assert.deepEqual(gonderilen.map((m) => m.embeds[0].data.title), ['yeni', 'ikinci']);
  assert.ok(depo.oku('haber-durum', {})[adres].every((k) => k.length === 26));
  depo.yaz('haber', {});
});

// ---------------------------------------------------------------------------
// Çekiliş (VGR-44, VGR-45, VGR-72, KD-18, KD-28, KD-39)
// ---------------------------------------------------------------------------
// uyeler: { kimlik: [roller] } sunucuda olanlar
function cekilisOrtami(sunucuId, uyeler = {}, sunucuRolleri = []) {
  const gonderilen = [];
  const duzenlenen = [];
  const kanal = { isTextBased: () => true, messages: { fetch: async () => ({ edit: async (m) => duzenlenen.push(m) }) }, send: async (m) => gonderilen.push(m) };
  const guild = {
    roles: { cache: new Map(sunucuRolleri.map((id) => [id, { id }])) },
    members: {
      fetch: async (id) => (uyeler[id] ? { id, roles: { cache: { has: (r) => uyeler[id].includes(r) } } } : Promise.reject(new Error('Unknown Member'))),
    },
  };
  const client = { guilds: { cache: new Map([[sunucuId, guild]]) }, channels: { fetch: async () => kanal } };
  return { client, gonderilen, duzenlenen };
}
// Süren çekilişlerin zamanlayıcıları test sürecini açık tutmasın
async function cekilisleriKapat(client, ...sunucular) {
  for (const sunucuId of sunucular) for (const c of cekilis.suren(sunucuId)) await cekilis.iptal(client, c.id);
}

// /cekilis etkileşimi. kullaniciYazabilir: komutu kullanan hedef kanala yazabiliyor mu
function cekilisKomutEtkilesimi({ sunucu, alt, secenekler = {}, client, kullaniciYazabilir = true, gonderimGecikmesi = 0 }) {
  const cevaplar = [];
  const gonderilen = [];
  const me = { id: 'bot' };
  const member = { id: 'mod' };
  let mesajNo = 0;
  const kanal = {
    guild: { members: { me } },
    isTextBased: () => true,
    toString: () => '<#kanal>',
    id: 'kanal',
    permissionsFor: (kim) =>
      kim === member && !kullaniciYazabilir ? izinli(P.ViewChannel) : izinli(P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory),
    send: async (m) => {
      if (gonderimGecikmesi) await new Promise((coz) => setTimeout(coz, gonderimGecikmesi));
      gonderilen.push(m);
      return { id: `3000000000000${String(Date.now()).slice(-4)}${mesajNo++}${Math.floor(Math.random() * 90 + 10)}`, url: 'https://discord.com/x' };
    },
  };
  const kaydet = (m) => cevaplar.push(typeof m === 'string' ? { content: m } : m);
  return {
    cevaplar,
    gonderilen,
    guildId: sunucu,
    guild: { id: sunucu, channels: { fetch: async () => null } },
    client,
    channel: kanal,
    user: { id: 'mod', tag: 'mod#0' },
    member,
    options: {
      getSubcommand: () => alt,
      getChannel: (ad) => secenekler[ad] ?? null,
      getRole: (ad) => secenekler[ad] ?? null,
      getString: (ad) => secenekler[ad] ?? null,
      getInteger: (ad) => secenekler[ad] ?? null,
      getFocused: () => secenekler.odak ?? '',
    },
    respond: async (oneriler) => cevaplar.push({ oneriler }),
    reply: async (m) => kaydet(m),
    deferReply: async () => {},
    editReply: async (m) => kaydet(m),
  };
}
// onayIste'nin sorusuna basılan düğme: 'onay-evet' ya da 'onay-vazgec'
function onayla(e, customId = 'onay-evet') {
  e.editReply = async (soru) => {
    e.cevaplar.push(soru);
    return { awaitMessageComponent: async () => ({ customId, user: e.user, update: async (m) => e.cevaplar.push(m), editReply: async (m) => e.cevaplar.push(typeof m === 'string' ? { content: m } : m) }) };
  };
  return e;
}

test('çekiliş: eski tek dosya ilk kullanımda sunucu dosyalarına taşınır', async () => {
  assert.deepEqual(cekilis.bul('200000000000000001').katilanlar, ['x']);
  assert.equal(cekilis.bul('200000000000000002').sunucuId, 'eski-b');
  assert.equal(cekilis.suren('eski-a').length, 1);
  assert.equal(fs.existsSync(path.join(VERI, 'cekilisler.json')), false, 'eski dosya kalmaz');
  assert.deepEqual(depo.altKayitlar('cekilisler').sort(), ['eski-a', 'eski-b']);
  // Bir sunucudaki tıklama öteki sunucunun dosyasına dokunmaz
  const once = fs.statSync(path.join(VERI, 'cekilisler', 'eski-b.json')).mtimeMs;
  const { client } = cekilisOrtami('eski-a');
  await cekilis.etkilesim({ customId: 'ck:katil', guildId: 'eski-a', user: { id: 'y' }, isButton: () => true, message: { id: '200000000000000001', edit: async () => {} }, member: { roles: { cache: { has: () => false } } }, reply: async () => {} });
  assert.deepEqual(cekilis.bul('200000000000000001').katilanlar, ['x', 'y']);
  assert.equal(fs.statSync(path.join(VERI, 'cekilisler', 'eski-b.json')).mtimeMs, once);
  await cekilis.iptal(client, '200000000000000001');
  assert.deepEqual(depo.altKayitlar('cekilisler'), ['eski-b'], 'boşalan sunucunun dosyası silinir');
});

test('çekiliş: sunucu başına kayıt sınırı biten çekilişleri de sayar; en eski bitenler atılır', async () => {
  const { client } = cekilisOrtami('sinir');
  for (let i = 0; i < cekilis.KAYIT_SINIRI + 5; i++) {
    cekilis.ekle(client, eskiKayit(`4000000000000000${String(i).padStart(2, '0')}`, 'sinir', { bitti: true, bitis: Date.now() - 100_000 + i }));
  }
  await cekilisleriKapat(client, 'sinir'); // ekle() bitmiş kayıt için de zamanlayıcı kurar; bitmişler iptal edilmez
  cekilis.ekle(client, eskiKayit('400000000000000099', 'sinir'));
  const liste = cekilis.liste('sinir');
  assert.equal(liste.length, cekilis.KAYIT_SINIRI);
  assert.ok(liste.some((c) => c.id === '400000000000000099'));
  assert.equal(cekilis.bul('400000000000000000'), null, 'en eski biten atıldı');
  assert.ok(cekilis.bul(`4000000000000000${cekilis.KAYIT_SINIRI + 4}`), 'en yeni biten duruyor');
  await cekilisleriKapat(client, 'sinir');
  // Bitmiş kayıtların zamanlayıcıları: bitir() zaten bitmiş olanı yeniden sonuçlandırmaz, yalnızca zamanlayıcıyı siler
  for (const c of cekilis.liste('sinir')) assert.equal(await cekilis.bitir(client, c.id), null);
});

test('/cekilis baslat: kullananın yazamadığı kanala atılmaz; bekleme ve eşzamanlı sınır uygulanır', async () => {
  const { client } = cekilisOrtami('baslat-1');
  const secenekler = { odul: 'Nitro', dakika: 60 };
  const yazamayan = cekilisKomutEtkilesimi({ sunucu: 'baslat-1', alt: 'baslat', secenekler, client, kullaniciYazabilir: false });
  await cekilisKomutu.execute(yazamayan);
  assert.match(yazamayan.cevaplar[0].content, /^❌ <#kanal> kanalında \*\*Kanalı Görüntüle\*\* ve \*\*Mesaj Gönder\*\* iznin yok/);
  assert.equal(yazamayan.gonderilen.length, 0);
  assert.equal(cekilis.suren('baslat-1').length, 0);

  // Aynı anda gelen iki komut: mesaj gönderilirken ikincisi sınırı ya da beklemeyi atlatamaz
  const a = cekilisKomutEtkilesimi({ sunucu: 'baslat-1', alt: 'baslat', secenekler, client, gonderimGecikmesi: 20 });
  const b = cekilisKomutEtkilesimi({ sunucu: 'baslat-1', alt: 'baslat', secenekler, client, gonderimGecikmesi: 20 });
  await Promise.all([cekilisKomutu.execute(a), cekilisKomutu.execute(b)]);
  assert.match(a.cevaplar[0].content, /^✅ Çekiliş başladı/);
  assert.match(b.cevaplar[0].content, /^⏳ Bu sunucuda az önce bir çekiliş başlatıldı/);
  assert.equal(a.gonderilen.length + b.gonderilen.length, 1);
  assert.equal(cekilis.suren('baslat-1').length, 1);
  assert.match(a.gonderilen[0].embeds[0].data.description, /\*\*Katılan:\*\* 0 kişi/);

  // Sınır dolu sunucuda yer ayrılmaz
  for (let i = 0; i < cekilis.SUNUCU_BASI_SINIR; i++) cekilis.ekle(client, eskiKayit(`50000000000000000${i}`, 'baslat-2'));
  const dolu = cekilisKomutEtkilesimi({ sunucu: 'baslat-2', alt: 'baslat', secenekler, client });
  await cekilisKomutu.execute(dolu);
  assert.match(dolu.cevaplar[0].content, /en fazla 10 çekiliş/);
  assert.equal(dolu.gonderilen.length, 0);

  // Yer ayırma: mesajı henüz gönderilmemiş çekilişler de sayılır; bırakılınca yer açılır
  for (const c of cekilis.suren('baslat-2').slice(0, 1)) await cekilis.iptal(client, c.id);
  const yer = cekilis.yerAyir('baslat-2');
  assert.equal(yer.hata, undefined);
  assert.match(cekilis.yerAyir('baslat-2').hata, /^⏳/, 'bekleme süresi');
  yer.birak();
  await cekilisleriKapat(client, 'baslat-1', 'baslat-2');
});

test('çekiliş: bitmiş çekiliş iptal edilemez; iptal onay ister', async () => {
  const { client, duzenlenen } = cekilisOrtami('iptal-1', { a: [] });
  cekilis.ekle(client, eskiKayit('600000000000000001', 'iptal-1', { katilanlar: ['a'] }));
  const mesaj = 'https://discord.com/channels/iptal-1/k/600000000000000001';

  // Vazgeçilirse çekiliş sürer
  const vazgec = onayla(cekilisKomutEtkilesimi({ sunucu: 'iptal-1', alt: 'iptal', secenekler: { mesaj }, client }), 'onay-vazgec');
  await cekilisKomutu.execute(vazgec);
  assert.match(vazgec.cevaplar[0].content, /Nitro\*\* çekilişi iptal edilecek: 1 katılımcının/);
  assert.equal(vazgec.cevaplar[0].components.length, 1);
  assert.equal(cekilis.bul('600000000000000001').bitti, false);

  await cekilis.bitir(client, '600000000000000001');
  const kartSayisi = duzenlenen.length;
  assert.equal(await cekilis.iptal(client, '600000000000000001'), null);
  const bitmis = onayla(cekilisKomutEtkilesimi({ sunucu: 'iptal-1', alt: 'iptal', secenekler: { mesaj }, client }));
  await cekilisKomutu.execute(bitmis);
  assert.match(bitmis.cevaplar[0].content, /^❌ Bu çekiliş bitti .* iptal edilemez/);
  assert.deepEqual(cekilis.bul('600000000000000001').kazananlar, ['a'], 'kayıt ve kazanan duruyor');
  assert.equal(duzenlenen.length, kartSayisi, 'kart "iptal edildi" diye yeniden etiketlenmez');
});

test('çekiliş: eşzamanlı yeniden çekme aynı kişiyi seçmez; rol şartı çekilişte yeniden denetlenir; çoğul kazanana "kazandınız"', async () => {
  const { client, gonderilen } = cekilisOrtami('cek-1', { a: [], b: [], c: [] });
  cekilis.ekle(client, eskiKayit('700000000000000001', 'cek-1', { katilanlar: ['a', 'b', 'c'] }));
  await cekilis.bitir(client, '700000000000000001');
  assert.match(gonderilen[0].content, /kazandın\.$/);
  const [ilk, ikinci] = await Promise.all([cekilis.yenidenCek(client, '700000000000000001', 1), cekilis.yenidenCek(client, '700000000000000001', 1)]);
  const kazananlar = cekilis.bul('700000000000000001').kazananlar;
  assert.equal(ilk.length + ikinci.length, 2);
  assert.deepEqual([...kazananlar].sort(), ['a', 'b', 'c'], 'üç ayrı kişi; kimse iki kez seçilmedi');

  // Katıldıktan sonra rolü bırakan kazanamaz
  const rollu = cekilisOrtami('cek-2', { a: ['vip'], b: [], c: ['vip'] }, ['vip']);
  cekilis.ekle(rollu.client, eskiKayit('700000000000000002', 'cek-2', { katilanlar: ['a', 'b', 'c'], kazananSayisi: 3, gerekenRol: 'vip' }));
  const son = await cekilis.bitir(rollu.client, '700000000000000002');
  assert.deepEqual([...son.kazananlar].sort(), ['a', 'c']);
  assert.match(rollu.gonderilen[0].content, /kazandınız\.$/);
  assert.deepEqual(await cekilis.yenidenCek(rollu.client, '700000000000000002', 1), [], 'rolü olmayan yeniden çekmede de seçilmez');

  // Şart koşulan rol sunucudan silinmişse şart aranmaz
  const silinmis = cekilisOrtami('cek-3', { a: [] }, []);
  cekilis.ekle(silinmis.client, eskiKayit('700000000000000003', 'cek-3', { katilanlar: ['a'], gerekenRol: 'vip' }));
  assert.deepEqual((await cekilis.bitir(silinmis.client, '700000000000000003')).kazananlar, ['a']);
});

test('çekiliş: kart katılımcı sayısını gösterir (seyrek güncellenir); komutlar süren ve biten çekilişleri önerir', async () => {
  const { client } = cekilisOrtami('kart-1', { a: [] });
  cekilis.ekle(client, eskiKayit('800000000000000001', 'kart-1', { odul: 'Oyun kodu' }));
  cekilis.ekle(client, eskiKayit('800000000000000002', 'kart-1', { odul: 'Eski ödül', bitti: true, bitis: Date.now() - 5000, katilanlar: ['a', 'b'] }));
  const duzenlemeler = [];
  const tikla = (kim) =>
    cekilis.etkilesim({ customId: 'ck:katil', guildId: 'kart-1', user: { id: kim }, isButton: () => true, message: { id: '800000000000000001', edit: async (m) => duzenlemeler.push(m) }, member: { roles: { cache: { has: () => false } } }, reply: async () => {} });
  await tikla('a');
  await tikla('b');
  await tikla('c');
  await new Promise((coz) => setImmediate(coz));
  assert.equal(duzenlemeler.length, 1, 'art arda tıklamalarda mesaj yalnızca bir kez düzenlenir');
  assert.match(duzenlemeler[0].embeds[0].data.description, /\*\*Katılan:\*\* 1 kişi/);
  assert.equal(cekilis.bul('800000000000000001').katilanlar.length, 3);

  const oner = async (alt, odak = '') => {
    const e = cekilisKomutEtkilesimi({ sunucu: 'kart-1', alt, secenekler: { odak }, client });
    await cekilisKomutu.autocomplete(e);
    return e.cevaplar[0].oneriler;
  };
  assert.deepEqual(await oner('iptal'), [{ name: '🎉 Oyun kodu · 3 katılımcı · sürüyor', value: '800000000000000001' }]);
  assert.deepEqual(await oner('bitir', 'eski'), []);
  assert.deepEqual(await oner('yeniden'), [{ name: '🎉 Eski ödül · 2 katılımcı · bitti', value: '800000000000000002' }]);
  // Mesaj bağlantısı hâlâ kabul edilir
  const mesajSecenegi = cekilisKomutu.data.toJSON().options.find((o) => o.name === 'iptal').options[0];
  assert.equal(mesajSecenegi.autocomplete, true);
  await cekilisleriKapat(client, 'kart-1');
  assert.equal(await cekilis.bitir(client, '800000000000000002'), null);
});

// ---------------------------------------------------------------------------
// Rol menüsü (VGR-45, VGR-74, KD-16)
// ---------------------------------------------------------------------------
const sahteRol = (id, position, izinler = [], ek = {}) => ({ id, name: `Rol ${id}`, managed: false, position, permissions: izinli(...izinler), toString: () => `<@&${id}>`, ...ek });

function rolDugmesi({ customId, menudekiler, sunucuRolleri, uyeRolleri = [], hata = null }) {
  const roller = new Set(uyeRolleri);
  const cevaplar = [];
  return {
    roller,
    cevaplar,
    customId,
    guildId: 'rm',
    user: { id: `k-${Math.random()}` },
    isButton: () => true,
    message: { components: [{ components: menudekiler.map((id) => ({ customId: `rm:c:${id}` })) }] },
    guild: { id: 'rm', roles: { cache: sunucuRolleri }, members: { me: { roles: { highest: { position: 10 } } } } },
    member: {
      roles: {
        cache: { has: (id) => roller.has(id) },
        add: async (r) => (hata ? Promise.reject(hata) : roller.add(r.id)),
        remove: async (r) => (hata ? Promise.reject(hata) : roller.delete(r.id)),
      },
    },
    reply: async (m) => cevaplar.push(m.content),
  };
}

test('rol menüsü: düğme kimliğindeki rol o mesajın menüsünde yoksa verilmez; hata anlaşılır bir mesajla bildirilir', async () => {
  const sunucuRolleri = new Map([['a', sahteRol('a', 3)], ['gizli', sahteRol('gizli', 4)]]);
  // Uydurulmuş kimlik: sunucuda var olan, botun verebileceği, ama bu menüde olmayan bir rol
  const sahte = rolDugmesi({ customId: 'rm:c:gizli', menudekiler: ['a'], sunucuRolleri });
  await rolmenu.etkilesim(sahte);
  assert.deepEqual([...sahte.roller], []);
  assert.match(sahte.cevaplar[0], /^❌ Bu rol bu menüde yok/);

  const gercek = rolDugmesi({ customId: 'rm:c:a', menudekiler: ['a'], sunucuRolleri });
  await rolmenu.etkilesim(gercek);
  assert.deepEqual([...gercek.roller], ['a']);

  const hatali = rolDugmesi({ customId: 'rm:c:a', menudekiler: ['a'], sunucuRolleri, hata: Object.assign(new Error('Missing Permissions'), { code: 50013 }) });
  const kayit = mock.method(console, 'error', () => {});
  try {
    await rolmenu.etkilesim(hatali);
  } finally {
    kayit.mock.restore();
  }
  assert.match(hatali.cevaplar[0], /^❌ Rolünü değiştiremedim\. Bir yöneticiye Voyager'ın \*\*Rolleri Yönet\*\* iznini ve rol sırasını/);
  assert.doesNotMatch(hatali.cevaplar[0], /Missing Permissions/);
});

test('/rolmenu: kullananın yazamadığı kanala menü kurulmaz', async () => {
  const gonderilen = [];
  const member = { permissions: izinli(P.ManageRoles), roles: { highest: { position: 8 } } };
  const kanal = {
    guild: { members: { me: {} } },
    isTextBased: () => true,
    toString: () => '<#duyurular>',
    permissionsFor: (kim) => (kim === member ? izinli(P.ViewChannel) : izinli(P.ViewChannel, P.SendMessages, P.EmbedLinks)),
    send: async (m) => (gonderilen.push(m), { url: 'https://discord.com/x' }),
  };
  const cevaplar = [];
  await rolmenuKomutu.execute({
    guildId: 'rm-2',
    guild: { id: 'rm-2', ownerId: 'sahip', members: { me: { permissions: izinli(P.ManageRoles), roles: { highest: { position: 10 } } } } },
    user: { id: 'mod' },
    member,
    channel: kanal,
    options: { getChannel: () => kanal, getRole: (ad) => (ad === 'rol1' ? sahteRol('a', 3) : null), getString: () => 'Roller', getBoolean: () => null },
    reply: async (m) => cevaplar.push(m.content),
  });
  assert.match(cevaplar[0], /^❌ <#duyurular> kanalında \*\*Kanalı Görüntüle\*\* ve \*\*Mesaj Gönder\*\* iznin yok/);
  assert.equal(gonderilen.length, 0);
});

test('bildirim kanalı: kullananın yazamadığı kanal seçilemez ve kendiliğinden bildirim kanalı olmaz', () => {
  const member = { id: 'mod' };
  const kanal = (yazabilir) => ({
    id: 'k1',
    type: ChannelType.GuildText,
    guild: { members: { me: {} } },
    toString: () => '<#k1>',
    isThread: () => false,
    permissionsFor: (kim) => (kim === member && !yazabilir ? izinli(P.ViewChannel) : izinli(P.ViewChannel, P.SendMessages, P.EmbedLinks)),
  });
  const e = (sunucu, k, secilen = k) => ({ guildId: sunucu, guild: { id: sunucu }, member, channel: k, options: { getChannel: () => secilen, getRole: () => null, getString: () => null } });
  const anahtarlar = { kanal: 'haberKanali', rol: 'haberRol' };

  const red = bildirimAyar.kanalVeRol(e('bildirim-1', kanal(false)), anahtarlar, 'Haber bildirimleri');
  assert.match(red.hata, /<#k1> kanalında \*\*Kanalı Görüntüle\*\* ve \*\*Mesaj Gönder\*\* iznin yok/);
  assert.equal(depo.ayarlariGetir('bildirim-1').haberKanali, undefined);
  assert.match(bildirimAyar.kanalVarsay(e('bildirim-1', kanal(false)), 'haberKanali', 'haber'), /bir kanal seç/);
  assert.equal(depo.ayarlariGetir('bildirim-1').haberKanali, undefined);

  assert.deepEqual(bildirimAyar.kanalVeRol(e('bildirim-1', kanal(true)), anahtarlar, 'Haber bildirimleri').satirlar.length, 1);
  assert.equal(depo.ayarlariGetir('bildirim-1').haberKanali, 'k1');
  assert.match(bildirimAyar.kanalVarsay(e('bildirim-2', kanal(true)), 'haberKanali', 'haber'), /bildirimler bu kanala/);
});

// ---------------------------------------------------------------------------
// Sunucu kurulumu: üyelik onayı, ilgi rolleri, önizleme uyarıları (VGR-47, VGR-48, VGR-61, KD-03)
// ---------------------------------------------------------------------------
// Sahte sunucu: oluşturulan rol ve kanallar önbelleğe girer (sunucukur.test.js'tekinin kısa hali)
function kurulumSunucusu(id, { denetim = [], silinmeyen = new Map() } = {}) {
  let sayac = 0;
  const yeniId = () => `${id}-${++sayac}`;
  const roller = new Collection([[id, { id, name: '@everyone', position: 0 }]]);
  const kanallar = new Collection();
  const silinen = [];
  const silici = (liste, oge) => async () => {
    if (silinmeyen.has(oge.id)) throw silinmeyen.get(oge.id);
    liste.delete(oge.id);
    silinen.push(oge.id);
  };
  const guild = {
    id,
    ownerId: 'sahip',
    silinen,
    denetimOkuma: 0,
    client: { options: { intents: new IntentsBitField([GatewayIntentBits.MessageContent]) } },
    members: { me: { id: 'bot', permissions: new PermissionsBitField(PermissionsBitField.All), roles: { highest: { position: 1000 } } } },
    roles: {
      everyone: { id },
      cache: roller,
      create: async (o) => {
        const rol = { id: yeniId(), name: o.name, managed: false, permissions: new PermissionsBitField(o.permissions ?? []), position: o.position ?? roller.size, toString: () => `<@&${rol.id}>` };
        rol.delete = silici(roller, rol);
        roller.set(rol.id, rol);
        return rol;
      },
      setPositions: async () => {},
    },
    channels: {
      cache: kanallar,
      fetch: async () => null,
      create: async (o) => {
        const kanal = { ...o, id: yeniId(), parentId: o.parent ?? null, send: async () => {}, toString: () => `<#${kanal.id}>` };
        kanal.delete = silici(kanallar, kanal);
        kanallar.set(kanal.id, kanal);
        return kanal;
      },
    },
    fetchAuditLogs: async ({ type }) => {
      guild.denetimOkuma++;
      await guild.denetimSirasinda?.();
      return { entries: new Collection(denetim.filter((g) => g.tur === type).map((g, i) => [`${i}`, g])) };
    },
  };
  return guild;
}
const rolBul = (guild, ad) => guild.roles.cache.find((r) => r.name === ad);

// Sahte üye: rol çağrıları kaydedilir
function sahteUye(id, roller = [], enYuksek = 500) {
  const sahip = new Set(roller);
  const cagrilar = [];
  const uygula = (ad, islem) => async (deger) => {
    cagrilar.push([ad, [deger].flat()]);
    islem([deger].flat());
  };
  return {
    id,
    sahip,
    cagrilar,
    roles: {
      highest: { position: enYuksek },
      cache: { has: (r) => sahip.has(r), keys: () => sahip.keys() },
      add: uygula('add', (l) => l.forEach((r) => sahip.add(r))),
      remove: uygula('remove', (l) => l.forEach((r) => sahip.delete(r))),
      set: uygula('set', (l) => (sahip.clear(), l.forEach((r) => sahip.add(r)))),
    },
  };
}
function tik(guild, customId, uye, values = []) {
  const cevaplar = [];
  return { cevaplar, customId, guildId: guild.id, guild, member: uye, user: { id: uye.id }, values, inCachedGuild: () => true, reply: async (m) => cevaplar.push(m), update: async (m) => cevaplar.push(m) };
}
const menuSecenekleri = (cevap) => cevap.components[0].toJSON().components[0].options;
const sessiz = async (is) => {
  const kayit = mock.method(console, 'error', () => {});
  try {
    return await is();
  } finally {
    kayit.mock.restore();
  }
};

test('üyelik onayı: Üye rolü yönetim yetkisi taşıyorsa ya da botun üstündeyse verilmez; roller tek istekle güncellenir; art arda basış beklemeye takılır', async () => {
  const guild = kurulumSunucusu('onay-1');
  await topluluk.kur(guild, topluluk.planla(guild, 'oyun'), 'y#0');
  const t = depo.ayarlariGetir(guild.id).topluluk;
  const uyeRolu = guild.roles.cache.get(t.roller.uye);

  // Yeni Gelen → Üye: tek istek (roles.set), öteki rollere dokunulmaz
  const yeni = sahteUye('u1', [guild.id, t.roller.yeni, 'baska-rol']);
  const ilk = tik(guild, 'tp:onay', yeni);
  await topluluk.etkilesim(ilk);
  assert.match(ilk.cevaplar[0].content, /^✅ Üyeliğin etkinleştirildi/);
  assert.equal(yeni.cagrilar.length, 1);
  assert.equal(yeni.cagrilar[0][0], 'set');
  assert.deepEqual([...yeni.sahip].sort(), ['baska-rol', t.roller.uye].sort());

  // Aynı kişi hemen yeniden basarsa (rolü henüz önbelleğe yansımamış olsun) istek gitmez
  const hizli = sahteUye('u2');
  await topluluk.etkilesim(tik(guild, 'tp:onay', hizli));
  hizli.sahip.clear();
  const ikinci = tik(guild, 'tp:onay', hizli);
  await topluluk.etkilesim(ikinci);
  assert.match(ikinci.cevaplar[0].content, /^⏳/);
  assert.equal(hizli.cagrilar.length, 1);

  // Bir yönetici sonradan Üye rolüne yönetim yetkisi eklerse
  uyeRolu.permissions = izinli(P.KickMembers);
  const yetkili = sahteUye('u3');
  const red = tik(guild, 'tp:onay', yetkili);
  await sessiz(() => topluluk.etkilesim(red));
  assert.match(red.cevaplar[0].content, /^❌ Üye rolü şu an verilemiyor/);
  assert.equal(yetkili.cagrilar.length, 0);

  uyeRolu.permissions = izinli();
  uyeRolu.position = 1000; // Botun en yüksek rolüyle aynı sıra
  const ustte = sahteUye('u4');
  await sessiz(() => topluluk.etkilesim(tik(guild, 'tp:onay', ustte)));
  assert.equal(ustte.cagrilar.length, 0);
  uyeRolu.managed = true;
  uyeRolu.position = 5;
  const yonetilen = sahteUye('u5');
  await sessiz(() => topluluk.etkilesim(tik(guild, 'tp:onay', yonetilen)));
  assert.equal(yonetilen.cagrilar.length, 0);
});

test('ilgi rolleri: eski ortak menü yalnızca ekler, hiçbir rolü kaldırmaz; kişiye özel menü farkı tek istekle uygular', async () => {
  const guild = kurulumSunucusu('ilgi-1');
  await topluluk.kur(guild, topluluk.planla(guild, 'yayinci'), 'y#0');
  const t = depo.ayarlariGetir(guild.id).topluluk;
  const r = t.roller;
  const ilgi = topluluk.ilgiRolleri(topluluk.SABLONLAR.yayinci).map((x) => x.k);
  assert.ok(ilgi.includes('muzik') && ilgi.includes('yayinBildirim') && ilgi.length >= 3);
  const ucuncu = ilgi.find((k) => k !== 'muzik' && k !== 'yayinBildirim');

  // Yeni kurulumun rol kanalında ortak menü yok, kişiye özel menüyü açan düğme var
  // (Mesaj kur() sırasında gönderildi; içeriği MESAJLAR.rol'den gelir ve sunucukur.test.js'te denetlenir.)

  // --- Eski ortak menü (customId tp:rol): önceki sürümde seçilmeyen bütün roller silinirdi ---
  const uye = sahteUye('i1', [guild.id, r.yayinBildirim, r[ucuncu], 'baska-rol']);
  const eski = tik(guild, 'tp:rol', uye, ['muzik']);
  await topluluk.etkilesim(eski);
  assert.deepEqual(uye.cagrilar, [['add', [r.muzik]]], 'yalnızca ekleme; kaldırma çağrısı yok');
  assert.ok(uye.sahip.has(r.yayinBildirim) && uye.sahip.has(r[ucuncu]) && uye.sahip.has('baska-rol'), 'seçilmeyen roller duruyor');
  assert.match(eski.cevaplar[0].content, /^✅ Eklendi: .*Müzik/);
  assert.match(eski.cevaplar[0].content, /yalnızca rol ekler, hiçbir rolünü kaldırmaz/);
  // Cevapta kişiye özel menü: üyenin rolleri (yeni eklenen dahil) seçili gelir
  const secili = menuSecenekleri(eski.cevaplar[0]).filter((o) => o.default).map((o) => o.value).sort();
  assert.deepEqual(secili, ['muzik', 'yayinBildirim', ucuncu].sort());
  // Boş gönderim (bütün işaretleri kaldırmak) de hiçbir şeyi silmez
  const bos = sahteUye('i2', [r.muzik]);
  await topluluk.etkilesim(tik(guild, 'tp:rol', bos, []));
  assert.deepEqual(bos.cagrilar, []);
  assert.ok(bos.sahip.has(r.muzik));

  // --- Düğme: kişiye özel menü, mevcut roller seçili ---
  const kisi = sahteUye('i3', [guild.id, r.muzik, 'baska-rol']);
  const ac = tik(guild, 'tp:rollerim', kisi);
  await topluluk.etkilesim(ac);
  assert.ok(ac.cevaplar[0].flags, 'yalnızca kendisine görünür');
  const menu = ac.cevaplar[0].components[0].toJSON().components[0];
  assert.equal(menu.custom_id, 'tp:rol-sec');
  assert.deepEqual(menu.options.map((o) => o.value), ilgi);
  assert.deepEqual(menu.options.filter((o) => o.default).map((o) => o.value), ['muzik']);
  assert.equal(menu.min_values, 0);
  assert.deepEqual(kisi.cagrilar, [], 'menüyü açmak rol değiştirmez');

  // --- Kişiye özel seçim: müzik bırakılır, yayın bildirimi eklenir; tek istek; ilgi dışı rol kalır ---
  const sec = tik(guild, 'tp:rol-sec', kisi, ['yayinBildirim']);
  await topluluk.etkilesim(sec);
  assert.equal(kisi.cagrilar.length, 1);
  assert.equal(kisi.cagrilar[0][0], 'set');
  assert.deepEqual([...kisi.sahip].sort(), ['baska-rol', r.yayinBildirim].sort());
  assert.match(sec.cevaplar[0].content, /➕ Eklenen: .*Yayın Bildirimi[\s\S]*➖ Bırakılan: .*Müzik/);
  assert.deepEqual(menuSecenekleri(sec.cevaplar[0]).filter((o) => o.default).map((o) => o.value), ['yayinBildirim']);

  // Yalnızca ekleme ya da yalnızca bırakma da tek çağrıdır; değişiklik yoksa istek gitmez
  const ekle = sahteUye('i4', [r.muzik]);
  await topluluk.etkilesim(tik(guild, 'tp:rol-sec', ekle, ['muzik', 'yayinBildirim', ucuncu]));
  assert.equal(ekle.cagrilar.length, 1);
  assert.equal(ekle.cagrilar[0][0], 'add');
  assert.deepEqual([...ekle.cagrilar[0][1]].sort(), [r.yayinBildirim, r[ucuncu]].sort());
  const birak = sahteUye('i5', [r.muzik, r.yayinBildirim]);
  await topluluk.etkilesim(tik(guild, 'tp:rol-sec', birak, []));
  assert.deepEqual(birak.cagrilar.map(([ad, l]) => [ad, [...l].sort()]), [['remove', [r.muzik, r.yayinBildirim].sort()]]);
  assert.equal(birak.sahip.size, 0);
  const ayni = sahteUye('i6', [r.muzik]);
  const degismedi = tik(guild, 'tp:rol-sec', ayni, ['muzik']);
  await topluluk.etkilesim(degismedi);
  assert.deepEqual(ayni.cagrilar, []);
  assert.match(degismedi.cevaplar[0].content, /değişiklik yok/);

  // Art arda seçim beklemeye takılır
  const hizli = sahteUye('i7');
  await topluluk.etkilesim(tik(guild, 'tp:rol-sec', hizli, ['muzik']));
  const tekrar = tik(guild, 'tp:rol-sec', hizli, []);
  await topluluk.etkilesim(tekrar);
  assert.match(tekrar.cevaplar[0].content, /^⏳/);
  assert.ok(hizli.sahip.has(r.muzik));
});

test('ilgi rolleri: sonradan yönetim yetkisi alan rol menüde sunulmaz, hiçbir yoldan verilmez ve alınmaz', async () => {
  const guild = kurulumSunucusu('ilgi-2');
  await topluluk.kur(guild, topluluk.planla(guild, 'yayinci'), 'y#0');
  const r = depo.ayarlariGetir(guild.id).topluluk.roller;
  guild.roles.cache.get(r.muzik).permissions = izinli(P.ManageMessages);

  const ac = tik(guild, 'tp:rollerim', sahteUye('y1'));
  await topluluk.etkilesim(ac);
  assert.ok(!menuSecenekleri(ac.cevaplar[0]).some((o) => o.value === 'muzik'));

  // Eski menüden ya da elle hazırlanmış bir seçimle istenirse
  for (const customId of ['tp:rol', 'tp:rol-sec']) {
    const uye = sahteUye(`y-${customId}`);
    const e = tik(guild, customId, uye, ['muzik', 'yayinBildirim']);
    await topluluk.etkilesim(e);
    assert.deepEqual([...uye.sahip], [r.yayinBildirim], customId);
    if (customId === 'tp:rol') assert.match(e.cevaplar[0].content, /Şu an verilemeyen roller: .*Müzik/);
  }
  // Role sahip olan üyenin seçimi rolü geri de almaz (yönetici elle vermiş olabilir)
  const sahip = sahteUye('y4', [r.muzik]);
  await topluluk.etkilesim(tik(guild, 'tp:rol-sec', sahip, []));
  assert.ok(sahip.sahip.has(r.muzik));
});

// Gömülü mesajın Discord sınırları
const sigar = (e, ad) => {
  const uzunluk = (e.title?.length ?? 0) + (e.description?.length ?? 0) + (e.footer?.text.length ?? 0) + (e.fields ?? []).reduce((t, f) => t + f.name.length + f.value.length, 0);
  assert.ok(uzunluk <= 6000 && (e.fields ?? []).length <= 25, `${ad}: ${uzunluk} karakter, ${(e.fields ?? []).length} alan`);
  for (const f of e.fields ?? []) assert.ok(f.value.length <= 1024 && f.name.length <= 256, `${ad} · ${f.name}`);
};

test('/sunucukur önizlemesi: benimsenen yönetim yetkili rolleri ve yeni yetkili rollerinin üstündeki Rolleri Yönet yetkili rolleri uyarır', async () => {
  for (const sablonAdi of Object.keys(topluluk.SABLONLAR)) {
    const guild = kurulumSunucusu(`onizleme-${sablonAdi}`);
    // Şablondaki bir ilgi rolüyle aynı adı taşıyan, yönetim yetkili mevcut rol
    const ilgi = topluluk.ilgiRolleri(topluluk.SABLONLAR[sablonAdi])[0];
    if (ilgi) await guild.roles.create({ name: ilgi.ad, permissions: [P.ManageMessages] });
    // Kozmetik rolleri dağıtan yardımcı rolü ve başka bir bot: ikisi de Rolleri Yönet yetkili
    await guild.roles.create({ name: 'Yardımcı *rol*', permissions: [P.ManageRoles] });
    for (let i = 0; i < 14; i++) await guild.roles.create({ name: `Başka bot ${i} ${'x'.repeat(60)}`, permissions: [P.Administrator] });
    await guild.roles.create({ name: 'Sıradan', permissions: [P.SendMessages] });

    const plan = topluluk.planla(guild, sablonAdi);
    assert.deepEqual(plan.yetkiliRoller, ilgi ? [ilgi.ad] : [], sablonAdi);
    assert.equal(plan.ustYetkililer.length, plan.yeniYetkililer.length ? 15 : 0, sablonAdi);
    assert.ok(!plan.ustYetkililer.includes('Sıradan'));
    const onizleme = sunucukur.onizleme(plan, ['Bağlan', 'Konuş', 'Video', 'Dosya Ekle']).toJSON();
    sigar(onizleme, `${sablonAdi} önizlemesi`);
    const dikkat = onizleme.fields.find((f) => f.name === '⚠️ Dikkat')?.value ?? '';
    if (ilgi) assert.ok(dikkat.includes(`yönetim yetkisi taşıyor: **${ilgi.ad}**`), sablonAdi);
    if (plan.yeniYetkililer.length) assert.match(dikkat, /\*\*Rolleri Yönet\*\* yetkisi taşıyan şu roller .*\*\*Yardımcı \\\*rol\\\*\*\*.* … ve 5 rol daha/);

    const sonuc = await topluluk.kur(guild, plan, 'y#0');
    const kart = sunucukur.sonucKarti(sonuc, topluluk.SABLONLAR[sablonAdi]).toJSON();
    sigar(kart, `${sablonAdi} sonuç kartı`);
    if (plan.yeniYetkililer.length) assert.ok(kart.fields.some((f) => f.name === '⚠️ Yetkili rollerini yukarı taşı' && f.value.includes('Yardımcı')), sablonAdi);
    if (ilgi) assert.ok(kart.description.includes('Yetkileri kaldırılana kadar bu rolleri üyelere vermem'), sablonAdi);
    // Gereksiz adım kaldırıldı (KD-41)
    assert.doesNotMatch(JSON.stringify(kart), /Voyager rolünü\*\* rol listesinde yeni rollerin üstüne taşı/);
  }
  // Uyarı gerektirmeyen sunucuda alan hiç çıkmaz
  const temiz = kurulumSunucusu('onizleme-temiz');
  assert.ok(!sunucukur.onizleme(topluluk.planla(temiz, 'topluluk'), []).toJSON().fields.some((f) => f.name === '⚠️ Dikkat'));
});

test('/sunucukur: Discord hata metni kullanıcıya gösterilmez', async () => {
  const guild = kurulumSunucusu('kur-hata');
  guild.channels.create = async () => {
    throw Object.assign(new Error('Missing Permissions: gizli-ayrinti'), { code: 50013 });
  };
  const sonuc = await sessiz(() => topluluk.kur(guild, topluluk.planla(guild, 'basit'), 'y#0'));
  assert.equal(sonuc.hata, 'iznim yetmedi (rol sıram ya da izinlerim eksik)');
  assert.doesNotMatch(JSON.stringify(sunucukur.sonucKarti(sonuc, topluluk.SABLONLAR.basit).toJSON()), /gizli-ayrinti|Missing/);
});

// ---------------------------------------------------------------------------
// /sunucusil (VGR-49, VGR-50, VGR-63, VGR-64, VGR-73)
// ---------------------------------------------------------------------------
test('/sunucusil: kullananın kendi rolünün altında olmayan roller silinmez; sunucu sahibi için sınır yok', async () => {
  const guild = kurulumSunucusu('sil-ust');
  await topluluk.kur(guild, topluluk.planla(guild, 'topluluk'), 'y#0');
  const yonetici = rolBul(guild, '⚙️ Yönetici');
  const moderator = rolBul(guild, '🛡️ Moderatör');
  yonetici.position = 600; // Sahip yukarı taşıyıp baş yöneticilere vermiş
  moderator.position = 500; // Komutu kullananın en yüksek rolüyle aynı sıra
  const botUstu = rolBul(guild, '🆘 Destek Ekibi');
  botUstu.position = 2000;

  const alt = sahteUye('alt-yonetici', [], 500);
  const plan = await topluluk.silmePlani(guild, alt);
  assert.ok(!plan.roller.includes(yonetici) && !plan.roller.includes(moderator));
  assert.deepEqual(plan.yetkisiz.map((x) => x.name).sort(), [yonetici.name, moderator.name].sort());
  assert.deepEqual(plan.dokunulamayan.map((x) => x.name).sort(), [yonetici.name, moderator.name, botUstu.name].sort());
  const alan = sunucusil.onizleme(plan, false).toJSON().fields.find((f) => f.name === '⚠️ Silemeyeceğim roller').value;
  assert.match(alan, /Yönetici/);
  assert.match(alan, /1 rol benim rolümün üstünde/);
  assert.match(alan, /senin en yüksek rolünle aynı sırada ya da daha yukarıda/);
  sigar(sunucusil.onizleme(plan, false).toJSON(), 'silme önizlemesi');

  const sonuc = await topluluk.sil(guild, plan, 'alt#0');
  assert.deepEqual(sonuc.hatalar, []);
  assert.ok(guild.roles.cache.has(yonetici.id) && guild.roles.cache.has(moderator.id), 'üstteki roller duruyor');
  assert.deepEqual(depo.ayarlariGetir(guild.id).kurulanlar.roller.sort(), [yonetici.id, moderator.id, botUstu.id].sort(), 'kayıtta kalır');

  // Sahip aynı rolleri sildirebilir (botun üstündeki hariç)
  const sahip = sahteUye('sahip', [], 0);
  const sahibinPlani = await topluluk.silmePlani(guild, sahip);
  assert.deepEqual(sahibinPlani.roller.map((x) => x.name).sort(), [yonetici.name, moderator.name].sort());
  assert.deepEqual(sahibinPlani.yetkisiz, []);
  assert.deepEqual(sahibinPlani.dokunulamayan, [botUstu]);
});

// /sunucusil etkileşimi: önizlemeden sonra "Evet"e (ya da verilen düğmeye) basılır
function silmeEtkilesimi(guild, { uye = sahteUye('sahip'), dugme = 'sunucusil-onay', onaydanOnce = async () => {} } = {}) {
  const cevaplar = [];
  const secim = { customId: dugme, user: { id: uye.id }, update: async (m) => cevaplar.push(m), editReply: async (m) => cevaplar.push(m) };
  return {
    cevaplar,
    guild,
    guildId: guild.id,
    channelId: 'komut-kanali',
    member: uye,
    user: { id: uye.id, tag: `${uye.id}#0`, toString: () => `<@${uye.id}>` },
    reply: async (m) => cevaplar.push(m),
    deferReply: async () => {},
    editReply: async (m) => {
      cevaplar.push(m);
      return {
        awaitMessageComponent: async () => {
          await onaydanOnce();
          return secim;
        },
      };
    },
  };
}
const sessizKayit = async (is) => {
  const kayitlar = [mock.method(console, 'log', () => {}), mock.method(console, 'error', () => {})];
  try {
    return await is();
  } finally {
    for (const k of kayitlar) k.mock.restore();
  }
};

test('/sunucusil: "işlemde" işareti onayın hemen ardından konur ve yalnızca koyan kaldırır; önizlemede olmayan öğe silinmez', async () => {
  const guild = kurulumSunucusu('sil-yaris');
  await topluluk.kur(guild, topluluk.planla(guild, 'basit'), 'y#0');
  const ilkKurulan = depo.ayarlariGetir(guild.id).kurulanlar;
  let sonradan;
  let isaretliydi = null;
  const e = silmeEtkilesimi(guild, {
    // Kullanıcı önizlemeye bakarken kurulum yeni bir kanal daha oluşturmuş (ör. ikinci bir /sunucukur)
    onaydanOnce: async () => {
      sonradan = await guild.channels.create({ name: 'sonradan-kurulan', type: ChannelType.GuildText });
      const k = depo.ayarlariGetir(guild.id).kurulanlar;
      depo.ayarKaydet(guild.id, 'kurulanlar', { ...k, kanallar: [...k.kanallar, sonradan.id] });
      // Onaydan sonraki ilk bekleme (denetim kaydı taraması) sırasında işaret çoktan konmuş olmalı
      guild.denetimSirasinda = async () => {
        isaretliydi ??= topluluk.islemde.has(guild.id);
      };
    },
  });
  await sessizKayit(() => sunucusil.execute(e));

  assert.equal(isaretliydi, true, 'denetim kaydı taranırken sunucu işaretli');
  assert.equal(topluluk.islemde.has(guild.id), false, 'bitince işaret kalkar');
  assert.ok(guild.channels.cache.has(sonradan.id), 'önizlemede olmayan kanal silinmedi');
  assert.equal(guild.silinen.length, ilkKurulan.roller.length + ilkKurulan.kanallar.length);
  assert.deepEqual(depo.ayarlariGetir(guild.id).kurulanlar, { roller: [], kanallar: [sonradan.id] }, 'kayıtta kalır; sonraki çalıştırmada listelenir');
  const kart = e.cevaplar.at(-1).embeds[0].toJSON();
  assert.match(kart.description, /1 öğe daha silinebilir hale geldi/);

  // Onay anında başka bir işlem sürüyorsa: reddedilir ve o işlemin işaretine dokunulmaz
  const g2 = kurulumSunucusu('sil-yaris-2');
  await topluluk.kur(g2, topluluk.planla(g2, 'basit'), 'y#0');
  const bekleyen = silmeEtkilesimi(g2, { onaydanOnce: async () => topluluk.islemde.add(g2.id) });
  await sessizKayit(() => sunucusil.execute(bekleyen));
  assert.match(bekleyen.cevaplar.at(-1).content, /kurulum ya da silme sürüyor/);
  assert.equal(g2.silinen.length, 0);
  assert.equal(topluluk.islemde.has(g2.id), true, 'başkasının işareti yerinde');
  // topluluk.sil de başkasının koyduğu işareti kaldırmaz
  await topluluk.sil(g2, await topluluk.silmePlani(g2), 'y#0');
  assert.equal(topluluk.islemde.has(g2.id), true);
  topluluk.islemde.delete(g2.id);

  // Vazgeçilirse hiçbir şey silinmez, işaret konmaz
  const g3 = kurulumSunucusu('sil-yaris-3');
  await topluluk.kur(g3, topluluk.planla(g3, 'basit'), 'y#0');
  await sessizKayit(() => sunucusil.execute(silmeEtkilesimi(g3, { dugme: 'sunucusil-vazgec' })));
  assert.equal(g3.silinen.length, 0);
  assert.equal(topluluk.islemde.has(g3.id), false);
});

test('/sunucusil: silinemeyen öğenin sebebi kısa bir Türkçe metindir; işlem sunucunun günlüğüne yazılır', async () => {
  const silinmeyen = new Map();
  const guild = kurulumSunucusu('sil-sebep', { silinmeyen });
  // Günlük kanalı kurulumdan önce de vardı: silinmez, kayıt oraya düşer
  const gunluk = { id: 'eski-gunluk', isTextBased: () => true, gonderilen: [], send: async (m) => gunluk.gonderilen.push(m) };
  guild.channels.fetch = async (id) => (id === gunluk.id ? gunluk : null);
  await topluluk.kur(guild, topluluk.planla(guild, 'basit'), 'y#0');
  depo.ayarKaydet(guild.id, 'logKanali', gunluk.id);
  const kayit = depo.ayarlariGetir(guild.id).kurulanlar;
  silinmeyen.set(kayit.kanallar.at(-1), Object.assign(new Error('Cannot delete a channel required for Community Servers (ic-ayrinti)'), { code: 50074 }));
  silinmeyen.set(kayit.roller[0], new Error('bilinmeyen ic hata'));

  const e = silmeEtkilesimi(guild);
  await sessizKayit(() => sunucusil.execute(e));
  const kart = JSON.stringify(e.cevaplar.at(-1).embeds[0].toJSON());
  assert.match(kart, /topluluk sunucusunun zorunlu kanalı/);
  assert.match(kart, /Discord isteği reddetti/);
  assert.doesNotMatch(kart, /ic-ayrinti|ic hata|Cannot delete/);

  assert.equal(gunluk.gonderilen.length, 1);
  const girdi = gunluk.gonderilen[0].embeds[0].toJSON();
  assert.equal(girdi.title, 'Sunucu kurulumu silindi');
  assert.deepEqual(girdi.fields.map((f) => [f.name, f.value]), [['Yetkili', '<@sahip>'], ['Silinen', `${guild.silinen.length} öğe`], ['Silinemeyen', '2 öğe']]);
});

// ---------------------------------------------------------------------------
// Web sunucusu (VGR-69) ve haber indirme süresi (VGR-68)
// ---------------------------------------------------------------------------
test('web sunucusu: sıkı zaman aşımları ve bağlantı sınırı; büyük olduğunu bildiren gövde okunmadan reddedilir', async () => {
  const sunucu = src('yayin').webhookSunucusu();
  await sessizKayit(() => new Promise((coz) => sunucu.once('listening', coz)));
  try {
    assert.equal(sunucu.requestTimeout, 15_000);
    assert.ok(sunucu.headersTimeout > 0 && sunucu.headersTimeout <= sunucu.requestTimeout);
    assert.ok(sunucu.maxConnections > 0 && sunucu.maxConnections <= 1024);
    const cevap = await new Promise((coz) => {
      let veri = '';
      const s = net.connect(PORT, '127.0.0.1', () => s.write('POST /twitch HTTP/1.1\r\nHost: yerel\r\nContent-Type: application/json\r\nContent-Length: 1000001\r\n\r\n{'));
      s.on('data', (d) => (veri += d));
      s.on('close', () => coz(veri));
      s.on('error', (h) => coz(`HATA ${h.code}`));
    });
    assert.equal(Number(cevap.split(' ')[1]), 413, 'gövdenin gelmesi beklenmeden');
  } finally {
    await new Promise((coz) => sunucu.close(coz));
  }
});

test('haber: ad çözümleme de indirmenin toplam süre sınırına dahildir', async () => {
  const dns = require('node:dns').promises;
  mock.timers.enable({ apis: ['setTimeout'] });
  const sorgu = mock.method(dns, 'lookup', () => new Promise(() => {})); // Hiç cevap vermeyen ad sunucusu
  try {
    const indirme = haber.indir('https://cevapsiz-dns.test/rss');
    const sonuc = assert.rejects(indirme, /Zaman aşımı/);
    mock.timers.tick(20_000);
    await sonuc;
    assert.equal(sorgu.mock.callCount(), 1);
  } finally {
    mock.restoreAll();
    mock.timers.reset();
  }
});
