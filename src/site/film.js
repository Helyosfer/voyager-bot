// Giriş bölümünün arka planındaki filmi başlatır: NASA'nın Big Bang animasyonu, sessiz.
// Patlama bir kez oynar; film sona gelince data-dongu saniyesine sarılır ve oradan sonrası döngüde döner.
// Film inip oynamaya başlayana kadar ilk karesi (poster) görünür.
// Film oynamaya başlayınca "Animasyonu durdur" düğmesi görünür (WCAG 2.2.2: 5 saniyeden uzun süren
// hareket durdurulabilmeli).
(() => {
  const film = document.getElementById('film');
  if (!film?.dataset.src) return;

  // ~10 MB'lık bir dosya: hareket istemeyen, veri tasarrufu açık, bağlantısı 4g'den yavaş ya da ekranı küçük
  // (telefon) olan ziyaretçiye yüklenmez; onlar yalnızca durağan ilk kareyi görür
  // DÜZENLE: filmin indirilmeyeceği ekran genişliği
  const KUCUK_EKRAN = '(max-width: 760px)';
  const baglanti = navigator.connection;
  const yavas = /(^|-)2g$|^3g$/.test(baglanti?.effectiveType ?? '');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || matchMedia(KUCUK_EKRAN).matches || baglanti?.saveData || yavas) return;

  let durduruldu = false; // ziyaretçi düğmeyle durdurdu

  const dongu = Number(film.dataset.dongu);
  if (dongu > 0) {
    // Film bitip durduktan sonra yeniden başlatmak her turda kısa bir donma yaratır. Destekleyen
    // tarayıcıda son kare ekrana gelince film durmadan sarılır.
    if ('requestVideoFrameCallback' in film) {
      const izle = (_simdi, kare) => {
        if (film.duration && kare.mediaTime >= film.duration - 0.1) film.currentTime = dongu;
        film.requestVideoFrameCallback(izle);
      };
      film.requestVideoFrameCallback(izle);
    }
    // Yedek: tarayıcı desteklemiyorsa ya da son kare atlanırsa
    film.addEventListener('ended', () => {
      film.currentTime = dongu;
      if (!durduruldu) film.play().catch(() => {});
    });
  } else {
    film.loop = true;
  }

  // Durdur / oynat düğmesi: film gerçekten oynamaya başlayınca görünür (otomatik oynatma engellenirse
  // durduracak bir şey yoktur). aria-pressed: animasyon durdurulmuş mu.
  const dugme = document.getElementById('film-dugme');
  if (dugme) {
    film.addEventListener('playing', () => (dugme.hidden = false), { once: true });
    dugme.addEventListener('click', () => {
      durduruldu = !durduruldu;
      // autoplay açık kalırsa tarayıcı, film yeniden ekrana girince onu kendiliğinden sürdürebilir
      film.autoplay = !durduruldu;
      if (durduruldu) film.pause();
      else film.play().catch(() => {});
      dugme.setAttribute('aria-pressed', String(durduruldu));
      dugme.textContent = durduruldu ? 'Animasyonu oynat' : 'Animasyonu durdur';
    });
  }

  const baslat = (adres) => {
    // autoplay açıkken tarayıcı, film ekran dışındayken onu kendisi duraklatır ve geri gelince sürdürür
    film.autoplay = !durduruldu;
    film.src = adres;
    if (!durduruldu) film.play().catch(() => {}); // Otomatik oynatma engellenirse ilk kare durağan kalır
  };

  // Film önce tamamen indirilir, sonra bellekten oynar. Akarak oynayan film bağlantı filmin bit
  // hızına yetişmezse (patlamadan sonraki saniyeler en ağır kısım) yarıda bekler, donmuş görünür;
  // her turdaki geri sarma da yeniden ağa gidebilir. Bellekteki filmde ikisi de olmaz.
  fetch(film.dataset.src)
    .then((yanit) => {
      if (!yanit.ok) throw new Error(yanit.status);
      return yanit.blob();
    })
    .then((dosya) => baslat(URL.createObjectURL(dosya)))
    .catch(() => baslat(film.dataset.src)); // İndirme başarısız olursa film eskisi gibi akarak oynar
})();
