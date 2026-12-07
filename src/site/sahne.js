// Kaydırma sahneleri (helyosfer.me'deki gibi):
//  - Giriş: kaydırdıkça "Voyager" başlığı büyüyerek kaybolur.
//  - Her bölümün başlığı ekranda durur, kaydırdıkça kelime kelime yanar; sonra açıklaması gelir.
//  - Kartlar ekrana girince sırayla açılır; /sunucukur sayıları sıfırdan sayar.
// Hareket azaltılınca ve kısa ekranlarda sahneler sabitlenmez, her şey düz akar.
// Görünümü index.html'de, "Sahneler" başlığının altında.
(() => {
  const kok = document.documentElement;
  kok.classList.add('js');

  // DÜZENLE: sahnelerin kapalı olacağı durumlar
  const duzAkis = matchMedia('(prefers-reduced-motion: reduce), (max-height: 520px), (max-width: 760px) and (max-height: 680px)');
  const azHareket = matchMedia('(prefers-reduced-motion: reduce)');

  // Başlıkları kelimelere böl: her kelime <span class="k" style="--i:n">; <code> gibi öğeler tek kelime sayılır
  for (const baslik of document.querySelectorAll('.kelimeler')) {
    let sira = 0;
    const bol = (ana) => {
      for (const dugum of [...ana.childNodes]) {
        if (dugum.nodeType === Node.TEXT_NODE) {
          const parca = document.createDocumentFragment();
          for (const kisim of dugum.textContent.split(/(\s+)/)) {
            if (!kisim) continue;
            if (/^\s+$/.test(kisim)) {
              parca.append(kisim);
              continue;
            }
            const k = document.createElement('span');
            k.className = 'k';
            k.style.setProperty('--i', sira++);
            k.textContent = kisim;
            parca.append(k);
          }
          dugum.replaceWith(parca);
        } else if (dugum.nodeName === 'SPAN') {
          bol(dugum);
        } else if (dugum.nodeName !== 'BR') {
          dugum.classList.add('k');
          dugum.style.setProperty('--i', sira++);
        }
      }
    };
    bol(baslik);
    baslik.style.setProperty('--n', sira);
  }

  const hero = document.querySelector('.hero');
  const sahneler = [...document.querySelectorAll('.sahne')];
  const son = new Map(); // öğe → son yazılan --p (değişmediyse yeniden yazılmaz)
  const yaz = (oge, p) => {
    const deger = Math.round(p * 1000) / 1000;
    if (son.get(oge) === deger) return;
    son.set(oge, deger);
    oge.style.setProperty('--p', deger);
  };
  const sinirla = (x) => Math.min(1, Math.max(0, x));

  let bekliyor = false;
  const guncelle = () => {
    bekliyor = false;
    if (!kok.classList.contains('sahneli')) return;
    const h = innerHeight;
    if (hero) yaz(hero, sinirla(scrollY / (h * 0.85)));
    for (const sahne of sahneler) {
      const kutu = sahne.getBoundingClientRect();
      if (kutu.bottom < -h || kutu.top > h * 2) continue; // uzaktaki sahneye dokunma
      yaz(sahne, sinirla(-kutu.top / (kutu.height - h)));
    }
  };
  const iste = () => {
    if (!bekliyor) {
      bekliyor = true;
      requestAnimationFrame(guncelle);
    }
  };

  const kip = () => {
    kok.classList.toggle('sahneli', !duzAkis.matches);
    iste();
  };
  duzAkis.addEventListener('change', kip);
  addEventListener('scroll', iste, { passive: true });
  addEventListener('resize', iste);
  kip();

  // Sayılar: 0'dan hedefe, yavaşlayarak
  const say = (b) => {
    const hedef = Number(b.textContent);
    if (!Number.isFinite(hedef) || azHareket.matches) return;
    const sure = 1300;
    let bas;
    const adim = (t) => {
      bas ??= t;
      const x = Math.min(1, (t - bas) / sure);
      b.textContent = String(Math.round(hedef * (1 - (1 - x) ** 3)));
      if (x < 1) requestAnimationFrame(adim);
    };
    b.textContent = '0';
    requestAnimationFrame(adim);
  };

  // Kartlar: aynı kapsayıcıdaki kartlar sırayla açılır
  for (const grup of document.querySelectorAll('.cards, .ozellikler')) {
    [...grup.children].forEach((kart, i) => kart.style.setProperty('--i', i % 2 === 0 || grup.classList.contains('ozellikler') ? 0 : 1));
  }
  const gozcu = new IntersectionObserver(
    (girdiler) => {
      for (const g of girdiler) {
        if (!g.isIntersecting) continue;
        g.target.classList.add('gorundu');
        gozcu.unobserve(g.target);
        if (g.target.classList.contains('vitrin')) g.target.querySelectorAll('.sayilar b').forEach(say);
      }
    },
    { rootMargin: '0px 0px -12% 0px', threshold: 0.12 },
  );
  for (const oge of document.querySelectorAll('.reveal')) gozcu.observe(oge);
})();
