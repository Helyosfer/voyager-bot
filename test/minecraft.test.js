// Minecraft sunucu bildirimlerinin (src/minecraft.js, /minecraft) testleri. Çalıştırmak için: npm test
//
// Bot başlatılmaz, Discord'a bağlanılmaz. Durum sorgusu yalnızca bu makinede açılan sahte bir Minecraft
// sunucusuna (127.0.0.1) yapılır; DNS'e ya da internete çıkılmaz.
const { test, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');

const VERI = fs.mkdtempSync(path.join(os.tmpdir(), 'voyager-minecraft-'));
process.env.VERI_KLASORU = VERI;
after(() => fs.rmSync(VERI, { recursive: true, force: true }));

const { ChannelType, Collection, MessageFlags, PermissionFlagsBits: P, PermissionsBitField } = require('discord.js');
const src = (dosya) => require(path.join(__dirname, '..', 'src', dosya));
const depo = src('depo');
const minecraft = src('minecraft');
const komut = src('commands/minecraft');

// --- Sahte Minecraft sunucusu ---
const varint = (n) => minecraft.varint(n);
const durumPaketi = (json) => {
  const metin = Buffer.from(json, 'utf8');
  const govde = Buffer.concat([varint(0), varint(metin.length), metin]);
  return Buffer.concat([varint(govde.length), govde]);
};

// cevap(gelen): gelen baytlara göre yazılacak Buffer'lar (parça parça yazılır) ya da null (hiç cevap verme)
async function sahteSunucu(cevap) {
  const gelenler = [];
  const sunucu = net.createServer((soket) => {
    let gelen = Buffer.alloc(0);
    soket.on('data', (veri) => {
      gelen = Buffer.concat([gelen, veri]);
      gelenler.push(gelen);
      const parcalar = cevap(gelen);
      if (!parcalar) return;
      for (const [i, parca] of parcalar.entries()) setTimeout(() => soket.write(parca), i * 5);
    });
    soket.on('error', () => {});
  });
  await new Promise((coz) => sunucu.listen(0, '127.0.0.1', coz));
  return { port: sunucu.address().port, gelenler, kapat: () => new Promise((coz) => sunucu.close(coz)) };
}

const DURUM = JSON.stringify({
  version: { name: 'Paper 1.21.4', protocol: 769 },
  players: { max: 20, online: 3 },
  description: { text: '§aHoş geldin ', extra: [{ text: '§lSurvival', bold: true }, ' sunucusu'] },
  favicon: `data:image/png;base64,${'A'.repeat(20_000)}`,
});

// --- Adres ---
test('adresCoz: alan adı, port, IPv4 ve IPv6; geçersiz adres ve küçük port reddedilir', () => {
  assert.deepEqual(minecraft.adresCoz('Oyun.Ornek.com'), { host: 'oyun.ornek.com', port: null, anahtar: 'oyun.ornek.com' });
  assert.deepEqual(minecraft.adresCoz(' oyun.ornek.com:25570 '), { host: 'oyun.ornek.com', port: 25570, anahtar: 'oyun.ornek.com:25570' });
  assert.equal(minecraft.adresCoz('minecraft://play.ornek.net/').anahtar, 'play.ornek.net');
  assert.equal(minecraft.adresCoz('[2001:db8::1]:25565').anahtar, '[2001:db8::1]:25565');
  assert.equal(minecraft.adresCoz('93.184.216.34').anahtar, '93.184.216.34');
  for (const kotu of ['localhost', 'sunucu', 'a..b.com', 'http://x.com/yol', 'x.com:0', 'x.com:99999', 'x.com:abc', '', 'ş.com']) {
    assert.ok(minecraft.adresCoz(kotu).hata, kotu);
  }
  assert.match(minecraft.adresCoz('oyun.ornek.com:22').hata, /1024 ile 65535/);
});

test('hedefBul: iç ağ, döngü ve özel adreslere bağlanılmaz', async () => {
  for (const ic of ['127.0.0.1', '10.0.0.5', '192.168.1.10', '172.16.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', '::ffff:127.0.0.1']) {
    await assert.rejects(minecraft.hedefBul({ host: ic, port: 25565 }), (h) => /yalnızca internetten erişilebilen/.test(h.kullanici), ic);
  }
  assert.deepEqual(await minecraft.hedefBul({ host: '93.184.216.34', port: null }), { ip: '93.184.216.34', port: 25565, hostAdi: '93.184.216.34' });
});

// --- Durum sorgusu ---
test('durumSorgula: el sıkışma ve durum isteği gönderilir; parça parça gelen cevap birleştirilir', async () => {
  const cevap = durumPaketi(DURUM);
  const s = await sahteSunucu((gelen) => (gelen.length >= minecraft.istekPaketi('oyun.ornek.com', 1).length ? [cevap.subarray(0, 3), cevap.subarray(3, 500), cevap.subarray(500)] : null));
  try {
    const { json, gecikme } = await minecraft.durumSorgula('127.0.0.1', s.port, 'oyun.ornek.com');
    assert.equal(json, DURUM);
    assert.ok(gecikme >= 0);
    // İstek: [uzunluk][0x00][protokol -1][host adı][port][1] ve ardından [1][0x00]
    const gelen = s.gelenler.at(-1);
    assert.ok(gelen.includes(Buffer.from('oyun.ornek.com')));
    assert.deepEqual([...gelen.subarray(-2)], [0x01, 0x00]);
    assert.deepEqual(gelen, minecraft.istekPaketi('oyun.ornek.com', s.port));
  } finally {
    await s.kapat();
  }
});

test('durumSorgula: cevapsız sunucu zaman aşımına, bozuk ve çok büyük cevap hataya düşer', async () => {
  const sessiz = await sahteSunucu(() => null);
  try {
    await assert.rejects(minecraft.durumSorgula('127.0.0.1', sessiz.port, 'x.com', 150), /Zaman aşımı/);
  } finally {
    await sessiz.kapat();
  }
  const bozuk = await sahteSunucu(() => [Buffer.from([0x05, 0x07, 0x01, 0x02, 0x03, 0x04])]);
  try {
    await assert.rejects(minecraft.durumSorgula('127.0.0.1', bozuk.port, 'x.com', 1000), /Geçersiz cevap/);
  } finally {
    await bozuk.kapat();
  }
  // Uzunluk alanı 1 MB diyor: beklenmeden reddedilir
  const buyuk = await sahteSunucu(() => [Buffer.concat([varint(1_000_000), Buffer.alloc(10)])]);
  try {
    await assert.rejects(minecraft.durumSorgula('127.0.0.1', buyuk.port, 'x.com', 1000), /Geçersiz cevap/);
  } finally {
    await buyuk.kapat();
  }
  await assert.rejects(minecraft.durumSorgula('127.0.0.1', 1, 'x.com', 1000));
});

test('durumCoz: renk kodları ve sohbet bileşenleri düz metne döner; "Offline" diyen sunucu kapalı sayılır', () => {
  assert.deepEqual(minecraft.durumCoz(DURUM), { acik: true, surum: 'Paper 1.21.4', oyuncu: 3, enFazla: 20, motd: 'Hoş geldin Survival sunucusu' });
  // Aternos ve benzerleri kapalıyken de cevap verir
  const aternos = JSON.stringify({ version: { name: '§4● Offline', protocol: 769 }, players: { max: 0, online: 0 }, description: 'This server is offline.' });
  assert.equal(minecraft.durumCoz(aternos).acik, false);
  assert.equal(minecraft.durumCoz(JSON.stringify({ version: { name: 'Bekliyor', protocol: -1 }, players: { max: 10, online: 0 } })).acik, false);
  // Eksik ya da tuhaf alanlar hata vermez
  assert.deepEqual(minecraft.durumCoz('{}'), { acik: true, surum: '', oyuncu: null, enFazla: null, motd: '' });
  assert.equal(minecraft.durumCoz(JSON.stringify({ players: { online: -5, max: 'x' } })).oyuncu, null);
  assert.throws(() => minecraft.durumCoz('bu json değil'), /Geçersiz cevap/);
  // İç içe bileşen derinliği sınırlı
  let derin = { text: 'x' };
  for (let i = 0; i < 1000; i++) derin = { text: '', extra: [derin] };
  assert.equal(minecraft.durumCoz(JSON.stringify({ description: derin })).motd, '');
});

// --- Bildirim ve kontrol döngüsü ---
function sahteKanal(id) {
  const gonderilen = [];
  return { id, gonderilen, toString: () => `<#${id}>`, isTextBased: () => true, isThread: () => false, type: ChannelType.GuildText, send: async (m) => gonderilen.push(m) };
}
function sahteIstemci(kanallar) {
  const guilds = new Collection();
  for (const [sunucuId, kanal] of Object.entries(kanallar)) {
    guilds.set(sunucuId, { id: sunucuId, ownerId: `sahip-${sunucuId}`, channels: { fetch: async (id) => (id === kanal.id ? kanal : null) } });
  }
  return { guilds: { cache: guilds } };
}

test('bildirimMesaji: açılışta rol etiketlenir ve bilgiler yazar; kapanışta kimse etiketlenmez; sunucunun metni biçimlendirme taşımaz', () => {
  const kayit = { adres: 'oyun.ornek.com', ad: '**Sur**vival' };
  const acildi = minecraft.bildirimMesaji(kayit, 'acildi', { motd: 'Gel [tıkla](https://kotu.example) @everyone', oyuncu: 3, enFazla: 20, surum: '1.21' }, 'mc-rol');
  const e = acildi.embeds[0].toJSON();
  assert.equal(acildi.content, '<@&mc-rol>');
  assert.deepEqual(acildi.allowedMentions, { roles: ['mc-rol'] });
  assert.equal(e.title, '🟢 \\*\\*Sur\\*\\*vival açıldı');
  assert.doesNotMatch(e.description, /\]\(https/);
  assert.deepEqual(e.fields.map((a) => [a.name, a.value]), [['Adres', '`oyun.ornek.com`'], ['Oyuncular', '3/20'], ['Sürüm', '1.21']]);

  const kapandi = minecraft.bildirimMesaji(kayit, 'kapandi', null, 'mc-rol');
  assert.equal(kapandi.content, undefined);
  assert.deepEqual(kapandi.allowedMentions, { parse: [] });
  assert.match(kapandi.embeds[0].toJSON().title, /^🔴 .* kapandı$/);
});

test('kontrolEt: kapalıyken açılan sunucu bir kez duyurulur; kapanış 3 başarısız sorgudan sonra ve ayara göre duyurulur', async () => {
  const kanal1 = sahteKanal('mc1');
  const kanal2 = sahteKanal('mc2');
  minecraft.istemciAyarla(sahteIstemci({ s1: kanal1, s2: kanal2 }));
  depo.yaz('minecraft', { s1: [{ adres: 'oyun.ornek.com', ad: 'Survival', rol: 'ozel' }], s2: [{ adres: 'oyun.ornek.com', ad: 'Bizim sunucu' }] });
  depo.yaz('minecraft-durum', { 'oyun.ornek.com': { acik: false, zaman: 0 } });
  depo.ayarKaydet('s1', 'minecraftKanali', 'mc1');
  depo.ayarKaydet('s2', 'minecraftKanali', 'mc2');
  depo.ayarKaydet('s2', 'minecraftRol', 'genel');
  depo.ayarKaydet('s2', 'minecraftKapanis', false);

  let acik = true;
  const sorgu = async () => {
    if (!acik) throw new Error('ECONNREFUSED');
    return { acik: true, surum: '1.21', oyuncu: 1, enFazla: 10, motd: 'Selam', gecikme: 20 };
  };
  const kayitlar = mock.method(console, 'log', () => {});
  try {
    await minecraft.kontrolEt(sorgu);
    assert.equal(kanal1.gonderilen.length, 1);
    assert.equal(kanal1.gonderilen[0].content, '<@&ozel>', 'sunucunun kendi rolü genel rolden önce gelir');
    assert.equal(kanal2.gonderilen[0].content, '<@&genel>');
    assert.equal(minecraft.durumlar()['oyun.ornek.com'].acik, true);

    // Açık kalan sunucu yeniden duyurulmaz
    await minecraft.kontrolEt(sorgu);
    assert.equal(kanal1.gonderilen.length, 1);

    // İki başarısız sorgu: henüz kapandı sayılmaz
    acik = false;
    await minecraft.kontrolEt(sorgu);
    await minecraft.kontrolEt(sorgu);
    assert.equal(kanal1.gonderilen.length, 1);
    assert.equal(minecraft.durumlar()['oyun.ornek.com'].acik, true);
    // Üçüncüde kapandı: s1'e duyurulur (kimse etiketlenmez), kapanış bildirimini kapatan s2'ye duyurulmaz
    await minecraft.kontrolEt(sorgu);
    assert.equal(kanal1.gonderilen.length, 2);
    assert.equal(kanal1.gonderilen[1].content, undefined);
    assert.match(kanal1.gonderilen[1].embeds[0].toJSON().title, /kapandı/);
    assert.equal(kanal2.gonderilen.length, 1);
    await minecraft.kontrolEt(sorgu);
    assert.equal(kanal1.gonderilen.length, 2, 'kapalı kalan sunucu yeniden duyurulmaz');
    assert.equal(kayitlar.mock.callCount(), 1, 'ulaşılamayan sunucu kayda yalnızca bir kez yazılır');

    // Yeniden açılınca yine duyurulur
    acik = true;
    await minecraft.kontrolEt(sorgu);
    assert.equal(kanal1.gonderilen.length, 3);
    assert.match(kanal1.gonderilen[2].embeds[0].toJSON().title, /açıldı/);

    // Arada anlık bir kopma (2 başarısız) kapanış sayılmaz
    acik = false;
    await minecraft.kontrolEt(sorgu);
    acik = true;
    await minecraft.kontrolEt(sorgu);
    acik = false;
    await minecraft.kontrolEt(sorgu);
    await minecraft.kontrolEt(sorgu);
    assert.equal(kanal1.gonderilen.length, 3);
  } finally {
    kayitlar.mock.restore();
  }

  // Durumu bilinmeyen sunucu ilk sorguda duyurulmaz; takipten çıkanın durumu silinir
  depo.yaz('minecraft', { s1: [{ adres: 'yeni.ornek.com', ad: 'Yeni' }] });
  await minecraft.kontrolEt(async () => ({ acik: true }));
  assert.equal(kanal1.gonderilen.length, 3);
  assert.deepEqual(Object.keys(minecraft.durumlar()), ['yeni.ornek.com']);
});

test('ekle: hatalı adres reddedilir; kapalı sunucu da eklenir; aynı adres ve sınır aşımı reddedilir', async () => {
  minecraft.istemciAyarla(sahteIstemci({}));
  const sunucu = 'ekle-1';
  const kapali = async () => {
    throw new Error('ECONNREFUSED');
  };
  assert.match((await minecraft.ekle(sunucu, 'localhost', { sorgulayici: kapali })).hata, /Geçerli bir sunucu adresi/);
  const icAg = async () => {
    throw Object.assign(new Error('x'), { kullanici: 'Bu adrese bağlanılamıyor.' });
  };
  assert.equal((await minecraft.ekle(sunucu, 'ev.ornek.com', { sorgulayici: icAg })).hata, 'Bu adrese bağlanılamıyor.');
  assert.deepEqual(minecraft.liste(sunucu), []);

  const sonuc = await minecraft.ekle(sunucu, 'Oyun.Ornek.com:25570', { ad: '  Survival   Sunucusu ', sorgulayici: kapali });
  assert.deepEqual(sonuc, { kayit: { adres: 'oyun.ornek.com:25570', ad: 'Survival Sunucusu' }, durum: null });
  assert.equal(minecraft.durumlar()['oyun.ornek.com:25570'].acik, false, 'kapalı başladı: açılınca duyurulur');
  assert.match((await minecraft.ekle(sunucu, 'oyun.ornek.com:25570', { sorgulayici: kapali })).hata, /zaten listede/);

  for (let i = 1; i < minecraft.SUNUCU_BASI_SINIR; i++) assert.ok((await minecraft.ekle(sunucu, `s${i}.ornek.com`, { sorgulayici: kapali })).kayit);
  assert.match((await minecraft.ekle(sunucu, 'fazla.ornek.com', { sorgulayici: kapali })).hata, /en fazla 10/);

  // Bulma: tam adres, sıra numarası, ad parçası; büyük harfli adres de bulunur
  assert.equal(minecraft.cikar(sunucu, 'OYUN.ORNEK.COM:25570').ad, 'Survival Sunucusu');
  assert.equal(minecraft.cikar(sunucu, '1').adres, 's1.ornek.com');
  assert.equal(minecraft.cikar(sunucu, 'yok-boyle'), null);
});

// --- /minecraft komutu ---
const izinli = (...izinler) => new PermissionsBitField(izinler);
function etkilesim({ sunucu, alt, secenekler = {}, kanallar = {} }) {
  const cevaplar = [];
  const kaydet = (m) => cevaplar.push(typeof m === 'string' ? { content: m } : m);
  return {
    cevaplar,
    guildId: sunucu,
    guild: {
      id: sunucu,
      members: { me: { id: 'bot', permissions: izinli() } },
      channels: { cache: new Collection(Object.entries(kanallar)), fetch: async (id) => kanallar[id] ?? Promise.reject(new Error('Unknown Channel')) },
    },
    channel: null,
    member: { permissions: izinli(P.ManageGuild) },
    memberPermissions: izinli(P.ManageGuild),
    options: {
      getSubcommand: () => alt,
      getChannel: (ad) => secenekler[ad] ?? null,
      getRole: (ad) => secenekler[ad] ?? null,
      getString: (ad) => secenekler[ad] ?? null,
      getBoolean: (ad) => secenekler[ad] ?? null,
      getFocused: () => secenekler.odak ?? '',
    },
    respond: async (oneriler) => cevaplar.push({ oneriler }),
    reply: async (m) => kaydet(m),
    deferReply: async (m) => cevaplar.push({ ertelendi: true, ...m }),
    editReply: async (m) => kaydet(m),
  };
}
const calistir = async (ayarlar) => {
  const e = etkilesim(ayarlar);
  await komut.execute(e);
  return e.cevaplar.at(-1);
};

test('/minecraft ekle, durum, rol ve cikar', async () => {
  minecraft.istemciAyarla(sahteIstemci({}));
  const sunucu = 'komut-1';
  const asil = minecraft.ekle;
  const ekle = mock.method(minecraft, 'ekle', (id, girdi, secim) => asil(id, girdi, { ...secim, sorgulayici: async () => ({ acik: true }) }));
  const sorgula = mock.method(minecraft, 'sorgula', async (adres) => {
    if (adres === 'oyun.ornek.com') return { acik: true, surum: '1.21', oyuncu: 4, enFazla: 20, motd: '', gecikme: 35 };
    throw new Error('ECONNREFUSED');
  });
  try {
    const eklendi = await calistir({ sunucu, alt: 'ekle', secenekler: { adres: 'oyun.ornek.com', ad: 'Survival' } });
    assert.match(eklendi.content, /^✅ \*\*Survival\*\* \(`oyun\.ornek\.com`\) takibe alındı\.\n🟢 Sunucu şu an açık/);
    assert.match(eklendi.content, /`\/minecraft ayar kanal:` ile bir kanal seç/, 'kanal seçilmemişse nasıl seçileceği söylenir');
    assert.match((await calistir({ sunucu, alt: 'ekle', secenekler: { adres: 'http://kotu' } })).content, /^❌ Geçerli bir sunucu adresi/);
    await calistir({ sunucu, alt: 'ekle', secenekler: { adres: 'kapali.ornek.com' } });

    // Anlık durum: biri açık, biri kapalı
    const durum = await calistir({ sunucu, alt: 'durum' });
    const metin = durum.embeds[0].toJSON().description;
    assert.match(metin, /🟢 \*\*Survival\*\* · `oyun\.ornek\.com`\n4\/20 oyuncu · 1\.21 · 35 ms/);
    assert.match(metin, /⚫ \*\*kapali\.ornek\.com\*\* · `kapali\.ornek\.com`\nKapalı ya da ulaşılamıyor\./);
    assert.equal(sorgula.mock.callCount(), 2);
    assert.match((await calistir({ sunucu, alt: 'durum', secenekler: { sunucu: 'yok' } })).content, /Listede böyle bir Minecraft sunucusu yok/);

    // Sunucuya özel rol
    const rol = { id: 'mc', mentionable: true, toString: () => '<@&mc>' };
    assert.equal((await calistir({ sunucu, alt: 'rol', secenekler: { sunucu: 'oyun.ornek.com', rol } })).content, '✅ **Survival** açılınca <@&mc> etiketlenecek.');
    assert.match((await calistir({ sunucu, alt: 'rol', secenekler: { sunucu: 'oyun.ornek.com' } })).content, /`kaldir:Kendi rolünü kaldır`/);
    const kart = await calistir({ sunucu, alt: 'ayar' });
    assert.match(kart.embeds[0].toJSON().fields[0].value, /\*\*Survival\*\* · `oyun\.ornek\.com` → <@&mc>/);
    assert.equal((await calistir({ sunucu, alt: 'rol', secenekler: { sunucu: 'oyun.ornek.com', kaldir: 'rol' } })).content, '✅ **Survival** artık genel Minecraft rolünü kullanacak.');

    // Öneriler
    const oneri = etkilesim({ sunucu, secenekler: { odak: 'surv' } });
    await komut.autocomplete(oneri);
    assert.deepEqual(oneri.cevaplar[0].oneriler, [{ name: 'Survival · oyun.ornek.com', value: 'oyun.ornek.com' }]);

    assert.equal((await calistir({ sunucu, alt: 'cikar', secenekler: { sunucu: 'oyun.ornek.com' } })).content, '✅ **Survival** (`oyun.ornek.com`) takipten çıkarıldı.');
  } finally {
    ekle.mock.restore();
    sorgula.mock.restore();
  }
});

test('/minecraft ayar: kapanış bildirimi açılıp kapanır; deneme bildirimi kimseyi etiketlemez', async () => {
  const sunucu = 'komut-2';
  assert.match((await calistir({ sunucu, alt: 'ayar', secenekler: { kapanis: 'kapali' } })).content, /Yalnızca sunucu açılınca/);
  assert.equal(depo.ayarlariGetir(sunucu).minecraftKapanis, false);
  const kanal = { ...sahteKanal('mc'), permissionsFor: () => izinli(P.ViewChannel, P.SendMessages, P.EmbedLinks), guild: { members: { me: { id: 'bot' } } } };
  depo.ayarKaydet(sunucu, 'minecraftKanali', 'mc');
  depo.ayarKaydet(sunucu, 'minecraftRol', 'genel');
  const cevap = await calistir({ sunucu, alt: 'ayar', secenekler: { test: true }, kanallar: { mc: kanal } });
  assert.match(cevap.content, /deneme bildirimi gönderildi \(kimse etiketlenmedi\)/);
  assert.equal(cevap.flags, MessageFlags.Ephemeral);
  assert.deepEqual(kanal.gonderilen[0].allowedMentions, { parse: [] });
  assert.match(cevap.embeds[0].toJSON().description, /\*\*Kapanınca da haber ver:\*\* kapalı/);
});
