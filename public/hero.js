// Kept separate from the catalogue and bag so the slideshow has no cart state.
const carousel = document.querySelector('#heroSlideshow');
const heroTexts = [...document.querySelectorAll('[data-hero-text]')];

// Read public content and photos independently. If either is unavailable
// the shop can still show the corresponding originals from the HTML.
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

async function readHomepage(rpc) {
  const response = await fetch(photoOrigin + '/rest/v1/rpc/' + rpc, {
    method: 'POST',
    headers: { apikey: publicKey, 'Content-Type': 'application/json' },
    body: '{}', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store'
  });
  if (!response.ok) return [];
  const rows = await response.json();
  return Array.isArray(rows) ? rows : [];
}

async function loadStudioCovers(slides) {
  const rows = await readHomepage('shop_hero_photos');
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

const textLimits = { eyebrow: 45, title: 32, emphasis: 32, description: 220, button_label: 28, footnote: 60 };
function luminance(hex) {
  const [red, green, blue] = hex.slice(1).match(/../g).map(pair => {
    const c = parseInt(pair, 16) / 255;
    return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  });
  return .2126 * red + .7152 * green + .0722 * blue;
}

function validContent(row) {
  // Revision zero matches the built-in slide. Avoid restyling it on load.
  if (!Number.isSafeInteger(row.revision) || row.revision <= 0) return false;
  for (const [key, max] of Object.entries(textLimits)) {
    const value = row[key];
    if (typeof value !== 'string' || [...value].length > max || /[\u0000-\u001f\u007f]/.test(value)) return false;
  }
  if (!row.title.trim() || !row.button_label.trim()) return false;
  const colours = [row.background, row.foreground];
  if (!colours.every(value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value))) return false;
  const [a, b] = colours.map(luminance);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05) >= 4.5;
}

function optionalText(element, text) {
  element.textContent = text;
  element.hidden = !text.trim();
}

function populateText(group, row) {
  optionalText(group.querySelector('.eyebrow'), row.eyebrow);
  optionalText(group.querySelector('.hero-description'), row.description);
  const title = group.querySelector('.hero-title');
  title.textContent = row.title;
  if (row.emphasis.trim()) {
    const emphasis = document.createElement('em');
    emphasis.textContent = row.emphasis;
    title.append(document.createElement('br'), emphasis);
  }
  title.classList.toggle('long-heading', Math.max(row.title.length, row.emphasis.length) > 17);
}

if (carousel) {
  const panel = document.querySelector('.hero-copy');
  const link = panel.querySelector('[data-hero-link]');
  const slides = [...carousel.querySelectorAll('.hero-slide')];
  const controls = carousel.querySelector('.hero-controls');
  const footnote = panel.querySelector('.hero-footnote');
  const originalFootnote = footnote.textContent;
  const custom = new Map();
  const position = carousel.querySelector('.hero-position');
  const announcement = carousel.querySelector('[data-hero-announcement]');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let current = 0;
  let paused = reducedMotion.matches;
  let hovered = false;
  let timer;

  function schedule() {
    window.clearTimeout(timer);
    if (!paused && !hovered && !document.hidden) {
      timer = window.setTimeout(() => {
        show(current + 1);
        schedule();
      }, 6000);
    }
  }

  function showDetails() {
    const category = heroTexts[current].dataset.heroText;
    if (!link || !category) return;
    const row = custom.get(category);
    panel.dataset.collection = category;
    panel.classList.toggle('studio-colours', !!row);
    panel.style.setProperty('--slide-background', row?.background || '');
    panel.style.setProperty('--slide-foreground', row?.foreground || '');
    link.dataset.category = category;
    link.textContent = row?.button_label ?? 'Shop ' + category;
    optionalText(footnote, row?.footnote ?? originalFootnote);
  }

  async function loadContent() {
    const rows = await readHomepage('shop_hero_content');
    for (const group of heroTexts) {
      const category = group.dataset.heroText;
      const matches = rows.filter(row => row?.category === category);
      if (matches.length !== 1 || !validContent(matches[0])) continue;
      custom.set(category, matches[0]);
      // Keep tiles and the selected panel in sync when a steward changes a pair.
      if (coverDescriptions.has(category)) {
        const palette = document.documentElement.style;
        palette.setProperty('--' + category + '-ground', matches[0].background);
        palette.setProperty('--' + category + '-text', matches[0].foreground);
      }
      populateText(group, matches[0]);
    }
    // The visitor may have changed slides while the request was in flight.
    panel.classList.toggle('has-custom-content', custom.size > 0);
    showDetails();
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
    showDetails();
    position.textContent = `${current + 1} / ${slides.length}`;
    // Automatic changes stay quiet; only requested changes are announced.
    if (manual) {
      announcement.textContent = `${link?.textContent || 'Photograph'}. ${current + 1} of ${slides.length}. ${slides[current].querySelector('img').alt}`;
    }
  }

  function move(step) {
    paused = true;
    show(current + step, true);
    schedule();
  }

  carousel.querySelector('[data-hero-previous]').addEventListener('click', () => move(-1));
  carousel.querySelector('[data-hero-next]').addEventListener('click', () => move(1));

  // Keyboard focus and manual navigation stop rotation for reading.
  for (const target of [carousel, panel]) {
    target.addEventListener('focusin', () => {
      paused = true;
      schedule();
    });
    target.addEventListener('pointerenter', event => {
      if (event.pointerType === 'mouse') {
        hovered = true;
        schedule();
      }
    });
    target.addEventListener('pointerleave', () => {
      hovered = false;
      schedule();
    });
  }
  document.addEventListener('visibilitychange', schedule);
  window.addEventListener('pagehide', () => window.clearTimeout(timer));
  window.addEventListener('pageshow', schedule);
  reducedMotion.addEventListener('change', event => {
    if (event.matches) {
      paused = true;
      schedule();
    }
  });

  controls.hidden = false;
  carousel.classList.add('has-controls');
  schedule();
  if (link) {
    loadStudioCovers(slides).catch(() => { /* Keep the original photographs. */ });
    loadContent().catch(() => { /* Keep the original wording and colours. */ });
  }
}
