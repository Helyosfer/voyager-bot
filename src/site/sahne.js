// Kaydırma sahneleri (helyosfer.me'deki gibi):
//  - Giriş: kaydırdıkça "Voyager" başlığı büyüyerek kaybolur.
//  - Her bölümün başlığı ekranda durur, kaydırdıkça kelime kelime yanar; sonra açıklaması gelir.
//  - Kartlar ekrana girince sırayla açılır; /sunucukur sayıları sıfırdan sayar.
// Hareket azaltılınca, kısa ekranlarda ve telefonlarda sahneler sabitlenmez, her şey düz akar.
// Menü bağlantısıyla (#komutlar gibi) gelinen sahne, yazıları açılmış haliyle gösterilir.
// Görünümü index.html'de, "Sahneler" başlığının altında.
(() => {
  const kok = document.documentElement;
  kok.classList.add('js');

  // DÜZENLE: sahnelerin kapalı olacağı durumlar
  // Dar ekranda (telefon) beş sahne sayfayı ~16 ekran boyu yapıyordu; orada bölümler düz akar
  const duzAkis = matchMedia('(prefers-reduced-motion: reduce), (max-height: 520px), (max-width: 760px)');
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

  // Bağlantıyla gelinen sahne: bölümün başında sahne henüz başlamamıştır (başlık soluk, açıklama görünmez).
  // Onun yerine sahnenin bittiği yere gidilir: başlık ve açıklama tam görünür, kartlar bir kaydırma aşağıda.
  // DÜZENLE: gidilecek ilerleme (açıklama --p ≈ 0.79'da tam görünür)
  const VARIS = 0.9;
  const hedefSahne = (kimlik) => {
    let hedef = null;
    try {
      hedef = kimlik ? document.getElementById(decodeURIComponent(kimlik)) : null;
    } catch {
      // Bozuk kodlanmış adres parçası
    }
    return hedef?.matches('section') ? hedef.querySelector(':scope > .sahne') : null;
  };
  // yalnizcaBasinda: ziyaretçi sahnenin başından uzaklaşmışsa (kendi kaydırdıysa) dokunma
  const sahneyeGit = (sahne, { yumusak = false, yalnizcaBasinda = false } = {}) => {
    if (!sahne || !kok.classList.contains('sahneli')) return false;
    const kutu = sahne.getBoundingClientRect();
    const yol = (kutu.height - innerHeight) * VARIS;
    if (yalnizcaBasinda && (kutu.top > 90 || -kutu.top >= yol)) return false;
    scrollTo({ top: scrollY + kutu.top + yol, behavior: yumusak ? 'smooth' : 'instant' });
    return true;
  };
  addEventListener('click', (olay) => {
    const baglanti = olay.target.closest?.('a[href^="#"]');
    if (!baglanti || olay.defaultPrevented || olay.button || olay.metaKey || olay.ctrlKey || olay.shiftKey || olay.altKey) return;
    const kimlik = baglanti.getAttribute('href').slice(1);
    const sahne = hedefSahne(kimlik);
    if (!sahneyeGit(sahne, { yumusak: true })) return; // sahne değilse ya da sahneler kapalıysa tarayıcı kendi iner
    olay.preventDefault();
    history.pushState(null, '', `#${kimlik}`);
    // Klavyeyle gezen için sıradaki odak bölümün içinden sürsün (tarayıcının bağlantıda kendi yaptığı)
    const bolum = sahne.parentElement;
    bolum.tabIndex = -1;
    bolum.focus({ preventScroll: true });
  });
  // Adres çubuğundan, geri/ileri ile ya da sayfa #bölüm ile açılınca
  addEventListener('hashchange', () => sahneyeGit(hedefSahne(location.hash.slice(1))));
  const acilis = () => sahneyeGit(hedefSahne(location.hash.slice(1)), { yalnizcaBasinda: true });
  acilis();
  // Tarayıcı sayfa tam yüklenince bölümün başına bir kez daha inebilir
  if (document.readyState !== 'complete') addEventListener('load', acilis, { once: true });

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
