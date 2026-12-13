// Aralık 2026 düzeltmelerinin bağımsız incelemesinde bulunanlar için regresyon testleri (DENETIM_2026-12.md, bölüm 10)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

process.env.VERI_KLASORU = fs.mkdtempSync(path.join(os.tmpdir(), 'voyager-inceleme-'));

const { MessageFlags } = require('discord.js');
const baglanti = require('../src/baglanti');
const { sureCoz } = require('../src/hatirlatici');
const kilitModulu = require('../src/kilit');
const kilitKomutu = require('../src/commands/kilit');

test('VGR-34: görünen yazıdaki fazladan "]" gizli bağlantı denetimini atlatamaz', () => {
  for (const metin of [
    '[discord.com/gift]](https://evil.example)',
    '[discord.com]x](https://evil.example)',
    '[discord.com](https://evil.example)',
  ]) {
    const sonuc = baglanti.denetle(metin);
    assert.ok(sonuc, metin);
    assert.equal(sonuc.alan, 'evil.example', metin);
  }
  // Görünen yazı gerçekten gidilen siteyse bağlantı engellenmez
  assert.equal(baglanti.denetle('[discord.com]](https://discord.com/gift)'), null);
});

test('hatırlatıcı süresi büyük harfle ve Türkçe harflerle yazılabilir', () => {
  assert.equal(sureCoz('3 DAKIKA'), 3);
  assert.equal(sureCoz('3 DAKİKA'), 3);
  assert.equal(sureCoz('1G 2SA'), 1440 + 120);
  assert.equal(sureCoz('2 GÜN'), 2880);
  assert.equal(sureCoz('yarın'), null);
});

// Alt komutu verilen /kilit etkileşimi; kilitle/ac çağrıları kaydedilir
function kilitEtkilesimi(alt) {
  const cevaplar = [];
  return {
    cevaplar,
    guild: { id: `kilit-${alt}`, members: { me: { permissions: { has: () => true } } } },
    user: { tag: 'mod#0' },
    options: { getSubcommand: () => alt },
    reply: async (m) => cevaplar.push(m),
    deferReply: async () => {},
    editReply: async (m) => cevaplar.push(m),
  };
}

test('/kilit: eski alt komut adları da doğru işi yapar; tanınmayan ad kilidi açmaz', async (t) => {
  const cagrilar = [];
  t.mock.method(kilitModulu, 'kilitle', async () => (cagrilar.push('kilitle'), null));
  t.mock.method(kilitModulu, 'ac', async () => (cagrilar.push('ac'), null));
  t.mock.method(kilitModulu, 'kilitli', (id) => id.endsWith('bitir') || id.endsWith('-ac'));

  for (const [alt, beklenen] of [['baslat', 'kilitle'], ['kapat', 'kilitle'], ['bitir', 'ac'], ['ac', 'ac']]) {
    cagrilar.length = 0;
    await kilitKomutu.execute(kilitEtkilesimi(alt));
    assert.deepEqual(cagrilar, [beklenen], alt);
  }

  cagrilar.length = 0;
  const e = kilitEtkilesimi('bilinmeyen');
  await kilitKomutu.execute(e);
  assert.deepEqual(cagrilar, []);
  assert.equal(e.cevaplar[0].flags, MessageFlags.Ephemeral);
  assert.match(e.cevaplar[0].content, /Bilinmeyen işlem/);
});
