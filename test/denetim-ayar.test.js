// Aralık 2026 denetiminin KD-11 ve KD-26 düzeltmelerinin testleri (DENETIM_2026-12.md):
// bir ayarı kaldırmanın tek bir yolu olması ("kaldir" seçeneği) ve kalabalık ayar alt komutlarının bölünmesi.
// Çalıştırmak için: npm test
//
// Bot başlatılmaz, Discord'a bağlanılmaz, hiçbir şey ağa çıkmaz.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const VERI = fs.mkdtempSync(path.join(os.tmpdir(), 'voyager-denetim-ayar-'));
process.env.VERI_KLASORU = VERI;
after(() => fs.rmSync(VERI, { recursive: true, force: true }));

const { ApplicationCommandOptionType: T } = require('discord.js');

const KOMUTLAR = path.join(__dirname, '..', 'src', 'commands');
const komutlar = fs
  .readdirSync(KOMUTLAR)
  .filter((d) => d.endsWith('.js'))
  .map((d) => require(path.join(KOMUTLAR, d)).data.toJSON());

// Her alt komut (alt komutu olmayan komutta komutun kendisi): { ad, secenekler }
const altKomutlar = komutlar.flatMap((k) => {
  const altlar = (k.options ?? []).filter((o) => o.type === T.Subcommand);
  return altlar.length ? altlar.map((a) => ({ ad: `/${k.name} ${a.name}`, secenekler: a.options ?? [] })) : [{ ad: `/${k.name}`, secenekler: k.options ?? [] }];
});

test('KD-11: ayar kaldırmak her yerde aynı "kaldir" seçeneğiyle; boş bırakılan seçenek hiçbir şeyi kaldırmaz', () => {
  const kaldirlar = altKomutlar.flatMap(({ ad, secenekler }) => secenekler.filter((o) => o.name === 'kaldir').map((o) => ({ ad, o })));
  assert.ok(kaldirlar.length >= 12, `${kaldirlar.length} kaldir seçeneği`);
  for (const { ad, o } of kaldirlar) {
    assert.equal(o.type, T.String, ad);
    assert.ok(o.description.startsWith('Bir ayarı kaldırır'), `${ad}: ${o.description}`);
    assert.ok(o.choices?.length, `${ad}: neyin kaldırılacağı seçilir`);
    assert.ok(!o.required, ad);
  }
  // Eski yollar artık yok: ayrı bir sıfırlama alt komutu, işlem seçeneğinde "kaldır", "boş bırakırsan kaldırır"
  assert.ok(!altKomutlar.some(({ ad }) => ad === '/ayarla sifirla'));
  for (const { ad, secenekler } of altKomutlar) {
    for (const o of secenekler) {
      assert.ok(!(o.choices ?? []).some((c) => c.name === 'Kuralı kaldır'), `${ad} ${o.name}`);
      assert.doesNotMatch(o.description, /boş:? .*kaldır|boş bırakırsan.*kaldır/i, `${ad} ${o.name}`);
    }
  }
  // Ayarı olan her alt komutta kaldırma yolu var
  const kaldirAdlari = new Set(kaldirlar.map((k) => k.ad));
  for (const ad of ['/ayarla gunluk', '/ayarla hosgeldin', '/seviye ayar', '/seviye odul', '/uyari kural', '/oyun ayar', '/yayin ayar', '/yayin rol', '/haber ayar', '/haber rol', '/instagram ayar', '/instagram rol', '/minecraft ayar', '/minecraft rol']) {
    assert.ok(kaldirAdlari.has(ad), ad);
  }
});

test('KD-26: ayar alt komutları kalabalık değil; kaynak, yayıncı ve hesap rolü kendi alt komutunda', () => {
  for (const { ad, secenekler } of altKomutlar.filter((a) => / (ayar|bedava|indirim|rol|gunluk|hosgeldin|filtre)$/.test(a.ad))) {
    assert.ok(secenekler.length <= 5, `${ad}: ${secenekler.length} seçenek`);
  }
  const secenekAdlari = (ad) => altKomutlar.find((a) => a.ad === ad).secenekler.map((o) => o.name);
  assert.deepEqual(secenekAdlari('/oyun ayar'), ['kanal', 'rol', 'everyone', 'kaldir']);
  assert.deepEqual(secenekAdlari('/oyun bedava'), ['durum', 'magaza']);
  assert.deepEqual(secenekAdlari('/oyun indirim'), ['durum', 'magaza', 'en-az-yuzde']);
  assert.deepEqual(secenekAdlari('/yayin rol'), ['yayinci', 'rol', 'kaldir', 'platform']);
  assert.deepEqual(secenekAdlari('/haber rol'), ['kaynak', 'rol', 'kaldir']);
  assert.deepEqual(secenekAdlari('/instagram rol'), ['hesap', 'rol', 'kaldir']);
  for (const ad of ['/yayin ayar', '/haber ayar', '/instagram ayar']) {
    assert.ok(!secenekAdlari(ad).some((s) => ['yayinci', 'kaynak', 'hesap', 'platform'].includes(s)), ad);
  }
  // Yayıncı, kaynak ve hesap seçmek zorunlu; yazarken öneri gelir
  for (const [ad, secenek] of [['/yayin rol', 'yayinci'], ['/haber rol', 'kaynak'], ['/instagram rol', 'hesap']]) {
    const o = altKomutlar.find((a) => a.ad === ad).secenekler.find((s) => s.name === secenek);
    assert.ok(o.required && o.autocomplete, ad);
  }
});
