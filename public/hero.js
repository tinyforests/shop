// Kept separate from the catalogue and bag so the slideshow has no cart state.
const carousel = document.querySelector('#heroSlideshow');
const heroTexts = [...document.querySelectorAll('[data-hero-text]')];

// Only public covers are read here. The photo in the HTML stays in place
// until the new image loads, including when the gallery is offline.
const photoOrigin = 'https://etusezzqkjvbyackadag.supabase.co';
const publicKey = 'sb_publishable_l39cEER1HlCOOZ_rBXS9HQ_EElvijk5';
const coverRoot = photoOrigin + '/storage/v1/object/public/shop-hero-photos/';
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const coverPath = new RegExp('^' + uuid + '/' + uuid + '\\.jpg$');
const coverDescriptions = new Map([
  ['objects', 'Garden objects selected by Gardener & Son'],
  ['books', 'Books from the Gardener & Son garden library'],
  ['tools', 'Garden tools selected by Gardener & Son']
]);

async function loadStudioCovers(slides) {
  const response = await fetch(photoOrigin + '/rest/v1/rpc/shop_hero_photos', {
    method: 'POST',
    headers: { apikey: publicKey, 'Content-Type': 'application/json' },
    body: '{}', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store'
  });
  if (!response.ok) return;
  const rows = await response.json();
  if (!Array.isArray(rows)) return;
  for (const [i, slide] of slides.entries()) {
    const category = heroTexts[i]?.dataset.heroText;
    if (!coverDescriptions.has(category)) continue;
    const matches = rows.filter(row => row?.category === category);
    if (matches.length !== 1) continue;
    const url = matches[0].image_url;
    if (typeof url !== 'string' || !url.startsWith(coverRoot) || !coverPath.test(url.slice(coverRoot.length))) continue;
    const original = slide.querySelector('img');
    if (!original) continue;
    const photo = new Image();
    photo.alt = coverDescriptions.get(category);
    photo.referrerPolicy = 'no-referrer';
    photo.decoding = 'async';
    photo.dataset.studioCover = category;
    photo.onload = () => {
      if (photo.naturalWidth && photo.naturalHeight && original.parentNode === slide) {
        original.replaceWith(photo);
      }
    };
    photo.src = url;
  }
}

if (carousel) {
  const panel = document.querySelector('.hero-copy');
  const link = panel.querySelector('[data-hero-link]');
  const slides = [...carousel.querySelectorAll('.hero-slide')];
  const controls = carousel.querySelector('.hero-controls');
  const toggle = carousel.querySelector('[data-hero-toggle]');
  const position = carousel.querySelector('.hero-position');
  const announcement = carousel.querySelector('[data-hero-announcement]');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let current = 0;
  let paused = reducedMotion.matches;
  let hovered = false;
  let timer;
  let pointerPauseIntent = null;

  function schedule() {
    window.clearTimeout(timer);
    if (!paused && !hovered && !document.hidden) {
      timer = window.setTimeout(() => {
        show(current + 1);
        schedule();
      }, 6000);
    }
  }

  function updatePlayback() {
    toggle.textContent = paused ? 'Play' : 'Pause';
    toggle.setAttribute('aria-label', paused ? 'Play slideshow' : 'Pause slideshow');
    schedule();
  }

  function show(index, manual = false) {
    current = (index + slides.length) % slides.length;
    slides.forEach((slide, i) => {
      slide.classList.toggle('is-active', i === current);
      slide.setAttribute('aria-hidden', String(i !== current));
    });
    // The panel, link and photograph always describe the same collection.
    heroTexts.forEach((text, i) => {
      text.classList.toggle('is-active', i === current);
      text.setAttribute('aria-hidden', String(i !== current));
    });
    const category = heroTexts[current].dataset.heroText;
    if (link && category) {
      panel.dataset.collection = category;
      link.dataset.category = category;
      link.textContent = 'Shop ' + category;
    }
    position.textContent = `${current + 1} / ${slides.length}`;
    // Automatic changes stay quiet; only requested changes are announced.
    if (manual) {
      announcement.textContent = `${link?.textContent || 'Photograph'}. ${current + 1} of ${slides.length}. ${slides[current].querySelector('img').alt}`;
    }
  }

  function move(step) {
    paused = true;
    show(current + step, true);
    updatePlayback();
  }

  carousel.querySelector('[data-hero-previous]').addEventListener('click', () => move(-1));
  carousel.querySelector('[data-hero-next]').addEventListener('click', () => move(1));

  // Preserve the clicked intent: focusing the control also pauses rotation.
  toggle.addEventListener('pointerdown', () => { pointerPauseIntent = !paused; });
  toggle.addEventListener('pointercancel', () => { pointerPauseIntent = null; });
  toggle.addEventListener('keydown', () => { pointerPauseIntent = null; });
  toggle.addEventListener('click', () => {
    paused = pointerPauseIntent ?? !paused;
    pointerPauseIntent = null;
    updatePlayback();
  });
  for (const target of [carousel, link].filter(Boolean)) {
    target.addEventListener('focusin', () => {
      paused = true;
      updatePlayback();
    });
    target.addEventListener('pointerenter', event => {
      if (event.pointerType === 'mouse') {
        hovered = true;
        schedule();
      }
    });
    target.addEventListener('pointerleave', () => {
      hovered = false;
      pointerPauseIntent = null;
      schedule();
    });
  }
  document.addEventListener('visibilitychange', schedule);
  window.addEventListener('pagehide', () => window.clearTimeout(timer));
  window.addEventListener('pageshow', schedule);
  reducedMotion.addEventListener('change', event => {
    if (event.matches) {
      paused = true;
      updatePlayback();
    }
  });

  controls.hidden = false;
  carousel.classList.add('has-controls');
  updatePlayback();
  if (link) loadStudioCovers(slides).catch(() => { /* Keep the original photographs. */ });
}
