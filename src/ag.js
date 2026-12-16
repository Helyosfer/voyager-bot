// Dış servislere bağlanırken kullanılan ağ ayarları ve ağ hatalarının kayda yazılacak hali.
//
// Node bir adrese bağlanırken DNS'ten gelen IPv4 ve IPv6 adreslerini sırayla dener ("happy
// eyeballs"); her denemeye varsayılan olarak yalnızca 250 ms tanır, cevap gelmezse onu bırakıp
// sıradakine geçer. Bağlantı gecikmesi bazen 250 ms'yi aşan bir sunucuda IPv4 denemeleri yarıda
// kesilir; IPv6 çalışmıyorsa sıra oraya gelince istek takılır ve 10 sn sonra "fetch failed" ile
// düşer. Denemeye daha uzun süre tanınınca yavaş da olsa cevap veren IPv4 adresi kullanılır.
const net = require('node:net');

const DENEME_SURESI = 2_000;

function agAyarla() {
  net.setDefaultAutoSelectFamilyAttemptTimeout(DENEME_SURESI);
}

// fetch her bağlantı hatasında yalnızca "fetch failed" der; asıl sebep hata.cause içindedir
// (ör. UND_ERR_CONNECT_TIMEOUT, ECONNRESET, ENOTFOUND). Birden çok adres denendiyse sebep
// AggregateError olur, her adresin hatası errors[] içindedir.
function agHatasi(hata) {
  const parcalar = [hata?.message ?? String(hata)];
  const gorulen = new Set([hata]);
  let sebep = hata?.cause;
  while (sebep && !gorulen.has(sebep) && parcalar.length < 5) {
    gorulen.add(sebep);
    const kod = sebep.code ? `${sebep.code}: ` : '';
    const alt = Array.isArray(sebep.errors)
      ? ` [${sebep.errors.map((e) => [e.code, e.address && `${e.address}:${e.port}`].filter(Boolean).join(' ')).join(', ')}]`
      : '';
    parcalar.push(`${kod}${sebep.message || sebep.name || String(sebep)}${alt}`);
    sebep = sebep.cause;
  }
  return parcalar.join(' ← ');
}

// --- Herkese açık adres denetimi ---
// Adresi sunucu yöneticileri verir (haber kaynağı, Minecraft sunucusu), bağlantıyı bot kendi sunucusundan
// kurar. Botun bulunduğu makinenin iç servislerine ya da özel ağlara bağlantı kurdurulamasın diye
// yalnızca herkese açık adreslere bağlanılır.
const yasakli = new net.BlockList();
for (const [ag, onek] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
  // Belgeleme ağları ve eski 6to4 aktarıcısı
  ['192.0.2.0', 24], ['198.51.100.0', 24], ['203.0.113.0', 24], ['192.88.99.0', 24],
]) yasakli.addSubnet(ag, onek, 'ipv4');
for (const [ag, onek] of [
  ['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96],
  // İçine IPv4 adresi gömülen geçiş adresleri (NAT64, 6to4, Teredo): gömülü adres iç ağı
  // gösterebilir. Ayrıca belgeleme ve çöp ağları.
  ['64:ff9b:1::', 48], ['2002::', 16], ['2001::', 32], ['2001:db8::', 32], ['100::', 64],
  // Kullanımdan kalkmış ama bazı sistemlerde hâlâ yönlendirilebilen aralıklar: IPv4 uyumlu
  // adresler (::a.b.c.d, ::/127'yi de kapsar) ve eski site-local ağı
  ['::', 96], ['fec0::', 10],
]) {
  yasakli.addSubnet(ag, onek, 'ipv6');
}

function herkeseAcik(adres, aile) {
  if (aile === 6) {
    const esli = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(adres); // IPv4'ün IPv6 içine gömülmüş hali
    if (esli) return !yasakli.check(esli[1], 'ipv4');
    return !yasakli.check(adres, 'ipv6');
  }
  return !yasakli.check(adres, 'ipv4');
}

module.exports = { agAyarla, agHatasi, herkeseAcik, DENEME_SURESI };
