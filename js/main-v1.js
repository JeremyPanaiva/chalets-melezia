/* Les Chalets Mélézia v2 : interactions. Voir DESIGN.md */
const { gsap, ScrollTrigger, Lenis } = window;
gsap.registerPlugin(ScrollTrigger);

const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const nav = document.querySelector('.nav');
const heroEl = document.querySelector('.hero');

/* Défilement doux */
let lenis = null;
if (!reduced) {
  lenis = new Lenis({ duration: 1.15, smoothWheel: true });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add(t => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  lenis.stop();
}
document.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
  const target = document.querySelector(a.getAttribute('href'));
  if (!target) return;
  e.preventDefault();
  nav.classList.remove('is-open');
  lenis ? lenis.scrollTo(target, { duration: 1.6 }) : target.scrollIntoView({ behavior: 'smooth' });
}));

/* Ouverture WebGL */
let hero3d = null;
const load3d = import('./hero3d-v1.js')
  .then(m => {
    hero3d = m.initHero(document.getElementById('hero3d'), { theme: root.dataset.theme === 'dark' ? 'dark' : 'light' });
    return Promise.race([hero3d.ready, new Promise(r => setTimeout(r, 6000))]).then(ok => { if (ok === false) heroEl.classList.add('no-3d'); });
  })
  .catch(() => heroEl.classList.add('no-3d'));

/* Jour / nuit */
document.querySelector('.theme-toggle').addEventListener('click', () => {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
  root.dataset.theme = next;
  localStorage.setItem('melezia-theme-v2', next);
  hero3d && hero3d.setTheme && hero3d.setTheme(next);
});

/* Chargement */
const bar = document.querySelector('.loader__bar span');
const imgs = [...document.images];
let done = 0;
const tick = () => { bar.style.width = Math.round(++done / imgs.length * 90) + '%'; };
const imgsReady = Promise.all(imgs.map(i => i.complete ? (tick(), 1) : new Promise(r => {
  i.addEventListener('load', () => { tick(); r(); }, { once: true });
  i.addEventListener('error', () => { tick(); r(); }, { once: true });
})));
Promise.all([Promise.race([imgsReady, new Promise(r => setTimeout(r, 5000))]), new Promise(r => setTimeout(r, 900)), load3d]).then(() => {
  bar.style.width = '100%';
  gsap.timeline({ delay: .2 })
    .to('.loader', { opacity: 0, duration: .9, ease: 'power2.inOut', onComplete: () => document.querySelector('.loader').remove() })
    .add(() => { document.body.classList.remove('is-loading'); lenis && lenis.start(); ScrollTrigger.refresh(); }, '-=.3')
    .from('.hero__logo', { opacity: 0, y: 30, duration: 1.6, ease: 'power3.out' }, '-=.4')
    .from('.hero__lead, .hero__facts > div', { opacity: 0, y: 16, duration: 1.2, stagger: .08, ease: 'power3.out' }, '-=1.2');
});

/* Ouverture pilotée par le défilement */
ScrollTrigger.create({ trigger: heroEl, start: 'top top', end: 'bottom bottom', scrub: true,
  onUpdate: s => hero3d && hero3d.setProgress(s.progress) });
gsap.to('.hero__content, .hero__facts, .hero__hint', { opacity: 0, y: -30, ease: 'none',
  scrollTrigger: { trigger: heroEl, start: 'top top', end: '25% top', scrub: true } });
gsap.timeline({ scrollTrigger: { trigger: heroEl, start: '64% top', end: 'bottom bottom', scrub: true } })
  .fromTo('.hero__inside', { opacity: 0, y: 30 }, { opacity: 1, y: 0, ease: 'none', duration: .5 })
  .to('.hero__inside', { opacity: 0, ease: 'none', duration: .3 }, '+=.2');

/* Apparitions lentes (le contenu reste visible si le script échoue) */
if (!reduced) {
  gsap.utils.toArray('.fx').forEach(el => {
    gsap.from(el, { opacity: 0, y: 24, duration: 1.2, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 90%', once: true } });
  });
  gsap.utils.toArray('.par').forEach(img => {
    gsap.fromTo(img, { yPercent: -9 }, { yPercent: 0, ease: 'none',
      scrollTrigger: { trigger: img.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } });
  });
}

/* Galerie : glisser avec inertie (souris, doigt, molette horizontale) */
(() => {
  const vp = document.querySelector('.gal__viewport');
  const track = document.querySelector('.gal__track');
  const prog = document.querySelector('.gal__progress span');
  const autoBtn = document.querySelector('.gal__auto');
  let x = 0, target = 0, max = 0, dragging = false, startX = 0, startT = 0, lastX = 0, vel = 0;
  // défilement automatique lent, aller-retour ; pause au survol, au glisser, ou avec le bouton
  let autoOn = !reduced, hovering = false, dir = 1, resumeAt = 0, inView = false;
  const SPEED = 0.55; // px par image
  const pauseAuto = ms => { resumeAt = performance.now() + ms; };
  autoBtn.addEventListener('click', () => { autoOn = !autoOn; autoBtn.textContent = autoOn ? 'Pause' : 'Lecture'; autoBtn.setAttribute('aria-pressed', autoOn); });
  if (reduced) { autoBtn.textContent = 'Lecture'; autoBtn.setAttribute('aria-pressed', false); }
  new IntersectionObserver(e => { inView = e[0].isIntersecting; }).observe(vp);
  vp.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') hovering = true; });
  vp.addEventListener('pointerleave', () => { hovering = false; pauseAuto(800); });
  const measure = () => { max = Math.max(0, track.scrollWidth - vp.clientWidth + parseFloat(getComputedStyle(vp).paddingLeft)); target = Math.min(target, max); };
  measure(); addEventListener('resize', measure); addEventListener('load', measure);
  const clamp = v => Math.max(0, Math.min(max, v));
  vp.addEventListener('pointerdown', e => { dragging = true; startX = lastX = e.clientX; startT = target; vel = 0; vp.classList.add('is-dragging'); vp.setPointerCapture(e.pointerId); });
  vp.addEventListener('pointermove', e => { if (!dragging) return; vel = e.clientX - lastX; lastX = e.clientX; target = clamp(startT - (e.clientX - startX) * 1.2); });
  const end = () => { if (!dragging) return; dragging = false; vp.classList.remove('is-dragging'); target = clamp(target - vel * 14); dir = vel > 0 ? -1 : 1; pauseAuto(2500); };
  vp.addEventListener('pointerup', end); vp.addEventListener('pointercancel', end);
  vp.addEventListener('wheel', e => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); target = clamp(target + e.deltaX); pauseAuto(2500); } }, { passive: false });
  gsap.ticker.add(() => {
    if (autoOn && inView && !dragging && performance.now() > resumeAt && max > 0) {
      target += SPEED * dir * (hovering ? .3 : 1);
      if (target >= max) { target = max; dir = -1; pauseAuto(1500); }
      if (target <= 0) { target = 0; dir = 1; pauseAuto(1500); }
    }
    x += (target - x) * .09;
    track.style.transform = `translate3d(${-x}px,0,0)`;
    prog.style.transform = `scaleX(${max ? .2 + .8 * x / max : 1})`;
  });
  // étiquette « Glisser » qui suit la souris dans la galerie
  if (matchMedia('(hover: hover)').matches) {
    const lab = document.createElement('div'); lab.className = 'drag-label'; lab.textContent = vp.dataset.dragLabel; document.body.appendChild(lab);
    const xTo = gsap.quickTo(lab, 'x', { duration: .35 }), yTo = gsap.quickTo(lab, 'y', { duration: .35 });
    vp.addEventListener('pointermove', e => { xTo(e.clientX); yTo(e.clientY); });
    vp.addEventListener('pointerenter', () => gsap.to(lab, { opacity: 1, duration: .3 }));
    vp.addEventListener('pointerleave', () => gsap.to(lab, { opacity: 0, duration: .3 }));
  }
})();

/* Plan des chalets : fiche selon le chalet choisi */
(() => {
  const LOTS = {
    A: { surface: '151 m²', rooms: '5', suite: '1 suite parentale' },
    B: { surface: '137 m²', rooms: '5', suite: '1 suite parentale' },
    C: { surface: '138 m²', rooms: '5', suite: '5 suites parentales' }
  };
  const pins = document.querySelectorAll('.pin'), tabs = document.querySelectorAll('.sheet__tabs button');
  const body = document.querySelector('.sheet__body');
  const show = k => {
    pins.forEach(p => p.classList.toggle('is-active', p.dataset.lot === k));
    tabs.forEach(t => t.setAttribute('aria-selected', t.dataset.lot === k));
    const d = LOTS[k];
    const fill = () => {
      body.querySelector('[data-f=letter]').textContent = k;
      body.querySelector('[data-f=letter2]').textContent = k;
      body.querySelector('[data-f=surface]').textContent = d.surface;
      body.querySelector('[data-f=rooms]').textContent = d.rooms;
      body.querySelector('[data-f=suite]').textContent = d.suite;
    };
    if (reduced) return fill();
    gsap.timeline().to(body, { opacity: 0, y: 8, duration: .2, onComplete: fill }).to(body, { opacity: 1, y: 0, duration: .45, ease: 'power2.out' });
  };
  pins.forEach(p => { p.addEventListener('mouseenter', () => show(p.dataset.lot)); p.addEventListener('click', () => show(p.dataset.lot)); });
  tabs.forEach(t => t.addEventListener('click', () => show(t.dataset.lot)));
  show('A');
})();

/* Navigation : transparente sur l'ouverture, pleine ensuite */
let lastY = 0;
ScrollTrigger.create({ start: 0, end: 'max', onUpdate: s => {
  const y = s.scroll(), heroEnd = heroEl.offsetHeight - innerHeight;
  nav.classList.toggle('is-solid', y > heroEnd - 60);
  nav.classList.toggle('is-hidden', y > lastY && y > heroEl.offsetHeight + 200 && !nav.classList.contains('is-open'));
  lastY = y;
} });
document.querySelector('.nav__burger').addEventListener('click', () => nav.classList.toggle('is-open'));

addEventListener('load', () => ScrollTrigger.refresh());
