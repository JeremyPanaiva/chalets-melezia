/* =========================================================
   Les Chalets Mélézia — animations
   GSAP + ScrollTrigger + Lenis (dans /vendor), ouverture WebGL dans hero3d.js
   ========================================================= */
const { gsap, ScrollTrigger, Lenis } = window;
gsap.registerPlugin(ScrollTrigger);

const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isTouch = matchMedia('(hover: none)').matches;
if (reduced) root.classList.add('reduced');
const nav = document.querySelector('.nav');

/* ---------- 1. Images générées : si assets/gen/xxx.jpg existe, on l'utilise ---------- */
document.querySelectorAll('img[data-gen]').forEach(img => {
  const test = new Image();
  test.onload = () => { img.src = img.dataset.gen; img.style.objectPosition = ''; };
  test.src = img.dataset.gen;
});

/* ---------- 2. Défilement doux ---------- */
let lenis = null;
if (!reduced) {
  lenis = new Lenis({ duration: 1.25, easing: t => Math.min(1, 1.001 - Math.pow(2, -10 * t)), smoothWheel: true });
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
  lenis ? lenis.scrollTo(target, { duration: 2 }) : target.scrollIntoView({ behavior: 'smooth' });
}));

/* ---------- 3. Ouverture WebGL ---------- */
const heroEl = document.querySelector('.hero');
let hero3d = null;
const load3d = import('./hero3d-v2.js')
  .then(m => {
    hero3d = m.initHero(document.getElementById('hero3d'), { theme: root.dataset.theme });
    return Promise.race([hero3d.ready, new Promise(r => setTimeout(r, 6000))]).then(ok => { if (ok === false) heroEl.classList.add('no-3d'); });
  })
  .catch(err => { console.warn('WebGL indisponible, image de secours', err); heroEl.classList.add('no-3d'); });

/* ---------- 4. Mode clair / sombre ---------- */
document.querySelector('.theme-toggle').addEventListener('click', () => {
  const next = root.dataset.theme === 'light' ? 'dark' : 'light';
  root.dataset.theme = next;
  localStorage.setItem('melezia-theme', next);
  hero3d && hero3d.setTheme && hero3d.setTheme(next);
});

/* ---------- 5. Chargement ---------- */
const bar = document.querySelector('.loader__bar span');
const imgs = [...document.images];
let done = 0;
const tick = () => { done++; bar.style.width = Math.round(done / imgs.length * 90) + '%'; };
const imgsReady = Promise.all(imgs.map(i => i.complete ? (tick(), 1) : new Promise(r => {
  i.addEventListener('load', () => { tick(); r(); }, { once: true });
  i.addEventListener('error', () => { tick(); r(); }, { once: true });
})));
const minDelay = new Promise(r => setTimeout(r, 1500));

Promise.all([Promise.race([imgsReady, new Promise(r => setTimeout(r, 5000))]), minDelay, load3d]).then(() => {
  bar.style.width = '100%';
  const tl = gsap.timeline({ delay: .25 });
  tl.to('.loader', { yPercent: -100, duration: 1.3, ease: 'expo.inOut' })
    .add(() => { document.body.classList.remove('is-loading'); lenis && lenis.start(); ScrollTrigger.refresh(); }, '-=.4')
    .from('.hero__title .mask > *', { yPercent: 110, duration: 1.6, stagger: .14, ease: 'expo.out' }, '-=.6')
    .from('.hero__eyebrow, .hero__sub', { opacity: 0, y: 20, duration: 1.2, stagger: .1, ease: 'power3.out' }, '-=1.2')
    .from('.nav, .hero__scroll, .hero__coords', { opacity: 0, duration: 1.2 }, '-=1');
});

/* ---------- 6. Ouverture pilotée par le défilement ---------- */
ScrollTrigger.create({
  trigger: '.hero', start: 'top top', end: 'bottom bottom', scrub: true,
  onUpdate: self => hero3d && hero3d.setProgress(self.progress)
});
gsap.to('.hero__content', {
  scrollTrigger: { trigger: '.hero', start: 'top top', end: '30% top', scrub: true },
  opacity: 0, scale: .9, y: -60, filter: 'blur(8px)', ease: 'none'
});
gsap.to('.hero__scroll > *', { scrollTrigger: { trigger: '.hero', start: 'top top', end: '8% top', scrub: true }, opacity: 0 });
// la citation apparaît une fois « entré » dans le chalet
gsap.timeline({ scrollTrigger: { trigger: '.hero', start: '62% top', end: 'bottom bottom', scrub: true } })
  .fromTo('.hero__inside', { opacity: 0, y: 40 }, { opacity: 1, y: 0, ease: 'none', duration: .5 })
  .to('.hero__inside', { opacity: 0, y: -30, ease: 'none', duration: .3 }, '+=.2');

/* ---------- 7. Texte qui s'allume mot par mot ---------- */
document.querySelectorAll('.reveal-words').forEach(el => {
  el.innerHTML = el.textContent.trim().split(/\s+/).map(w => `<span class="w">${w}</span>`).join(' ');
  gsap.to(el.querySelectorAll('.w'), {
    opacity: 1, stagger: .08, ease: 'none',
    scrollTrigger: { trigger: el, start: 'top 82%', end: 'bottom 50%', scrub: true }
  });
});

/* ---------- 8. Apparitions ---------- */
gsap.utils.toArray('.reveal').forEach(el => {
  gsap.to(el, { opacity: 1, y: 0, duration: 1.4, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 90%' } });
});

/* ---------- 9. Parallaxe + entrées en 3D ---------- */
gsap.utils.toArray('.parallax-img').forEach(img => {
  gsap.fromTo(img, { yPercent: -8 }, { yPercent: 8, ease: 'none',
    scrollTrigger: { trigger: img.closest('section'), start: 'top bottom', end: 'bottom top', scrub: true } });
});
gsap.utils.toArray('.projet__visual .tilt__inner, .presta__visual .tilt__inner').forEach(el => {
  gsap.from(el, { rotateY: -18, rotateX: 8, z: -200, opacity: 0, transformPerspective: 1200, duration: 1.8, ease: 'expo.out',
    scrollTrigger: { trigger: el, start: 'top 82%' } });
});

/* ---------- 10. Galerie horizontale épinglée ---------- */
const track = document.querySelector('.hgallery__track');
const cards = gsap.utils.toArray('.hcard__img');
const hTween = gsap.to(track, {
  x: () => -(track.scrollWidth - innerWidth),
  ease: 'none',
  scrollTrigger: {
    trigger: '.hgallery', pin: '.hgallery__pin', start: 'top top', scrub: 1,
    end: () => '+=' + (track.scrollWidth - innerWidth) * .8,
    invalidateOnRefresh: true,
    onUpdate: self => {
      gsap.set('.hgallery__progress span', { scaleX: self.progress });
      const v = gsap.utils.clamp(-12, 12, self.getVelocity() / -250);
      gsap.to(cards, { rotateY: v, transformPerspective: 1000, overwrite: true, duration: .6, ease: 'power3.out' });
    }
  }
});
cards.forEach(c => {
  gsap.fromTo(c.querySelector('img'), { xPercent: -8 }, { xPercent: 8, ease: 'none',
    scrollTrigger: { trigger: c, containerAnimation: hTween, start: 'left right', end: 'right left', scrub: true } });
});

/* ---------- 11. Compteurs ---------- */
document.querySelectorAll('[data-count]').forEach(el => {
  const o = { v: 0 };
  gsap.to(o, { v: +el.dataset.count, duration: 2.2, ease: 'expo.out',
    scrollTrigger: { trigger: el, start: 'top 92%' },
    onUpdate: () => el.textContent = Math.round(o.v) });
});

/* ---------- 12. Cartes des chalets ---------- */
gsap.from('.lot', {
  y: 120, rotateX: 25, opacity: 0, transformPerspective: 1200, transformOrigin: '50% 100%',
  stagger: .15, duration: 1.6, ease: 'expo.out',
  scrollTrigger: { trigger: '.lots__grid', start: 'top 88%' }
});
if (!isTouch && !reduced) {
  document.querySelectorAll('.tilt').forEach(el => {
    const inner = el.querySelector('.tilt__inner');
    el.addEventListener('mousemove', e => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      inner.style.transform = `rotateY(${x * 10}deg) rotateX(${-y * 10}deg)`;
    });
    el.addEventListener('mouseleave', () => inner.style.transform = '');
  });
}

/* ---------- 13. Localisation ---------- */
gsap.from('.loc__stop', { opacity: 0, y: 30, stagger: .2, duration: 1.2, ease: 'expo.out', scrollTrigger: { trigger: '.loc__line', start: 'top 82%' } });
gsap.from('.loc__ridge', { opacity: 0, y: 40, duration: 1.6, ease: 'expo.out', scrollTrigger: { trigger: '.loc__line', start: 'top 88%' } });

/* ---------- 14. Pied de page ---------- */
gsap.from('.footer__big', { yPercent: 40, opacity: 0, ease: 'none', scrollTrigger: { trigger: '.footer', start: 'top bottom', end: 'bottom bottom', scrub: true } });

/* ---------- 15. Navigation ---------- */
let lastY = 0;
ScrollTrigger.create({
  start: 0, end: 'max',
  onUpdate: self => {
    const y = self.scroll();
    nav.classList.toggle('is-scrolled', y > heroEl.offsetHeight - innerHeight - 10);
    nav.classList.toggle('is-hidden', y > lastY && y > heroEl.offsetHeight && !nav.classList.contains('is-open'));
    lastY = y;
  }
});
document.querySelector('.nav__burger').addEventListener('click', () => nav.classList.toggle('is-open'));

/* ---------- 16. Curseur ---------- */
if (!isTouch) {
  const cur = document.querySelector('.cursor');
  const xTo = gsap.quickTo(cur, 'x', { duration: .45, ease: 'power3' });
  const yTo = gsap.quickTo(cur, 'y', { duration: .45, ease: 'power3' });
  addEventListener('mousemove', e => { xTo(e.clientX); yTo(e.clientY); });
  document.querySelectorAll('a, button, .tilt, label').forEach(el => {
    el.addEventListener('mouseenter', () => cur.classList.add('is-hover'));
    el.addEventListener('mouseleave', () => cur.classList.remove('is-hover'));
  });
}

addEventListener('load', () => ScrollTrigger.refresh());
