const intro = document.querySelector('#intro');
const video = document.querySelector('#intro-video');
const home = document.querySelector('#home');
const title = document.querySelector('#home-title');
const skip = document.querySelector('#skip-intro');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const skipIntro = new URLSearchParams(window.location.search).get('skip-intro') === '1';
const introKey = 'ai-studio-intro-seen';
let seen = false;
try { seen = sessionStorage.getItem(introKey) === 'yes'; } catch { /* Storage may be disabled. */ }

if (!skipIntro && !seen && !reducedMotion.matches) {
  let finished = false;
  let timer = setTimeout(finish, 9000);
  intro.hidden = false;
  home.inert = true;

  function finish() {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    video.pause();
    intro.hidden = true;
    home.inert = false;
    document.removeEventListener('keydown', skipOnEscape);
    try { sessionStorage.setItem(introKey, 'yes'); } catch { /* Storage may be disabled. */ }
    title.focus({ preventScroll: true });
  }

  function skipOnEscape(event) {
    if (event.key === 'Escape') finish();
  }

  skip.addEventListener('click', finish, { once: true });
  document.addEventListener('keydown', skipOnEscape);
  video.addEventListener('ended', () => {
    if (finished) return;
    clearTimeout(timer);
    timer = setTimeout(finish, 3000);
  }, { once: true });
  video.addEventListener('error', finish, { once: true });
  video.src = '/landing/intro.mp4';
  video.play().catch(finish);
}

document.querySelectorAll('[data-dialog]').forEach(button => {
  button.addEventListener('click', () => document.getElementById(button.dataset.dialog).showModal());
});

const carousel = document.querySelector('.carousel');
const stage = document.querySelector('#studios');
const cards = [...stage.children];
const controls = document.querySelector('.controls');
const dots = document.querySelector('#slide-select');
const status = document.querySelector('#slide-status');
const names = cards.map(card => card.querySelector('h2').textContent);
let active = 0;

function show(index) {
  const count = cards.length;
  const middle = Math.floor(count / 2);
  active = (index + count) % count;
  home.dataset.theme = cards[active].dataset.theme;
  cards.forEach((card, i) => {
    const position = (i - active + count + middle) % count - middle;
    card.dataset.position = position;
    card.setAttribute('aria-hidden', String(position !== 0));
    if (card.matches('a')) card.tabIndex = position === 0 ? 0 : -1;
    dots.children[i].setAttribute('aria-current', String(position === 0));
  });
  status.textContent = `${names[active]}, slide ${active + 1} of ${count}`;
}

names.forEach((name, index) => {
  const dot = document.createElement('button');
  dot.type = 'button';
  dot.className = 'dot';
  dot.setAttribute('aria-label', `${name}, slide ${index + 1}`);
  dot.setAttribute('aria-controls', 'studios');
  dot.addEventListener('click', () => show(index));
  dots.append(dot);
});

document.querySelector('#previous').addEventListener('click', () => show(active - 1));
document.querySelector('#next').addEventListener('click', () => show(active + 1));
carousel.addEventListener('keydown', event => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  show(active + (event.key === 'ArrowRight' ? 1 : -1));
  if (stage.contains(document.activeElement)) dots.children[active].focus();
});
stage.addEventListener('click', event => {
  const index = cards.indexOf(event.target.closest('.studio'));
  if (index < 0 || index === active) return;
  event.preventDefault();
  show(index);
});

let touchStart;
stage.addEventListener('touchstart', event => { touchStart = event.touches[0]; }, { passive: true });
stage.addEventListener('touchend', event => {
  if (!touchStart) return;
  const { clientX, clientY } = event.changedTouches[0];
  const dx = clientX - touchStart.clientX;
  const dy = clientY - touchStart.clientY;
  touchStart = null;
  if (Math.abs(dx) < 35 || Math.abs(dx) <= Math.abs(dy)) return;
  event.preventDefault();
  show(active + (dx < 0 ? 1 : -1));
}, { passive: false });

show(0);
controls.hidden = false;
