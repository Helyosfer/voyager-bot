#!/usr/bin/env bash
# Botun data/ klasörünü (ayarlar, uyarılar, seviyeler, yayın gizli değerleri) tek bir arşive yedekler.
# kur.sh bunu /usr/local/sbin/voyager-yedek olarak kurar ve voyager-yedek.timer ile her gün çalıştırır.
# Elle çalıştırmak için: sudo systemctl start voyager-yedek   (ya da: sudo /usr/local/sbin/voyager-yedek)
#
# - Yedek klasörüne yalnızca root girebilir (700), arşivler 600'dür: içlerinde gizli değerler vardır.
# - En yeni ADET arşiv tutulur, eskileri silinir.
# - Yedekler botla aynı diskte durur: yanlışlıkla silmeye ve bozulan dosyaya karşı korur, diskin ya da
#   sunucunun kaybına karşı korumaz. Arada bir başka bir yere kopyala.
#
# Geri yükleme (root):
#   systemctl stop voyager
#   tar -C /opt/voyager -xzf /var/backups/voyager/data-TARIH.tar.gz   # arşivdeki sahiplik ve izinlerle açılır
#   systemctl start voyager
#
# Kullanım: voyager-yedek [kaynak-klasör] [yedek-klasörü] [tutulacak-adet]
set -euo pipefail

KAYNAK="${1:-/opt/voyager/data}"
HEDEF="${2:-/var/backups/voyager}"
ADET="${3:-14}"

if [[ $EUID -ne 0 ]]; then
  echo "Bu betik root olarak çalıştırılmalı."
  exit 1
fi
if [[ ! "$ADET" =~ ^[1-9][0-9]{0,3}$ ]]; then
  echo "Tutulacak yedek sayısı geçersiz: $ADET"
  exit 1
fi
# Kaynak bot kullanıcısının elindedir; klasörün kendisi bağ olmamalı. İçindeki bağlar sorun değildir:
# tar bağı izlemez, bağ olarak kaydeder (root'un okuyabildiği başka bir dosya arşive girmez).
if [[ -L "$KAYNAK" || ! -d "$KAYNAK" ]]; then
  echo "$KAYNAK yok ya da sembolik bağ; yedek alınmadı."
  exit 1
fi
if [[ -L "$HEDEF" ]]; then
  echo "$HEDEF sembolik bağ; yedek alınmadı."
  exit 1
fi

umask 077
install -d -m 700 -o root -g root "$HEDEF"

# Önce yarım adıyla yazılır, sağlaması yapılınca yerine taşınır: yarıda kesilen bir yedek, sağlam görünen
# bir arşiv bırakmaz. Arşiv en fazla 1 GB olabilir (ulimit -f, KB): bot data/'yı şişirse bile disk dolmaz.
GECICI="$(mktemp "$HEDEF/.yarim.XXXXXX")"
trap 'rm -f "$GECICI"' EXIT

DURUM=0
# ulimit ayarlanamazsa 3 ile çıkılır: tar'ın "dosya değişti" anlamına gelen 1'iyle karışmasın
(ulimit -f 1048576 || exit 3; tar -C "$(dirname "$KAYNAK")" -czf "$GECICI" -- "$(basename "$KAYNAK")") || DURUM=$?
# tar 1 döndürürse arşiv tamamdır ama okurken bir dosya değişmiştir: bot çalışırken beklenen bir durum
# (bot dosyaları geçici ada yazıp yerine taşır; yarım dosya arşive girmez). 2 ve üstü gerçek hatadır.
if (( DURUM > 1 )); then
  echo "Yedek alınamadı (tar: $DURUM)."
  exit 1
fi
if (( DURUM == 1 )); then
  echo "Not: yedek sırasında bir dosya değişti; arşiv yine de tamamlandı."
fi
# Arşiv baştan sona okunabiliyor mu?
if ! tar -tzf "$GECICI" >/dev/null; then
  echo "Yedek arşivi okunamadı; saklanmadı."
  exit 1
fi

AD="data-$(date +%Y%m%d-%H%M%S).tar.gz"
chmod 600 "$GECICI"
mv -fT "$GECICI" "$HEDEF/$AD"
trap - EXIT
echo "Yedek alındı: $HEDEF/$AD ($(du -h "$HEDEF/$AD" | cut -f1))"

# Eskileri sil: adlar tarihe göre sıralanır, en yeni ADET tanesi kalır. Yalnızca bu betiğin adlandırdığı
# sıradan dosyalara dokunulur.
mapfile -t ESKILER < <(find "$HEDEF" -maxdepth 1 -type f -name 'data-*.tar.gz' -printf '%f\n' | sort -r | tail -n +"$((ADET + 1))")
if (( ${#ESKILER[@]} > 0 )); then
  for ESKI in "${ESKILER[@]}"; do
    rm -f -- "$HEDEF/$ESKI"
  done
  echo "Silinen eski yedek: ${#ESKILER[@]}"
fi
