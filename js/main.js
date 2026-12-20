/* Les Chalets Mélézia v3. Règles dans DESIGN.md */
const { gsap, ScrollTrigger } = window;
const $ = (s, c = document) => c.querySelector(s);
const $$ = (s, c = document) => [...c.querySelectorAll(s)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const hero = $('.hero'), nav = $('.nav'), dock = $('.dock');

/* Ouverture : la photo seule d'abord, puis la version en relief quand elle est prête */
if (reduced || !gsap) {
  hero.classList.add('is-still');
} else {
  gsap.registerPlugin(ScrollTrigger);
  import('./hero3d.js').then(async m => {
    const h = m.initHero($('.hero__canvas'), { theme: 'dark' });
    if (await h.ready === false) throw new Error('ouverture indisponible');
    hero.classList.add('is-live');
    ScrollTrigger.create({ trigger: hero, start: 'top top', end: 'bottom bottom',
      onUpdate: s => h.setProgress(s.progress), onRefresh: s => h.setProgress(s.progress) });
  }).catch(() => { hero.classList.add('is-still'); ScrollTrigger.refresh(); });
  gsap.to('.hero__content', { opacity: 0, ease: 'none',
    scrollTrigger: { trigger: hero, start: '12% top', end: '38% top', scrub: true } });
}

/* Navigation */
const burger = $('.nav__burger');
const closeMenu = () => { nav.classList.remove('is-open'); burger.setAttribute('aria-expanded', 'false'); };
burger.addEventListener('click', () => burger.setAttribute('aria-expanded', String(nav.classList.toggle('is-open'))));
$$('.nav__links a').forEach(a => a.addEventListener('click', closeMenu));
addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
let formVisible = false;
const onScroll = () => {
  const past = scrollY > hero.offsetHeight - 90;
  nav.classList.toggle('is-solid', past);
  dock.classList.toggle('is-on', past && !formVisible);
};
addEventListener('scroll', onScroll, { passive: true });
new IntersectionObserver(([e]) => { formVisible = e.isIntersecting; onScroll(); }).observe($('.form'));
onScroll();

/* Apparitions */
document.documentElement.classList.add('js');
const io = new IntersectionObserver(es => es.forEach(e => {
  if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
}), { rootMargin: '0px 0px -8% 0px' });
$$('.fx').forEach(el => io.observe(el));

/* Chalets : la vue s'approche du chalet survolé, dans le tableau ou sur l'image */
const site = $('.site'), zoom = $('.site__zoom');
const focusLot = k => {
  $$('.mark').forEach(m => {
    const on = m.dataset.lot === k;
    m.classList.toggle('is-on', on);
    if (on) { zoom.style.setProperty('--ox', m.style.getPropertyValue('--x')); zoom.style.setProperty('--oy', '50%'); }
  });
  site.classList.toggle('is-zoomed', !!k);
};
$$('.lots tbody tr').forEach(r => {
  r.addEventListener('pointerenter', () => focusLot(r.dataset.lot));
  r.addEventListener('pointerleave', () => focusLot(null));
  r.addEventListener('focusin', () => focusLot(r.dataset.lot));
  r.addEventListener('focusout', () => focusLot(null));
});
$$('.mark').forEach(m => m.addEventListener('pointerenter', () => focusLot(m.dataset.lot)));
site.addEventListener('pointerleave', () => focusLot(null));
$$('[data-choose]').forEach(a => a.addEventListener('click', () => { $('[name=chalet]').value = a.dataset.choose; }));

/* Intérieurs : diaporama en fondu, qui avance seul */
{
  const stage = $('.rooms__stage'), imgs = $$('img', stage), tabs = $$('.rooms__tabs button'), pause = $('.rooms__pause');
  let i = 0, timer = 0, playing = !reduced, seen = false;
  const arm = () => { clearTimeout(timer); if (playing && seen) timer = setTimeout(() => go(i + 1), 6000); };
  const go = n => {
    i = (n + imgs.length) % imgs.length;
    imgs.forEach((im, k) => { if (k === (i + 1) % imgs.length) im.loading = 'eager'; im.classList.toggle('is-on', k === i); });
    tabs.forEach((t, k) => t.setAttribute('aria-pressed', String(k === i)));
    arm();
  };
  const label = () => { pause.textContent = playing ? 'Pause' : 'Lecture'; };
  tabs.forEach((t, k) => t.addEventListener('click', () => { playing = false; label(); go(k); }));
  pause.addEventListener('click', () => { playing = !playing; label(); arm(); });
  let x0 = null;
  stage.addEventListener('pointerdown', e => { x0 = e.clientX; });
  stage.addEventListener('pointerup', e => { if (x0 !== null && Math.abs(e.clientX - x0) > 40) go(i + (e.clientX < x0 ? 1 : -1)); x0 = null; });
  stage.addEventListener('dragstart', e => e.preventDefault());
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; arm(); }, { threshold: .3 }).observe(stage);
  label();
}

/* Formulaire de la maquette */
$('.form').addEventListener('submit', e => { e.preventDefault(); $('.form__ok').textContent = "Maquette : le formulaire n'envoie rien pour l'instant."; });
