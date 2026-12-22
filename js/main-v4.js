/* Les Chalets Mélézia v4. Voir DESIGN.md */
const { gsap, ScrollTrigger, Lenis } = window;
const $ = (s, c = document) => c.querySelector(s);
const $$ = (s, c = document) => [...c.querySelectorAll(s)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = matchMedia('(max-width:760px), (max-width:950px) and (max-height:500px)');
const hero = $('.hero'), nav = $('.nav'), dock = $('.dock');
gsap.registerPlugin(ScrollTrigger);
document.documentElement.classList.add('js');

/* Défilement doux */
let lenis = null;
if (!reduced) {
  lenis = new Lenis({ duration: 1.25, smoothWheel: true });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add(t => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}
// sur téléphone, un saut de plus de deux écrans est direct : on ne refait pas défiler tout le survol
const goTo = target => {
  if (!lenis) return target.scrollIntoView();
  const far = phone.matches && Math.abs(target.getBoundingClientRect().top) > innerHeight * 2;
  lenis.scrollTo(target, far ? { immediate: true, force: true } : { duration: phone.matches ? .8 : 1.6, offset: 0, force: true });
};
$$('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
  const t = $(a.getAttribute('href'));
  if (!t) return;
  e.preventDefault(); closeMenu(); goTo(t);
}));

/* 1. Ouverture : survol filmé, du ciel à la salle de bain */
if (reduced) {
  hero.classList.add('is-still');
} else {
  startSequence().catch(() => import('./hero3d-v4.js').then(async m => {
    const h = m.initHero($('.hero__canvas'), { theme: 'dark' });
    if (await h.ready === false) throw new Error('3D indisponible');
    return h;
  })).then(h => {
    hero.classList.add('is-live');
    ScrollTrigger.create({ trigger: hero, start: 'top top', end: 'bottom bottom',
      onUpdate: s => h.setProgress(s.progress), onRefresh: s => h.setProgress(s.progress) });
  }).catch(() => { hero.classList.add('is-still'); ScrollTrigger.refresh(); });

  const tl = gsap.timeline({ scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom bottom', scrub: 0.6 } });
  // repères du survol (assets/seq/manifest.json) : ciel 0-.10, façade .17-.26, salon .36-.46, chambre .64-.74, bain .90-1
  tl.to('.scene--title, .hero__by, .hero__hint', { opacity: 0, y: -40, duration: .05, ease: 'none' }, .085)
    .fromTo('.scene--mid', { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: .035, ease: 'none' }, .16)
    .to('.scene--mid', { opacity: 0, y: -30, duration: .03, ease: 'none' }, .255)
    .fromTo('.scene--in', { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: .025, ease: 'none' }, .365)
    .to('.scene--in', { opacity: 0, duration: .025, ease: 'none' }, .43)
    .to({}, { duration: .0 }, 1);
  gsap.from('.scene--title h1, .scene--title .label, .hero__by', { opacity: 0, y: 24, duration: 1.6, stagger: .12, ease: 'power3.out', delay: .2 });
}

/* Survol filmé : suite d'images lue au défilement (assets/seq). Sans elle, on garde l'ouverture WebGL.
   Les images sont regroupées dans des .bin (d = ordinateur, m = téléphone, en AVIF ; mw = téléphone en WebP pour les
   navigateurs sans AVIF) : manifest.json donne pour chacun la liste [numéro d'image, taille en octets] (taille 0 :
   même image que la précédente). On les découpe au fil du téléchargement. Les images m sont un recadrage central en
   hauteur pleine, pour les écrans en portrait. s donne la part de défilement de chaque image : plus la caméra va
   vite, plus l'image prend de défilement, pour que le survol avance à vitesse régulière. */
const avifOk = () => new Promise(ok => {
  const im = new Image(); im.onload = () => ok(im.width > 0); im.onerror = () => ok(false);
  im.src = 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAAD5bWV0YQAAAAAAAAAvaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAFBpY3R1cmVIYW5kbGVyAAAAAA5waXRtAAAAAAABAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAASEAAAATAAAAKGlpbmYAAAAAAAEAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAAGppcHJwAAAAS2lwY28AAAAUaXNwZQAAAAAAAAACAAAAAgAAABBwaXhpAAAAAAMICAgAAAAMYXYxQ4EADAAAAAATY29scm5jbHgAAgACAAIAAAAAF2lwbWEAAAAAAAAAAQABBAECgwQAAAAbbWRhdAoFGAA2wCAyChgAAABQAAAAAHg=';
});
async function startSequence() {
  const r = await fetch('assets/seq/manifest.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('pas de séquence');
  const { count, stops = [], d, m, mw, s: share } = await r.json();
  let want = 0, drawn = -1;
  const avif = await avifOk(), portrait = innerWidth < 760 && innerWidth < innerHeight * .66;
  const packs = avif ? (portrait ? m : d) : mw, type = avif ? 'image/avif' : 'image/webp';
  const canvas = $('.hero__canvas'), ctx = canvas.getContext('2d');
  // aux arrêts, on montre l'image nette de la vidéo (JPG 1920 px) au lieu du WebP
  // (-m : même image recadrée en hauteur, pour les écrans en portrait)
  const loadStop = s => { if (s.im) return; s.im = new Image(); s.im.decoding = 'async'; s.im.onload = () => { drawn = -1; draw(); }; s.im.src = portrait ? s.img.replace('.jpg', '-m.jpg') : s.img; };
  portrait ? loadStop(stops[0]) : stops.forEach(loadStop);
  const frames = new Array(count);
  let first; const ready = new Promise((ok, ko) => { first = { ok, ko }; });
  const put = (i, bytes) => {
    const im = new Image(); im.decoding = 'async';
    im.onload = () => { if (!i) first.ok(); if (Math.abs(i - want) < 3) draw(); };
    im.onerror = () => { if (!i) first.ko(new Error('image 1 illisible')); };
    im.src = URL.createObjectURL(new Blob([bytes], { type }));
    return (frames[i] = im);
  };
  const unpack = async ({ f, i }) => {
    const res = await fetch('assets/seq/' + f);
    if (!res.ok) throw new Error(f);
    const rd = res.body.getReader();
    let buf = new Uint8Array(0), k = 0, prev;
    for (;;) {
      const { done, value } = await rd.read();
      if (value) { const b = new Uint8Array(buf.length + value.length); b.set(buf); b.set(value, buf.length); buf = b; }
      while (k < i.length && buf.length >= i[k][1]) { const [n, len] = i[k++]; prev = len ? put(n, buf.slice(0, len)) : (frames[n] = prev); buf = buf.subarray(len); }
      if (done) break;
    }
  };
  const size = () => {
    const d = Math.min(devicePixelRatio || 1, 2);
    canvas.width = canvas.clientWidth * d; canvas.height = canvas.clientHeight * d; drawn = -1; draw();
  };
  // image à montrer pour la position k : la photo de l'arrêt, sinon l'image chargée la plus proche avant
  const ok = im => im && im.complete && im.naturalWidth;
  const imageAt = k => {
    const stop = stops.find(s => k >= s.from - 1 && k <= s.to + 1 && ok(s.im));
    if (stop) return stop.im;
    while (k > 0 && !ok(frames[k])) k--;
    return frames[k];
  };
  // en portrait, on part cadré sur le chalet de droite, puis on revient au centre pendant l'approche
  const side = () => { if (!portrait) return .5; const t = Math.min(1, Math.max(0, (want - 10) / 90)); return 1 - .5 * t * t * (3 - 2 * t); };
  const paint = (im, alpha) => {
    const s = Math.max(canvas.width / im.naturalWidth, canvas.height / im.naturalHeight);
    const w = im.naturalWidth * s, h = im.naturalHeight * s;
    ctx.globalAlpha = alpha;
    ctx.drawImage(im, (canvas.width - w) * side(), (canvas.height - h) / 2, w, h);
  };
  let shown = [];
  // position décimale : entre deux images de la vidéo, on fond l'une dans l'autre
  function draw() {
    const k = Math.floor(want), f = want - k;
    const a = imageAt(k), b = f > .02 && k + 1 < count ? imageAt(k + 1) : a;
    if (!ok(a)) return;
    const key = a === b ? k : k + Math.round(f * 50) / 50;
    if (key === drawn && a === shown[0] && b === shown[1]) return;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    paint(a, 1);
    if (b !== a && ok(b)) paint(b, f);
    ctx.globalAlpha = 1;
    drawn = key; shown = [a, b];
  }
  // les trois premiers .bin donnent une image sur 4, pour que le défilement réponde vite ; puis le reste dans
  // l'ordre du survol, deux à la fois
  if (!packs) throw new Error('pas de .bin lisible ici');
  // en portrait (téléphone, souvent en 4G) : une image sur 16 au départ, le reste seulement si on regarde le survol,
  // tranche par tranche autour de la position
  const asked = new Set(); let queue = Promise.resolve();
  const ask = p => { if (asked.has(p)) return; asked.add(p); queue = queue.then(() => unpack(p)).catch(() => asked.delete(p)); };
  const pump = k => {
    if (k <= 0 || k >= count - 1) return;
    packs.slice(1, 3).forEach(ask); stops.forEach(loadStop);
    packs.slice(3).forEach(p => { if (p.i[0][0] < k + 110 && p.i[p.i.length - 1][0] > k - 30) ask(p); });
  };
  if (portrait) unpack(packs[0]).catch(e => first.ko(e));
  else (async () => {
    for (const p of packs.slice(0, 3)) await unpack(p);
    const rest = packs.slice(3), next = async () => { while (rest.length) await unpack(rest.shift()); };
    await Promise.all([next(), next()]);
  })().catch(e => first.ko(e));
  await ready;
  addEventListener('resize', size); size();
  const acc = [0];
  for (let k = 0; k < count; k++) acc.push(acc[k] + (share ? share[k] : 1));
  const total = acc[count];
  const frameAt = p => {
    const v = Math.min(1, Math.max(0, p)) * total; let k = 0;
    while (k < count - 1 && acc[k + 1] <= v) k++;
    return Math.min(count - 1, k + (v - acc[k]) / (acc[k + 1] - acc[k]));
  };
  // la position affichée rejoint en douceur celle du défilement ; on prépare les images qui arrivent
  let target = 0;
  const ahead = (k, dir) => { for (let j = k - 3 * dir; j !== k + 12 * dir; j += dir) { const im = frames[j]; if (ok(im) && !im.ready) { im.ready = 1; im.decode?.().catch(() => {}); } } };
  gsap.ticker.add((t, dt) => {
    if (Math.abs(target - want) < .005) return;
    want += (target - want) * (1 - Math.exp(-dt / 90));
    if (Math.abs(target - want) < .005) want = target;
    ahead(Math.round(want), Math.sign(target - want) || 1); draw();
  });
  return { setProgress(p) { target = frameAt(p); if (portrait) pump(target); } };
}

/* Navigation */
const burger = $('.nav__burger');
function setMenu(on) {
  nav.classList.toggle('is-open', on); burger.setAttribute('aria-expanded', String(on)); burger.textContent = on ? 'Fermer' : 'Menu';
  const lock = on && phone.matches;
  document.documentElement.classList.toggle('is-locked', lock); lock ? lenis?.stop() : lenis?.start();
}
function closeMenu() { if (nav.classList.contains('is-open')) setMenu(false); }
burger.addEventListener('click', () => setMenu(!nav.classList.contains('is-open')));
phone.addEventListener('change', closeMenu);
addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
let formVisible = false;
const onScroll = () => {
  const past = scrollY > hero.offsetHeight - 100;
  nav.classList.toggle('is-solid', past);
  dock.classList.toggle('is-on', (past || phone.matches) && !formVisible);
};
addEventListener('scroll', onScroll, { passive: true });
new IntersectionObserver(([e]) => { formVisible = e.isIntersecting; onScroll(); }).observe($('.form'));
onScroll();

/* Apparitions */
const io = new IntersectionObserver(es => es.forEach(e => {
  if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
}), { rootMargin: '0px 0px -8% 0px' });
$$('.fx').forEach(el => io.observe(el));

/* 2. Explorateur des chalets */
{
  const LOTS = {
    A: { surface: '151 m²', rooms: '5', suite: '1' },
    B: { surface: '137 m²', rooms: '5', suite: '1' },
    C: { surface: '138 m²', rooms: '5', suite: 'À préciser' },
  };
  const sec = $('.explore'), card = $('.explore__card'), intro = $('.explore__intro');
  const pins = $$('.pin'), zoom = $('.explore__zoom'), back = $('.explore__back');
  const polys = $$('.lot'), btns = $$('.explore__list button');
  const map = $('.explore__map'), photo = $('image', map);
  photo.setAttribute('href', phone.matches ? photo.dataset.srcM : photo.dataset.src);
  let hovered = null, opened = null, last = 'A';
  const center = p => { const b = p.getBBox(); return [b.x + b.width / 2, b.y + b.height / 2, b.width, b.height]; };
  const show = k => {
    // sur téléphone, une fiche est toujours affichée : la page ne bouge pas sous le doigt
    const key = opened || k || (phone.matches ? last : null);
    if (key) last = key;
    polys.forEach(p => p.classList.toggle('is-on', p.dataset.lot === key));
    btns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lot === key)));
    sec.classList.toggle('is-hover', !!key);
    pins.forEach(p => p.classList.toggle('is-on', p.dataset.lot === key));
    sec.classList.toggle('is-open', !!opened);
    if (!key) { card.hidden = true; intro.hidden = false; return; }
    const d = LOTS[key];
    $('[data-f=name]', card).textContent = 'Chalet ' + key;
    $('[data-f=surface]', card).textContent = d.surface;
    $('[data-f=rooms]', card).textContent = d.rooms;
    $('[data-f=suite]', card).textContent = d.suite;
    $('[data-choose]', card).dataset.choose = key;
    card.hidden = false; intro.hidden = !phone.matches;
  };
  const open = k => {
    opened = k;
    const [cx, cy, w, h] = center(polys.find(p => p.dataset.lot === k));
    const s = Math.min(2.1, Math.max(1.4, 900 / Math.max(w, h * 1.6)));
    const clamp = (v, lo) => Math.min(0, Math.max(lo, v));
    let tx = clamp(1000 - cx * s + 160, 2000 * (1 - s)), ty = clamp(562 - cy * s, 1125 * (1 - s));
    if (phone.matches) {   // la carte ne montre que VIEW : on centre dedans, sans découvrir le bord de l'image
      const [x, y, vw, vh] = VIEW, fit = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
      tx = fit(x + vw / 2 - cx * s, x + vw - 2000 * s, x); ty = fit(y + vh / 2 - cy * s, y + vh - 1125 * s, y);
    }
    zoom.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
    back.hidden = false; show(k);
  };
  const close = () => { opened = null; zoom.style.transform = ''; back.hidden = true; show(hovered); };
  polys.forEach(p => {
    p.addEventListener('pointerenter', () => { hovered = p.dataset.lot; show(hovered); });
    p.addEventListener('pointerleave', () => { hovered = null; show(null); });
    p.addEventListener('click', () => open(p.dataset.lot));
  });
  btns.forEach(b => {
    b.addEventListener('pointerenter', () => { if (!opened) show(b.dataset.lot); });
    b.addEventListener('pointerleave', () => { if (!opened) show(null); });
    b.addEventListener('click', () => opened === b.dataset.lot ? close() : open(b.dataset.lot));
  });
  back.addEventListener('click', close);
  // cadrage de la carte sur téléphone : les trois chalets entiers dans la largeur de l'écran
  const VIEW = [330, 120, 1530, 1005];
  const frame = () => { map.setAttribute('viewBox', phone.matches ? VIEW.join(' ') : '0 0 2000 1125'); close(); };
  phone.addEventListener('change', frame); if (phone.matches) frame();
  $('[data-choose]', card).addEventListener('click', e => { $('[name=chalet]').value = e.currentTarget.dataset.choose || ''; });
  ScrollTrigger.create({ trigger: sec, start: 'top bottom', end: 'bottom top', onLeave: close, onLeaveBack: close });
}

/* 3. Pièces : fondu en plein écran, avance seul */
{
  const sec = $('.rooms'), figs = $$('.rooms__stage figure'), tabs = $$('.rooms__tabs button'), pause = $('.rooms__pause');
  const DUR = 7000;
  sec.style.setProperty('--dur', DUR / 1000 + 's');
  let i = 0, timer = 0, playing = !reduced, seen = false;
  const arm = () => { clearTimeout(timer); sec.classList.toggle('is-paused', !playing); if (playing && seen && !phone.matches) timer = setTimeout(() => go(i + 1), DUR); };
  const go = n => {
    i = (n + figs.length) % figs.length;
    figs.forEach((f, k) => { f.classList.toggle('is-on', k === i); if (k === (i + 1) % figs.length) $('img', f).loading = 'eager'; });
    tabs.forEach((t, k) => { t.setAttribute('aria-pressed', 'false'); if (k === i) { void t.offsetWidth; t.setAttribute('aria-pressed', 'true'); } });
    arm();
  };
  const label = () => { pause.textContent = playing ? 'Pause' : 'Lecture'; };
  tabs.forEach((t, k) => t.addEventListener('click', () => { playing = false; label(); go(k); }));
  pause.addEventListener('click', () => { playing = !playing; label(); arm(); });
  let x0 = null;
  sec.addEventListener('pointerdown', e => { x0 = e.clientX; });
  sec.addEventListener('pointerup', e => { if (x0 !== null && Math.abs(e.clientX - x0) > 50) go(i + (e.clientX < x0 ? 1 : -1)); x0 = null; });
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) go(i); else clearTimeout(timer); }, { threshold: .4 }).observe(sec);
  label();
}

/* Carte satellite : chargée à la demande (pas de requête Google sans clic) */
$('.map__load').addEventListener('click', e => {
  const m = e.currentTarget.parentElement, f = $('iframe', m);
  f.src = f.dataset.src; m.classList.add('is-on');
});

$('.form').addEventListener('submit', e => { e.preventDefault(); $('.form__ok').textContent = "Maquette : le formulaire n'envoie rien pour l'instant."; });
addEventListener('load', () => ScrollTrigger.refresh());
