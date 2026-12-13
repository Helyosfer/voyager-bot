# Voyager denetimi: güvenlik ve kullanıcı deneyimi (Aralık 2026)

| | |
|---|---|
| Tarih | 13 Aralık 2026 |
| İncelenen | `tasarim/helyosfer-temasi` dalı, `c6a15f1` commit'i (çalışma kopyası temiz) |
| Önceki denetim | `SECURITY_AUDIT.md` (Ekim 2026, VGR-01 … VGR-29). Bu rapor numaralandırmayı VGR-30'dan sürdürür; kullanıcı deneyimi bulguları KD-01'den başlar |
| Yöntem | `src/`, betikler, CI ve belgelerin satır satır okunması (dört paralel inceleme: yetki ve moderasyon, dış girdi ve yapay zekâ, dağıtım ve tedarik zinciri, kullanıcı deneyimi); her önemli bulgunun ayrıca kodda doğrulanması; yerel testler ve küçük deneme betikleri; canlı tanıtım sayfasının tarayıcıyla ve HTTP başlıklarıyla incelenmesi |
| Yapılmayanlar | Bot başlatılmadı, Discord'a istek atılmadı (Discord bağlayıcısı bu oturumda bağlanamadı), sunucuya bağlanılmadı, hiçbir dosya değiştirilmedi |

Bu rapor bir güvence belgesi değildir. Kodda görülebilenleri ve yerelde denenebilenleri anlatır. Canlı sunucunun,
Developer Portal'ın ve Caddy yapılandırmasının gerçek durumu incelenmedi (bkz. [Doğrulanamayanlar](#9-doğrulanamayanlar)).

## İçindekiler

1. [Özet](#1-özet)
2. [Kapsam ve yöntem](#2-kapsam-ve-yöntem)
3. [Önem ölçeği](#3-önem-ölçeği)
4. [Güvenlik bulguları](#4-güvenlik-bulguları)
5. [Kullanıcı deneyimi bulguları](#5-kullanıcı-deneyimi-bulguları)
6. [Önceki denetimin düzeltmeleri](#6-önceki-denetimin-düzeltmeleri)
7. [Sorunsuz bulunanlar](#7-sorunsuz-bulunanlar)
8. [Çözüm planı](#8-çözüm-planı)
9. [Doğrulanamayanlar](#9-doğrulanamayanlar)

---

## 1. Özet

Ekim denetiminden bu yana eklenen özellikler hiç denetlenmemişti: `/uyari`, `/rolmenu`, `/cekilis`, `/seviye`,
`/ozetle`, `/koruma baglanti`, `/koruma gorsel`, oyun incelemeleri, `/sor` sohbeti, komut paneline dönüşen
`/yardim`, `/sunucukur` şablonları, `/sunucusil` ve yeni tanıtım sayfası. Bulguların çoğu bu yeni kodda çıktı.
Ekim'de kapatılan 29 konunun düzeltmeleri hâlâ yerinde, yalnızca iki gerileme var: VGR-10 (oyun adlarında gizli
bağlantı) ve VGR-22 (iç hata metni kullanıcıya gösteriliyor).

**Güvenlik:** 1 yüksek, 9 orta, 23 düşük ve 18 bilgilendirme bulgusu. Kritik bulgu yok.

**Kullanıcı deneyimi:** 5 yüksek, 22 orta ve 16 düşük etkili bulgu.

**Önce yapılması gerekenler:**

| # | Bulgu | Neden önce |
|---|---|---|
| 1 | **VGR-30** Film güncelleme yönergesi deploy kullanıcısına root yolu açıyor | VGR-29'un kapattığı açığın aynısı, belgedeki bir yönergeden geri geliyor |
| 2 | **VGR-33, VGR-34, VGR-35** Bağlantı ve görsel korumasını atlatma yolları | Korumanın asıl işi dolandırıcılık bağlantısını durdurmak; üçü de bunu kolayca boşa çıkarıyor |
| 3 | **VGR-32** `/kilit ac` başka bir sunucunun kilit yedeğini siliyor | Acil durumda bir sunucunun kanal izinleri geri getirilemez biçimde kaybolabilir |
| 4 | **VGR-31** `/yardim` paneli, sunucu yöneticisinin komut kısıtlamalarını atlıyor | Yöneticinin kapattığını sandığı komutlar panelden çalışıyor |
| 5 | **VGR-36, VGR-37** Görsel denetiminin sonuçları ve kotası bütün sunucularda ortak | Tek bir kötü niyetli sunucu, öteki sunucularda korumayı yanıltabiliyor ya da kapatabiliyor |
| 6 | **VGR-38** Haber kaynağının sınırsız uzunluktaki kimlikleri bütün botu yavaşlatabiliyor | Bot herkese açık olduğu için bir sunucu yöneticisi bütün sunucuları etkileyebilir |
| 7 | **KD-02, KD-03** Moderasyon hatalarında kafa karıştıran geri bildirim; ilgi rolü menüsünün rolleri silmesi | Kullanıcıların her gün karşılaşacağı, güveni sarsan iki sorun |
| 8 | **KD-01** Bot eklenince hiçbir şey olmuyor | İlk izlenim; kurulumun başında yönetici yalnız kalıyor |

Toplu çözüm listesi ve sırası: [bölüm 8](#8-çözüm-planı).

---

## 2. Kapsam ve yöntem

**Kod tabanı.** 89 dosya, yaklaşık 12.200 satır. Node.js, `discord.js` 14.27.0. 23 eğik çizgi komutu, 3 kalıcı
etkileşim öneki (`tp:`, `rm:`, `ck:`), `/yardim` panelinin geçici etkileşimleri, Twitch ve Kick webhook'ları ile
tanıtım sayfasını sunan bir HTTP sunucusu, 6 zamanlayıcı, `data/` altında JSON kayıtlar.

**Ne yapıldı**

| Adım | Sonuç |
|---|---|
| `npm test` | 161 test, hepsi geçti (57,8 sn) |
| `npm audit --omit=dev` | 1 yüksek: `ws` 8.22.0, GHSA-37g9-w4hg-h9qr (VGR-56) |
| Komut tanımlarının Discord sınırlarına göre taranması | Bütün tanımlar sınırlar içinde; en uzun açıklama 97 karakter |
| Git geçmişinde sır taraması (128 commit, bütün dallar) | Jeton, anahtar ya da `.env` bulunmadı |
| Bulguların yerel denemesi | VGR-32 (sahte nesnelerle yarış), VGR-33 (`URIError`), VGR-34, VGR-38 (58 KB'lık kimlik olduğu gibi saklanıyor), VGR-44 (kayıt boyutuna göre süre ölçümü), VGR-51 (gizli bağlantı oluşuyor) |
| Canlı tanıtım sayfası (`voyager.helyosfer.me`) | Başlıklar, CSP, yol denemeleri, tarayıcıda konsol, kaynak boyutları, başlık yapısı |

**Discord'da denenmeyenler.** Discord bağlayıcısı bu oturumda bağlanamadı (bağlantı kapandı). Discord'un
davranışına dayanan bulgular (VGR-34'teki bağlantı görünümü, VGR-41'deki "yazma izni olmadan etkileşim cevabı",
VGR-48'deki rol sırası) "olası" olarak işaretlendi.

---

## 3. Önem ölçeği

| Önem | Anlamı |
|---|---|
| **Yüksek** | Sunucunun ya da botun tamamını ele geçirmeye götürür, ya da kolayca tetiklenen ciddi veri ve izin kaybı |
| **Orta** | Bir korumayı boşa çıkarır, bir sunucunun başka sunucuyu etkilemesine izin verir, ya da kalıcı zarar verir; ama bir ön koşul ister |
| **Düşük** | Sınırlı etki, ya da yetkili birinin kötüye kullanmasını gerektirir |
| **Bilgilendirme** | Sıkılaştırma, belge, gelecekteki riski azaltan iyileştirme |

Güven: **Doğrulandı** (kod izlendi ya da yerelde denendi) · **Olası** (kod doğru, ama Discord'un ya da sunucunun
davranışına bağlı ve canlıda denenmedi).

Kullanıcı deneyimi bulgularında etki **Yüksek / Orta / Düşük** olarak verildi: bir kullanıcının işi yapamaması
ya da yanlış bir şey yapması yüksek; zaman kaybı ve kafa karışıklığı orta; görünüm ve dil düşük.

---

## 4. Güvenlik bulguları

### 4.1 Liste

| Kimlik | Önem | Başlık | Güven |
|---|---|---|---|
| VGR-30 | **Yüksek** | Film güncelleme yönergesi deploy kullanıcısına root yolu açıyor | Doğrulandı (yarışsız kısmı) |
| VGR-31 | Orta | `/yardim` paneli, Entegrasyonlar'daki komut kısıtlamalarını atlıyor | Doğrulandı |
| VGR-32 | Orta | `/kilit ac` başka bir sunucunun kilit yedeğini siliyor | Doğrulandı (yerel deneme) |
| VGR-33 | Orta | Tek bir bozuk adres, mesajın bağlantı ve görsel denetimini kapatıyor | Doğrulandı (yerel deneme) |
| VGR-34 | Orta | Gizli bağlantı denetimi tırnak, ters tırnak ya da `]` ile atlatılıyor | Olası |
| VGR-35 | Orta | İletilen (forward) mesajlar hiçbir korumadan geçmiyor | Doğrulandı |
| VGR-36 | Orta | Görsel kararları bütün sunucularda ortak: bir sunucu ötekileri yanıltabiliyor | Doğrulandı (kod) |
| VGR-37 | Orta | Görsel denetimi kotası ve kuyruğu tek sunucuyla tüketilebiliyor | Doğrulandı (kod) |
| VGR-38 | Orta | Haber kimliği sınırsız uzunlukta; durum dosyası şişip botu kilitliyor | Doğrulandı (yerel deneme) |
| VGR-39 | Orta | Caddy yönetim arayüzü yerel süreçlere açık olabilir | Olası |
| VGR-40 | Düşük | `/uyari sil` kendine ve üst roldekine işlem denetimi yapmıyor | Doğrulandı |
| VGR-41 | Düşük | `/sor` ve `/ozetle paylas`, yazma izni olmayan kanala bot mesajı attırıyor; ham adresler süzgeçten geçiyor | Olası |
| VGR-42 | Düşük | Görsel denetimi 5. görselle ya da 8 MB üstü dosyayla atlatılıyor | Doğrulandı |
| VGR-43 | Düşük | Görsel indirmelerinde eşzamanlılık ve bellek sınırı yok | Doğrulandı (kod) |
| VGR-44 | Düşük | `/cekilis`: biten kayıtlarda sınır, bekleme süresi yok; sınır yarışla aşılabiliyor | Doğrulandı (ölçüldü) |
| VGR-45 | Düşük | `/rolmenu` ve `/cekilis`, kullananın göremediği ya da yazamadığı kanala mesaj attırıyor | Doğrulandı |
| VGR-46 | Düşük | `/koruma`, susturma yetkisi olmayan birine herkesi susturan kural koyduruyor | Doğrulandı |
| VGR-47 | Düşük | Üyelik onayı ve ilgi rolü menüsü, verdiği rolleri yeniden denetlemiyor | Doğrulandı |
| VGR-48 | Düşük | `/sunucukur` yetkili rollerini rol listesinin en altına koyuyor | Olası |
| VGR-49 | Düşük | `/sunucusil`, kullananın üstündeki rolleri silebiliyor | Doğrulandı |
| VGR-50 | Düşük | `/sunucukur` ile `/sunucusil` aynı sunucuda aynı anda çalışabiliyor | Doğrulandı |
| VGR-51 | Düşük | Oyun adları ve açıklamalarıyla gizli bağlantı (VGR-10 gerilemesi) | Doğrulandı (yerel deneme) |
| VGR-52 | Düşük | `/oyun ayar everyone:acik`, kullananın @everyone iznini sormuyor | Doğrulandı |
| VGR-53 | Düşük | "Yanıtla" ile sürdürülen sohbet, `/sor` kısıtlamalarını atlıyor | Doğrulandı |
| VGR-54 | Düşük | `kur.sh`, kopyalamadan sonra sembolik bağ denetlemiyor | Doğrulandı (cp davranışı) |
| VGR-55 | Düşük | Ele geçirilmiş bot, bağımlılık kurulumunu değiştirebilir | Olası |
| VGR-56 | Düşük | `ws` açığı (GHSA-37g9-w4hg-h9qr); CI'daki denetim adımı başarısız | Doğrulandı |
| VGR-57 | Düşük | Node sürüm politikası: `engines >=18`, CI ömrü bitmiş Node 20'yi deniyor | Doğrulandı |
| VGR-58 | Düşük | `voyager-deploy` anahtarı kısıtsız (tam kabuk ve port yönlendirme) | Doğrulandı |
| VGR-59 | Düşük | systemd servisinde eksik sıkılaştırmalar, bellek sınırı yok | Doğrulandı |
| VGR-60 | Düşük | Veri dayanıklılığı: `fsync` yok, `data/` yedeği yok, çökme uyarısı yok | Doğrulandı |
| VGR-61 | Düşük | İlgi rolü ve üyelik onayında bekleme süresi yok | Doğrulandı |
| VGR-62 | Düşük | Film adresine rastgele sorgu eklenerek önbellek atlatılıyor | Olası |
| VGR-63 … VGR-80 | Bilgilendirme | Bkz. [4.5](#45-bilgilendirme) | |

### 4.2 Yüksek

#### VGR-30 · Film güncelleme yönergesi deploy kullanıcısına root yolu açıyor

- **Yer:** `vps/film/README.md:65-77` ("Filmi sunucuya koymak (sunucuda, root)")
- **Sorun:** Yönerge root olarak şunları yapıyor:
  - `/tmp/voyager-yeni` adlı, tahmin edilebilir bir klasöre klonluyor;
  - `cp -r … /home/voyager-deploy/voyager/` ile **deploy kullanıcısına ait** bir klasöre kopyalıyor;
  - ardından `chown -R` çalıştırıyor.

  `cp` hedefteki sembolik bağı izler (bu davranış yerelde denendi). VGR-29'un kapattığı açık sınıfı da tam olarak
  buydu; `voyager-guncelle` bu yüzden root'a ait geçici klasör ve tar denetimi kullanıyor. Bu yönerge o korumayı
  tamamen atlıyor.
- **Senaryo:** Deploy SSH anahtarı ele geçmiş biri:
  - `~/voyager/package.json` yerine `/etc/sudoers.d/voyager-deploy`'u gösteren bir bağ koyar. Yönetici yönergeyi
    çalıştırınca root bu dosyanın üstüne yazar. Yalnız bu bile sudo'yu bozar.
  - `/tmp` üzerinden yarışla klon klasörünü kendisi oluşturursa (git boş bir klasörü kabul eder) içeriği hash
    denetiminden sonra değiştirebilir. Böylece `film.jpg`'i `/etc/shadow`'a ya da `.env`'e bağlayıp Caddy
    üzerinden herkese açık yayınlatabilir, ya da sudoers'a kendi satırını yazdırabilir.
- **Neden mevcut denetimler durdurmuyor:** `fs.protected_symlinks` yalnızca yapışkan bitli, herkese yazılabilir
  klasörlerde çalışır. Hedef klasör deploy kullanıcısının kendi evi.
- **Düzeltme:**
  - Klonu `D=$(mktemp -d)` ile oluştur.
  - Deploy kullanıcısının klasörüne root olarak hiç yazma. Kod için her zamanki yolu kullan (`gonder.sh` ile
    gönderip `voyager-guncelle`).
  - Filmi `install -m 644 -T` ile ve öncesinde `[[ ! -L … ]]` denetimiyle kopyala.
  - Belgeye "root olarak deploy klasörüne yazma" uyarısını ekle ve `SECURITY_PROTOCOL.md`'ye kural olarak yaz.
- **Kalan risk:** Saldırgan önce deploy anahtarını ele geçirmeli. Ama VGR-29'un amacı tam olarak bu durumda
  root'u korumaktı.

### 4.3 Orta

#### VGR-31 · `/yardim` paneli, Entegrasyonlar'daki komut kısıtlamalarını atlıyor

- **Yer:** `src/komut-paneli.js:31-40` (`calistirilabilir`), `src/yardimci.js:108-111` (`komutYetkisiVar`), `src/commands/yardim.js:117, 141-152`
- **Sorun:** Panel, bir komutu çalıştırmadan önce yalnızca komutun varsayılan yetkisini (`default_member_permissions`)
  denetliyor. Discord'un Sunucu Ayarları → Entegrasyonlar → Voyager ekranındaki komut başına kurallar ise
  yalnızca komut yazılınca uygulanıyor. Bu kurallar belirli bir rol ya da kanal için komutu kapatmaya yarar.
- **Senaryo:**
  - Yönetici `/sor`'u ya da `/cekilis`'i herkese kapatır, ya da `/temizle`'yi yalnızca #mod kanalına sınırlar.
    `/yardim` açık kalır.
  - Bir üye `/yardim` → Genel → "Yapay zekâya soru sor" ile kapatılmış komutu çalıştırır.
  - Mesajları Yönet yetkisi olan bir moderatör, `/temizle`'nin kapalı olduğu kanalda "Mesajları toplu sil"i
    çalıştırır.
- **Neden mevcut denetimler durdurmuyor:** `SECURITY_PROTOCOL.md` §2, kuralların komutu *gevşetmesini* doğru
  biçimde yok sayıyor, ama *sıkılaştırmasını* hesaba katmıyor.
- **Düzeltme:** `calistirilabilir` içinde sunucunun komut izinlerini oku:
  - `guild.commands.permissions.fetch()` bot jetonuyla çalışır; sonucu sunucu başına önbelleğe al.
  - Discord'un sırasıyla değerlendir: kullanıcı → roller → @everyone → kanal → uygulama geneli.
  - Bir kural yasaklıyorsa çalıştırma. Okuma başarısız olursa da çalıştırma.
  - Aynı denetim VGR-53 için de kullanılabilir.

#### VGR-32 · `/kilit ac` başka bir sunucunun kilit yedeğini siliyor

- **Yer:** `src/kilit.js:186-215`
- **Sorun:** `ac()`, bütün sunucuların yedeğini tutan `kilit.json`'u başta okuyor (`:188`). Kanal izinlerini
  geri yüklerken saniyelerce bekliyor (`:197-205`). Sonra baştaki eski kopyayı yazıyor (`:215`). Bu arada başka
  bir sunucu `/kilit kapat` çalıştırdıysa onun yedeği silinmiş oluyor.
- **Senaryo:**
  - A sunucusu çok kanallı bir kilidi açarken B sunucusu kilitlenir.
  - A bitince B'nin yedeği kaybolur. B'nin `ayarlar.kilit` işareti ise durur.
  - B `/kilit ac` çalıştırınca "0 kanal açıldı" der ve işareti kaldırır. B'nin kanalları kilitli kalır, eski
    izinleri de geri gelmez.
  - Yerel denemede bu sıra birebir oluştu. Kötü niyetli biri kendi sunucusunda kapat/aç döngüsüyle bu pencereyi
    sürekli açık tutabilir.
- **Neden mevcut denetimler durdurmuyor:** `tekSefer` yalnızca aynı sunucudaki çakışmayı engelliyor. VGR-09 bu
  kalıbı haber ve Instagram'da düzeltmişti; `kilit.ac` gözden kaçmış.
- **Düzeltme:** Beklemelerden sonra dosyayı yeniden oku ve yalnızca bu sunucunun girdisini değiştir. Yanına bir
  regresyon testi ekle.

#### VGR-33 · Tek bir bozuk adres, mesajın bağlantı ve görsel denetimini kapatıyor

- **Yer:** `src/baglanti.js:167` civarı (`decodeURIComponent(url.username)` `try` dışında); `src/koruma.js:282-307`
- **Sorun:** `baglantilar()` mesajdaki bütün adresleri sırayla ayrıştırıyor. Kullanıcı adı kısmı `%` gibi bozuk
  bir kodlama taşıyan tek bir adres `URIError` fırlatıyor. Hata yukarıda yalnızca "Koruma hatası" diye kayda
  yazılıyor, mesajın denetimi ise orada bitiyor.
- **Senaryo:** Bir üye şunu gönderir: `https://dlscord-nitro.com/gift` ve yanında, satır içi kod ya da spoiler
  içinde `https://%@x`. Dolandırıcılık bağlantısı silinmez. Aynı mesajdaki görsel de görsel denetimine hiç
  ulaşmaz. Düzenleme yolu da aynı biçimde atlatılır. Yerel denemede `baglantilar()` `URIError: URI malformed`
  fırlattı.
- **Düzeltme:** Çözümlemeyi `try` içine al (ya da ham kullanıcı adını sına). `denetle` içinde her adresi ayrı ayrı
  yakala, böylece bir adresin hatası ötekilerin denetimini durdurmaz. Bir de "denetim hata verirse mesajı
  şüpheli say" seçeneğini düşün.

#### VGR-34 · Gizli bağlantı denetimi tırnak, ters tırnak ya da `]` ile atlatılıyor

- **Yer:** `src/baglanti.js:152-156`
- **Sorun:** İki düzenli ifade kullanılıyor:
  - `GIZLI`, `[yazı](adres)` içindeki adresi tırnak dahil yakalıyor;
  - `ADRES` ise tırnakta duruyor.

  İkisi dize eşitliğiyle eşleştirildiği için `[discord.com](https://kotu.site/'x)` gibi bir yazımda görünen adres
  bulunamıyor ve "görünen ile gidilen farklı" kuralı hiç çalışmıyor.
- **Senaryo:** `[discord.com](https://kotu.site/'x)`, `` [discord.com](https://kotu.site/`x) `` ya da
  `(<https://kotu.site/a'b>)`. `kotu.site` kendi başına şüpheli değilse mesaj geçer.
- **Güven:** Kodda doğrulandı. Discord'un bu yazımı tıklanabilir gizli bağlantı olarak gösterdiği canlıda
  denenmedi.
- **Düzeltme:** Gizli bağlantıları dize eşitliğiyle değil konumla eşleştir: tek bir düzenli ifade ya da tek bir
  ayrıştırıcı kullan. En azından, gizli hedef `adres` ile başlıyorsa eşleşmiş say.

#### VGR-35 · İletilen (forward) mesajlar hiçbir korumadan geçmiyor

- **Yer:** `src/koruma.js:160, 275-289`, `src/gorsel.js:87-99`. `src/` içinde `messageSnapshots` hiç geçmiyor.
- **Sorun:** Discord'un "ilet" özelliğiyle gelen mesajın `content` ve `attachments` alanları boştur; içerik
  `messageSnapshots` altındadır. Bağlantı, küfür, görsel ve tekrar (spam) süzgeçleri bu alana hiç bakmıyor.
- **Senaryo:** Dolandırıcı bağlantıyı ya da görseli kendi sunucusunda paylaşır, sonra hedef sunucuya iletir.
  Hiçbir süzgeç çalışmaz.
- **Düzeltme:** Denetlenecek metni ve ekleri toplarken `mesaj.messageSnapshots` içindekileri de ekle. Tekrar
  imzası da bunlardan hesaplansın.

#### VGR-36 · Görsel kararları bütün sunucularda ortak: bir sunucu ötekileri yanıltabiliyor

- **Yer:** `src/gorsel.js:64-81` (`kara`: diske yazılır, 90 gün; `temiz`: bellekte, 24 saat), `:170-171` (`suruyor`), `:250-264`
- **Sorun:** Görselin parmak izine göre verilen karar her sunucuda geçerli. Kara liste, risk süzgecinden bile
  önce denetleniyor. Modelin istemine mesaj metni de giriyor (`:176`), ama karar yalnızca görselin özetine
  bağlanıyor. Ayrıca "dolandırıcılık, güven %60" gibi eşiğin altındaki bir karar da görseli 24 saat boyunca
  **temiz** sayıyor (`:263`).
- **Senaryo A (dolandırıcılık görseli her yerde "temiz"):** Dolandırıcı kendi sunucusunda kapsamı "hepsi"
  yapar. Görseli "oyun modumun tasarımı" gibi yönlendirici bir metinle gönderir. Model eşiğin altında kalınca
  görsel bütün sunucularda 24 saat temiz sayılır. Aynı dosyayla hedef sunuculara baskın yapılır.
- **Senaryo B (masum görsel her yerde "dolandırıcılık"):** Bilinen bir mim görseli dolandırıcılık çağrıştıran
  metinle gönderilir. Model yakalarsa görsel 90 gün kara listede kalır. Öteki sunucularda o mimi paylaşan herkesin
  mesajı silinir, kişi varsayılan olarak 24 saat susturulur ve herkese açık "hesabı ele geçirilmiş olabilir"
  uyarısıyla adı anılır.
- **Düzeltme:**
  - `temiz`, `kara` ve `suruyor` kayıtlarını sunucu başına tut. Ya da küresel kara listeye ancak birkaç
    bağımsız sunucu aynı karara varınca ekle.
  - `dolandiricilik === true` olan ya da güveni düşük olan kararı asla "temiz" diye önbelleğe alma.
  - Karar mesaj metnine dayanıyorsa önbelleğe yalnız görselin özetiyle yazma.

#### VGR-37 · Görsel denetimi kotası ve kuyruğu tek sunucuyla tüketilebiliyor

- **Yer:** `src/gorsel.js:36-38, 143, 159-173`; `src/yapayzeka.js:67-75, 367-376`
- **Sorun:**
  - Günlük toplam sınır, görsel modeli Gemma değilse **60**, Gemma ise 1000. Sunucu başına sınır ise 200. Gemma
    olmayan bir modelde tek bir sunucu, Gemma'da beş sunucu, günün geri kalanında bütün sunucularda görsel
    denetimini kapatabiliyor.
  - Kuyruk da bütün sunucularda ortak: en fazla 30 iş, aynı anda 2 tane, her biri 30-70 sn. Bir sunucudan gelen
    ani bir yük kuyruğu 10 dakikadan uzun süre doldurur ve öteki sunucuların denetimleri sessizce atlanır.
  - Sunucu payı, iş kuyruğa girerken değil çalışırken düşülüyor.
- **Düzeltme:**
  - Sunucular arasında sırayla çalışan, adil bir kuyruk kur.
  - Payı kuyruğa girişte düş.
  - En çok kullanan sunucu dışındakiler için kapasite ayır.
  - Kota dolunca bot sahibine ve ilgili sunucunun günlüğüne haber ver.

#### VGR-38 · Haber kimliği sınırsız uzunlukta; durum dosyası şişip botu kilitliyor

- **Yer:** `src/haber-ayristir.js:89` (`kimlik`), `src/haber.js:219-223, 358-362`
- **Sorun:** Beslemedeki `guid`/`id` hiç kısaltılmadan "görüldü" listesine yazılıyor. Yerel denemede 58 KB'lık bir
  kimlik olduğu gibi saklandı.
- **Senaryo:**
  - Bir sunucu sahibi kendi barındırdığı 30 beslemeyi ekler (`SAHIP_BASI_SINIR`).
  - Bu beslemeler her turda 50 yeni öğe ve ~58 KB'lık kimlikler verir. Sayfa yine de 3 MB sınırının altında
    kalır.
  - Kaynak başına 300 kimlik tutulduğu için her kaynak ~18 MB yer kaplar.
  - Bütün `haber-durum.json` her kaynakta birkaç kez ana iş parçacığında, eşzamanlı okunup yazılır. Olay döngüsü
    bütün sunucular için durur, diske her turda gigabaytlar yazılır. Sonunda V8'in dize sınırına ulaşılır ve
    yazma hata vermeye başlar.
- **Düzeltme:** Kimliğin `sha256` özetini sakla (ya da 200 karaktere kısalt). Kaynak başına ve toplam boyut sınırı
  koy. Durumu kaynak başına ayrı dosyada ya da bellekte tutup belirli aralıklarla yaz.

#### VGR-39 · Caddy yönetim arayüzü yerel süreçlere açık olabilir

- **Yer:** `README.md:571-582` (Caddy örneğinde `admin` satırı yok), `kur.sh:144`
- **Sorun:** Caddy'nin yönetim arayüzü varsayılan olarak `localhost:2019`'da kimlik doğrulamasız açıktır. Herhangi
  bir yerel süreç `POST /load` ile bütün yapılandırmayı değiştirebilir. Bu süreç ele geçirilmiş bot da olabilir,
  tam kabuk erişimi olan `voyager-deploy` da (VGR-58).
- **Etki:**
  - Caddy kullanıcısının okuyabildiği her dosya yayınlanabilir.
  - Aynı Caddy'deki öteki siteler (helyosfer.me) ele geçirilebilir.
  - TLS anahtarları okunabilir.
- **Güven:** Olası. Sunucudaki Caddyfile depoda yok.
- **Düzeltme:** Caddyfile'ın başına `{ admin unix//run/caddy/admin.sock|0600 }` ekle (`systemctl reload caddy`
  çalışmaya devam eder) ya da `admin off` yaz. README örneğini de güncelle.

### 4.4 Düşük

#### VGR-40 · `/uyari sil` kendine ve üst roldekine işlem denetimi yapmıyor
`src/commands/uyari.js:105-130`. `ver` alt komutu `mudahaleEngeli` çağırıyor (`:44`); `sil` ve `temizle`
çağırmıyor. Bir moderatör `/uyari sil kullanici:@kendisi hepsi:True` ile kendi uyarılarını siliyor ve otomatik
ceza eşiğine hiç ulaşmıyor. Kendinden üst roldeki yetkililerin kaydını da silebiliyor. İşlem günlüğe yazılıyor ama
engellenmiyor. **Düzeltme:** Hedef sunucudaysa `sil` ve `temizle` içinde de `mudahaleEngeli` çağır.

#### VGR-41 · `/sor` ve `/ozetle paylas`, yazma izni olmayan kanala bot mesajı attırıyor
`src/commands/sor.js:26, 93-103`, `src/commands/ozetle.js:50-65`; `src/koruma.js:122` (bot mesajları
korumadan muaf).
- Etkileşim cevabı için kullanıcının yalnızca "Uygulama Komutlarını Kullan" izni olması yetiyor. Bu izin
  @everyone'da varsayılan olarak açık.
- #duyurular'a yazamayan bir üye `/sor soru:"Nitro hediye https://dlscord-gift.ru"` çalıştırınca bot soruyu
  kalın yazıyla ve tıklanabilir adresle o kanala yazıyor.
- `baglantisiz` yalnızca gizli bağlantıyı etkisiz kılıyor; ham adres kalıyor. Botun kendi mesajı da bağlantı
  süzgecinden muaf.

**Düzeltme:**
- Herkese açık cevapta kullanandan o kanalda Mesaj Gönder iznini iste; yoksa cevabı gizli ver.
- Soruyu ve model çıktısını `baglanti.denetle`'den geçir, ya da `inceleme.alan`'daki gibi ham adresleri kaldır.

#### VGR-42 · Görsel denetimi 5. görselle ya da 8 MB üstü dosyayla atlatılıyor
`src/gorsel.js:26, 91, 99`. 8 MB'tan büyük görseller özetlenmeden, kara listeye bile bakılmadan atılıyor
(Discord'un ücretsiz sınırı 10 MB). `.slice(0, 4)` yüzünden 4 zararsız görselin ardından gelen 5. görsel hiç
denetlenmiyor. **Düzeltme:**
- Büyük dosyaların da özetini çıkar (akış halinde) ve modele küçültülmüş halini gönder.
- Denetlenebilenden fazla görsel içeren mesajı risk işareti say.
- Bütün görselleri en azından kara listeye karşı denetle.

#### VGR-43 · Görsel indirmelerinde eşzamanlılık ve bellek sınırı yok
`src/gorsel.js:102-110, 243`. Görsel denetimi açık her sunucuda, riskli olsun olmasın her görselli mesaj
tamamen belleğe indiriliyor (4 × 8 MB). Kuyruktaki işler bu tamponları dakikalarca tutuyor (30 × 32 MB). Bunlara
bir de base64 kopyası ekleniyor. Çok hesaplı bir görsel baskını belleği gigabaytlara çıkarabilir. VGR-59'daki
bellek sınırı olmadığı için bu, sunucudaki öteki hizmetleri de etkiler. **Düzeltme:**
- Bütün sunucular için ortak bir indirme semaforu ve bayt bütçesi koy.
- Özetleri akış halinde çıkar.
- Görseli kara liste ve risk denetiminden sonra indir.

#### VGR-44 · `/cekilis`: biten kayıtlarda sınır, bekleme süresi yok; sınır yarışla aşılabiliyor
`src/cekilis.js:20-31, 143-148`; `src/commands/cekilis.js:20-41`.
- Sunucu başına 10'luk sınır yalnızca süren çekilişleri sayıyor. Bitenler sınırsız sayıda 7 gün saklanıyor.
- Bütün sunucuların çekilişleri tek bir `cekilisler.json`'da duruyor. Her "Katıl" tıklaması bu dosyayı eşzamanlı
  okuyup yazıyor.
- Ölçüm: 50.000 kayıtta tıklama başına ~96 ms, 200.000 kayıtta ~382 ms. Bu süre boyunca bütün bot donuyor.
- Sınır denetimi `await kanal.send`'den önce yapıldığı için paralel çağrılarla aşılabiliyor.

**Düzeltme:**
- `baslat` için sunucu başına bekleme süresi koy.
- Biten kayıtlar dahil sunucu başına bir sınır uygula.
- Yeri `await`'ten önce, eşzamanlı olarak ayır.
- Kayıtları sunucu başına ayrı dosyalarda tut.

#### VGR-45 · `/rolmenu` ve `/cekilis`, kullananın göremediği ya da yazamadığı kanala mesaj attırıyor
`src/commands/rolmenu.js:25, 39-43`, `src/commands/cekilis.js:16, 24-40`. Bu komutlar yalnızca botun o kanala
yazıp yazamadığını denetliyor. Rolleri Yönet yetkisi olan bir yardımcı #duyurular'a ya da yalnızca yetkililerin
gördüğü bir kanala, 1000 karakterlik serbest metin ve gizli bağlantılarla, resmi görünümlü bir kart attırabiliyor.
**Düzeltme:** Kullanandan hedef kanalda Kanalı Görüntüle ve Mesaj Gönder izinlerini iste. Bildirim komutlarında
(`/yayin`, `/haber`, `/instagram`, `/oyun`) da aynı denetimi uygula.

#### VGR-46 · `/koruma`, susturma yetkisi olmayan birine herkesi susturan kural koyduruyor
`src/commands/koruma.js:104-133, 233-246`; `src/koruma.js:121-124, 207-209`.
- Sunucuyu Yönet yetkisi olan ama Üyelere Zaman Aşımı Uygula yetkisi olmayan biri bunu yapabiliyor:
  - "merhaba" gibi sık kullanılan bir kelimeyi yasaklı kelimelere ekler;
  - susturma süresini 40.320 dakika (28 gün) yapar.
- O kelimeyi yazan herkes, kendisinden üst roldekiler de dahil, 28 gün susturulur.
- `/uyari kural`, kuralı koyandan aynı işlemi yapabilmesini istiyor (`uyari.js:149`); `/koruma` bunu istemiyor.

**Düzeltme:** Sıfırdan büyük bir susturma süresi koymak ya da süreli bir süzgeci açmak için Üyelere Zaman Aşımı
Uygula yetkisini iste.

#### VGR-47 · Üyelik onayı ve ilgi rolü menüsü, verdiği rolleri yeniden denetlemiyor
`src/topluluk.js:56-59` (`planla` rolleri adla eşleştirip benimsiyor), `:418-430` (`uyeOl`), `:432-453`
(`rolSec`).
- Şablondaki bir rolle tam aynı adı taşıyan önceden var olan bir rol kurulumca benimseniyor. Örnek: yönetim
  yetkileri olan "🎮 Oyuncu".
- O rolü artık herkes kendine verebiliyor.
- Bir yönetici sonradan bir ilgi rolüne yönetim yetkisi eklerse de durum aynı.
- `SECURITY_PROTOCOL.md` §2.4 bu denetimi şart koşuyor. `otoRolVer`, `rolmenu` ve `odulVer` yapıyor; bu iki yol
  yapmıyor.

**Düzeltme:**
- Her `roles.add`'den önce şu rolleri reddet:
  - botun yönettiği roller (`managed`),
  - yönetim yetkisi taşıyanlar (`yonetimRolu`),
  - botun rolüyle aynı ya da daha yüksek sıradakiler.
- Önizlemede yönetim yetkili rolleri ayrıca uyar.

#### VGR-48 · `/sunucukur` yetkili rollerini rol listesinin en altına koyuyor
`src/topluluk.js:127-132`, `src/sablonlar.js:16-17`.
- "⚙️ Yönetici" ve "🛡️ Moderatör" rolleri üye atma, yasaklama ve mesaj yönetme yetkileriyle oluşturuluyor.
- Rol listesinde en alta konuyorlar.
- Rolleri Yönet yetkisi olan, daha yukarıdaki herhangi bir rol bu rolleri kendine verebilir. Örnekler: kozmetik
  rolleri dağıtan bir "Yardımcı" rolü ya da başka bir bot.
- Sonuç kartı bu konuda uyarmıyor.

**Güven:** Olası. Bu, Discord'un yalnızca rol sırasına bakmasına dayanıyor; canlıda denenmedi.

**Düzeltme:**
- Yetkili rollerini izinsiz oluştur. Sonuç kartında "rolü yukarı taşıyıp sonra yetkileri ver" de.
- Ya da önizlemede Rolleri Yönet yetkisi taşıyan mevcut rolleri listele.

#### VGR-49 · `/sunucusil`, kullananın üstündeki rolleri silebiliyor
`src/topluluk.js:255-262` (`silinebilir` yalnızca botun sırasına bakıyor). Sahip, kurulumun oluşturduğu
"⚙️ Yönetici" rolünü yukarı taşıyıp baş yöneticilere vermiş olabilir. Daha alt sıradaki bir yönetici
`/sunucusil` ile bu rolü sildirebiliyor; kendi eliyle silemeyeceği bir rolü. **Düzeltme:** Sahip değilse
`r.position < member.roles.highest.position` şartını da ekle. Atlanan rolleri "Silemeyeceğim roller" altında
göster.

#### VGR-50 · `/sunucukur` ile `/sunucusil` aynı sunucuda aynı anda çalışabiliyor
`src/commands/sunucusil.js:127-135`, `src/topluluk.js:279, 312`.
- "İşlemde" işareti onaydan sonra, birkaç saniyelik denetim kaydı taramasının ardından konuyor.
- İşaret `finally` içinde, başka bir işlem başlamış olsa bile kaldırılıyor.
- İki yönetici aynı anda `/sunucusil` ve `/sunucukur` çalıştırırsa kurulum bilgileri karışır. Sonraki
  `/sunucusil` kurduklarını bulamaz, onay ve destek akışları bozulur.

**Düzeltme:**
- İşareti onay denetiminin hemen ardından, eşzamanlı olarak koy.
- Yalnızca işareti koyan kod kaldırsın.
- Silme planı olarak, kullanıcının gördüğü önizlemeyle yeni plan arasındaki ortak öğeleri kullan (bkz. VGR-73).

#### VGR-51 · Oyun adları ve açıklamalarıyla gizli bağlantı (VGR-10 gerilemesi)
`src/firsatlar.js:309, 338, 342` (`escapeMarkdown(o.ad)`; gizli bağlantı kaçırılmıyor), `:298` (GamerPower
açıklaması `baglantisiz`'den geçmiyor), `:172, 324` (Epic `pageSlug` `httpAdresi`'nden geçmeden bağlantıya
konuyor). Yerel denemede `Free Nitro](https://evil) [x` adı kartta `[Free Nitro](https://evil)` bağlantısına
dönüştü. **Düzeltme:** Adlar için `duzAd()`, açıklamalar için `baglantisiz()`; Epic adresi için `httpAdresi`.

#### VGR-52 · `/oyun ayar everyone:acik`, kullananın @everyone iznini sormuyor
`src/commands/oyun.js:62, 76-87`. Sunucuyu Yönet yetkisi olan ama @everyone atamayan biri, botun @everyone
atmasını açabiliyor (6 saatte bir). Bot bu izni davetle alıyor. 14 Ekim'de, denetimden sonra eklendi.
**Düzeltme:** `acik` için kullanandan `MentionEveryone` iste; `etiketEngeli`'nin @everyone karşılığı
(`SECURITY_PROTOCOL.md` §2.5).

#### VGR-53 · "Yanıtla" ile sürdürülen sohbet, `/sor` kısıtlamalarını atlıyor
`src/sohbet.js:158-183`. Yöneticiler `/sor`'u Entegrasyonlar'dan bir role ya da kanala sınırlasa bile herhangi
bir üye, başkasının `/sor` cevabını yanıtlayarak yapay zekâyı kullanabiliyor. Sunucu düzeyinde sohbeti kapatan
bir ayar da yok. **Düzeltme:** `/ayarla` altında bir "sohbet" anahtarı ekle; VGR-31'deki izin değerlendirmesini
burada da kullan.

#### VGR-54 · `kur.sh`, kopyalamadan sonra sembolik bağ denetlemiyor
`kur.sh:73-78, 86-97, 220`. Sembolik bağ denetimi kopyalamadan önce yapılıyor. `cp -r` ise kaynaktaki bir bağı
bağ olarak kopyalıyor. Sonra gelen `chmod -R` komut satırında verilen bağları izliyor. Kurulumu root, başka bir
kullanıcının yazabildiği bir klasörden çalıştırırsa (README'deki `~/voyager` ya da `/tmp`'deki bir klon) ve
`src` bağı `/etc`'yi gösterirse `/etc/shadow` 0644 olur. **Düzeltme:** `-L` denetimlerini kopyalamadan sonra
yinele, ya da `voyager-guncelle`'deki tar denetimli kopyayı burada da kullan.

#### VGR-55 · Ele geçirilmiş bot, bağımlılık kurulumunu değiştirebilir
`kur.sh:189-204`, `voyager-guncelle`.
- Bot ve `voyager-bagimliliklar` birimi aynı kullanıcıyla (`voyager`) çalışıyor.
- `npm ci` sürerken ele geçirilmiş bir bot, `/proc/<pid>/root/…` üzerinden kurulum klasörüne yazabilir.
- Yazdığı arka kapı root'a devredilip `node_modules`'a taşınır.
- Bu, root'a yükselme değil; ama VGR-19'un "bot kendi kodunu değiştiremesin" amacını boşa çıkarır.

**Güven:** Olası.

**Düzeltme:** Bağımlılık birimini ayrı bir kullanıcıyla çalıştır (`DynamicUser=yes` ya da ayrı bir hesap).

#### VGR-56 · `ws` açığı (GHSA-37g9-w4hg-h9qr); CI'daki denetim adımı başarısız
`package-lock.json` (`ws` 8.22.0).
- Açık, karşı tarafın sınırsız ping göndermesiyle belleği doldurmaya dayanıyor. Bot yalnızca Discord'un TLS'li
  ağ geçidine bağlanan bir istemci, bu yüzden gerçek risk düşük.
- Ama CI'daki `npm audit` adımı kırmızı. Bu yüzden `SECURITY_PROTOCOL.md`'deki yayın kontrol listesi
  karşılanmıyor.

**Düzeltme:**
- `npm update ws` (yalnızca kilit dosyası değişir; `@discordjs/ws` `^8.17.0` istiyor; 8.23.x mevcut).
- Yeni kilit özeti, sunucuda bağımlılıkların yeniden kurulmasına yol açar.

#### VGR-57 · Node sürüm politikası
`package.json:13` (`engines >=18`), `kur.sh:30`, `.github/workflows/test.yml:26`.
- Node 18'in ömrü 30 Nisan 2025'te, Node 20'nin ömrü 30 Nisan 2026'da bitti.
- Kod en az 18.18 istiyor (`net.setDefaultAutoSelectFamilyAttemptTimeout`, `ag.js:13`).
- CI, ömrü bitmiş 20'yi deniyor, 26'yı denemiyor.
- NodeSource deposu Ubuntu'nun otomatik güvenlik güncellemelerine dahil değil.

**Düzeltme:**
- `engines` değerini `>=22` yap; `kur.sh` 22'nin altını reddetsin.
- CI matrisini [22, 24, 26] yap.
- NodeSource'u otomatik güncellemenin izinli kaynaklarına ekle.

#### VGR-58 · `voyager-deploy` anahtarı kısıtsız
`vps/erisim-kur.sh:40, 50`. `authorized_keys` satırında `restrict` yok. Anahtar tam kabuk, port yönlendirme ve
ajan yönlendirme veriyor; VGR-30 ve VGR-39 buradan başlıyor. **Düzeltme:** Anahtarın başına `restrict,` ekle
(scp, sftp ve tek komut çalıştırmak yine çalışır).

#### VGR-59 · systemd servisinde eksik sıkılaştırmalar, bellek sınırı yok
`kur.sh:130-145`. Var olanlar iyi: `NoNewPrivileges`, `ProtectSystem=strict`, boş yetki kümesi. Eksik olanlar
Node'la uyumlu ve gerçekçi:
- `SystemCallFilter=@system-service`, `SystemCallArchitectures=native`;
- `ProtectKernelLogs`, `ProtectClock`, `ProtectHostname`, `RestrictRealtime`;
- `ProtectProc=invisible`, `ProcSubset=pid`;
- özellikle `MemoryMax=` (ör. 768M) ve `TasksMax=`.

Bellek sınırı olmadan VGR-38 ya da VGR-43 gibi bir sorun aynı makinedeki Caddy'yi ve öteki siteleri de
düşürebilir. `MemoryDenyWriteExecute` V8'i bozar, eklenmemeli.

#### VGR-60 · Veri dayanıklılığı: `fsync` yok, `data/` yedeği yok, çökme uyarısı yok
`src/depo.js:27-35, 60`, `kur.sh`.
- Yazmadan sonra `fsync` yapılmıyor. Ani elektrik kesintisinde dosya boş kalabilir.
- `oku` bozuk dosyayı kenara alıp varsayılanla devam ediyor. Böylece koruma, kilit ve günlük ayarları sessizce
  kapanır.
- `yayin-gizli.json` sıfırlanırsa Twitch abonelikleri bozulur.
- `data/` yedeklenmiyor.
- `Restart=always` ile çökme döngüsü kimseye haber verilmeden sürüyor.

**Düzeltme:**
- Dosyayı ve klasörü `fsync` et.
- Günlük, 0600 izinli bir `data/` yedeği al.
- `OnFailure=` birimi ya da dış bir erişilebilirlik denetimi ekle.

#### VGR-61 · İlgi rolü ve üyelik onayında bekleme süresi yok
`src/topluluk.js:432-453`. Her seçim sırayla 9'a kadar rol ekleme ve çıkarma isteği yapıyor. Kişi başına bir
sınır da yok. `rolmenu` ve `cekilis`'te 1,5 sn'lik bekleme var, burada yok. Birkaç hesap Discord'un genel hız
sınırını zorlayıp bütün sunucuları etkileyebilir. **Düzeltme:** `beklemeSayaci` ekle; rolleri tek bir
`member.roles.set(...)` farkıyla güncelle.

#### VGR-62 · Film adresine rastgele sorgu eklenerek önbellek atlatılıyor
`README.md:572-577`, `src/site/film.js:44`. Caddy `/film.mp4`'ü her sorgu dizesiyle veriyor. Bu yüzden
`/film.mp4?v=<rastgele>` her seferinde Cloudflare önbelleğini ıskalıyor ve sunucudan 10 MB çekiyor. Sunucunun
IP'sine doğrudan gidilirse Cloudflare tamamen atlanır. **Düzeltme:**
- Cloudflare'de `/film.*` için sorgu dizesini yok sayan bir önbellek kuralı koy, ya da Caddy yalnızca `?v=5`'i
  kabul etsin.
- Sunucunun güvenlik duvarında 80 ve 443'ü yalnızca Cloudflare IP'lerine aç.

### 4.5 Bilgilendirme

| Kimlik | Konu | Yer | Öneri |
|---|---|---|---|
| VGR-63 | İç hata metni kullanıcıya gösteriliyor (VGR-22 gerilemesi) | `src/kilit.js:56` → `commands/kilit.js:27, 58`; `topluluk.js:212` → `sunucukur.js:107`; `topluluk.js:294` → `sunucusil.js:74` | Kısa kullanıcı metni göster, ayrıntıyı kayda yaz |
| VGR-64 | `/sunucukur` ve `/sunucusil` toplu değişiklikleri botun günlüğüne yazmıyor | `gunluk.js:178` botun kendi denetim kayıtlarını atlıyor | `logGonder` ile kim çalıştırdı ve kaç öğe değişti, yaz |
| VGR-65 | Moderasyon sebebi kullanıcı etiketleyebiliyor | `ban.js:28`, `kick.js:25`, `sustur.js:37-41`, `uyari.js:61-69` | Bu cevaplarda `allowedMentions: { parse: [] }` |
| VGR-66 | Kod bloğu istisnası kandırılabiliyor: `` \``` `` ile sahte başlık | `yapayzeka.js:205-210` | Satır başındaki `#` ve `-#`'yi her yerde kaçır |
| VGR-67 | Tek bir HTTP 400, "düşünme" ayarını bütün süreç için kapatıyor | `yapayzeka.js:264-268`; `gorsel.js:25` GIF kabul ediyor | Yalnızca hata gövdesi `thinking` diyorsa kapat; GIF'i çıkar ya da ilk kareye çevir |
| VGR-68 | DNS sorgusu `indir`'in toplam süre sınırının dışında | `haber.js:73` (sayaç `:82`'de başlıyor) | Sorguyu da aynı son tarihle yarıştır |
| VGR-69 | HTTP sunucusunda Node'un varsayılan zaman aşımları, bağlantı sınırı yok | `yayin/index.js:176-215` | `requestTimeout` ~15 sn, `headersTimeout`, `maxConnections`; `Content-Length > 1 MB` hemen reddedilsin |
| VGR-70 | `index.js:95` hata nesnesinin tamamını kayda yazıyor | `src/index.js:95` | `hataMetni(hata)` |
| VGR-71 | Ayar dosyası her mesajda birkaç kez eşzamanlı okunuyor | `koruma.js:266`, `seviye.js:95`, `gunluk.js:25` | Ayarları bellekte tut, yazınca geçersiz kıl |
| VGR-72 | Çekiliş uç durumları | `cekilis.js:101, 108-129` | `iptal` bitmiş çekilişi "iptal" diye yeniden etiketliyor; iki eşzamanlı yeniden çekme aynı kişiyi seçebilir; `gerekenRol` çekilişte yeniden denetlenmiyor |
| VGR-73 | `/sunucusil` kullanıcının görmediği, yeniden hesaplanmış bir planı uyguluyor | `sunucusil.js:133` | Önizlemedeki kimliklerle kesişimi sil |
| VGR-74 | `/rolmenu` rol kimliğini doğrudan `customId`'den alıyor | `rolmenu.js:45-51` | Rolün `menuRolleri(interaction.message)` içinde olduğunu denetle (`SECURITY_PROTOCOL.md` §2.7) |
| VGR-75 | Mağaza metniyle inceleme yönlendirilebiliyor; sonuç 60 gün bütün sunucularda | `inceleme.js` | Satır başı `#`'yi kaçır; inceleme kartında kaynağı belirt |
| VGR-76 | `/ozetle`: özetlenen kişilere haber verilmiyor; NSFW kanal denetimi yok | `commands/ozetle.js` | Alt bilgiye "Mesajlar Google Gemini'ye gönderildi" yaz; yaş sınırlı kanallarda kapat ya da uyar |
| VGR-77 | Belgeler koddan geri kaldı | `SECURITY_PROTOCOL.md` §4 (eski `/sor` sınırları; `/ozetle`, görsel denetimi ve sohbet için satır yok); `SECURITY_AUDIT.md:55` (dotenv 16.6.1, gerçekte 18.0.7) | Güncelle; yeni özellikler için "Denetimden sonra eklenenler" kaydı aç |
| VGR-78 | Cloudflare analiz betiği CSP'ye takılıyor | Canlı sitede konsol hatası | Cloudflare Web Analytics'i kapat ya da CSP'ye `static.cloudflareinsights.com` ekle |
| VGR-79 | Git geçmişinde ~31 MB video; `.gitignore` eksikleri | `vps/film/`, `.gitattributes` | Filmi sürüm eki ya da LFS olarak tut; `*.mp4 binary`; `.env.*` ve `*.yarim`'ı yok say |
| VGR-80 | CI, `voyager-guncelle`'yi ve site betiklerini denetlemiyor | `erisim-kur.sh` içindeki heredoc | Betiği ayrı dosyaya çıkar; `bash -n`, ShellCheck ve `node --check src/site/*.js` ekle |

---

## 5. Kullanıcı deneyimi bulguları

Üç kullanıcı grubu ayrı ayrı ele alındı: botu ekleyip ayarlayan **yöneticiler**, botla etkileşen
**sıradan üyeler** ve tanıtım sayfasına gelen **ziyaretçiler**.

### 5.1 Liste

| Kimlik | Etki | Kim | Başlık |
|---|---|---|---|
| KD-01 | **Yüksek** | Yönetici | Bot eklenince hiçbir şey olmuyor |
| KD-02 | **Yüksek** | Moderatör | İzin eksikse moderasyon komutları herkese açık bir "düşünüyor…" bırakıyor; `/unban` eksik izni "yasaklı değil" diye gösteriyor |
| KD-03 | **Yüksek** | Üye | İlgi rolü menüsü seçilmeyen bütün rolleri siliyor |
| KD-04 | **Yüksek** | Üye | Panelde üyelere yönetici işlemleri gösteriliyor; alt bilgi bunun aksini söylüyor |
| KD-05 | **Yüksek** | Ziyaretçi | Sitedeki menü bağlantıları neredeyse boş bir ekrana iniyor |
| KD-06 | Orta | Yönetici | `/yardim` yeni yöneticide bile genel ana sayfayla açılıyor |
| KD-07 | Orta | Yönetici | Ayarların ve eksik izinlerin tek bir durum ekranı yok |
| KD-08 | Orta | Yönetici, üye | Kullanılamayan özellikler gösteriliyor; hata metinleri `.env`'den söz ediyor |
| KD-09 | Orta | Yönetici | `/kilit kapat` "kilidi kapat" diye okunuyor ama sunucuyu kilitliyor |
| KD-10 | Orta | Herkes | Üç ayrı adlandırma; `/yardım`, `/uyarı` yazınca bir şey çıkmıyor; panel araması Türkçe harfleri tanımıyor |
| KD-11 | Orta | Yönetici | Bir ayarı kaldırmanın beş ayrı yolu var |
| KD-12 | Orta | Herkes | Rehberler `gizli:True` yazmayı söylüyor; Discord evet/hayır'ı İngilizce gösteriyor |
| KD-13 | Orta | Herkes | Genel hata metinleri ne yapılacağını söylemiyor; eksik yetkinin adı verilmiyor |
| KD-14 | Orta | Moderatör | `/temizle` 14 günden eski mesajları sessizce atlıyor |
| KD-15 | Orta | Üye | Yapay zekâ kota ve hız sınırı hataları kanala herkese açık düşüyor |
| KD-16 | Orta | Üye | Rol menüsü hatası genel "bir hata oluştu" metnine düşüyor |
| KD-17 | Orta | Üye | Hatırlatıcılar listelenemiyor, iptal edilemiyor, sessizce kaybolabiliyor; süre yalnızca dakika |
| KD-18 | Orta | Moderatör | Kalıcı silmelerde onay yok: `/uyari sil hepsi`, `/seviye sifirla`, `/cekilis iptal` |
| KD-19 | Orta | Üye | Görsel süzgeci masum olabilecek kişiyi herkese açık adlandırıyor; kişiye özel mesaj gitmiyor |
| KD-20 | Orta | Yönetici | Karşılama mesajı değiştirilemiyor, denenemiyor |
| KD-21 | Orta | Herkes | "Günlük" hem "log" hem "daily" anlamında kullanılıyor |
| KD-22 | Orta | Ziyaretçi | Site açılırken 10 MB'lık videoyu tamamen indiriyor; durdurma düğmesi yok |
| KD-23 | Orta | Ziyaretçi | Başlıkların soluk ikinci yarısı okunmuyor (kontrast ~2,3:1); yüksek karşıtlık modunda başlıklar kayboluyor |
| KD-24 | Orta | Ziyaretçi | Sitedeki iddialar botun gerçekte açık olan özelliklerine bağlı değil |
| KD-25 | Orta | Ziyaretçi | Gizlilik, şartlar, destek bağlantısı, izin açıklaması, komut listesi ve paylaşım görseli yok |
| KD-26 | Orta | Yönetici | Ayar alt komutları kalabalık (`/oyun ayar` 9 seçenek); panel fazladan bir adım istiyor |
| KD-27 | Orta | Okur | README: kırık bağlantı, başlangıç 488. satıra gömülü, kodla çelişen cümleler |
| KD-28 … KD-43 | Düşük | | Bkz. [5.4](#54-düşük) |

### 5.2 Yüksek

#### KD-01 · Bot eklenince hiçbir şey olmuyor
`src/index.js:91`. `GuildCreate` yalnızca kayda bir satır yazıyor. Karşılama mesajı, davet edene özel mesaj ya da
izin denetimi yok. Yönetici, Discord'un "Yetkilendirildi" sayfasından sonra ne yapacağını tahmin etmek zorunda.

**Öneri:** Sistem kanalına (ya da botun yazabildiği ilk kanala) bir kart gönder. Kart eksik izinleri listelesin ve
üç düğme sunsun: "Boş sunucu: /sunucukur", "Hazır sunucu: Başlangıç adımları", "Yardım". Örnek metin:

> 👋 Voyager'ı eklediğin için teşekkürler! Başlamak için `/yardim` yaz ve **🚀 Başlangıç**'ı seç.

#### KD-02 · Moderasyon hatalarında kafa karıştıran geri bildirim
- `src/commands/ban.js:22-27` ve `kick.js:19-24` yalnızca rol sırasına bakıyor (`manageable`). Botun Üyeleri
  Yasakla/At izni olup olmadığına bakmıyor.
  - İzin yoksa önce herkese açık bir "Voyager düşünüyor…" mesajı çıkıyor.
  - Sonra `ban()` hata veriyor ve yalnızca "Komut çalışırken bir hata oluştu." yazılıyor.
  - Kanaldaki yarım mesaj zaman aşımına kadar kalıyor.
- `temizle.js:17-22`'de Mesajları Yönet izni eksikse aynı durum oluşuyor.
- `unban.js:19-20`'de `.catch(() => null)`, eksik izin hatasını (50013) "❌ Bu kullanıcı yasaklı değil." diye
  gösteriyor.

**Öneri:**
- Ertelemeden önce `uye.bannable` / `kickable` ve botun iznini denetle; eksikse gizli olarak cevap ver:

  > ❌ Yasaklayabilmem için bana **Üyeleri Yasakla** iznini ver (Sunucu Ayarları → Roller → Voyager).

- `index.js`'teki genel hata yakalayıcı, herkese açık ertelenmiş cevabı askıda bırakmak yerine düzenlesin.

#### KD-03 · İlgi rolü menüsü seçilmeyen bütün rolleri siliyor
`src/topluluk.js:385, 432-452`. Menü bütün üyelerin ortak kullandığı tek bir mesaj, bu yüzden kişinin mevcut
rollerini seçili gösteremiyor. Yalnızca yeni bir rol seçen üye, öteki bütün ilgi rollerini sessizce kaybediyor.
Açıklamadaki "seçmediklerin kaldırılır" cümlesi bunu söylüyor, ama kimse beklemiyor.

**Öneri:** Menüye dokunulduğunda, kişinin rolleri önceden seçili gelen gizli bir menü aç (`default: true`). Ya da
`/rolmenu`'deki gibi aç/kapa düğmelerine geç.

#### KD-04 · Panelde üyelere yönetici işlemleri gösteriliyor
- `/seviye`'nin varsayılan yetkisi yok (`commands/seviye.js:128-163`). Bu yüzden her üyenin panelinde
  "Seviye sistemi ayarları", "Seviye ödül rolü" ve kırmızı "♻️ Seviyeyi sıfırla" düğmesi çıkıyor.
- Basınca "❌ Bunun için Sunucuyu Yönet yetkin olmalı." cevabı geliyor.
- Alt bilgi ise "Yalnızca senin kullanabildiğin komutlar listelenir." diyor (`yardim.js:181`).
- `/uyari kural`'da da aynı durum var: varsayılan yetki Üyelere Zaman Aşımı Uygula, ama kural değiştirmek
  Sunucuyu Yönet istiyor.

**Öneri:** Panel işlemlerine alt komut başına yetki ekle (`yardim-islemler.js` içinde `yetki: 'ManageGuild'`) ve
listeyi buna göre süz. Ya da yönetim alt komutlarını kendi varsayılan yetkisi olan ayrı bir komuta taşı.

#### KD-05 · Sitedeki menü bağlantıları neredeyse boş bir ekrana iniyor
`src/site/index.html:164, 344-361, 407-408, 429`.
- "Özellikler", "Komutlar" ve "Neler yapar" bağlantıları 190vh'lik bir kaydırma sahnesinin başına iniyor.
- O noktada sahne henüz başlamamış: başlık %12 opaklıkta, öteki yazılar görünmüyor. Ziyaretçi siyah bir ekran
  görüyor.
- 52 px'lik sabit üst çubuk `scroll-margin-top: 20px`'ten de yüksek.

**Öneri:** Bağlantıları sahneden sonraki içeriğe yönlendir, ya da adresle gelindiğinde sahneyi bitmiş halde
göster. `scroll-margin-top: 64px`.

### 5.3 Orta

| Kimlik | Yer | Öneri |
|---|---|---|
| KD-06 | `commands/yardim.js:446` | Kullanıcı Sunucuyu Yönet yetkisine sahipse ve sunucuda henüz hiçbir şey ayarlanmamışsa `/yardim` Başlangıç sayfasıyla açılsın |
| KD-07 | Ayarlar 8 ayrı yerde; `ayarla.js:44` yalnızca 4'ünü anıyor | `/ayarla goster`'i genel bakışa çevir: her özellik açık mı kapalı mı, botun eksik izinleri, mesaj içeriği ve yapay zekâ durumu, her biri için "nasıl düzeltilir" satırı |
| KD-08 | `commands/koruma.js:26, 129, 150`; `ayarla.js:102`; `yapayzeka.js:311` | Kullanılamayan seçenek ve komutları gizle (`/ozetle`'deki `etkin` gibi). Sunucu yöneticisine `.env` deme: "Bu özellik bu botta şu an kullanılamıyor." |
| KD-09 | `commands/kilit.js:70-71` | `/kilit baslat` / `/kilit bitir` ya da `/kilit sunucuyu-kilitle` / `/kilit kilidi-ac`. Kilitlenince sistem kanalına "🔒 Sunucu geçici olarak kilitlendi" duyurusu |
| KD-10 | `/ban`, `/kick`, `/unban` İngilizce; ötekiler Türkçe ama şapkasız; `yardim.js:428-453` tam eşleşme arıyor | `setNameLocalizations({ tr: 'yardım' })` gibi Türkçe adlar; aramada ı/ğ/ü/ş/ö/ç'yi sadeleştir (`topluluk.js:559`'daki `kisaAd` hazır) |
| KD-11 | `bildirim-ayar.js:13-17`, `ayarla.js:158-173`, `seviye.js:91`, `uyari.js:207`, `koruma.js:61, 74` | Tek bir kalıp seç (ör. her yerde `kaldir` seçeneği) ve her `ayar` alt bilgisinde söyle |
| KD-12 | `yardim-gorevler.js:18, 33, 121, 146`; `yardim-rehberi.js` (11 yer); `uyari.js:110, 112` | Evet/hayır seçeneklerini `Evet`/`Hayır` seçimli metne çevir (`durum: Açık/Kapalı` gibi) ya da "**True**'yu seç (evet demek)" yaz |
| KD-13 | `index.js:121, 139, 147`; `komut-paneli.js:260, 266`; `haber.js:125` | "❌ Bir şeyler ters gitti. Botun bu kanalda gerekli izinleri olduğundan emin ol ve biraz sonra yeniden dene." Yetki hatasında yetkinin adı: "Bu komut **Yönetici** yetkisi ister." |
| KD-14 | `temizle.js:21-22` | "🧹 12 mesaj silindi. 38 mesaj 14 günden eski olduğu için Discord toplu silmeye izin vermiyor." |
| KD-15 | `sor.js:26-28`, `ozetle.js:50-58` | Sınırları ertelemeden önce denetle; hata olursa `deleteReply()` + gizli `followUp` |
| KD-16 | `rolmenu.js:58-67` | `topluluk.js:449-451`'deki gibi yakala: "❌ Rolünü değiştiremedim. Bir yöneticiye Voyager'ın **Rolleri Yönet** iznini ve rol sırasını kontrol etmesini söyle." |
| KD-17 | `hatirlatici.js:24`, `commands/hatirlat.js:8-15` | `/hatirlat liste` ve `/hatirlat iptal`; kanal yoksa özel mesaj; "2sa", "1g 3sa" gibi süreler |
| KD-18 | `uyari.js:111, 119-130`; `seviye.js:119-123`; `commands/cekilis.js:75-82`; `sunucular.js:43-49` | `/sunucusil`'deki gibi Evet/Vazgeç adımı: "⚠️ @Ali'nin 7 uyarısı kalıcı olarak silinecek ve otomatik ceza sayacı sıfırlanacak. Emin misin?" |
| KD-19 | `gorsel.js:214`, `koruma.js:213` | Kişiye özel mesaj: "Mesajın otomatik koruma tarafından silindi ve X süre susturuldun. Hata olduğunu düşünüyorsan yetkililere yaz." Yapay zekâ kararlarında kişinin adını herkese açık anma |
| KD-20 | `index.js:169`, `ayarla.js:147-149` | `mesaj` seçeneği (`{uye}`, `{sunucu}`, `{sayi}`) ve bir deneme seçeneği |
| KD-21 | `yardim-islemler.js:60` ("Günlük (log) kanalı"), `yardim-gorevler.js:20`, `yapayzeka.js:349` | Log için her yerde "kayıt kanalı" ya da "log kanalı" |
| KD-22 | `film.js:44-50`; video 10.428.043 bayt | Küçük ekranlara ~720p / 2-3 MB'lık sürüm ya da hiç video; görünür bir "Animasyonu durdur" düğmesi (WCAG 2.2.2) |
| KD-23 | `index.html:175` (`#4a4850` / `#000`); `:71, 138-141, 204-207, 320` | Soluk renk ~`#8a8790` (≥4,5:1); `@media (forced-colors: active) { color: CanvasText; background: none }` |
| KD-24 | `site.js:73-80`; `index.html:426, 441, 498, 590, 665` | Yapay zekâ ve mesaj içeriği bölümlerini de Instagram gibi yapılandırmaya bağla; `/yardim` görselini gerçek başlıkla ("Voyager · Yardım") eşle |
| KD-25 | `index.html:7-10, 410, 428, 642-676, 687, 692-697` | Alt bilgiye gizlilik, şartlar ve destek bağlantıları; davetin istediği 21 iznin kısa açıklaması; gerçek bir komut listesi; `og:image` |
| KD-26 | `oyun.js`, `yayin.js:64-68`, `haber.js:42`, `instagram.js:43`; `yardim.js:326-343` | Kaynak ya da yayıncı başına rol ayarını ayrı alt komuta taşı (`/yayin rol yayinci: rol:`) |
| KD-27 | `README.md:23` (`#acil-durum-kilidi-kitle-kilidiac`, başlık artık `/kilit`); `:68` ↔ `:116`; `:101` (`/sunucusil` eksik); `:560` | Bağlantıyı düzelt; "İlk 5 dakika" bölümünü "Neler yapar"ın hemen ardına al; sunucu işletme belgelerini `docs/` altına taşı |

### 5.4 Düşük

| Kimlik | Konu | Yer |
|---|---|---|
| KD-28 | Çoğul kazanana tekil fiil: "Tebrikler @a, @b! … kazandın." | `cekilis.js:78` → "kazandınız" |
| KD-29 | "Bu kanal kanalına" | `commands/cekilis.js:25`, `rolmenu.js:40` |
| KD-30 | Ham ayar adı: "✅ log-kanali ayarı kaldırıldı." | `ayarla.js:122` → "Günlük kanalı ayarı kaldırıldı." |
| KD-31 | Süreler kimi yerde "1440 dakika", kimi yerde "1 gün" | `sustur.js:40, 48`, `commands/koruma.js:116, 137, 165` → her yerde `sureMetni` |
| KD-32 | İzin adları tutarsız: "Kanalı Gör" ve "Kanalı Görüntüle" | Discord'un Türkçe arayüzündeki adlar kullanılmalı |
| KD-33 | "Görsel" ile "resim" karışık | `commands/koruma.js:26, 50-51`, README |
| KD-34 | Günlük kategorileri yalnızca 🟢/⚫ ile gösteriliyor | `ayarla.js:40` → "🟢 Açık · …" |
| KD-35 | Mobilde `/yardim` 4 menü ve bir düğme satırı yığıyor; üç menünün yer tutucusu neredeyse aynı | `yardim.js:296, 300, 376-396` |
| KD-36 | Panel metinleri: "Uyarılarına bak" (kişinin kendisi sanılıyor), "Seviyeye bak" | `yardim-islemler.js:17, 48` → "Üyenin uyarılarını gör", "Seviyeni gör" |
| KD-37 | `/yardim`'ın kendi yardım metni eski iki menülü düzeni anlatıyor | `yardim-rehberi.js:43` |
| KD-38 | Alt bilgideki "Gecikme: X ms" üyeler için gürültü | `yardim.js:181` |
| KD-39 | Çekiliş kartında katılımcı sayısı yok; yönetim komutları mesaj bağlantısı yapıştırmayı istiyor | `cekilis.js:35-53`, `commands/cekilis.js:5-12` → süren çekilişler için öneri listesi |
| KD-40 | `/kilit` metinleri "sahip dışında kimse yazamaz" diyor; Yönetici rolleri etkilenmiyor | `kilit.js:70`, `yardim-gorevler.js:173` |
| KD-41 | `/sunucukur`'un son adımı ("Voyager rolünü yeni rollerin üstüne taşı") büyük olasılıkla gereksiz | `sunucukur.js:119`, README:190 |
| KD-42 | Google Fonts render'ı engelliyor; ziyaretçinin IP'si Google'a gidiyor | `index.html:15` → yazı tipini kendi sunucundan ver |
| KD-43 | `CLIENT_ID` boşsa davet bağlantısı kırık çıkıyor; 5 × 190vh sahne sayfayı ~16 ekran boyu yapıyor | `site.js:28`, `sahne.js:63` |

---

## 6. Önceki denetimin düzeltmeleri

| Kimlik | Durum |
|---|---|
| VGR-01, 02, 04, 06, 07, 11 | Yerinde. SSRF koruması eşlenmiş IPv6, NAT64, CGNAT ve `::1` adresleriyle yeniden denendi; hepsi reddedildi |
| VGR-03, 14, 15 | Yerinde (`otoRolEngeli`, `otoRolVer`, `etiketEngeli`). Ama yeni kodda iki yer aynı denetimi atlıyor: VGR-47, VGR-52 |
| VGR-05 | Yerinde (`kilitle`). `ac` tarafında yeni bir yarış var: VGR-32 |
| VGR-08, 13 | Yerinde (destek talebi sınırları) |
| VGR-09 | Haber ve Instagram'da yerinde; `kilit.ac` ve `/sunucusil` bu kalıbı tekrarlıyor (VGR-32, VGR-50) |
| VGR-10 | **Gerileme:** oyun fırsatlarında (VGR-51) |
| VGR-12 | `/kilit`, `/sunucukur`, `/sunucusil` için yerinde; panel tarafında eksik (VGR-31) |
| VGR-16, 17 | Yerinde; yeni ortak kaynaklar (görsel kotası, çekiliş dosyası) aynı korumayı almamış (VGR-37, VGR-44) |
| VGR-18 | Yerinde |
| VGR-19, 20, 29 | `kur.sh` ve `voyager-guncelle` içinde yerinde; belgedeki film yönergesi atlatıyor (VGR-30); küçük açıklar VGR-54, VGR-55 |
| VGR-21 | Yerinde (canlıda `strict-transport-security: max-age=31536000`) |
| VGR-22 | **Gerileme:** `/kilit`, `/sunucukur`, `/sunucusil` (VGR-63) |
| VGR-23 | Yerinde (`hataMetni`); tek istisna `index.js:95` (VGR-70) |
| VGR-25, 26, 27, 28 | Yerinde. VGR-26'daki CI şu an `ws` yüzünden kırmızı (VGR-56) |

---

## 7. Sorunsuz bulunanlar

Kısaca; ayrıntılar inceleme notlarında.

- **Panel yetkisi:** Her düğme, menü ve formda yetki o anki izinlerle yeniden denetleniyor. Panel gizli
  (ephemeral) olduğu için başkası tıklayamıyor. Form filtresi kullanıcıyı da denetliyor. Formdan gelen
  kullanıcı, rol ve kanal değerleri gerçek Discord nesnelerine çözülüyor.
- **Moderasyon:** `/ban`, `/kick`, `/sustur`, `/uyari ver` rol sırasını, sahibi ve botu denetliyor. Otomatik ceza
  için uyarıyı verenin o yetkiye sahip olması gerekiyor.
- **Toplu etiket:**
  - Varsayılan `parse: ['users']`. Yapay zekâ çıktılarının hepsinde `parse: []` ve `SuppressEmbeds` var.
  - Bildirimlerde yalnızca seçilen rol etiketleniyor.
  - Kodda hiçbir yerde `parse: ['everyone']` yok.
- **SSRF:**
  - `haber.js` `indir` şema, port, kullanıcı bilgisi ve bütün DNS cevaplarını denetliyor ve doğrulanan IP'ye
    bağlanıyor. Yönlendirmeler yeniden denetleniyor.
  - Öteki bütün dış istekler sabit adreslere ve zaman aşımıyla gidiyor.
  - Görseller yalnızca Discord'un CDN'inden, yönlendirme kapalıyken indiriliyor.
- **Webhook'lar:**
  - Twitch'te HMAC ve uzunluk denetimi, Kick'te RSA imzası.
  - 10 dakikalık zaman penceresi, tekrar oynatmaya karşı koruma, 1 MB gövde sınırı.
  - JSON yalnızca imzadan sonra ayrıştırılıyor.
- **ReDoS:** Bağlantı, küfür ve başlık düzenli ifadeleri 4000 karakterlik girdilerle denendi; hepsi ≤11 ms.
  Besleme ayrıştırma ayrı bir iş parçacığında çalışıyor.
- **Sırlar:**
  - Git geçmişinde sır yok.
  - `.env` dosyası `root:voyager 640` izinli; `EnvironmentFile` kullanılmıyor, bu yüzden sırlar
    `/proc/<pid>/environ`'da görünmüyor.
  - Gemini anahtarı başlıkta gidiyor; anahtarlar kayda yazılmıyor.
- **Dağıtım:**
  - `voyager-guncelle`: tar denetimi, yol beyaz listesi, `--no-same-owner`, setuid bitlerinin temizlenmesi.
  - sudoers kuralları jokersiz ve `--no-pager` içeriyor.
  - CI: salt okuma izni, SHA'ya sabitlenmiş eylemler, Dependabot hem npm hem Actions için açık.
- **Site:**
  - `default-src 'none'` CSP, satır içi betik yok, yansıtılan girdi yok.
  - HSTS, `nosniff`, `no-referrer`, `frame-ancestors 'none'`.
  - `//` isteği 400 dönüyor (VGR-01).
  - `prefers-reduced-motion` ve Save-Data'ya uyuluyor; video `aria-hidden`.

---

## 8. Çözüm planı

Bulgular, birlikte değiştirilen dosyalara ve riske göre altı pakete ayrıldı. Her paket ayrı bir dal ve ayrı bir
PR olabilir. Süreler bir geliştirici için kabaca verilmiştir. Testler dahil, Discord'da deneme hariç.

### Paket 1: Acil (aynı gün)
| İş | Bulgular | Dosyalar | Süre |
|---|---|---|---|
| Film yönergesini güvenli hale getir; deploy anahtarına `restrict` | VGR-30, VGR-58 | `vps/film/README.md`, `vps/erisim-kur.sh` | 1 sa |
| Caddy yönetim arayüzünü kapat (sunucuda) | VGR-39 | Sunucudaki Caddyfile, `README.md` | 15 dk |
| `ws` güncellemesi; CI'yı yeşile döndür | VGR-56 | `package-lock.json` | 15 dk |

### Paket 2: Koruma süzgeçlerini sağlamlaştırma
| İş | Bulgular | Dosyalar | Süre |
|---|---|---|---|
| Bozuk adreste denetimin durmaması; adres başına `try` | VGR-33 | `baglanti.js`, `koruma.js` | 1 sa |
| Gizli bağlantıyı konumla eşleştirme | VGR-34 | `baglanti.js` | 2 sa |
| İletilen mesajları denetleme | VGR-35 | `koruma.js`, `gorsel.js` | 2 sa |
| Görsel kararlarını sunucu başına tutma; düşük güveni "temiz" saymama | VGR-36 | `gorsel.js` | 3 sa |
| Adil kuyruk, payı girişte düşme, bütçe uyarısı | VGR-37 | `gorsel.js`, `yapayzeka.js` | 4 sa |
| 5. görsel ve 8 MB üstü; indirme semaforu | VGR-42, VGR-43 | `gorsel.js` | 3 sa |
| Oyun adlarında gizli bağlantı | VGR-51 | `firsatlar.js` | 30 dk |

### Paket 3: Yetki ve tutarlılık
| İş | Bulgular | Dosyalar | Süre |
|---|---|---|---|
| Panelde Entegrasyonlar kurallarını değerlendirme | VGR-31, VGR-53 | `komut-paneli.js`, `yardimci.js`, `sohbet.js` | 4 sa |
| `kilit.ac` yeniden okuma + test | VGR-32 | `kilit.js` | 1 sa |
| `/sunucukur`-`/sunucusil` kilidi; önizleme kesişimi; üstteki rolleri koruma | VGR-49, VGR-50, VGR-73 | `topluluk.js`, `sunucusil.js` | 2 sa |
| Kullanan için kanal izni denetimi (rol menüsü, çekiliş, bildirimler, `/sor` herkese açık cevap) | VGR-41, VGR-45 | `yardimci.js` + komutlar | 2 sa |
| `/uyari sil` hiyerarşi; `/koruma` susturma yetkisi; `/oyun` @everyone yetkisi | VGR-40, VGR-46, VGR-52 | `uyari.js`, `koruma.js`, `oyun.js` | 1 sa |
| İlgi rolü ve onayda rol denetimi + bekleme süresi | VGR-47, VGR-61 | `topluluk.js` | 1,5 sa |
| Rol menüsünde `customId` doğrulama | VGR-74 | `rolmenu.js` | 15 dk |

### Paket 4: Kaynak ve dayanıklılık
| İş | Bulgular | Dosyalar | Süre |
|---|---|---|---|
| Haber kimliklerini özetleme, boyut sınırı | VGR-38 | `haber.js`, `haber-ayristir.js` | 1,5 sa |
| Çekiliş kayıt sınırı, bekleme, sunucu başına dosya | VGR-44, VGR-72 | `cekilis.js` | 3 sa |
| `fsync`, ayar önbelleği | VGR-60, VGR-71 | `depo.js` | 2 sa |
| systemd: `MemoryMax`, `SystemCallFilter` vb.; `OnFailure`; `data/` yedeği; bağımlılık birimine ayrı kullanıcı | VGR-55, VGR-59, VGR-60 | `kur.sh` | 3 sa (+ Linux'ta deneme) |
| `kur.sh` kopyadan sonra bağ denetimi | VGR-54 | `kur.sh` | 30 dk |
| HTTP zaman aşımları; film önbellek kuralı | VGR-62, VGR-69 | `yayin/index.js`, Cloudflare | 1 sa |
| Node ≥22, CI matrisi | VGR-57, VGR-80 | `package.json`, `kur.sh`, `test.yml` | 1 sa |

### Paket 5: Kullanıcı deneyimi, bot
| İş | Bulgular | Süre |
|---|---|---|
| Karşılama kartı + eksik izin denetimi; `/yardim` yeni sunucuda Başlangıç'la açılsın | KD-01, KD-06 | 3 sa |
| Moderasyon geri bildirimi: ertelemeden önce izin denetimi, `/unban`, genel hata metinleri, `/temizle` açıklaması | KD-02, KD-13, KD-14, VGR-63, VGR-65 | 3 sa |
| İlgi rolü menüsünü kişiye özel, önceden seçili hale getirme | KD-03 | 2 sa |
| Panelde alt komut başına yetki | KD-04 | 1,5 sa |
| Kalıcı silmelerde onay adımı | KD-18 | 2 sa |
| Kullanılamayan özellikleri gizleme; yapay zekâ hatalarını gizli verme | KD-08, KD-15 | 2 sa |
| `/ayarla goster` genel durum ekranı | KD-07 | 3 sa |
| Türkçe ad yerelleştirmeleri, aramada harf sadeleştirme, Evet/Hayır | KD-10, KD-12 | 3 sa |
| `/kilit` alt komut adları; `/hatirlat liste/iptal`; karşılama metni; görsel süzgecinde özel mesaj | KD-09, KD-17, KD-19, KD-20 | 4 sa |
| Dil ve küçük düzeltmeler | KD-16, KD-21, KD-28 … KD-41 | 2 sa |

### Paket 6: Site ve belgeler
| İş | Bulgular | Süre |
|---|---|---|
| Menü bağlantıları, kontrast, yüksek karşıtlık modu | KD-05, KD-23 | 1,5 sa |
| Mobil video sürümü + durdurma düğmesi; film önbelleği | KD-22, VGR-62 | 2 sa |
| Gizlilik, şartlar, destek, izin açıklaması, komut listesi, `og:image`; Cloudflare analizi; yazı tipini kendi sunucundan verme | KD-25, VGR-78, KD-42 | 3 sa |
| İddiaları yapılandırmaya bağlama | KD-24 | 1 sa |
| README düzeni ve düzeltmeleri; `SECURITY_PROTOCOL.md` güncellemesi; yeni özellikler için kayıt | KD-27, VGR-77 | 2 sa |

**Önerilen sıra:** 1 → 2 → 3 → 5 (ilk üç satırı) → 4 → 6 → 5'in geri kalanı. Paket 2 ile 3 farklı dosyalara
dokunduğu için paralel yürüyebilir. Paket 4'teki `kur.sh` işi ise Linux'ta denenmeden yayına alınmamalı.

**Her pakette:**
- regresyon testleri eklenmeli (özellikle VGR-32, VGR-33, VGR-34, VGR-35, VGR-38, VGR-51);
- değişiklikler `test/DISCORD_DENEME.md`'deki listeye eklenip gerçek bir deneme sunucusunda denenmeli;
- `SECURITY_PROTOCOL.md`'deki sınır tablosu güncellenmeli.

---

## 9. Doğrulanamayanlar

- Sunucudaki gerçek Caddy yapılandırması: VGR-39 ve VGR-62 buna bağlı.
- Sunucunun dosya izinleri, güvenlik duvarı ve Cloudflare ayarları (kaynak IP kısıtı).
- Developer Portal'da botun herkese açık olup olmadığı. Kapalıysa "kendi sunucusunun yöneticisi" saldırganı ve
  sunucular arası bulguların çoğu (VGR-32, 36, 37, 38, 44) büyük ölçüde ortadan kalkar.
- Discord'un davranışına dayanan noktalar: VGR-34'teki bağlantının tıklanabilir görünmesi, VGR-41'de yazma izni
  olmadan cevap, VGR-48'de rol sırası, VGR-31'de geçersiz kılmaların yalnızca yazılan komutta uygulanması.
  Discord bağlayıcısı bu oturumda bağlanamadı.
- `kur.sh`, `erisim-kur.sh` ve önerilen systemd değişikliklerinin Linux'ta çalışması. Bu ortam Windows; ShellCheck
  yüklü değil.
- Gemini'nin GIF'e ve 400 hatalarına gerçek tepkisi (VGR-67).

---

## 10. Düzeltme durumu (13 Aralık 2026)

Düzeltmeler `denetim/aralik-2026-duzeltmeler` dalında. Bütün testler geçiyor: 248 test, 0 hata; yeni regresyon testleri
`test/denetim-*.test.js` dosyalarında. Hiçbiri gerçek bir Discord sunucusunda ya da Linux'ta denenmedi. Denenecekler
`test/DISCORD_DENEME.md` içindeki "Aralık 2026 düzeltmeleri" bölümünde.

**Güvenlik**

| Kimlik | Durum |
|---|---|
| VGR-30 | Düzeltildi. Film yönergesi `mktemp -d`, `-L` denetimi ve `install -m 644 -T` kullanıyor; root, deploy kullanıcısının klasörüne hiç yazmıyor. `erisim-kur.sh` de o klasöre `runuser` ile yazıyor |
| VGR-31, VGR-53 | Düzeltildi. Panel ve "Yanıtla" sohbeti Entegrasyonlar kurallarını değerlendiriyor; kurallar okunamazsa yönetici olmayanlara kapalı |
| VGR-32 | Düzeltildi; regresyon testi var |
| VGR-33, VGR-34, VGR-35 | Düzeltildi; regresyon testleri var. `[**discord.com**](…)` biçimi de artık yakalanıyor |
| VGR-36 | Düzeltildi. Kararlar sunucu başına tutuluyor; eski ortak kara liste kayıtları yok sayılıp siliniyor |
| VGR-37 | Düzeltildi, bir eksikle: sunucular sırayla çalışıyor, pay kuyruğa girişte düşülüyor, sunucu payı ortak bütçenin dörtte birini aşmıyor, pay bitince sunucunun log kanalına günde bir uyarı gidiyor. Bot sahibine yalnızca konsol kaydıyla haber veriliyor |
| VGR-38 | Düzeltildi. Kimliklerin özeti saklanıyor; eski kayıtlar okunurken dönüştürülüyor, haberler yeniden duyurulmuyor |
| VGR-39, VGR-62 | Sunucuda yapılacak: Caddy ayarı README'de. Kod değişikliği yok |
| VGR-40 … VGR-47 | Düzeltildi |
| VGR-42 | Düzeltildi, bir eksikle: 25 MB'a kadar bütün görseller kara listeye karşı denetleniyor. 8 MB üstü görseller modele gönderilmiyor (küçültülmüş kopya da yok) |
| VGR-48 | Uyarıyla çözüldü: önizleme ve sonuç kartı, yeni yetkili rollerinin üstündeki Rolleri Yönet rollerini listeliyor ve rollerin yukarı taşınmasını söylüyor. Roller izinsiz oluşturulmuyor |
| VGR-49, VGR-50, VGR-51, VGR-52 | Düzeltildi |
| VGR-54, VGR-55, VGR-59, VGR-60 | Düzeltildi; **Linux'ta denenmedi**. `ProcSubset=pid` bilerek eklenmedi (Node'un `os.cpus()` çağrısını bozar) |
| VGR-56 | Düzeltildi (`ws` 8.23.2); `npm audit` 0 açık |
| VGR-57 | Düzeltildi (Node ≥ 22; CI 22, 24, 26) |
| VGR-58 | Kısmen: anahtara `restrict` eklendi. Anahtar hâlâ komut çalıştırabiliyor ve kendi `authorized_keys` dosyasını değiştirebiliyor. Tam çözüm root'a ait bir `AuthorizedKeysFile` ile zorunlu komut gerektirir |
| VGR-61 | Düzeltildi |
| VGR-63 … VGR-76 | Düzeltildi. VGR-63 kapsamına `/haber ekle` de alındı |
| VGR-77 | README ve `SECURITY_PROTOCOL.md` güncellendi |
| VGR-78 | Kod değişmedi (CSP bilerek sıkı). Cloudflare panelinde bu alan adı için Web Analytics / RUM kapatılmalı |
| VGR-79 | `.gitattributes` ve `.gitignore` düzeltildi. Git geçmişi yeniden yazılmadı; videoyu LFS'e ya da sürüm ekine taşımak öneri olarak kaldı |
| VGR-80 | Düzeltildi. `voyager-guncelle` ayrı dosya (`vps/voyager-guncelle.sh`); CI'da `bash -n`, ShellCheck ve `node --check` var. ShellCheck ilk push'ta kırmızı verebilir |

**Kullanıcı deneyimi**

| Kimlik | Durum |
|---|---|
| KD-01 … KD-09 | Düzeltildi. KD-09: `/kilit baslat` ve `/kilit bitir` |
| KD-10 | Düzeltildi; canlıda denenmeli. Türkçe adlar (`yardım`, `uyarı`, `çekiliş` …) `npm run komutlar` sonrası görünür |
| KD-11 | Düzeltildi. Bir ayarı kaldırmanın tek yolu, o ayarın alt komutundaki `kaldir` seçeneği: `/ayarla sifirla` kalktı (`/ayarla gunluk` ve `hosgeldin` içinde `kaldir`), `/seviye odul` ve `/uyari kural` da `kaldir` aldı, `/seviye ayar` duyuru kanalını kaldırabiliyor. Boş bırakılan seçenek artık hiçbir şeyi kaldırmıyor. Listeden öğe çıkarmak `cikar` olarak kaldı (`/haber cikar`, `/koruma kelime islem:Çıkar`). Her ayar kartının alt bilgisi kaldırmayı anlatıyor. Eski biçimler (`/ayarla sifirla`, `islem:Kuralı kaldır`) komutlar yeniden yüklenene kadar çalışmaya devam ediyor |
| KD-12 | Kısmen: rehberlerin anlatımı Discord'un gösterdiği **True**/**False**'a göre yazıldı; komut örneklerinde `gizli:True` kaldı |
| KD-13 … KD-25 | Düzeltildi |
| KD-26 | Düzeltildi. `/oyun ayar` 9 seçenekten 4'e indi; bedava oyunlar `/oyun bedava`, indirimler `/oyun indirim` oldu. Kaynak, yayıncı ve hesap başına rol `/haber rol`, `/yayin rol`, `/instagram rol` alt komutlarına taşındı. Hiçbir ayar alt komutu 5'ten fazla seçenek almıyor; `/yardim` paneli artık hiçbir işlemde "hangi seçenekler" adımını sormuyor (testle denetleniyor). Eski seçenekler komutlar yeniden yüklenene kadar çalışıyor |
| KD-27 | Düzeltildi |
| KD-28 … KD-43 | Düzeltildi. KD-25'in paylaşım görseli için filmden 1200×630'luk yeni bir görsel üretildi (`/paylasim.jpg`); `film.jpg` siyah ilk karedir |

**Yayına almadan önce**

1. Yeni dalı gerçek bir deneme sunucusunda dene (`test/DISCORD_DENEME.md`).
2. Sunucuda `kur.sh` ile `erisim-kur.sh`'ı README'deki sırayla yeniden çalıştır. Servis kısıtlamalarını önce bir
   deneme makinesinde ya da yanında ikinci bir yönetici oturumu açıkken dene.
3. `npm run komutlar` ile komutları yeniden kaydet. `/kilit` alt komutlarının adı, `/hatirlat`, KD-11 ve KD-26'nın
   yeni seçenek ve alt komutları ile Türkçe adlar ancak bundan sonra görünür.
4. Caddy ayarını ve Cloudflare'deki iki ayarı yap: Web Analytics kapalı, kaynak IP kısıtı.
