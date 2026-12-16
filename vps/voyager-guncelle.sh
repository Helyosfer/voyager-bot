#!/usr/bin/env bash
# voyager-deploy kullanıcısının gönderdiği kodu /opt/voyager'a alır ve botu yeniden başlatır.
# Gönderilen hiçbir şey root olarak çalıştırılmaz ya da npm'e root olarak verilmez; root yalnızca
# dosyaları taşır ve sahipliklerini düzeltir.
#
# Bu dosya depoda vps/voyager-guncelle.sh olarak durur (CI "bash -n" ve ShellCheck ile denetler);
# sunucuya vps/erisim-kur.sh kurar: /usr/local/sbin/voyager-guncelle, root:root, 755. Burada yapılan bir
# değişiklik gonder.sh ile sunucuya GİTMEZ; erisim-kur.sh'ın sunucuda yeniden çalıştırılması gerekir.
set -euo pipefail

KAYNAK=/home/voyager-deploy/voyager
HEDEF=/opt/voyager
ARA="$HEDEF/.bagimliliklar"
# Bağımlılıkları kuran birimin kullanıcısı (kur.sh oluşturur). Bot kullanıcısından ayrıdır: ele geçirilmiş
# bir bot, kurulum sürerken paketlerin arasına dosya koyamasın.
KURULUM_KULLANICISI=voyager-kurulum

# Aynı anda iki güncelleme (ya da kur.sh) aynı dosyalara dokunmasın
exec 9>/run/voyager-guncelle.kilit
if ! flock -n 9; then
  echo "Başka bir güncelleme sürüyor."
  exit 1
fi

# Kod klasörü root'a ait olmalı; bot ve deploy kullanıcıları içine dosya ya da sembolik bağ koyamaz.
# Eski kurulumlarda klasör bot kullanıcısınındı: kur.sh'ın son sürümü bunu düzeltir.
if [[ -L "$HEDEF" || "$(stat -c %u:%g "$HEDEF")" != 0:0 \
      || ! -f /etc/systemd/system/voyager-komutlar.service \
      || ! -f /etc/systemd/system/voyager-bagimliliklar.service ]]; then
  echo "$HEDEF eski düzende kurulu. Sunucuda önce kur.sh'ın son sürümü çalıştırılmalı: sudo bash kur.sh"
  exit 1
fi
# Eski kur.sh bağımlılık birimini bot kullanıcısıyla çalıştırıyordu. Birim ile bu betik aynı kullanıcıda
# anlaşmalı; yoksa kurulum ara klasöre yazamaz.
if ! id "$KURULUM_KULLANICISI" &>/dev/null \
    || ! grep -qx "User=$KURULUM_KULLANICISI" /etc/systemd/system/voyager-bagimliliklar.service; then
  echo "Bağımlılık birimi eski düzende (ayrı kurulum kullanıcısı yok)."
  echo "Sunucuda önce kur.sh'ın son sürümü çalıştırılmalı: sudo bash kur.sh"
  exit 1
fi
# Root aşağıda bu yollara yazar ya da onları okur; hiçbiri sembolik bağ olmamalı
for YOL in src package.json package-lock.json node_modules; do
  if [[ -L "$HEDEF/$YOL" ]]; then
    echo "$HEDEF/$YOL sembolik bağ; güncelleme durduruldu. Sunucunun incelenmesi gerekiyor."
    exit 1
  fi
done

# Gönderilenler önce yalnızca root'un girebildiği geçici klasöre alınır ve orada denetlenir; kaynak klasör
# deploy kullanıcısının elinde olduğu için doğrudan güvenilmez. Geçici klasör hedefle aynı dosya sisteminde
# durur: her şey yerine "mv" (rename) ile tek adımda geçer. rename hedefteki bir sembolik bağı izlemez,
# bağın kendisinin yerine geçer; "cp" ise hedefteki bağı izleyip bağın gösterdiği dosyaya yazar.
GECICI="$(mktemp -d "$HEDEF/.guncelleme.XXXXXX")"
trap 'rm -rf "$GECICI" "$ARA"' EXIT

# Kaynak klasörü root okumaz: deploy kullanıcısı kendi yetkisiyle bir tar arşivi üretir, root yalnızca
# arşivi okur. Böylece kaynakta bir sembolik bağ (kopya sırasında konan da) root'un okuyabildiği ama deploy
# kullanıcısının okuyamadığı bir dosyayı buraya taşıyamaz. Arşiv en fazla 512 MB olabilir (ulimit -f, KB).
if ! (ulimit -f 524288 && runuser -u voyager-deploy -- tar -C "$KAYNAK" -cf - src package.json package-lock.json) \
    > "$GECICI/paket.tar"; then
  echo "$KAYNAK içinden src/, package.json ve package-lock.json okunamadı. Hepsi gönderildi mi?"
  exit 1
fi
# Arşivde yalnızca bu üç yol ve yalnızca sıradan dosya ile klasör olabilir: sembolik bağ, sabit bağ ve özel
# dosya reddedilir. GNU tar ".." içeren ve mutlak yolları zaten açmaz. Listeler önce değişkene alınır:
# "grep -q" boruyu erken kapatırsa pipefail yüzünden denetim yanlışlıkla geçebilirdi.
YOLLAR="$(tar -tf "$GECICI/paket.tar")"
TURLER="$(tar -tvf "$GECICI/paket.tar" | cut -c1 | sort -u | tr -d '\n')"
if grep -Evq '^(src(/.*)?|package\.json|package-lock\.json)$' <<<"$YOLLAR" || [[ "$TURLER" =~ [^-d] ]]; then
  echo "Gönderilen dosyalar arasında sembolik bağ, beklenmeyen yol veya özel dosya var, reddedildi."
  exit 1
fi
mkdir "$GECICI/kod"
tar -C "$GECICI/kod" -xf "$GECICI/paket.tar" --no-same-owner --no-same-permissions
if [[ ! -d "$GECICI/kod/src" || ! -f "$GECICI/kod/package.json" || ! -f "$GECICI/kod/package-lock.json" ]]; then
  echo "$KAYNAK içinde src/, package.json veya package-lock.json yok."
  exit 1
fi
# Kod root'a ait kalır, bot kullanıcısı yalnızca okur
chmod -R u=rwX,go=rX "$GECICI/kod"

# Bağımlılıklar yalnızca kilit dosyası değiştiyse (ya da node_modules eski düzende bot kullanıcısına
# aitse) yeniden kurulur. Kurulumu kur.sh'ın tanımladığı voyager-bagimliliklar birimi yapar: ayrı bir
# kurulum kullanıcısıyla, servisle aynı kısıtlamalar altında, yalnızca ara klasöre yazarak. Ara klasöre
# bot kullanıcısı giremez (700, başka kullanıcının). Sonra kurulanlar root'a alınır; bot yalnızca okur.
OZET="$(sha256sum "$GECICI/kod/package-lock.json" | cut -d' ' -f1)"
KUR=1
if [[ -d "$HEDEF/node_modules" && "$(stat -c %u "$HEDEF/node_modules")" == 0 \
      && -f "$HEDEF/node_modules/.kilit-ozeti" && ! -L "$HEDEF/node_modules/.kilit-ozeti" ]]; then
  if [[ "$(cat "$HEDEF/node_modules/.kilit-ozeti")" == "$OZET" ]]; then
    KUR=0
  fi
fi

# Tek seferlik bir birimi çalıştırır ve bu çalışmanın kayıtlarını gösterir
birimi_calistir() {
  local durum=0
  systemctl start "$1" || durum=$?
  journalctl --sync 2>/dev/null || true
  journalctl --no-pager -o cat _SYSTEMD_INVOCATION_ID="$(systemctl show -p InvocationID --value "$1")" || true
  return "$durum"
}

if (( KUR )); then
  rm -rf "$ARA"
  install -d -m 700 -o "$KURULUM_KULLANICISI" -g "$KURULUM_KULLANICISI" "$ARA"
  install -m 644 "$GECICI/kod/package.json" "$GECICI/kod/package-lock.json" "$ARA/"
  if ! birimi_calistir voyager-bagimliliklar.service; then
    echo "Bağımlılıklar kurulamadı; hiçbir şey değiştirilmedi."
    exit 1
  fi
  # Birim bittiği için kurulum kullanıcısının çalışan süreci kalmadı (bu kullanıcıyla başka hiçbir şey
  # çalışmaz); önce klasörün kendisi root'a alınır ki içindekiler artık değiştirilemesin
  chown root:root "$ARA"
  chmod 700 "$ARA"
  if [[ -L "$ARA/node_modules" || ! -d "$ARA/node_modules" ]]; then
    echo "Bağımlılık kurulumu node_modules klasörü üretmedi."
    exit 1
  fi
  chown -hR root:root "$ARA/node_modules"
  if [[ -n "$(find "$ARA/node_modules" ! -type f ! -type d ! -type l -print -quit)" ]]; then
    echo "Kurulan bağımlılıklar arasında özel dosya var, reddedildi."
    exit 1
  fi
  # npm paket arşivindeki izin bitlerini korur; setuid gibi bitler ve başkalarına yazma izni kalmasın
  chmod -R u-s,g-s,go-w,go+rX "$ARA/node_modules"
  rm -f "$ARA/node_modules/.kilit-ozeti"
  echo "$OZET" > "$ARA/node_modules/.kilit-ozeti"
fi

# Yerine taşı. Klasör dolu bir klasörün üzerine taşınamaz: eskisi geçici klasöre alınır, çıkışta silinir.
mv -fT "$GECICI/kod/package.json" "$HEDEF/package.json"
mv -fT "$GECICI/kod/package-lock.json" "$HEDEF/package-lock.json"
if [[ -e "$HEDEF/src" ]]; then
  mv -T "$HEDEF/src" "$GECICI/eski-src"
fi
mv -T "$GECICI/kod/src" "$HEDEF/src"
if (( KUR )); then
  if [[ -e "$HEDEF/node_modules" ]]; then
    mv -T "$HEDEF/node_modules" "$GECICI/eski-node_modules"
  fi
  mv -T "$ARA/node_modules" "$HEDEF/node_modules"
fi

# Gönderilen kod root ya da kısıtsız bir kullanıcı olarak çalıştırılmaz; package.json betiklerine de
# güvenilmez. Komut yükleyici servisle aynı kısıtlamalarla çalışır (voyager-komutlar birimi, kur.sh).
if ! birimi_calistir voyager-komutlar.service; then
  echo "Komutlar yüklenemedi; bot yeniden başlatılmadı."
  exit 1
fi
# Bot daha önce çökme döngüsüne girip durdurulmuşsa (kur.sh'taki StartLimit ayarı) sayaç sıfırlanır;
# yoksa yeniden başlatma "start-limit-hit" ile reddedilir.
systemctl reset-failed voyager 2>/dev/null || true
systemctl restart voyager
sleep 3
systemctl --no-pager --lines=10 status voyager
