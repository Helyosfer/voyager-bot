#!/usr/bin/env bash
# Voyager botunu bu VPS'e kurar veya günceller.
# Kullanım: sudo bash kur.sh
set -euo pipefail

HEDEF=/opt/voyager
KULLANICI=voyager
KAYNAK="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Bağımlılıkların kurulduğu ara klasör (voyager-guncelle de kullanır)
ARA="$HEDEF/.bagimliliklar"
# Bağımlılıkları (npm ci) kuran ayrı kullanıcı. Bot kullanıcısıyla aynı olursa ele geçirilmiş bir bot,
# kurulum sürerken paketlerin arasına dosya koyabilir; o dosya sonra root'a devredilip botun koduna karışır.
# voyager-guncelle ve erisim-kur.sh aynı adı kullanır.
KURULUM_KULLANICISI=voyager-kurulum
# Botun kullanabileceği en fazla bellek (systemd MemoryMax). Bot bunu aşarsa yalnızca kendisi öldürülüp
# yeniden başlatılır; aynı makinedeki web sunucusu ve öteki siteler etkilenmez.
BELLEK_SINIRI=768M
# Çökme döngüsü sınırı: bot COKME_PENCERESI içinde COKME_SINIRI kez başlatılırsa systemd yeniden denemeyi
# bırakır, birim "failed" olur ve voyager-ariza kayda hata yazar. Sınırsız döngü hem kimse fark etmeden
# sürer hem de Discord'un günlük oturum açma sınırını (1000) tüketip jetonun sıfırlanmasına yol açabilir.
# Bedeli: bu kadar uzun süren bir kesintiden sonra bot kendiliğinden açılmaz (betiğin sonundaki iletiye bak).
COKME_SINIRI=20
COKME_PENCERESI=15min
# data/ klasörünün günlük yedekleri: yalnızca root'un girebildiği klasör; en yeni YEDEK_ADEDI arşiv tutulur
YEDEK_KLASORU=/var/backups/voyager
YEDEK_ADEDI=14

if [[ $EUID -ne 0 ]]; then
  echo "Bu betik sudo ile çalıştırılmalı: sudo bash kur.sh"
  exit 1
fi

# Node.js: yoksa kur. Varsa ama eskiyse dokunma; sunucudaki başka bir
# uygulama (ör. web sitesi) o sürüme bağlı olabilir.
if ! command -v node >/dev/null; then
  echo ">> Node.js kuruluyor..."
  apt-get update
  apt-get install -y curl ca-certificates gnupg
  # NodeSource deposu elle eklenir: internetten indirilen bir betik root olarak çalıştırılmaz,
  # paketler deponun imza anahtarıyla doğrulanır.
  install -d -m 755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_24.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update
  apt-get install -y nodejs
elif (( $(node -p 'process.versions.node.split(".")[0]') < 22 )); then
  # 22'den eski sürümlerin desteği bitti (Node 20: 30 Nisan 2026); güvenlik düzeltmesi almıyorlar.
  echo "Bu sunucuda eski bir Node.js var: $(node --version). Bot için en az 22 gerekli (package.json, engines)."
  echo "Başka bir uygulaman bu sürümü kullanıyor olabilir, o yüzden otomatik yükseltmedim."
  echo "Yükseltmek için NodeSource deposunu yeni sürüme çevir (ör. node_24.x), sonra: sudo apt-get install nodejs"
  exit 1
fi
# NodeSource deposu bu betikle (ya da aynı dosya adıyla elle) kurulduysa iki ayar eklenir. Her çalıştırmada
# yeniden yazılır; eski kurulumlar da böylece alır.
if [[ -f /etc/apt/sources.list.d/nodesource.list && ! -L /etc/apt/sources.list.d/nodesource.list ]] \
    && grep -q 'deb\.nodesource\.com' /etc/apt/sources.list.d/nodesource.list; then
  # 1) Depodan yalnızca nodejs paketi kurulabilir. Depo üçüncü tarafındır; anahtarı ele geçse bile başka
  #    bir sistem paketinin (ör. openssh-server) yerine kendi sürümünü geçiremesin. "Package: nodejs" kaydı
  #    daha özel olduğu için genel (*) kayıttan önce gelir.
  cat > /etc/apt/preferences.d/nodesource <<'EOF'
Package: *
Pin: origin deb.nodesource.com
Pin-Priority: -10

Package: nodejs
Pin: origin deb.nodesource.com
Pin-Priority: 600
EOF
  chmod 644 /etc/apt/preferences.d/nodesource
  # 2) Otomatik güvenlik güncellemeleri (unattended-upgrades) varsayılan olarak yalnızca Ubuntu'nun kendi
  #    depolarını günceller; Node.js güncellemeleri elle "apt upgrade" yapılana kadar beklerdi. Depo
  #    node_NN.x olduğu için yalnızca aynı ana sürümün yamaları gelir. Çalışan bot eski sürümle sürer;
  #    yenisi bir sonraki yeniden başlatmada kullanılır.
  #    Not: "site=" eşleşmesi bir sunucuda denenmedi. Denetlemek için: sudo unattended-upgrade --dry-run -d
  cat > /etc/apt/apt.conf.d/52unattended-upgrades-nodesource <<'EOF'
// kur.sh (Voyager) yazdı: NodeSource deposundaki nodejs güncellemeleri de otomatik kurulsun
Unattended-Upgrade::Origins-Pattern {
        "site=deb.nodesource.com";
};
EOF
  chmod 644 /etc/apt/apt.conf.d/52unattended-upgrades-nodesource
  if ! dpkg -s unattended-upgrades &>/dev/null; then
    echo ">> Not: unattended-upgrades kurulu değil; Node.js ve sistem güncellemeleri kendiliğinden kurulmaz."
    echo "   Kurmak için: sudo apt-get install unattended-upgrades"
  fi
fi
if ! command -v npm >/dev/null; then
  echo "npm bulunamadı. Node.js ile birlikte kurulu olmalı."
  exit 1
fi
NODE="$(command -v node)"
NPM_CLI="$(readlink -f "$(command -v npm)")"
# voyager-ariza birimi kayda bununla yazar (bsdutils paketi; Ubuntu'da her zaman kuruludur)
if ! LOGGER="$(command -v logger)"; then
  echo "logger komutu bulunamadı (bsdutils paketi)."
  exit 1
fi
echo ">> Node.js: $(node --version)"

# Bot kendi yetkisiz kullanıcısıyla çalışır
if ! id "$KULLANICI" &>/dev/null; then
  useradd --system --home-dir "$HEDEF" --shell /usr/sbin/nologin "$KULLANICI"
fi
# Bağımlılıkları kuran kullanıcı: ev klasörü ve kabuğu yoktur, bot kullanıcısının grubunda değildir
# (.env'i okuyamaz); yalnızca voyager-bagimliliklar birimi bu kullanıcıyla çalışır.
if ! id "$KURULUM_KULLANICISI" &>/dev/null; then
  useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$KURULUM_KULLANICISI"
fi

# Aynı anda çalışan bir güncelleme (voyager-guncelle) ile aynı dosyalara dokunulmasın
exec 9>/run/voyager-guncelle.kilit
flock 9

# Kod klasörü root'a aittir: bot kullanıcısı kodu, bağımlılıkları ve .env'i yalnızca okur, yalnızca data/'ya
# yazar. Eski kurulumlarda klasör bot kullanıcısınındı; önce klasörün kendisi root'a alınır ki aşağıdaki
# denetimlerden sonra içine yeni bir dosya ya da sembolik bağ konamasın.
if [[ -L "$HEDEF" ]]; then
  echo "$HEDEF sembolik bağ; kurulum durduruldu."
  exit 1
fi
mkdir -p "$HEDEF"
if [[ "$(stat -c %u "$HEDEF")" != 0 ]]; then
  # Eski düzen: komutlar "sudo -u voyager npm run komutlar" ile kısıtsız çalışıyordu. O sırada başlatılıp
  # geride kalmış bir süreç, aşağıdaki işlemler sürerken bot kullanıcısının klasörlerine yazamasın.
  # Bot betiğin sonunda yeniden başlatılır.
  echo ">> Eski kurulum düzeni root'a alınıyor; bot bir süre kapalı kalacak."
  echo "   Betik yarıda kalırsa bot kapalı kalır: sorunu giderip kur.sh'ı yeniden çalıştır."
  systemctl stop voyager 2>/dev/null || true
  pkill -KILL -u "$KULLANICI" || true
fi
chown root:root "$HEDEF"
chmod 755 "$HEDEF"
# Aşağıda root bu yollara kopyalar, chmod/chown yapar ya da onları okur. Hiçbiri sembolik bağ olmamalı;
# öyleyse biri root'un eliyle başka bir dosyayı (ör. /etc/sudoers.d altını) değiştirmeye çalışıyor olabilir.
for YOL in .env .env.example package.json package-lock.json src node_modules data; do
  if [[ -L "$HEDEF/$YOL" ]]; then
    echo "$HEDEF/$YOL sembolik bağ; kurulum durduruldu. Sunucuyu incele: SECURITY_PROTOCOL.md, bölüm 6."
    exit 1
  fi
done

if [[ "$KAYNAK" != "$HEDEF" ]]; then
  if [[ ! -d "$KAYNAK/src" || ! -f "$KAYNAK/package.json" || ! -f "$KAYNAK/package-lock.json" ]]; then
    echo "$KAYNAK içinde src/, package.json veya package-lock.json yok. Dosyaların hepsi gönderildi mi?"
    exit 1
  fi
  # Kaynak klasör başka bir kullanıcının yazabildiği bir yerde olabilir (ev klasörü, /tmp'deki bir klon).
  # "cp -r" kaynaktaki sembolik bağı bağ olarak kopyalar; "chmod -R" ise komut satırında verilen bağı
  # izler: "src" /etc'yi gösteren bir bağ olsaydı root /etc altının izinlerini değiştirirdi. Bu yüzden
  # dosyalar önce yalnızca root'un girebildiği geçici klasöre alınır ve ORADA, kopyalandıktan sonra
  # denetlenir (kopyadan önceki denetim, kopya sırasında değiştirilen bir kaynağı yakalayamaz). Geçici
  # klasör hedefle aynı dosya sistemindedir; her şey yerine "mv" (rename) ile geçer, rename bağ izlemez.
  # Denetim tutmazsa eski kurulum olduğu gibi kalır.
  GECICI="$(mktemp -d "$HEDEF/.kurulum.XXXXXX")"
  trap 'rm -rf "$GECICI"' EXIT
  cp -rP "$KAYNAK/package.json" "$KAYNAK/package-lock.json" "$KAYNAK/.env.example" "$KAYNAK/src" "$GECICI/"
  # Yalnızca sıradan dosya ve klasör olabilir: sembolik bağ ve özel dosya reddedilir (voyager-guncelle de öyle)
  if [[ -n "$(find "$GECICI" -mindepth 1 ! -type f ! -type d -print -quit)" ]]; then
    echo "$KAYNAK içinde sembolik bağ ya da özel dosya var; kurulum durduruldu, hiçbir şey değiştirilmedi."
    exit 1
  fi
  if [[ ! -d "$GECICI/src" || ! -f "$GECICI/package.json" || ! -f "$GECICI/package-lock.json" \
        || ! -f "$GECICI/.env.example" ]]; then
    echo "$KAYNAK içindeki dosyalar kopyalanırken değişti; kurulum durduruldu, hiçbir şey değiştirilmedi."
    exit 1
  fi
  # Kod root'a ait kalır, bot kullanıcısı yalnızca okur. Geçici klasörde bağ kalmadığı yukarıda denetlendi.
  chown -hR root:root "$GECICI"
  find "$GECICI" -mindepth 1 -type d -exec chmod u=rwx,go=rx {} +
  find "$GECICI" -mindepth 1 -type f -exec chmod u=rwX,go=rX {} +
  # Yerine taşı. Eski src tümüyle çıkar: yoksa kaynakta silinen komut dosyaları sunucuda kalır ve
  # yüklenmeye devam eder. Klasör dolu bir klasörün üzerine taşınamaz; eskisi geçici klasöre alınır.
  mv -fT "$GECICI/package.json" "$HEDEF/package.json"
  mv -fT "$GECICI/package-lock.json" "$HEDEF/package-lock.json"
  mv -fT "$GECICI/.env.example" "$HEDEF/.env.example"
  if [[ -e "$HEDEF/src" ]]; then
    mv -T "$HEDEF/src" "$GECICI/eski-src"
  fi
  mv -T "$GECICI/src" "$HEDEF/src"
  rm -rf "$GECICI"
  trap - EXIT
fi
if [[ ! -f "$HEDEF/package-lock.json" ]]; then
  echo "$HEDEF/package-lock.json yok. Bağımlılıklar yalnızca kilit dosyasındaki sürümlerle kurulur."
  exit 1
fi
# Kopyalamadan SONRA bir kez daha: bu yolların hiçbiri sembolik bağ olmamalı (betik /opt/voyager içinden
# çalıştırıldığında yukarıdaki kopya adımı atlanır; izinler yine de burada düzeltilir). chown -h bağı
# izlemez; chmod "find -type f/-type d" ile verilir: find bağları izlemez, bağa chmod uygulanmaz.
for YOL in src package.json package-lock.json .env.example; do
  if [[ -L "$HEDEF/$YOL" ]]; then
    echo "$HEDEF/$YOL sembolik bağ; kurulum durduruldu. Sunucuyu incele: SECURITY_PROTOCOL.md, bölüm 6."
    exit 1
  fi
  if [[ -e "$HEDEF/$YOL" ]]; then
    chown -hR root:root "$HEDEF/$YOL"
    find "$HEDEF/$YOL" -type d -exec chmod u=rwx,go=rx {} +
    find "$HEDEF/$YOL" -type f -exec chmod u=rwX,go=rX {} +
  fi
done

# .env'i root yazar, bot yalnızca okur
if [[ ! -f "$HEDEF/.env" ]]; then
  install -m 640 -o root -g "$KULLANICI" "$HEDEF/.env.example" "$HEDEF/.env"
  echo
  echo ">> $HEDEF/.env oluşturuldu. Şimdi içini doldur:"
  echo "     sudo nano $HEDEF/.env"
  echo "   Sonra bu betiği tekrar çalıştır:"
  echo "     sudo bash kur.sh"
  exit 0
fi

if grep -Eq '^(DISCORD_TOKEN|CLIENT_ID)=[[:space:]]*$' "$HEDEF/.env"; then
  echo "$HEDEF/.env içinde boş değer var. Doldur: sudo nano $HEDEF/.env"
  exit 1
fi

chown root:"$KULLANICI" "$HEDEF/.env"
chmod 640 "$HEDEF/.env"
# Kayıt klasörü servis başlamadan önce var olmalı: servis dosya sistemini salt okunur görür,
# yalnızca burası yazılabilir (aşağıdaki ReadWritePaths)
install -d -m 700 -o "$KULLANICI" -g "$KULLANICI" "$HEDEF/data"

# Node ev klasörlerinin altındaysa (ör. nvm ile kurulmuşsa) ProtectHome servisin Node'u görmesini engeller
EV_KORUMASI="ProtectHome=true"
case "$(readlink -f "$NODE")" in
  /home/* | /root/* | /run/user/*) EV_KORUMASI="" ;;
esac

# Bot, komut yükleyici ve bağımlılık kurulumu aynı kısıtlamalarla çalışır; üçü de gönderilen kodu ya da
# paketleri yetkisiz bir kullanıcıyla işler (bot ve komut yükleyici bot kullanıcısıyla, bağımlılık kurulumu
# ayrı kurulum kullanıcısıyla). Yazabildikleri tek klasör her birimde ayrıca verilir (ReadWritePaths).
#
# Aşağıdaki satırların hiçbiri bir Linux sunucuda Node ile birlikte DENENMEDİ; seçilirken Node'un
# gereksinimleri gözetildi. Bot başlamazsa en olası adaylar, sırayla: ProcSubset, ProtectProc,
# SystemCallFilter. (MemoryDenyWriteExecute bilerek yok: V8'in JIT derleyicisini bozar.)
KORUMALAR="NoNewPrivileges=true
PrivateTmp=true
# Bot ele geçirilse bile yapabilecekleri sınırlı kalsın: dosya sistemi salt okunurdur (kendi kodunu
# da değiştiremez), yalnızca kendi klasörüne yazabilir; ev klasörlerini ve aygıtları göremez.
ProtectSystem=strict
$EV_KORUMASI
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
ProtectClock=true
ProtectHostname=true
# /proc içinde başka kullanıcıların süreçleri görünmez. ProcSubset=pid bilerek yok: /proc/cpuinfo ve
# /proc/stat'ı da gizler, Node'un os.cpus() çağrısı boş döner; kazancı küçük, botu bozma riski büyük.
ProtectProc=invisible
RestrictSUIDSGID=true
RestrictNamespaces=true
RestrictRealtime=true
LockPersonality=true
CapabilityBoundingSet=
# AF_NETLINK kalmalı: alan adı çözümlemesi (getaddrinfo) ağ arayüzlerini netlink ile sorar
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX AF_NETLINK
# Yalnızca sıradan bir servisin kullandığı sistem çağrıları (mount, modül yükleme, ptrace, saat ayarı vb.
# yok). İzinsiz çağrı süreci öldürmez, EPERM döndürür: Node/V8 açılışta bazı isteğe bağlı çağrıları
# (ör. pkey_alloc, io_uring) dener ve reddedilince onlarsız devam eder.
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallErrorNumber=EPERM
UMask=0077"

# systemd servisi: çökerse veya VPS yeniden başlarsa bot kendiliğinden açılır. Art arda çökerse (betiğin
# başındaki COKME_SINIRI / COKME_PENCERESI) systemd denemeyi bırakır ve voyager-ariza kayda hata yazar.
cat > /etc/systemd/system/voyager.service <<EOF
[Unit]
Description=Voyager Discord botu
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=$COKME_PENCERESI
StartLimitBurst=$COKME_SINIRI
OnFailure=voyager-ariza@%n.service

[Service]
User=$KULLANICI
WorkingDirectory=$HEDEF
ExecStart=$NODE src/index.js
Restart=always
RestartSec=5
ReadWritePaths=$HEDEF/data
# Bellek ve süreç/iş parçacığı sınırı: kaçak bir bellek kullanımı makinedeki öteki servisleri düşürmesin.
# Node bu sınırı görür ve JavaScript yığınının üst sınırını ona göre küçültür (kabaca yarısı); bot sınıra
# dayanırsa kayıtta "heap out of memory" ya da systemd'nin "oom-kill" satırı görünür.
MemoryMax=$BELLEK_SINIRI
TasksMax=256
$KORUMALAR

[Install]
WantedBy=multi-user.target
EOF

# Bir birim "failed" durumuna düşünce (bot çökme sınırına takıldı, yedek alınamadı) kayda hata önceliğiyle
# tek satır yazar. Başka hiçbir şeye bağlı değildir (posta, webhook yok). Görmek için:
#   sudo journalctl -t voyager-ariza -p err        ve        systemctl --failed
cat > /etc/systemd/system/voyager-ariza@.service <<EOF
[Unit]
Description=Voyager: %i başarısız oldu, kayda hata yazılır

[Service]
Type=oneshot
ExecStart=$LOGGER -t voyager-ariza -p daemon.err "%i birimi başarısız oldu. Durum: systemctl status %i / Kayıtlar: sudo journalctl -u %i -n 50"
EOF

# Komutları Discord'a yükler (kur.sh ve voyager-guncelle çalıştırır). package.json betikleri kullanılmaz;
# kod sudo ile kısıtsız bir kullanıcı olarak değil, servisle aynı kısıtlamalar altında çalışır.
cat > /etc/systemd/system/voyager-komutlar.service <<EOF
[Unit]
Description=Voyager Discord botu: komutları Discord'a yükler
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=$KULLANICI
WorkingDirectory=$HEDEF
ExecStart=$NODE src/komutlari-yukle.js
TimeoutStartSec=120
ReadWritePaths=$HEDEF/data
$KORUMALAR
EOF

# Bağımlılıkları kilit dosyasındaki sürümlerle, ayrı kurulum kullanıcısıyla ve yalnızca ara klasöre yazarak
# kurar. npm root olarak çalıştırılmaz: paket listesi deploy kullanıcısından gelir; npm paket arşivindeki izin
# bitlerini (setuid dahil) korur ve eski npm sürümlerinde git bağımlılıklarını hazırlarken betik çalıştırabilir.
# Paketlerin kurulum betikleri çalıştırılmaz. Bot kullanıcısıyla da çalıştırılmaz: ara klasör kurulum
# kullanıcısınındır (700), bot içine giremez ve kurulum sürecine /proc üzerinden de erişemez.
cat > /etc/systemd/system/voyager-bagimliliklar.service <<EOF
[Unit]
Description=Voyager Discord botu: bağımlılıkları kurar
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=$KURULUM_KULLANICISI
WorkingDirectory=$ARA
Environment=HOME=$ARA/.ev
ExecStart=$NODE $NPM_CLI ci --omit=dev --ignore-scripts --no-audit --no-fund
TimeoutStartSec=600
ReadWritePaths=$ARA
$KORUMALAR
EOF

# data/ klasörünün günlük yedeği. Betik depoda vps/voyager-yedek.sh olarak durur; kur.sh ile birlikte
# gönderilmişse (kur.sh'ın yanında ya da vps/ altında) /usr/local/sbin/voyager-yedek olarak kurulur.
YEDEK_BETIGI=""
for ADAY in "$KAYNAK/vps/voyager-yedek.sh" "$KAYNAK/voyager-yedek.sh"; do
  if [[ -f "$ADAY" && ! -L "$ADAY" ]]; then
    YEDEK_BETIGI="$ADAY"
    break
  fi
done
if [[ -n "$YEDEK_BETIGI" ]]; then
  if grep -q $'\r' "$YEDEK_BETIGI" || ! bash -n "$YEDEK_BETIGI"; then
    echo "$YEDEK_BETIGI bozuk (satır sonları CRLF olabilir ya da dosya yarım gelmiş); kurulum durduruldu."
    exit 1
  fi
  # Önce yanına kopyalanır, sonra yerine taşınır: o sırada çalışan bir yedek yarım dosya okumaz
  install -m 755 -o root -g root -T "$YEDEK_BETIGI" /usr/local/sbin/.voyager-yedek.yeni
  mv -fT /usr/local/sbin/.voyager-yedek.yeni /usr/local/sbin/voyager-yedek
fi
YEDEK_KURULU=0
if [[ -f /usr/local/sbin/voyager-yedek && ! -L /usr/local/sbin/voyager-yedek ]]; then
  if [[ -L "$YEDEK_KLASORU" ]]; then
    echo "$YEDEK_KLASORU sembolik bağ; kurulum durduruldu."
    exit 1
  fi
  # Yedeklerde gizli değerler de vardır (ör. yayin-gizli.json): klasöre yalnızca root girebilir
  install -d -m 700 -o root -g root "$YEDEK_KLASORU"
  cat > /etc/systemd/system/voyager-yedek.service <<EOF
[Unit]
Description=Voyager Discord botu: data/ klasörünü yedekler
OnFailure=voyager-ariza@%n.service

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/voyager-yedek $HEDEF/data $YEDEK_KLASORU $YEDEK_ADEDI
Nice=10
IOSchedulingClass=idle
# Root olarak çalışır (data/ bot kullanıcısınındır, 700) ama yalnızca yedek klasörüne yazabilir, ağa çıkamaz
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
PrivateNetwork=true
ReadWritePaths=$YEDEK_KLASORU
UMask=0077
EOF
  cat > /etc/systemd/system/voyager-yedek.timer <<EOF
[Unit]
Description=Voyager Discord botu: günlük data/ yedeği

[Timer]
OnCalendar=*-*-* 04:30:00
RandomizedDelaySec=15min
# Sunucu o saatte kapalıysa açılınca alınır
Persistent=true

[Install]
WantedBy=timers.target
EOF
  YEDEK_KURULU=1
fi

systemctl daemon-reload
if (( YEDEK_KURULU )); then
  systemctl enable --now voyager-yedek.timer >/dev/null
fi

# Tek seferlik bir birimi çalıştırır ve bu çalışmanın kayıtlarını gösterir
birimi_calistir() {
  local durum=0
  systemctl start "$1" || durum=$?
  journalctl --sync 2>/dev/null || true
  journalctl --no-pager -o cat _SYSTEMD_INVOCATION_ID="$(systemctl show -p InvocationID --value "$1")" || true
  return "$durum"
}

echo ">> Bağımlılıklar kuruluyor..."
rm -rf "$ARA"
install -d -m 700 -o "$KURULUM_KULLANICISI" -g "$KURULUM_KULLANICISI" "$ARA"
install -m 644 "$HEDEF/package.json" "$HEDEF/package-lock.json" "$ARA/"
if ! birimi_calistir voyager-bagimliliklar.service; then
  rm -rf "$ARA"
  echo ">> Bağımlılıklar kurulamadı. Kayıtlar: sudo journalctl -u voyager-bagimliliklar -n 50"
  exit 1
fi
# Kurulanlar root'a alınır, bot kullanıcısı yalnızca okur. Birim bittiği için kurulum kullanıcısının
# çalışan süreci kalmadı (bu kullanıcıyla başka hiçbir şey çalışmaz); önce klasörün kendisi root'a alınır
# ki içindekiler değiştirilemesin.
chown root:root "$ARA"
chmod 700 "$ARA"
if [[ -L "$ARA/node_modules" || ! -d "$ARA/node_modules" ]]; then
  echo ">> Bağımlılık kurulumu node_modules klasörü üretmedi."
  exit 1
fi
chown -hR root:root "$ARA/node_modules"
if [[ -n "$(find "$ARA/node_modules" ! -type f ! -type d ! -type l -print -quit)" ]]; then
  echo ">> Kurulan bağımlılıklar arasında özel dosya var, reddedildi."
  exit 1
fi
chmod -R u-s,g-s,go-w,go+rX "$ARA/node_modules"
# voyager-guncelle kilit dosyası değişmedikçe bağımlılıkları yeniden kurmaz
rm -f "$ARA/node_modules/.kilit-ozeti"
sha256sum "$HEDEF/package-lock.json" | cut -d' ' -f1 > "$ARA/node_modules/.kilit-ozeti"
if [[ -e "$HEDEF/node_modules" ]]; then
  mv -T "$HEDEF/node_modules" "$ARA/eski-node_modules"
fi
mv -T "$ARA/node_modules" "$HEDEF/node_modules"
rm -rf "$ARA"

echo ">> Komutlar Discord'a yükleniyor..."
if ! birimi_calistir voyager-komutlar.service; then
  echo ">> Komutlar yüklenemedi; bot yeniden başlatılmadı. Kayıtlar: sudo journalctl -u voyager-komutlar -n 50"
  exit 1
fi

systemctl enable voyager >/dev/null
# Bot daha önce çökme sınırına takılıp durdurulmuşsa sayaç sıfırlanır; yoksa yeniden başlatma reddedilir
systemctl reset-failed voyager 2>/dev/null || true
systemctl restart voyager
sleep 3
systemctl --no-pager --lines=5 status voyager || true

if ! systemctl is-active --quiet voyager; then
  echo
  echo ">> Bot başlamadı. Kayıtlara bak: sudo journalctl -u voyager -n 50"
  echo "   Sorun servis kısıtlamalarındaysa /etc/systemd/system/voyager.service içinde önce ProtectProc"
  echo "   ve SystemCall ile başlayan satırları sil; yetmezse ProtectSystem satırından UMask"
  echo "   satırına kadar olan bölümü sil. Her denemeden sonra şunu çalıştır:"
  echo "     sudo systemctl daemon-reload; sudo systemctl reset-failed voyager; sudo systemctl restart voyager"
  exit 1
fi

echo
echo ">> Bitti. Canlı kayıtları izlemek için: sudo journalctl -u voyager -f"
echo "   Bot $COKME_PENCERESI içinde $COKME_SINIRI kez çökerse systemd yeniden denemeyi bırakır ve kayda hata yazılır:"
echo "     sudo journalctl -t voyager-ariza -p err"
echo "   Sorunu giderdikten sonra: sudo systemctl reset-failed voyager; sudo systemctl start voyager"
if (( YEDEK_KURULU )); then
  echo "   data/ her gün $YEDEK_KLASORU altına yedeklenir (son $YEDEK_ADEDI gün). Yedekler aynı diskte durur;"
  echo "   sunucunun kendisi giderse onlar da gider: arada bir başka bir yere kopyala."
else
  echo "   UYARI: data/ yedeği KURULMADI. vps/voyager-yedek.sh dosyasını kur.sh'ın yanına gönderip"
  echo "   bu betiği yeniden çalıştır."
fi
