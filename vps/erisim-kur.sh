#!/usr/bin/env bash
# Botu uzaktan güncellemek için VPS'te kısıtlı bir kullanıcı kurar.
# Bu kullanıcı yalnızca SSH anahtarıyla girer ve root olarak tek bir şey
# çalıştırabilir: /usr/local/sbin/voyager-guncelle
#
# Sunucuya iki betik AYNI klasöre gönderilir: erisim-kur.sh ve voyager-guncelle.sh (güncelleme betiği artık
# bu dosyanın içinde gömülü değil; CI ayrıca denetleyebilsin diye ayrı dosyada durur). Kendi bilgisayarından,
# sunucudaki yönetici hesabına (voyager-deploy'a değil):
#   scp vps/erisim-kur.sh vps/voyager-guncelle.sh ~/.ssh/voyager_vps.pub YONETICI@SUNUCU:
#
# Kullanım: sudo bash erisim-kur.sh <açık-anahtar-dosyası.pub>
#           sudo bash erisim-kur.sh        (kullanıcı zaten kuruluysa: kayıtlı anahtarlar korunur; güncelleme
#                                           betiği, anahtar kısıtları ve sudo kuralları yenilenir)
set -euo pipefail

KULLANICI=voyager-deploy
# Bağımlılıkları kuran birimin kullanıcısı (kur.sh oluşturur)
KURULUM_KULLANICISI=voyager-kurulum
ANAHTAR="${1:-}"
BETIK="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/voyager-guncelle.sh"

if [[ $EUID -ne 0 ]]; then
  echo "Bu betik sudo ile çalıştırılmalı."
  exit 1
fi
if [[ ! -d /opt/voyager || ! -f /opt/voyager/.env ]]; then
  echo "/opt/voyager kurulu değil. Önce kur.sh ile botu kur."
  exit 1
fi
# Güncelleme betiği kur.sh'ın kurduğu düzene dayanır: kod root'a ait; komut yükleyici ve bağımlılık
# kurulumu kısıtlı systemd birimleri; bağımlılıkları bot kullanıcısından ayrı bir kullanıcı kurar
if [[ "$(stat -c %u:%g /opt/voyager)" != 0:0 || ! -f /etc/systemd/system/voyager-komutlar.service \
      || ! -f /etc/systemd/system/voyager-bagimliliklar.service ]] \
    || ! id "$KURULUM_KULLANICISI" &>/dev/null \
    || ! grep -qx "User=$KURULUM_KULLANICISI" /etc/systemd/system/voyager-bagimliliklar.service; then
  echo "/opt/voyager eski düzende kurulu. Önce kur.sh'ın son sürümünü çalıştır: sudo bash kur.sh"
  exit 1
fi
# Güncelleme betiği bu dosyanın yanında durmalı. Root olarak kurulacağı için burada da denetlenir:
# Windows satır sonlarıyla (CRLF) gelmiş ya da yarım kalmış bir dosya kurulmaz.
if [[ -L "$BETIK" || ! -f "$BETIK" ]]; then
  echo "$BETIK yok. vps/voyager-guncelle.sh dosyasını erisim-kur.sh ile aynı klasöre gönder."
  exit 1
fi
if grep -q $'\r' "$BETIK" || ! bash -n "$BETIK"; then
  echo "$BETIK bozuk (satır sonları CRLF olabilir ya da dosya yarım gelmiş); kurulmadı."
  exit 1
fi

if [[ -n "$ANAHTAR" ]]; then
  if [[ ! -f "$ANAHTAR" ]]; then
    echo "Kullanım: sudo bash erisim-kur.sh <açık-anahtar-dosyası.pub>"
    exit 1
  fi
  if grep -q 'PRIVATE KEY' "$ANAHTAR"; then
    echo "Bu ÖZEL anahtar. Sunucuya .pub uzantılı AÇIK anahtar gönderilmeli; özel anahtarı sunucudan sil."
    exit 1
  fi
  if ! ssh-keygen -l -f "$ANAHTAR" >/dev/null 2>&1; then
    echo "$ANAHTAR geçerli bir SSH açık anahtarı değil."
    exit 1
  fi
elif ! id "$KULLANICI" &>/dev/null; then
  echo "Kullanım: sudo bash erisim-kur.sh <açık-anahtar-dosyası.pub>"
  echo "('$KULLANICI' henüz kurulu değil; ilk kurulumda açık anahtar dosyası şart.)"
  exit 1
fi

if ! id "$KULLANICI" &>/dev/null; then
  adduser --disabled-password --gecos "" "$KULLANICI"
fi
# Kayıtlar systemd-journal grubuyla değil, aşağıdaki dar sudo kurallarıyla okunur: grup bütün sistem
# kayıtlarını açar. Eski kurulumda gruba eklenmişse çıkarılır.
if [[ " $(id -nG "$KULLANICI") " == *" systemd-journal "* ]]; then
  gpasswd -d "$KULLANICI" systemd-journal >/dev/null
fi

EV="$(getent passwd "$KULLANICI" | cut -d: -f6)"
if [[ -z "$EV" || "$EV" != /* ]]; then
  echo "'$KULLANICI' kullanıcısının ev klasörü okunamadı."
  exit 1
fi

# Geçici dosyalar root'a aittir (mktemp: 600, tahmin edilemeyen ad) ve çıkışta silinir
HAM="$(mktemp)"
YETKILI="$(mktemp)"
SUDOERS="$(mktemp)"
trap 'rm -f "$HAM" "$YETKILI" "$SUDOERS"' EXIT

if [[ -n "$ANAHTAR" ]]; then
  cat "$ANAHTAR" > "$HAM"
else
  # Anahtar verilmedi: kayıtlı anahtarlar korunur. Dosyayı root değil, deploy kullanıcısı okur (dosya onun
  # elinde; sembolik bağa çevrilmişse root'un okuyabildiği başka bir dosya buraya taşınmasın). En fazla 64 KB.
  if ! runuser -u "$KULLANICI" -- head -c 65536 "$EV/.ssh/authorized_keys" > "$HAM" || [[ ! -s "$HAM" ]]; then
    echo "$EV/.ssh/authorized_keys okunamadı ya da boş. Açık anahtar dosyasıyla çalıştır:"
    echo "  sudo bash erisim-kur.sh <açık-anahtar-dosyası.pub>"
    exit 1
  fi
fi

# Her anahtarın başına "restrict" konur: anahtar yalnızca komut çalıştırır ve dosya gönderir (gonder.sh'ın
# kullandığı ssh ve scp/sftp); port, ajan ve X11 yönlendirme ile pty kapalıdır. gonder.sh pty istemez; bir
# gün gerekirse restrict silinmez, "restrict,pty" yazılır. Satırda zaten restrict varsa aynen kalır; başka
# seçenekler varsa onların önüne eklenir.
# Sınırı: bu, saldırı yüzeyini daraltır ama anahtarı "yalnızca güncelleme" anahtarı yapmaz. Anahtar hâlâ
# voyager-deploy olarak istediği komutu çalıştırır; yerel servislere komutla ulaşabilir ve kendi
# authorized_keys dosyasını yeniden yazıp restrict'i kaldırabilir. Daha sıkısı için anahtar dosyası root'a
# ait bir yere alınmalı (sshd_config: AuthorizedKeysFile) ve anahtara zorunlu komut (command="...")
# verilmelidir; bu betik onu yapmaz.
awk '
  { sub(/\r$/, "") }
  /^[ \t]*(#|$)/ { next }
  { sub(/^[ \t]+/, "") }
  /^restrict([, \t]|$)/ { print; next }
  /^(ssh-|ecdsa-|sk-)/ { print "restrict " $0; next }
  { print "restrict," $0 }
' "$HAM" > "$YETKILI"
if [[ ! -s "$YETKILI" ]] || ! ssh-keygen -l -f "$YETKILI" >/dev/null 2>&1; then
  echo "Anahtar satırları doğrulanamadı; hiçbir şey değiştirilmedi."
  exit 1
fi
echo ">> '$KULLANICI' için yetkili anahtarlar (parmak izleri). Tanımadığın bir anahtar varsa kaldır:"
ssh-keygen -l -f "$YETKILI"

# Root, deploy kullanıcısının ev klasörüne kendi yetkisiyle YAZMAZ: klasör o kullanıcının elindedir, araya
# konan bir sembolik bağ root'a başka bir dosyanın (ör. /etc/sudoers.d altının) üzerine yazdırabilir.
# Dosyaları kullanıcının kendisi yazar; root yalnızca içeriği standart girdiden verir.
runuser -u "$KULLANICI" -- install -d -m 700 "$EV/.ssh"
runuser -u "$KULLANICI" -- sh -c 'umask 077 && cat > "$1" && chmod 600 "$1"' sh "$EV/.ssh/authorized_keys" < "$YETKILI"
runuser -u "$KULLANICI" -- install -d "$EV/voyager"

# Güncelleme betiği root'a aittir; deploy kullanıcısı içeriğini değiştiremez. Önce yanına kopyalanır, sonra
# yerine taşınır (rename): o sırada çalışan bir güncelleme yarım dosya okumaz.
install -m 755 -o root -g root -T "$BETIK" /usr/local/sbin/.voyager-guncelle.yeni
mv -fT /usr/local/sbin/.voyager-guncelle.yeni /usr/local/sbin/voyager-guncelle

# sudo izni: güncelleme betiği argümansız; bot kayıtları için iki sabit journalctl komutu. Kurallarda joker
# yok ve --no-pager şart: sayfalayıcı (less) root olarak açılırsa içinden kabuk çalıştırılabilir.
JOURNALCTL="$(command -v journalctl)"
{
  echo "$KULLANICI ALL=(root) NOPASSWD: /usr/local/sbin/voyager-guncelle \"\""
  echo "$KULLANICI ALL=(root) NOPASSWD: $JOURNALCTL -u voyager -n 200 --no-pager"
  echo "$KULLANICI ALL=(root) NOPASSWD: $JOURNALCTL -u voyager -f --no-pager"
} > "$SUDOERS"
if ! visudo -cf "$SUDOERS" >/dev/null; then
  echo "sudoers satırı doğrulanamadı, sudo izni eklenmedi."
  exit 1
fi
install -m 440 -o root -g root "$SUDOERS" /etc/sudoers.d/voyager-deploy

echo
echo ">> Hazır. '$KULLANICI' kullanıcısı anahtarla girebilir."
echo "   Bot kayıtları için (bu kullanıcıyla): sudo $JOURNALCTL -u voyager -n 200 --no-pager"
if [[ -n "$ANAHTAR" ]]; then
  echo "   Gönderilen açık anahtar dosyasını artık silebilirsin: rm $ANAHTAR"
fi
