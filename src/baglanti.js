// Zararlı bağlantı denetimi (/koruma filtre tur:bağlantı): mesajdaki bağlantıların alan adlarına bakar.
// Hiçbir bağlantı açılmaz, dışarıya da gönderilmez; karar yalnızca adresin kendisine bakılarak verilir.
//
// Yakalananlar:
// - Bilinen sitelerin taklitleri: harf benzerliği (dlscord, steamcommunlty, Kiril "о"), tek harf
//   oynatma (dicsord), "discord-nitro" gibi marka + hediye kelimesi, steamcommunity.com.kotu.ru gibi
//   gerçek adresi alt alan adına gizleme
// - Yanıltıcı bağlantılar: [discord.com](https://kotu.site) ve https://discord.com@kotu.site
// - Bedava Nitro / hediye alanları (free-nitro.xyz)
// - İsteğe bağlı: kısaltılmış bağlantılar (bit.ly vb.) ve sunucunun kendi engellediği alanlar
//
// Meşru siteler yakalanmasın diye kurallar bilerek dar tutuldu: markanın adını taşıyan ama hediye
// kelimesi içermeyen siteler (discordbotlist.com, discord.js.org) yakalanmaz. Yanlış alarm olursa
// sunucu o alanı /koruma alan ile izin listesine ekler.
const { domainToUnicode } = require('node:url');

// Resmî alanlar ve alt alan adları güvenlidir
const MARKALAR = [
  { ad: 'Discord', kelime: 'discord', alanlar: ['discord.com', 'discord.gg', 'discord.gift', 'discord.media', 'discord.new', 'discord.dev', 'discord.co', 'discord.me', 'discordapp.com', 'discordapp.net', 'discordstatus.com', 'dis.gd'] },
  { ad: 'Steam', kelime: 'steamcommunity', alanlar: ['steamcommunity.com', 'steampowered.com', 'steamstatic.com', 'steamgames.com', 'steam.tv', 's.team'] },
  { ad: 'Steam', kelime: 'steampowered', alanlar: ['steampowered.com'] },
  { ad: 'Epic Games', kelime: 'epicgames', alanlar: ['epicgames.com', 'unrealengine.com'] },
  { ad: 'Roblox', kelime: 'roblox', alanlar: ['roblox.com', 'rbxcdn.com'] },
  { ad: 'Twitch', kelime: 'twitch', alanlar: ['twitch.tv'] },
];
const RESMI = MARKALAR.flatMap((m) => m.alanlar);

// Dolandırıcılık alanlarında markanın yanına eklenen kelimeler
const HEDIYE = ['nitro', 'gift', 'free', 'claim', 'drop', 'promo', 'bonus', 'giveaway', 'reward', 'hediye', 'bedava', 'cekilis'];

// Markaya bir harf uzaklıktaki gerçek kelimeler ve bilinen siteler; taklit sayılmaz
const ZARARSIZ = new Set(['discard', 'discos', 'discords']);

const KISALTICILAR = [
  'bit.ly', 'tinyurl.com', 'cutt.ly', 'is.gd', 'v.gd', 'shorturl.at', 'rb.gy', 'tiny.cc', 'ow.ly', 't.ly', 'rebrand.ly',
  's.id', 'goo.su', 'clck.ru', 'shorturl.asia', 'bl.ink', 'short.io', 'tny.im', 'u.to', 'qr.ae', 'lnkd.in', 'adf.ly', 'shorte.st',
];

// Birbirine benzeyen harfler aynı iskelete indirgenir: "dlscord", "disc0rd", "dіscord" (Kiril і) → "discord"
const BENZER = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', ԁ: 'd', ӏ: 'l', ɡ: 'g', ı: 'i', ο: 'o', α: 'a', ν: 'v', τ: 't', κ: 'k', ρ: 'p',
  0: 'o', 1: 'l', 3: 'e', 4: 'a', 5: 's', 7: 't',
};
function iskelet(metin) {
  return metin
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/./gu, (k) => BENZER[k] ?? k)
    .replace(/[^a-z]/g, '')
    .replace(/rn/g, 'm')
    .replace(/vv/g, 'w')
    .replace(/cl/g, 'd')
    .replace(/l/g, 'i');
}

// İki metin arasındaki düzenleme uzaklığı (ekleme, silme, değiştirme, yan yana iki harfin yer değiştirmesi)
function uzaklik(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

const altAlanMi = (alan, liste) => liste.some((d) => alan === d || alan.endsWith(`.${d}`));

// Alanın kayıtlı (satın alınan) kısmının adı: "kotu.com.tr" → "kotu", "a.b.kotu.ru" → "kotu"
const IKILI_UZANTI = new Set(['com', 'net', 'org', 'co', 'gov', 'edu', 'gen', 'web', 'biz', 'bel', 'k12']);
function kayitliAd(parcalar) {
  const n = parcalar.length;
  if (n >= 3 && parcalar[n - 1].length === 2 && IKILI_UZANTI.has(parcalar[n - 2])) return n - 3;
  return n - 2;
}

// Bir alanı inceler; zararlıysa sebebini döndürür, değilse null
function alanSebebi(alan) {
  if (altAlanMi(alan, RESMI)) return null;
  const unicode = domainToUnicode(alan) || alan;
  const parcalar = unicode.split('.');
  if (parcalar.length < 2) return null;
  const kayitli = kayitliAd(parcalar);
  const hediyeVar = parcalar.some((p) => HEDIYE.some((h) => iskelet(p).includes(iskelet(h))));

  // Gerçek adresi alt alan adına gizleme: steamcommunity.com.kotu.ru
  const gizlenen = RESMI.find((d) => alan.startsWith(`${d}.`) || alan.includes(`.${d}.`));
  if (gizlenen) return `Gerçek bir adresi (${gizlenen}) taklit eden alan`;

  for (const marka of MARKALAR) {
    const mIskelet = iskelet(marka.kelime);
    for (const [i, parca] of parcalar.entries()) {
      if (i === parcalar.length - 1) continue; // Uzantı (.com, .ru)
      const pIskelet = iskelet(parca);
      if (!pIskelet || ZARARSIZ.has(parca)) continue;
      // Harf benzerliğiyle ya da bir harf oynatılarak yazılmış marka adı
      const benzer = pIskelet === mIskelet || (mIskelet.length >= 7 && uzaklik(pIskelet, mIskelet) <= 1);
      if (parca !== marka.kelime && benzer) return `${marka.ad} sitesini taklit eden alan`;
      // Marka adı ya kayıtlı adın kendisi (discord.ru), ya da yanında hediye kelimesi var (discord-nitro.com)
      if (pIskelet.includes(mIskelet) && ((i === kayitli && parca === marka.kelime) || hediyeVar)) return `${marka.ad} sitesini taklit eden alan`;
    }
  }

  const nitro = parcalar.some((p) => {
    const s = iskelet(p);
    return s.includes('nitro') && HEDIYE.some((h) => h !== 'nitro' && s.includes(iskelet(h)));
  });
  if (nitro) return 'Bedava Nitro ya da hediye dolandırıcılığı';
  return null;
}

// Metindeki tıklanabilir bağlantılar. Dönen her öğe: { adres, alan, kullanici, gorunen }
// gorunen: [yazı](adres) biçiminde gizli bağlantının görünen yazısı
const ADRES = /https?:\/\/[^\s<>"'`)\]]+/gi;
// Gizli bağlantının hedefi: "](" ve ardından (isteğe bağlı boşluk ve "<" ile) gelen adres
const GIZLI_HEDEF = /\]\(\s*<?(?=https?:\/\/)/gi;
const GORUNEN_SINIRI = 200;

// "](" öncesindeki görünen yazı: kapanan köşeli parantezin eşi geriye doğru aranır (iç içe [] sayılır)
function gorunenYazi(metin, kapanis) {
  let derinlik = 0;
  for (let i = kapanis - 1; i >= 0 && kapanis - i <= GORUNEN_SINIRI + 1; i--) {
    if (metin[i] === ']') derinlik++;
    else if (metin[i] === '[' && derinlik-- === 0) return metin.slice(i + 1, kapanis) || null;
  }
  // Eşi bulunamadı: görünen yazıda fazladan bir "]" var ([discord.com/gift]](kotu.site)). Discord bunu yine
  // bağlantı olarak gösterebildiği için en yakın "[" görünen yazının başı sayılır; yoksa denetim atlanırdı.
  const bas = metin.lastIndexOf('[', kapanis - 1);
  return bas >= 0 && kapanis - bas <= GORUNEN_SINIRI + 1 ? metin.slice(bas + 1, kapanis) || null : null;
}

function baglantilar(metin) {
  // Gizli bağlantılar adresin metindeki KONUMUYLA eşleştirilir. Adresin yazımı karşılaştırılmaz: hedefte
  // tırnak, ters tırnak ya da "]" olunca iki ayrı düzenli ifadenin yakaladığı adres farklı olur ve
  // "görünen ile gidilen farklı" kuralı atlatılırdı (VGR-34).
  const gorunenler = new Map();
  for (const e of metin.matchAll(GIZLI_HEDEF)) {
    const gorunen = gorunenYazi(metin, e.index);
    if (gorunen) gorunenler.set(e.index + e[0].length, gorunen);
  }
  const sonuc = [];
  for (const e of metin.matchAll(ADRES)) {
    const adres = e[0];
    let url;
    try {
      url = new URL(adres);
    } catch {
      continue;
    }
    const alan = url.hostname.toLowerCase().replace(/\.$/, '');
    if (!alan) continue;
    // Bozuk kodlanmış kullanıcı adı ("https://%@x") URIError fırlatır; tek bir adres bütün mesajın
    // denetimini durdurmasın diye ham hali kullanılır (VGR-33)
    let kullanici = url.username;
    try {
      kullanici = decodeURIComponent(kullanici);
    } catch {
      // Ham hali kalır
    }
    sonuc.push({ adres, alan, kullanici, gorunen: gorunenler.get(e.index) ?? null });
  }
  return sonuc;
}

const ALAN_YAZISI = /(?:[a-z0-9-]+\.)+[a-z]{2,}/i;

// Gizli bağlantının görünen yazısı bir adres gibi mi? Öyleyse alan adını döndürür. "README.md" ya da
// "sürüm 1.2" gibi yazılar adres sayılmasın diye yazının tamamı adres olmalı; http(s):// ya da www.
// ile başlamıyorsa uzantı bilinen bir uzantı olmalı.
const BILINEN_UZANTI = new Set(['com', 'net', 'org', 'gg', 'gift', 'tv', 'io', 'me', 'co', 'ru', 'xyz', 'site', 'link', 'app', 'tr']);
function gorunenAlan(yazi) {
  // Görünen yazıdaki biçimlendirme (**kalın**, `kod`, ||spoiler||, iç içe []) ve görünmez karakterler
  // Discord'da görünmez; adres onlarsız karşılaştırılır (VGR-34)
  // görünmez; adres onlarsız karşılaştırılır (VGR-34). Köşeli parantez boşluğa çevrilir: "discord.com]x"
  // gibi bir yazıda alan adı "discord.comx"e dönüşmesin. Görünen yazının herhangi bir sözcüğü adres gibiyse
  // o alınır ("Nitro: discord.com/gift" de yanıltıcıdır).
  const sade = yazi.replace(/[\[\]]/g, ' ').replace(/[*_~`|\\\u200b-\u200d\u2060\ufeff]/g, '').trim();
  for (const sozcuk of sade.split(/\s+/)) {
    const eslesme = sozcuk.match(/^(https?:\/\/)?(www\.)?((?:[a-z0-9-]+\.)+([a-z]{2,}))(?:[/?#]\S*)?$/i);
    if (!eslesme) continue;
    const [, sema, www, alan, uzanti] = eslesme;
    if (sema || www || BILINEN_UZANTI.has(uzanti.toLowerCase())) return alan.toLowerCase();
  }
  return null;
}
const wwwsuz = (alan) => alan.replace(/^www\./, '');
const ayniSite = (a, b) => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);

// Mesajdaki ilk zararlı bağlantıyı { alan, sebep } olarak döndürür, yoksa null.
// secenekler: { kisaltici: bool, engel: [alan], izin: [alan] }
function denetle(metin, { kisaltici = false, engel = [], izin = [] } = {}) {
  for (const b of baglantilar(metin)) {
    // Her adres ayrı denetlenir: birinin beklenmedik hatası ötekilerin denetimini durdurmaz (VGR-33)
    try {
      const bulgu = adresiDenetle(b, { kisaltici, engel, izin });
      if (bulgu) return bulgu;
    } catch (hata) {
      console.error('Bağlantı denetlenemedi:', hata.message);
    }
  }
  return null;
}

function adresiDenetle(b, { kisaltici, engel, izin }) {
  if (altAlanMi(b.alan, izin)) return null;
  if (altAlanMi(b.alan, engel)) return { alan: b.alan, sebep: 'Sunucunun engellediği alan' };
  // https://discord.com@kotu.site: tarayıcı kotu.site'ye gider
  if (ALAN_YAZISI.test(b.kullanici)) return { alan: b.alan, sebep: 'Başka bir sitenin adını gizleyen bağlantı' };
  // [discord.com](https://kotu.site): görünen adresle gidilen adres farklı
  const gorunen = b.gorunen && gorunenAlan(b.gorunen);
  if (gorunen && !ayniSite(wwwsuz(gorunen), wwwsuz(b.alan))) {
    return { alan: b.alan, sebep: `Görünen adresle (${gorunen}) gittiği adres farklı bağlantı` };
  }
  const sebep = alanSebebi(b.alan);
  if (sebep) return { alan: b.alan, sebep };
  if (kisaltici && altAlanMi(b.alan, KISALTICILAR)) return { alan: b.alan, sebep: 'Kısaltılmış bağlantı (gittiği yer görünmüyor)' };
  return null;
}

// /koruma alan için: "https://Kotu.site/x" ya da "kotu.site" → "kotu.site". Geçersizse null.
function alanBicimi(girdi) {
  try {
    const alan = new URL(/^[a-z]+:\/\//i.test(girdi.trim()) ? girdi.trim() : `http://${girdi.trim()}`).hostname.toLowerCase().replace(/\.$/, '');
    return /^(?:[a-z0-9-]+\.)+[a-z0-9-]{2,}$/.test(alan) ? alan : null;
  } catch {
    return null;
  }
}

module.exports = { denetle, alanSebebi, alanBicimi, baglantilar, iskelet };
