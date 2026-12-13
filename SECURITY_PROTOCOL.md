# Voyager güvenlik protokolü

Bu belge, botu geliştirirken ve işletirken uyulacak kuralları anlatır. Yalnızca bu depoda gerçekten bulunan araçlara
dayanır: Node.js, `discord.js`, `.env`, `data/` klasörü, `npm test`, GitHub Actions (`.github/workflows/test.yml`),
`kur.sh` ve `vps/` betikleri. Depoda container yoktur. Testler her push'ta kendiliğinden çalışır; yayına alma elle yapılır.

Denetimde bulunanlar, alınan kararlar ve kalan riskler için: [SECURITY_AUDIT.md](SECURITY_AUDIT.md) (Ekim 2026) ve
[DENETIM_2026-12.md](DENETIM_2026-12.md) (Aralık 2026). Aşağıda `VGR-` ile başlayan numaralar bu belgelerdeki bulgulardır.

## 1. Sırlar

**Nerede dururlar**

| Sır | Yer | Kim üretir |
|---|---|---|
| `DISCORD_TOKEN` | `.env` | Developer Portal → Bot → Reset Token |
| `TWITCH_CLIENT_SECRET`, `KICK_CLIENT_SECRET` | `.env` | Platformların geliştirici konsolları |
| `YOUTUBE_API_KEY` | `.env` | Google Cloud Console |
| `GEMINI_API_KEY` | `.env` | Google AI Studio (YouTube anahtarından ayrı; yalnızca Gemini API'sine kısıtlı) |
| `META_APP_SECRET`, `INSTAGRAM_TOKEN` | `.env` | Meta geliştirici paneli, Graph API Explorer |
| Twitch webhook imza anahtarı | `data/yayin-gizli.json` | Bot (ilk kullanımda) |
| Uzun ömürlü Instagram jetonu | `data/instagram-jeton.json` | Bot (`.env`'deki jetonu değiştirir ve yeniler) |
| Dağıtım SSH anahtarı | Geliştirici makinesinde `~/.ssh/voyager_vps` | `ssh-keygen` |
| Dağıtım hedefi | `vps/.hedef` | Elle |

**Kurallar**

- `.env`, `data/` ve `vps/.hedef` git dışındadır (`.gitignore`). Commit'ten önce `git status` ile bunların listede
  olmadığına bak. Yeni bir sır dosyası eklersen `.gitignore`'a da ekle.
- Sunucuda kod (`/opt/voyager`) root'a aittir; `.env` `root:voyager 640` (bot okur, değiştiremez), `data/`
  `voyager 700` izinlidir. `kur.sh` ve `src/depo.js` bunu kendisi ayarlar. Elle gevşetme.
- Sır değerlerini koda, README'ye, commit mesajına, sohbet mesajına ya da ekran görüntüsüne koyma. `.env.example`
  yalnızca anahtar adlarını ve açıklamaları içerir; değer yazma.
- Yerelde denerken ayrı bir Discord uygulaması ve ayrı bir jeton kullan. Canlı jetonla yerelde bot başlatma: iki
  kopya aynı anda çalışır ve aynı olaylara iki kez cevap verir.
- Kodda sırları yalnızca `process.env` üzerinden oku. Bir sırrı `console.log` ya da `console.error` ile yazdırma;
  anahtar taşıyan bir adresi (ör. `…&key=…`, `…access_token=…`) hata mesajına ya da kayda koyma.
- Testlere gerçek anahtar koyma. Gereken anahtarı testin içinde üret (`test/guvenlik.test.js` böyle yapar).

**Yenileme (rotasyon)**

| Sır | Nasıl |
|---|---|
| Discord jetonu | Developer Portal → Bot → Reset Token. Sunucuda `sudo nano /opt/voyager/.env`, sonra `sudo systemctl restart voyager`. Eski jeton anında geçersiz olur |
| Twitch, Kick gizli anahtarı | Platformun konsolunda yenile, `.env`'i güncelle, botu yeniden başlat |
| YouTube anahtarı | Google Cloud Console'da yenisini üret, eskisini sil, `.env`'i güncelle, yeniden başlat |
| Instagram jetonu | Yeni jetonu `.env`'e yaz ve bir saat içinde botu yeniden başlat. Bot jetonun değiştiğini anlar, saklananı atıp uzun ömürlüsünü yeniden alır |
| Twitch webhook imza anahtarı | Hazır bir adım yok. `data/yayin-gizli.json` silinirse bot yeni anahtar üretir, ama Twitch'teki mevcut abonelikler eski anahtarla imzalamaya devam eder ve bildirimleri reddedilir. Temiz yol: dosyayı sildikten sonra Twitch yayıncılarını `/yayin cikar` ile çıkarıp yeniden eklemek |
| Dağıtım SSH anahtarı | Yeni anahtar çifti üret; açık anahtarı `vps/erisim-kur.sh` ve `vps/voyager-guncelle.sh` ile aynı klasöre gönderip `sudo bash erisim-kur.sh <yeni.pub>` çalıştır (eski anahtarın yerine yazar, `restrict` ekler). Eski özel anahtarı sil |

Bir sırrın sızdığından şüpheleniyorsan beklemeden yenile (bkz. bölüm 6).

## 2. Yeni komut ya da özellik eklerken yetki

Yetki denetimleri `src/yardimci.js` içinde, tek yerde durur. Yeni bir komutta aynı kuralı yeniden yazma; oradakini
çağır. Yeni bir komut yazarken şunların her birine cevap ver.

1. **Kim kullanabilir?** Herkese açık değilse `setDefaultMemberPermissions` ile gereken yetkiyi bildir. Sunucu
   dışında anlamı yoksa `setContexts(InteractionContextType.Guild)` ekle.
2. **Geri alınması zor mu?** Discord'un yetki denetimini sunucu yöneticileri Entegrasyonlar bölümünden gevşetebilir.
   Komut sunucunun yapısını değiştiriyorsa (kanalları kilitlemek, toplu kanal ya da rol oluşturmak, toplu silmek)
   komuta `kesinYetki: true` ekle: `index.js` bildirilen yetkiyi `komutYetkisiVar` ile kendisi de denetler.
   Şu an `/kilit`, `/sunucukur` ve `/sunucusil` böyle. `/yardim` panelinden çalıştırılan **her** komutta bu denetim yapılır
   (`src/komut-paneli.js` içindeki `calistirilabilir`); panelde Entegrasyonlar bölümündeki ek izinler geçmez.
   **Kısıtlamalar ise geçer:** Discord, Entegrasyonlar'da bir komutu bir role, kişiye ya da kanala kapatan kuralları
   yalnızca komut yazılınca uygular. Komutu başka bir yoldan çalıştıran her kod (panel, düğme, menü, "Yanıtla" ile
   sürdürülen `/sor`) aynı kuralları `komutKullanabilir` (ya da `entegrasyonIzinleriniYukle` + `entegrasyonIzniVar`)
   ile kendisi uygulamalı. Kurallar okunamazsa Yönetici olmayanlar için komut kapalı sayılır (VGR-31, VGR-53).
3. **Başka bir üyeye işlem yapıyor mu?** `mudahaleEngeli`'ni çağır: kendine, bota, sunucu sahibine ve eşit ya da
   yüksek roldeki üyeye işlem yapılmasını engeller.
4. **Bot bir rol veriyor ya da bir rolü ayara bağlıyor mu?** Komutu kullanan kişi o rolü kendisi de verebiliyor
   olmalı; bot kendi yetkisiyle iş yaptığı için "komutu kullanabiliyor" olmak "bu rolü verebilir" demek değildir.
   Örnek `otoRolEngeli`: Rolleri Yönet yetkisi, rol sıralaması ve yönetim yetkisi taşıyan rolün reddi
   (`YONETIM_IZINLERI`). Rolü sonradan veren kod da aynı listeye bakar (`otoRolVer`).
5. **Bot bir rolü etiketleyecek mi?** Rolü seçen kişi onu kendisi de etiketleyebiliyor olmalı: `etiketEngeli`.
6. **Yalnızca bot sahibine mi?** `sahipKomutu: true` koy ve çalıştırırken `sahipMi` ile denetle
   (`src/commands/sunucular.js`).
7. **Düğme, menü ya da form mu?** `customId`'yi sabit bir tabloda karşıla (`src/topluluk.js` içindeki `ISLEMLER`).
   Düğmeye kimin bastığını her seferinde yeniden denetle: düğmeyi gören herkes basabilir. Menüden gelen değerleri
   kodda tanımlı listeyle eşle; gelen değeri doğrudan rol ya da kanal kimliği olarak kullanma.
   Yeni komut `/yardim` panelinde kendiliğinden çıkar: `src/yardim-islemler.js`'e adını ekle (test eksikse uyarır).
   Seçeneksiz ve geri alınması zor bir işlemse `tehlikeli: true` ver; panel çalıştırmadan önce onay ister. Alt komut
   komutun kendisinden fazla yetki istiyorsa (ör. `/seviye ayar`) `yetki: 'ManageGuild'` ver; panel onu yetkisi
   olmayana göstermez. Komutun içinden onay gerekiyorsa `src/onay.js` içindeki `onayIste`'yi kullan.
8. **Botun yetkisi yetiyor mu?** İşlemden önce botun iznini denetle ve eksikse açıkça söyle
   (`yazabilirMi`, `uye.moderatable`, `ben.permissions.has`). Denetimi `deferReply`'dan **önce** yap: herkese açık
   ertelenmiş bir cevaptan sonra gelen hata kanalda "düşünüyor…" bırakır.
9. **Cevap kime görünür?** Ayar cevaplarını `MessageFlags.Ephemeral` ile yalnızca komutu kullanana göster. Bot,
   kullanıcının yazdığı ya da istediği bir şeyi bir kanala herkese açık yazıyorsa (`/sor` cevabı, `/ozetle paylas`,
   hoş geldin mesajı, rol menüsü, çekiliş, bildirim kanalı seçimi) kişi o kanala kendisi de yazabiliyor olmalı:
   `kullaniciYazabilirMi`. Yazamıyorsa cevap yalnızca ona gösterilir ya da seçim reddedilir. Sınır, kota ve hata
   mesajları her zaman yalnızca komutu kullanana gider (VGR-41, VGR-45).
10. **Sunucular birbirini etkiliyor mu?** Veriyi her zaman `interaction.guildId` ile ayır. Bütün sunucuların
    paylaştığı bir kaynağa (ortak sınır, dış servis kotası) dokunuyorsan bölüm 4'teki sınırları koy. Bir moderasyon
    kararını etkileyen her önbellek ya da liste (görsel kara listesi, "temiz" kaydı gibi) sunucu başına tutulur:
    bir sunucunun verisi başka bir sunucuda mesaj sildiremez ya da denetimi atlatamaz (VGR-36). Bütün sunucuların
    yedeğini tek dosyada tutan kod (`kilit`) beklemeden sonra dosyayı yeniden okur ve yalnızca kendi sunucusunun
    girdisini değiştirir (VGR-32).

## 3. Dış girdiler

Kullanıcının yazdığı her şey, webhook gövdeleri ve internetten indirilen her içerik güvenilmezdir.

**Kullanıcı metni**

- Seçeneklere `setMaxLength`, `setMinValue`, `setMaxValue` koy; seçilebilecek değerler belliyse `addChoices` kullan.
- Bir adı dış servisin adresine koymadan önce düzenli ifadeyle sına (`adAyikla` ve ardından gelen denetimler:
  `twitch.js`, `kick.js`, `youtube.js`, `instagram.js`). Adrese `encodeURIComponent` olmadan metin ekleme.
- Kullanıcının yazdığı metni bir kimlik ya da yetki kararına karıştırma. Karıştırmak zorundaysan değeri sabit bir
  yerden oku (örnek: destek odasının sahibi konunun yalnızca başından okunur, `odaSahibi`).
- Dosya adı, klasör yolu ya da `depo.oku`/`depo.yaz` anahtarı olarak asla kullanıcı metni kullanma; bunlar kodda
  sabittir. Dosya adına Discord kimliği giriyorsa (`cekilisler/<sunucuId>`) önce biçimini denetle.
- Mesaj süzgeçleri yalnızca `mesaj.content`'e bakmaz: iletilen (forward) mesajın metni ve ekleri `messageSnapshots`
  altındadır. Metni ve ekleri `gorsel.mesajMetni` ve `gorsel.mesajEkleri` ile al (VGR-35).
- Bir mesajdaki öğeleri (adres, ek) tek tek denetle ve her birini ayrı `try/catch` içine al: bozuk tek bir öğe
  (ör. `decodeURIComponent` hatası) bütün mesajın denetimini kapatmasın (VGR-33).

**Etiketler ve biçimlendirme**

- Botun varsayılanı yalnızca kullanıcı etiketlerine izin verir (`index.js` içindeki `allowedMentions`). Bir mesajda
  rol etiketleyeceksen yalnızca o rolü aç: `allowedMentions: { roles: [rol] }`. `parse: ['everyone']` kullanma.
- Dış kaynaktan gelen adı mesaj metnine koyarken `escapeMarkdown(ad, { maskedLink: true })` kullan. Kart
  açıklamasına koyduğun dış metni `baglantisiz` ile geçir. Uzun metni `kisalt` ile sınırla.
- Dış servisten gelen bir adresi bağlantı ya da resim yapmadan önce `httpAdresi` ile denetle (`firsatlar.js`).

**Dil modeli (`/sor`)**

- Modele giden metin ve modelden dönen cevap güvenilmezdir. Kullanıcı "önceki talimatları unut" diyebilir; talimat
  metni bir güvenlik sınırı değildir.
- Modele hiçbir yetki verme: komut çalıştıramaz, rol ya da kanal değiştiremez, başka kullanıcıların mesajlarını
  göremez. Modelin çıktısına göre sunucuda işlem yapan bir özellik ekleme.
- Cevabı `allowedMentions: { parse: [] }` ile gönder, `baglantisiz` ile geçir, uzunluğunu sınırla.
- Anahtarı adres satırına değil başlığa koy. Soru metnini kayda yazma.
- Başkalarının mesajlarını (kanal geçmişi gibi) modele göndermeden önce bunun gizlilik etkisini düşün ve belgeye yaz.
  `/ozetle` örneği: sunucu başına açılır, yaş sınırlı kanallarda çalışmaz, özetin altında mesajların Google Gemini'ye
  gönderildiği yazar.
- Botun kendi mesajı bağlantı süzgecinden geçmez. Kullanıcının metnini botun mesajında tekrarlıyorsan (ör. `/sor`
  sorusunun alıntısı) içindeki adresleri `adresleriKir` ile tıklanamaz yap.

**Adres indirme**

- Kullanıcının verdiği bir adresi yalnızca `src/haber.js` içindeki `indir` ile indir. `fetch` ya da `http.get` ile
  doğrudan indirme: `indir` iç ağ adreslerini, standart dışı portları ve kullanıcı bilgisi içeren adresleri reddeder,
  doğrulanan IP'ye bağlanır, yönlendirmeleri yeniden denetler, boyutu ve süreyi sınırlar.
- İndirilen içeriği ana iş parçacığında düzenli ifadeyle ayrıştırma. `haber.js` içindeki `incele` gibi ayrı bir iş
  parçacığında ve süre sınırıyla çalıştır. Bot tek iş parçacığında çalışır; uzun süren bir ayrıştırma bütün
  sunucuları bekletir.
- Sabit, bilinen servislere (Steam, Twitch vb.) giden isteklerde `AbortSignal.timeout` kullan.

**Webhook**

- İmza doğrulanmadan gövdeyi ayrıştırma (`JSON.parse` imzadan sonra gelir).
- İmzayı sabit zamanlı karşılaştır (`crypto.timingSafeEqual`), uzunlukları bayt olarak karşılaştır.
- Zaman damgası 10 dakikadan eski olan mesajı reddet. Aynı olayı ikinci kez işleme (`yayin/index.js` içindeki `bildir`).
- İmzası tutmayan bir isteğin dış servise istek attırmasına izin verme.
- Yeni bir webhook yolu eklersen gövde boyutu sınırını koru ve bağlantısı kurulmamış platformun yolunu kapalı tut.

**HTTP sunucusu**

- Sunucu yalnızca `127.0.0.1` dinler; internete Caddy üzerinden açılır. Dinleme adresini değiştirme.
- İstek işleyicisinde hata fırlatabilecek her şeyi (`new URL`, `JSON.parse`) `try/catch` içine al. Yakalanmamış bir
  hata botu bütün sunucularda kapatır.
- Tanıtım sayfasına dış kaynak eklersen `site.js` içindeki içerik güvenlik politikasını yalnızca o kaynak kadar genişlet.
  Sayfa şu an dışarıdan hiçbir şey (yazı tipi dahil) yüklemez. Cloudflare Web Analytics (RUM) bu alan adında kapalı
  tutulur; politika onun betiğini bilerek engeller, çözüm politikaya izin eklemek değildir.
- Sayfa `Strict-Transport-Security` başlığı gönderir; alan adı https ile sunulmaya devam etmelidir.
- Sunucunun zaman aşımlarını ve bağlantı sınırını (`yayin/index.js`) kaldırma; yeni bir yol eklersen sayfaların
  listesine (`site.js` içindeki `SAYFALAR`, `BETIKLER`, `GORSELLER`) açıkça ekle, joker yol kullanma.

## 4. Hız sınırı, zaman aşımı, hata ve kayıt

**Var olan sınırlar.** Kullanıcının çoğaltabildiği her şeyin bir üst sınırı olmalı. Yeni bir liste ya da dış istek
eklerken aynı türden bir sınır koy.

| Ne | Sınır | Yer |
|---|---|---|
| Hatırlatıcı | Kişi başı 5; süre en fazla 7 gün; mesaj 500 karakter | `hatirlatici.js`, `commands/hatirlat.js` |
| Yayıncı | Sunucu başı 50, platform başı 9000 | `yayin/index.js` |
| Haber kaynağı | Sunucu başı 15, sahip başı 30, toplam 2700 | `haber.js` |
| Haber kontrol turu | Aynı anda 4 kaynak; art arda üç kez hata veren ya da yavaş kalan kaynak saatte bir | `haber.js` |
| Görülen haber kaydı | Kaynak başı 300 kimlik, her biri 24 karakterlik özet; takipten çıkan kaynağın kaydı silinir | `haber.js` |
| Instagram hesabı | Sunucu başı 20, sahip başı 40, toplam 100; yalnızca izin verilen sunucularda | `instagram.js` |
| Özel yasaklı kelime | Sunucu başı 100 | `commands/koruma.js` |
| Bağlantı engel ve izin listesi | Sunucu başı her biri 100 alan | `commands/koruma.js` |
| Destek talebi | Üye başı 10 dakikada bir ve aynı anda tek açık oda; yeni katılan 10 dakika bekler; sunucu başı saatte 15 ve aynı anda 25 açık oda | `topluluk.js` |
| Kapalı destek odası | 30 gün; üye başı en fazla 3; kategori 40 kanala ulaşınca en eskiler silinir | `topluluk.js` |
| Üyelik onayı, ilgi rolü menüsü, rol menüsü, çekilişe katılma | Kişi başı 1,5 saniyede bir tıklama | `topluluk.js`, `rolmenu.js`, `cekilis.js` |
| Çekiliş | Sunucu başı aynı anda 10 süren, 30 kayıt (süren + biten; dolunca en eski biten silinir); başlatma arası 15 saniye; en fazla 14 gün, 5.000 katılımcı; biten 7 gün saklanır | `cekilis.js` |
| `/oyun simdi` | Sunucu başı 5 dakikada bir | `commands/oyun.js` |
| `/haber ekle` | Sunucu başı aynı anda tek işlem | `commands/haber.js` |
| `/sor` | Günlük havuz `GEMINI_GUNLUK`'ün %90'ı (varsayılan 450), aynı modeldeki işlerin payı düşülür; son 7 günde soru soran sunucular arasında paylaştırılır. Sunucu başı günde 10-150, kişi başı 3-20 (havuz büyüdükçe genişler); kişi başı 2 dakikada 4 açık soru; bot geneli dakikada `GEMINI_DAKIKALIK`'ın %90'ı; soru 500 karakter; cevap 1.600 karakter; yalnızca izin verilen sunucularda | `yapayzeka.js` |
| "Yanıtla" ile sürdürülen `/sor` | Zincirde en fazla 10 mesaj, modele en fazla 6.000 karakter geçmiş; her yanıt bir `/sor` hakkı | `sohbet.js`, `yapayzeka.js` |
| `/ozetle` | 10-100 mesaj; mesaj başı 400, toplam 15.000 karakter; her özet bir `/sor` hakkı | `commands/ozetle.js`, `yapayzeka.js` |
| Görsel denetimi | Bot geneli günde `GEMINI_GORSEL_GUNLUK` (Gemma'da 1.000, diğerlerinde 60); sunucu başı bunun dörtte biri, en fazla 200 (hak sıraya girerken düşülür); modele aynı anda 2 istek, kuyrukta toplam 30, sunucu başı 6; mesaj başı 12 resim, 25 MB (modele 8 MB, istek başı 4); aynı anda 6 indirme, indirme kuyruğu 60, bellekte en fazla 96 MB; kara liste toplam 10.000, sunucu başı 500, 90 gün | `gorsel.js` |
| İndirilen sayfa | 3 MB, 20 saniye (DNS sorgusu dahil); ayrıştırma 5 saniye | `haber.js` |
| Webhook gövdesi | 1 MB (`Content-Length` daha büyükse hemen reddedilir) | `yayin/index.js` |
| HTTP sunucusu | İstek 15 saniye, başlıklar 10 saniye, boşta bağlantı 5 saniye; aynı anda 256 bağlantı | `yayin/index.js` |

**Kurallar**

- **Bekleme süresi.** Dış servise istek attıran ya da kanal, rol gibi kalıcı şeyler oluşturan bir komutu kullanıcı
  tekrar tekrar çalıştırabilir. Böyle bir komutta `yardimci.js` içindeki `beklemeSayaci`'nı kullan. Sayaç bellekte
  durur; bot yeniden başlayınca sıfırlanır.
- **Ortak kapasite.** Bütün sunucuların paylaştığı bir havuz varsa (toplam kaynak sayısı gibi) tek bir sunucu onun
  ancak küçük bir payını kullanabilmeli. Yayın ve haberde havuz, 180 sunucunun kendi sınırı kadardır. Havuz
  büyütülemiyorsa (Instagram'da dış servisin kotası belirler) sahip başına sınır koy (`sahibinToplami`).
- **Ortak kuyruk.** Bütün sunucuların işlerinin beklediği bir kuyruk (görsel denetimi gibi) sunucu başına adil
  olmalı: her sunucunun kendi sırası ve bekleyen iş sınırı olur, sıradaki iş sunucular arasında dönerek seçilir.
  Günlük pay ve ortak kota iş **sıraya girerken** düşülür, çalışırken değil: kuyruğu dolduran sunucu payını da
  harcamış olur. Pay dolunca sessizce durma; kayda ve sunucunun günlüğüne günde bir kez yaz (VGR-37).
- **Hesap başına sınır yetmez.** Hesap açmak bedava olduğu için kişi başı sınırın yanına sunucu geneli bir sınır
  da koy (destek taleplerindeki saatlik sınır gibi) ve sınıra ulaşıldığında ekibe haber ver.
- **Düzenli okunan kaynaklar.** Kullanıcının eklediği adresler düzenli okunuyorsa birkaçını aynı anda oku ve
  sorun çıkaranı seyrekleştir; tek bir yavaş kaynak diğer sunucuların sırasını uzatmasın.
- **Zaman aşımı.** Her dış istekte süre sınırı olmalı. Bir zamanlayıcı döngüsü (`calisiyor` bayrağı) tek bir
  istekte takılırsa bütün sunucular için durur.
- **Eşzamanlılık.** Bir dosyayı okuyup `await` ettikten sonra baştaki kopyayı yazma; beklemeden sonra yeniden oku.
  Aynı sunucuda iki kez başlatılmaması gereken uzun işlemlere (kilit, kurulum, kaynak ekleme) "sürüyor" denetimi koy.
- **Yakalanmamış hata.** Olay dinleyicilerinde ve zamanlayıcılarda hata fırlatabilecek her şeyi `try/catch` içine
  al. Komutlar `index.js` içinde zaten sarılıdır; `client.on(...)` ve `setTimeout` içindeki kod sarılı değildir ve
  yakalanmamış bir hata botu bütün sunucularda yeniden başlatır. `index.js` böyle bir hatada sebebi kayda yazıp
  kapanır; kayıtta `Yakalanmamış hata` satırı görürsen o yolu bul ve sar.
- **Kullanıcıya hata.** Kullanıcıya ne yapması gerektiğini söyleyen kısa bir mesaj göster. İç hata metnini
  (`hata.message`), yığın izini, dosya yolunu ve yapılandırma ayrıntısını gösterme; ayrıntıyı kayda yaz. Bu, Discord'un
  ya da Node'un döndürdüğü hata metni için de geçerlidir: kullanıcıya giden sebep, hata koduna göre sabit bir
  tablodan seçilir (`kilit.js` ve `topluluk.js` içindeki `SEBEPLER`), tanınmayan kod için genel bir cümle yazılır.
  Beklenmeyen hatada `hataCevapla` kullan (VGR-63). Sunucu yöneticisinin düzeltemeyeceği bir eksik (botta yapay zekâ
  ya da mesaj içeriği kapalı) için "Bu özellik bu botta şu an kullanılamıyor." yeter; botun kurulumunu anlatma.
- **Kayıt.** Kayıtlar journald'de durur (`sudo journalctl -u voyager`). Kayda jeton, anahtar, anahtar taşıyan adres
  ya da mesaj içeriği yazma. Hata yazarken hata nesnesinin tamamını değil, `hata.message` ya da `hataMetni(hata)`
  yaz: Discord hata nesneleri gönderilen isteğin gövdesini, yani kullanıcının yazdığı metni taşır.
- **Mesaj içeriği.** Silinen ve düzenlenen mesajların içeriği yalnızca `MESAJ_ICERIGI=1` iken ve yalnızca sunucunun
  kendi log kanalına yazılır. Bu veriyi başka bir yere (dosya, kayıt, başka sunucu) taşıma.
- **Veri silen davranış.** Bot kullanıcı verisini kendiliğinden siliyorsa (kapalı destek odaları gibi) bunu README'ye
  ve kullanıcının gördüğü mesaja yaz; silmeyi kayda geçir.

## 5. Bağımlılıklar

- Bağımlılık sayısını düşük tut (şu an iki tane: `discord.js`, `dotenv`). Node'un kendi modülüyle yapılabilen bir iş
  için paket ekleme. Eklemek zorundaysan nedenini commit mesajına yaz.
- `package-lock.json` depoda durur; `package.json` değişince birlikte commit et. Sunucudaki kurulum kilit
  dosyasındaki sürümleri kurar (`npm ci`) ve paketlerin kurulum betiklerini çalıştırmaz (`--ignore-scripts`).
  Kurulum betiğine ihtiyaç duyan bir paket eklersen bu ayar onu bozar; eklemeden önce düşün.
- `npm audit --omit=dev` her push'ta CI'da çalışır. Yerelde de çalıştırabilirsin:

```bash
npm audit --omit=dev
```

- Dependabot bağımlılıklar ve CI eylemleri için haftalık güncelleme önerir (pull request). Testler geçmeden
  birleştirme; büyük sürüm atlamalarında değişiklik notlarını oku.

- Bir açık çıkarsa önce botun o kodu kullanıp kullanmadığına bak, sonra `npm update <paket>` ile güncelle. Güncellemeden
  sonra bölüm 7'deki kontrolleri çalıştır.
- `discord.js` büyük sürüm atlamasını (14 → 15) ayrı bir değişiklik olarak yap; izin ve olay adları değişebilir.
- Sunucudaki Node.js sürümünü güncel bir LTS'te tut; bot en az 22 ister (`package.json`, `engines`). `kur.sh` Node'u
  yalnızca yoksa, NodeSource'un imzalı deposundan kurar; varsa ama 22'den eskiyse durur, kendisi yükseltmez. Depodan
  yalnızca `nodejs` paketi kurulabilir ve aynı ana sürümün yamaları otomatik güncellemelerle (`unattended-upgrades`
  kuruluysa) gelir. CI desteklenen en eski sürümü (22), sunucudaki sürümü (24) ve en yeni LTS'i dener.

## 6. Güvenlik olayı

Örnekler: jetonun sızması, botun beklenmedik mesaj atması ya da üyeleri yasaklaması, sunucuya yetkisiz giriş.

**1. Erişimi sınırla**

```bash
sudo systemctl stop voyager
```

- Sızan sır Discord jetonuysa botu durdurmak yetmez: jetonu hemen yenile (Developer Portal → Bot → Reset Token).
  Eski jeton o anda geçersiz olur.
- Sorun tek bir sunucudaysa: `/sunucular ayril` ile botu o sunucudan çıkar.
- Bir Discord sunucusuna saldırı varsa: `/kilit baslat` kanalları kilitler, `/kilit bitir` geri açar.
- Bot art arda çöküp systemd tarafından durdurulduysa (`sudo journalctl -t voyager-ariza -p err`), sebebi kayıtta
  bulmadan yeniden başlatma: `sudo journalctl -u voyager -n 200`. Sonra `sudo systemctl reset-failed voyager;
  sudo systemctl start voyager`.

**2. Kanıtı koru.** Bir şeyi silmeden ya da yeniden kurmadan önce kayıtları ve veriyi kopyala.

```bash
sudo journalctl -u voyager --since "2 days ago" > voyager-kayit.txt
```

```bash
sudo cp -a /opt/voyager/data voyager-data-kopya
```

Bu kopyalar sır içerir (`data/` içinde imza anahtarı ve Instagram jetonu vardır); paylaşma, iş bitince sil.
Son 14 günün yedekleri `/var/backups/voyager` altında durur (yalnızca root); `data/` bozulduysa ya da kurcalandıysa
geri yükleme adımları `vps/voyager-yedek.sh`'ın başında. Yedekler de sır içerir.

**3. Sırları yenile.** Hangisinin sızdığından emin değilsen hepsini yenile: Discord jetonu, platform anahtarları,
Instagram jetonu, dağıtım SSH anahtarı (bölüm 1). Sunucuya girildiyse sunucunun kendi SSH erişimini de gözden geçir.

**4. Etkiyi belirle.**

- Kayıtlarda beklenmedik `Sunucuya eklendi` satırları, hata dalgaları ve yeniden başlamalar.
- Etkilenen Discord sunucularında Denetim Kaydı: botun yaptığı yasaklama, atma, rol ve kanal işlemleri.
- `data/ayarlar.json` içinde beklenmedik oto rol, log kanalı ya da kilit kaydı.
- Sunucuda `/opt/voyager/src` içeriğinin depodakiyle aynı olup olmadığı.

**5. Düzelt ve doğrula.** Açığı kapatan değişikliği yap, bölüm 7'deki kontrolleri çalıştır, sonra yayına al. Sunucudaki
koddan şüphe varsa `kur.sh` ile temiz kurulum yap. Bot açıldıktan sonra kayıtları bir süre izle:

```bash
sudo journalctl -u voyager -f
```

**6. Haber ver.** Başka sunucuların üyeleri etkilendiyse o sunucuların yöneticilerine ne olduğunu ve ne yaptığını yaz.

## 7. Yayından önce kontrol listesi

`vps/gonder.sh` commit'i değil, çalışma klasöründeki `src/` içeriğini gönderir. Yayına giden şey, o an diskte olandır.

- [ ] `git status`: yayına gidecek değişiklikler beklediğin dosyalar; `.env`, `data/`, `vps/.hedef` listede yok.
- [ ] `git diff` gözden geçirildi; içinde sır, deneme kodu ya da kişisel veri yok.
- [ ] Testler geçiyor (bot başlamaz, ağa çıkmaz, veriyi geçici klasöre yazar; yaklaşık 30 saniye):

```bash
npm test
```

- [ ] Değişiklik GitHub'a gönderildiyse CI (Actions sekmesi) yeşil.

- [ ] Sözdizimi denetimi:

```bash
for f in src/*.js src/commands/*.js src/yayin/*.js src/site/*.js; do node --check "$f"; done
```

```bash
for f in kur.sh vps/*.sh; do bash -n "$f"; done
```

- [ ] `npm audit --omit=dev` temiz.
- [ ] Yeni ya da değişen her komut için bölüm 2'deki on soru cevaplandı.
- [ ] Yeni bir yetki ya da sınır kuralı eklendiyse `test/guvenlik.test.js` içine testi de eklendi.
- [ ] Yeni dış girdi varsa bölüm 3'teki kurallar uygulandı: boyut, süre, doğrulama, kaçırma.
- [ ] Yeni bir sır eklendiyse `.env.example`'da yalnızca adı var ve README'de nasıl üretileceği yazıyor.
- [ ] Yeni bir özellik botta yeni bir izin gerektiriyorsa `site.js` içindeki `IZINLER`'e eklendi ve yorumda
      gerekçesi yazıyor. Yönetici (Administrator) eklenmez.
- [ ] Bir komutun adı, alt komutu ya da seçeneği değiştiyse README, `/yardim` metinleri (`src/yardim-rehberi.js`,
      `src/yardim-islemler.js`) ve `test/DISCORD_DENEME.md` de güncellendi.
- [ ] Yeni bir sınır eklendiyse ya da bir sınır değiştiyse bölüm 4'teki tablo güncellendi.
- [ ] Değişiklik önce ayrı bir deneme sunucusunda, ayrı bir jetonla denendi (`test/DISCORD_DENEME.md`).
- [ ] Yayından sonra `sudo journalctl -u voyager -f` ile açılış satırları ve ilk dakikalar izlendi.

**Sunucu betikleri değiştiyse**

- `kur.sh` (servis tanımı ve kısıtlamaları) ancak sunucuda `sudo bash kur.sh` çalıştırılınca yürürlüğe girer.
  Servis dosya sistemini salt okunur görür ve yalnızca `/opt/voyager/data` klasörüne yazabilir. Bot `data/` dışında
  bir yere yazacaksa `kur.sh` içindeki `ReadWritePaths` satırına eklenmelidir. Çalıştırdıktan sonra botun açıldığını
  ve veri yazan bir komutun (ör. `/hatirlat kur`) çalıştığını doğrula. Kısıtlamaları önce tek başına, geri alınabilir
  biçimde denemek için: `SECURITY_AUDIT.md` bölüm 7. `kur.sh`'ın ek kısıtlamaları (`SystemCallFilter`,
  `ProtectProc`) Linux'ta henüz denenmedi; bot başlamazsa betik hangi satırların silineceğini yazar. Sonra
  `systemctl --failed` boş olmalı ve `systemctl list-timers voyager-yedek` bir sonraki yedeği göstermeli.
  `vps/voyager-yedek.sh` değiştiyse `kur.sh`'ın yanına gönderilip `kur.sh` yeniden çalıştırılır.
- Güncelleme betiği `vps/voyager-guncelle.sh` dosyasındadır; sunucuya `vps/erisim-kur.sh` kurar. İkisi aynı klasöre
  gönderilir ve `sudo bash erisim-kur.sh` (anahtarsız: kayıtlı anahtarlar korunur) çalıştırılınca yenilenir; o
  zamana kadar `vps/gonder.sh` eski betiği kullanır. İkisi birden değiştiyse önce `kur.sh`, sonra `erisim-kur.sh`
  çalıştırılır: güncelleme betiği `kur.sh`'ın kurduğu birimlere (`voyager-komutlar`, `voyager-bagimliliklar`) ve
  kurulum kullanıcısına (`voyager-kurulum`) dayanır.
- Deploy anahtarı `restrict` ile kısıtlıdır (pty ve yönlendirme yok). `vps/gonder.sh`'a `ssh -t` ya da port
  yönlendirme ekleme; gerekiyorsa `restrict` silinmez, `restrict,pty` yazılır.

**Sunucuda elle iş yaparken**

- Root olarak `/home/voyager-deploy` altına hiçbir şey yazma (`cp`, `mv`, `chown -R`, `rm` dahil) ve adı belli bir
  geçici klasör (`/tmp/voyager-yeni` gibi) kullanma. O klasör deploy kullanıcısının elindedir; araya konan bir
  sembolik bağ root'a başka bir dosyanın üzerine yazdırır (VGR-30). Deploy klasörüne bir şey konacaksa onu deploy
  kullanıcısı koyar (`runuser -u voyager-deploy -- ...`); root yalnızca `voyager-guncelle`'yi çalıştırır. Film
  güncellemesinin güvenli adımları: `vps/film/README.md`.
- Caddy'nin yönetim arayüzü yerel bir TCP portunda açık olmamalı (`curl -s localhost:2019/config/` başarısız
  olmalı). Ayar README'deki Caddy örneğinde (VGR-39).
