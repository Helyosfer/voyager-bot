// /yardim panelindeki işlemlerin adları: bölümün "Hemen yap" menüsünde ve komut sayfasının
// altındaki düğmelerde bu adlar görünür. Anahtar "komut" ya da "komut alt" biçimindedir.
//
// yetki: komutun kendi yetkisi dışında bu alt komutun ayrıca istediği yetki (ör. 'ManageGuild'). Yetkisi
//   olmayan üyeye işlem gösterilmez; uydurma bir düğmeyle de çalıştırılamaz.
// tehlikeli: geri alınması zor işlem; düğmesi kırmızı olur. Seçeneği yoksa (doğrudan çalışıyorsa)
//   çalıştırmadan önce bir kez onay sorulur. Seçeneği olanlarda formu doldurup göndermek onay sayılır.
//
// Testler, buradaki her anahtarın gerçek bir komuta ait olduğunu ve panelden çalışabilen her komutun
// burada bir adı olduğunu denetler.
module.exports = {
  // --- Genel ---
  sor: { simge: '💬', ad: 'Yapay zekâya soru sor' },
  ozetle: { simge: '📝', ad: 'Kanalı özetle' },
  'hatirlat kur': { simge: '⏰', ad: 'Hatırlatıcı kur' },
  'hatirlat liste': { simge: '🗒️', ad: 'Hatırlatıcılarını gör' },
  'hatirlat iptal': { simge: '✖️', ad: 'Hatırlatıcı iptal et' },

  // --- Moderasyon ---
  'uyari ver': { simge: '⚠️', ad: 'Uyarı ver' },
  'uyari liste': { simge: '📋', ad: 'Üyenin uyarılarını gör' },
  'uyari sil': { simge: '🗑️', ad: 'Uyarı sil' },
  'uyari kural': { simge: '⚙️', ad: 'Otomatik uyarı kuralları', yetki: 'ManageGuild' },
  sustur: { simge: '🔇', ad: 'Sustur / susturmayı kaldır' },
  kick: { simge: '👢', ad: 'Sunucudan at', tehlikeli: true },
  ban: { simge: '🔨', ad: 'Yasakla', tehlikeli: true },
  unban: { simge: '🕊️', ad: 'Yasağı kaldır' },
  temizle: { simge: '🧹', ad: 'Mesajları toplu sil', tehlikeli: true },

  // --- Güvenlik ---
  'koruma filtre': { simge: '🛡️', ad: 'Filtreyi aç / kapat' },
  'koruma kelime': { simge: '🤬', ad: 'Yasaklı kelime ekle / çıkar' },
  'koruma alan': { simge: '🔗', ad: 'Bağlantı alanı engelle / izin ver' },
  'koruma goster': { simge: '📋', ad: 'Koruma ayarlarını gör' },
  'kilit baslat': { simge: '🔒', ad: 'Sunucuyu kilitle', tehlikeli: true },
  'kilit bitir': { simge: '🔓', ad: 'Kilidi kaldır' },

  // --- Bildirimler ---
  'oyun ayar': { simge: '🎮', ad: 'Oyun fırsatı kanalı ve rolü' },
  'oyun bedava': { simge: '🆓', ad: 'Bedava oyun ayarları' },
  'oyun indirim': { simge: '🏷️', ad: 'İndirim ayarları' },
  'oyun simdi': { simge: '🎁', ad: 'Fırsatları şimdi gönder' },
  'yayin ayar': { simge: '📺', ad: 'Yayın bildirimi ayarları' },
  'yayin rol': { simge: '🏷️', ad: 'Yayıncıya özel rol' },
  'yayin ekle': { simge: '➕', ad: 'Yayıncı ekle' },
  'yayin cikar': { simge: '➖', ad: 'Yayıncı çıkar' },
  'haber ayar': { simge: '📰', ad: 'Haber bildirimi ayarları' },
  'haber rol': { simge: '🏷️', ad: 'Kaynağa özel rol' },
  'haber ekle': { simge: '➕', ad: 'Haber kaynağı ekle' },
  'haber cikar': { simge: '➖', ad: 'Haber kaynağı çıkar' },
  'instagram ayar': { simge: '📸', ad: 'Instagram bildirimi ayarları' },
  'instagram rol': { simge: '🏷️', ad: 'Hesaba özel rol' },
  'instagram ekle': { simge: '➕', ad: 'Instagram hesabı ekle' },
  'instagram cikar': { simge: '➖', ad: 'Instagram hesabı çıkar' },
  'minecraft ekle': { simge: '⛏️', ad: 'Minecraft sunucusu ekle' },
  'minecraft cikar': { simge: '➖', ad: 'Minecraft sunucusu çıkar' },
  'minecraft ayar': { simge: '⚙️', ad: 'Minecraft bildirimi ayarları' },
  'minecraft rol': { simge: '🏷️', ad: 'Minecraft sunucusuna özel rol' },
  'minecraft durum': { simge: '📊', ad: 'Minecraft sunucuları şu an açık mı?' },

  // --- Topluluk ---
  'seviye goster': { simge: '📊', ad: 'Seviyeni gör' },
  'seviye siralama': { simge: '🏆', ad: 'Seviye sıralaması' },
  'seviye ayar': { simge: '⚙️', ad: 'Seviye sistemi ayarları', yetki: 'ManageGuild' },
  'seviye odul': { simge: '🎁', ad: 'Seviye ödül rolü', yetki: 'ManageGuild' },
  'seviye sifirla': { simge: '♻️', ad: 'Seviyeyi sıfırla', yetki: 'ManageGuild', tehlikeli: true },
  'cekilis baslat': { simge: '🎉', ad: 'Çekiliş başlat' },
  'cekilis bitir': { simge: '🏁', ad: 'Çekilişi hemen bitir' },
  'cekilis yeniden': { simge: '🔁', ad: 'Kazananı yeniden çek' },
  'cekilis iptal': { simge: '✖️', ad: 'Çekilişi iptal et', tehlikeli: true },
  rolmenu: { simge: '🎭', ad: 'Rol menüsü kur' },

  // --- Sunucu ayarları ---
  'ayarla gunluk': { simge: '📜', ad: 'Log kanalı' },
  'ayarla hosgeldin': { simge: '👋', ad: 'Hoş geldin mesajı ve oto rol' },
  'ayarla ozet': { simge: '📝', ad: 'Kanal özetini aç / kapat' },
  'ayarla goster': { simge: '📋', ad: 'Genel bakış ve eksik izinler' },
  sunucukur: { simge: '🏗️', ad: 'Hazır sunucu kurulumu' },
  sunucusil: { simge: '🧹', ad: 'Kurulumu sil', tehlikeli: true },
};
