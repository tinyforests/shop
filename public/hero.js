// Kept separate from the catalogue and bag so the slideshow has no cart state.
const carousel = document.querySelector('#heroSlideshow');
const heroTexts = [...document.querySelectorAll('[data-hero-text]')];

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
    panel.dataset.collection = category;
    link.dataset.category = category;
    link.textContent = 'Shop ' + category;
    position.textContent = `${current + 1} / ${slides.length}`;
    // Automatic changes stay quiet; only requested changes are announced.
    if (manual) {
      announcement.textContent = `${link.textContent}. ${current + 1} of ${slides.length}. ${slides[current].querySelector('img').alt}`;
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
  for (const target of [carousel, link]) {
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
}
