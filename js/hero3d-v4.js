// Les Chalets Melezia - hero WebGL "Photo 3D cinématique : de l'extérieur vers l'intérieur"
// Three.js r170 (vendor local).
//
// API :
//   const hero = initHero(canvas, { images: { exterior, interior, depth }, theme: 'dark'|'light' })
//   hero.setProgress(p)   p in [0,1] = progression du scroll dans la section hero (lissée en interne)
//   hero.setTheme(mode)   'dark' (heure bleue, fenêtres chaudes) | 'light' (matin d'hiver lumineux), fondu ~1 s
//   hero.ready            Promise résolue quand les textures sont chargées (true) ou si WebGL absent (false)
//   hero.dispose()
//
// Rendu : une photo d'architecture affichée sur un quad plein écran avec un shader de parallaxe
// par profondeur (carte de profondeur fournie ou profondeur synthétique), étalonnage par thème,
// halo des fenêtres chaudes (bloom par mipmaps), reflet anamorphique, balayage de lumière dorée,
// puis transition organique vers l'intérieur. Neige à profondeur de champ (bokeh) et poussières
// dorées en vraie 3D devant la photo. Passe finale : aberration chromatique, vignette, grain.

import * as THREE from '../vendor/three.module.min.js';

/* ------------------------------------------------------------------ */
/*  Réglages                                                           */
/* ------------------------------------------------------------------ */
const CFG = {
  // Points d'intérêt dans les images (uv, y vers le haut)
  extFocal: [0.67, 0.50],      // grande baie vitrée du chalet de droite
  intFocal: [0.40, 0.47],      // cheminée suspendue
  // Transition extérieur -> intérieur (progression p)
  transStart: 0.64,
  transEnd: 0.90,
  // Lissage
  progressEase: 3.2,           // 1/s
  themeDuration: 1.0,          // s
  mouseEase: 2.2,
  // Particules
  snowCount: 1500,
  snowCountMobile: 700,
  moteCount: 70,
  bg: { dark: [0.043, 0.051, 0.063], light: [0.955, 0.945, 0.925] },
};

const urlOf = (p) => new URL(p, import.meta.url).href;
const DEFAULTS = {
  exterior: [urlOf('../assets/gen/exterieur-crepuscule.jpg'), urlOf('../assets/img/01-exterieur.webp')],
  interior: [urlOf('../assets/gen/salon-cheminee.jpg'), urlOf('../assets/img/02-interieur.webp')],
  depth: [urlOf('../assets/gen/depth-exterieur.jpg')],
};

/* ------------------------------------------------------------------ */
/*  Shaders                                                            */
/* ------------------------------------------------------------------ */
const QUAD_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const COMMON = /* glsl */`
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
float luma(vec3 c) { return dot(c, LUMA); }
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s;
}
`;

const PHOTO_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tExt;
uniform sampler2D tInt;
uniform sampler2D tDepth;
uniform float uHasDepth;
uniform float uExtAspect;
uniform float uIntAspect;
uniform float uAspect;
uniform float uP;          // progression lissée
uniform float uT;          // transition 0 = extérieur, 1 = intérieur
uniform float uTime;
uniform float uTheme;      // 0 = sombre, 1 = clair
uniform float uIntro;      // 0 -> 1 au chargement
uniform float uSweep;      // position du balayage doré
uniform float uSweepAmt;
uniform vec2 uMouse;
uniform vec2 uExtFocal;
uniform vec2 uIntFocal;
uniform float uFog;
uniform float uFly;
varying vec2 vUv;
${COMMON}

vec2 coverScale(float ia) {
  return uAspect > ia ? vec2(1.0, ia / uAspect) : vec2(uAspect / ia, 1.0);
}

// Projection écran -> uv image : cover-fit, zoom vers un centre, rotation douce,
// dolly dépendant de la profondeur (les plans proches grossissent plus vite) et parallaxe.
vec2 mapUV(vec2 suv, float ia, vec2 center, float zoom, float rot, vec2 par, float dolly, float d) {
  vec2 sc = coverScale(ia);
  vec2 c = suv - 0.5;
  c.x *= uAspect;
  float cs = cos(rot), sn = sin(rot);
  c = mat2(cs, sn, -sn, cs) * c;
  c.x /= uAspect;
  c *= sc;
  float z = zoom * (1.0 + dolly * (d - 0.35));
  vec2 halfExt = sc * 0.5 / zoom * 1.06;
  vec2 ctr = clamp(center, halfExt, 1.0 - halfExt);
  return ctr + c / z + par * (d - 0.45);
}

// Profondeur extérieur : carte fournie (blanc = proche) ou profondeur synthétique.
float extDepth(vec2 uv) {
  float real = texture(tDepth, uv).r;
  // vue aérienne : le bas de l'image est proche, le haut (pente, forêt) lointain
  float g = smoothstep(1.0, 0.0, uv.y);
  g = g * g * (3.0 - 2.0 * g);
  // sapins des bords, en premier plan
  float side = (smoothstep(0.22, 0.0, uv.x) + smoothstep(0.82, 1.0, uv.x)) * (0.4 + 0.6 * (1.0 - uv.y));
  // les masses sombres et détaillées ressortent un peu (luminance floutée)
  float l = luma(textureLod(tExt, uv, 5.0).rgb);
  float lHi = luma(textureLod(tExt, uv, 2.0).rgb);
  float relief = clamp((l - lHi) * 1.5, -0.15, 0.15);
  float fake = clamp(0.05 + g * 0.82 + side * 0.14 + relief, 0.0, 1.0);
  return mix(fake, real, uHasDepth);
}
float intDepth(vec2 uv) {
  float g = smoothstep(0.95, 0.0, uv.y);
  float r = length((uv - vec2(0.55, 0.56)) * vec2(1.0, 1.25));
  return clamp(g * 0.55 + r * 0.75, 0.0, 1.0);
}

// Masque "lumière chaude" : fenêtres, lampes, feu
float warmMask(vec3 c) {
  return smoothstep(0.05, 0.45, c.r - c.b * 1.05) * smoothstep(0.10, 0.55, luma(c));
}

vec3 gradeDark(vec3 c, float interior) {
  float w = warmMask(c);
  c *= mix(0.72, 0.88, interior);
  // heure bleue : froid partout, chaud renforcé sur les sources de lumière
  vec3 cool = mix(vec3(0.72, 0.88, 1.06), vec3(0.95, 0.96, 1.02), interior);
  c *= mix(cool, vec3(1.18, 0.98, 0.78), w);
  float l = luma(c);
  float sh = 1.0 - smoothstep(0.0, 0.22, l);
  c *= mix(vec3(1.0), vec3(0.70, 0.82, 1.10), sh * mix(0.55, 0.30, interior));
  c = pow(max(c, 0.0), vec3(1.07));
  return c;
}
vec3 gradeLight(vec3 c, float interior) {
  float w = warmMask(c);
  float l = luma(c);
  c = mix(vec3(l), c, mix(0.80, 0.92, interior));          // plus aérien, moins saturé
  c *= mix(vec3(1.00, 1.01, 1.03), vec3(1.04, 1.0, 0.95), w * 0.6 + interior * 0.5);
  c = c * mix(1.30, 1.12, interior) + 0.018;                 // ouvert, neige blanche
  return c;
}
vec3 grade(vec3 c, float interior) {
  return mix(vec3(luma(c)), c, 0.88);
}

void main() {
  vec2 suv = vUv;
  float p = uP;
  float t = uT;
  vec3 gold = vec3(1.0, 0.70, 0.38);
  float darkK = 1.0 - uTheme;

  vec3 ext = vec3(0.0);
  vec3 inn = vec3(0.0);

  // ---------------- Extérieur ----------------
  if (t < 0.999) {
    float travel = smoothstep(0.0, 0.8, p);
    float zoom = 1.10 + 0.50 * travel + 2.4 * t * t + (1.0 - uIntro) * 0.06;
    float rot = 0.0;
    vec2 drift = vec2(sin(uTime * 0.071), cos(uTime * 0.053)) * 0.0035;
    vec2 par = uMouse * 0.008 + drift;
    float dolly = 0.16 * smoothstep(0.0, 0.85, p) + 0.08 * t;
    vec2 center = mix(vec2(0.5, 0.52), uExtFocal, 0.25 + 0.75 * smoothstep(0.0, 0.75, p));
    // parallaxe itérative (2 raffinements)
    vec2 uv = mapUV(suv, uExtAspect, center, zoom, rot, par, dolly, 0.5);
    float d = extDepth(uv);
    uv = mapUV(suv, uExtAspect, center, zoom, rot, par, dolly, d);
    d = extDepth(uv);
    uv = mapUV(suv, uExtAspect, center, zoom, rot, par, dolly, d);

    float bias = t * 4.0;
    ext = texture(tExt, uv, bias).rgb;

    // halo des fenêtres (bloom par mipmaps, seulement les pixels chauds)
    vec3 b1 = textureLod(tExt, uv, 2.5 + bias * 0.5).rgb;
    vec3 b2 = textureLod(tExt, uv, 4.5 + bias * 0.3).rgb;
    vec3 b3 = textureLod(tExt, uv, 6.0).rgb;
    float glow = 0.0 * mix(0.45, 0.18, uTheme) * (0.7 + 1.4 * smoothstep(0.05, 0.7, p) + 1.2 * t);
    vec3 bloom = warmMask(b1) * b1 * 0.5 + warmMask(b2) * b2 * 0.9 + warmMask(b3) * b3 * 1.2;
    ext += bloom * glow * vec3(1.0, 0.82, 0.62);

    // reflet anamorphique horizontal
    vec3 streak = vec3(0.0);
    for (int i = -6; i <= 6; i++) {
      float fi = float(i);
      vec3 s = textureLod(tExt, uv + vec2(fi * 0.018, 0.0), 4.0).rgb;
      streak += warmMask(s) * s * exp(-abs(fi) * 0.38);
    }
    ext += streak * vec3(1.0, 0.68, 0.36) * 0.0 * (0.5 + 1.5 * uSweepAmt + t) * mix(1.0, 0.35, uTheme);

    ext = grade(ext, 0.0);
  }

  // ---------------- Intérieur ----------------
  vec2 q = suv - 0.5;
  q.x *= uAspect;
  float m = 0.0, rim = 0.0;
  if (t > 0.001) {
    float r = length(q) / length(vec2(uAspect, 1.0) * 0.5);
    float n = fbm(vec2(suv.x * uAspect, suv.y) * 2.4 + vec2(uTime * 0.035, -uTime * 0.025));
    float field = r * 0.78 + n * 0.42;
    float edge = mix(-0.12, 1.42, t);
    m = smoothstep(0.42, 0.80, t);
    rim = 0.0;

    float settle = 1.0 - t;
    float post = smoothstep(CFG_TEND, 1.0, p);
    float zoom = 1.10 + 0.55 * settle * settle + 0.04 * post;
    vec2 drift = vec2(sin(uTime * 0.06 + 1.3), cos(uTime * 0.047)) * 0.003;
    vec2 par = uMouse * 0.006 + drift;
    vec2 center = mix(uIntFocal, vec2(0.5), 0.55 + 0.45 * t);
    float rot = 0.025 * settle * settle;
    float dolly = 0.18 * settle + 0.06 * post;
    vec2 uv = mapUV(suv, uIntAspect, center, zoom, rot, par, dolly, 0.5);
    float d = intDepth(uv);
    uv = mapUV(suv, uIntAspect, center, zoom, rot, par, dolly, d);

    float bias = settle * settle * 3.5;
    // aberration chromatique au passage du front de transition
    vec2 off = (length(q) > 1e-4 ? normalize(q) : vec2(0.0)) * rim * 0.007;
    off.x /= uAspect;
    inn.r = texture(tInt, uv + off, bias).r;
    inn.g = texture(tInt, uv, bias).g;
    inn.b = texture(tInt, uv - off, bias).b;
    vec3 b2 = textureLod(tInt, uv, 4.5).rgb;
    
    inn = grade(inn, 1.0);
  }

  vec3 col = mix(ext, inn, m);

  // v4 : traversée des nuages. Couches de brume qui grossissent en approchant de la caméra.
  if (uFog > 0.001) {
    vec2 fc = suv - 0.5;
    fc.x *= uAspect;
    float acc = 0.0;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float z = fract(fi * 0.25 + uFly * 1.6);
      float sc = mix(2.8, 0.30, z);
      vec2 q2 = fc * sc + vec2(fi * 3.7 + uTime * 0.012 * (fi + 1.0), fi * 1.9);
      float nz = fbm(q2 * 1.5);
      float a = smoothstep(0.42, 0.80, nz) * sin(3.14159 * z);
      acc = 1.0 - (1.0 - acc) * (1.0 - a * 0.85);
    }
    vec3 fogCol = mix(vec3(0.70, 0.76, 0.82), vec3(0.93, 0.95, 0.97), smoothstep(0.0, 1.0, suv.y));
    col = mix(col, fogCol, clamp(acc, 0.0, 1.0) * uFog);
    col = mix(col, fogCol, uFog * uFog * 0.45);
  }
  col += gold * rim * mix(0.55, 0.35, uTheme) * (0.6 + 0.4 * luma(col));

  // balayage de lumière dorée, diagonal, dosé par la luminance
  vec2 sd = suv - 0.5;
  sd.x *= uAspect / 1.6;
  float along = dot(sd, normalize(vec2(1.0, 0.42)));
  float band = exp(-pow((along - mix(-1.1, 1.1, uSweep)) * 4.2, 2.0));
  float band2 = exp(-pow((along - mix(-1.1, 1.1, uSweep) + 0.12) * 14.0, 2.0));
  col += gold * (band * 0.10 + band2 * 0.08) * uSweepAmt * (0.25 + luma(col) * 1.2) * mix(1.0, 0.55, uTheme);

  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

const POINTS_VERT = /* glsl */`
attribute vec4 aSeed;
uniform float uTime;
uniform float uDolly;
uniform float uTanHalf;
uniform float uAspect;
uniform float uResY;
uniform float uSize;
uniform float uFall;
uniform float uSwirl;
uniform float uFocus;
uniform float uAperture;
uniform float uDepthRange;
uniform float uOpacity;
uniform float uMaxPx;
uniform float uTwinkle;
uniform vec2 uMouse;
varying float vAlpha;
varying float vBlur;
void main() {
  float D = uDepthRange;
  float dist = 0.35 + mod(aSeed.z * D - uDolly, D);
  float h = dist * uTanHalf * 1.2;
  float w = h * uAspect;
  float spd = uFall * (0.55 + aSeed.w * 0.9);
  float y = (fract(aSeed.y - uTime * spd / (2.0 * h)) * 2.0 - 1.0) * h;
  float ph = aSeed.y * 31.0 + aSeed.x * 17.0;
  float x = (aSeed.x * 2.0 - 1.0) * w
          + sin(uTime * (0.25 + 0.3 * aSeed.w) + ph) * uSwirl * (0.4 + aSeed.w)
          + sin(uTime * 0.11 + aSeed.z * 6.0) * uSwirl * 0.6;
  vec3 pos = vec3(x, y + cos(uTime * 0.2 + ph) * uSwirl * 0.3, -dist);
  pos.xy -= uMouse * vec2(0.45, 0.3);
  gl_Position = projectionMatrix * vec4(pos, 1.0);

  float px = uResY / (2.0 * dist * uTanHalf);          // pixels par unité monde
  float base = uSize * (0.5 + aSeed.w * 0.9) * px;
  float coc = abs(1.0 / dist - 1.0 / uFocus) * uAperture * uResY;
  float ps = max(base + coc, 1.0);
  gl_PointSize = min(ps, uMaxPx);
  vBlur = clamp(coc / ps, 0.0, 1.0);
  float energy = clamp((base * base) / (ps * ps), 0.0, 1.0);
  float tw = mix(1.0, 0.55 + 0.45 * sin(uTime * (1.2 + aSeed.x * 2.0) + ph), uTwinkle);
  vAlpha = uOpacity * tw * clamp(energy * 1.6 + vBlur * 0.10, 0.0, 1.0)
         * smoothstep(0.35, 1.4, dist) * (1.0 - smoothstep(D * 0.75, D, dist));
}`;

const POINTS_FRAG = /* glsl */`
precision highp float;
uniform vec3 uColor;
varying float vAlpha;
varying float vBlur;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float soft = mix(0.75, 0.14, vBlur);
  float a = 1.0 - smoothstep(1.0 - soft, 1.0, r);
  a *= mix(1.0, 0.72 + 0.4 * smoothstep(0.45, 0.92, r), vBlur);   // léger liseré de bokeh
  if (a * vAlpha < 0.002) discard;
  gl_FragColor = vec4(uColor * a * vAlpha, a * vAlpha);              // prémultiplié
}`;

const FINAL_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tScene;
uniform vec2 uRes;
uniform float uTime;
uniform float uIntro;
uniform float uTheme;
uniform float uGrain;
uniform vec3 uBg;
varying vec2 vUv;
${COMMON}
float softClip(float x) { return x < 0.82 ? x : 0.82 + 0.18 * (1.0 - exp(-(x - 0.82) / 0.18)); }
vec3 toSRGB(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
void main() {
  vec2 uv = vUv;
  vec2 c = uv - 0.5;
  float r2 = dot(c, c);
  vec2 off = vec2(0.0);
  vec3 col;
  col.r = texture(tScene, uv - off).r;
  col.g = texture(tScene, uv - off * 0.5).g;
  col.b = texture(tScene, uv).b;
  col = vec3(softClip(col.r), softClip(col.g), softClip(col.b));
  // vignette
  vec2 vc = c * vec2(uRes.x / uRes.y * 0.78, 1.0);
  float v = smoothstep(0.95, 0.18, length(vc));
  col *= mix(1.0, v, 0.18);
  col = toSRGB(col);
  // grain fin
  float g = hash12(uv * uRes + fract(uTime * 7.31) * 513.0) - 0.5;
  col += g * uGrain;
  col = mix(uBg, col, uIntro);
  gl_FragColor = vec4(col, 1.0);
}`;

/* ------------------------------------------------------------------ */
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export function initHero(canvas, opts = {}) {
  const noop = {
    setProgress() {}, setTheme() {}, dispose() {},
    ready: Promise.resolve(false),
  };
  if (!canvas) return noop;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, alpha: false, depth: false, stencil: false,
      powerPreference: 'high-performance',
    });
  } catch (e) {
    return noop;
  }
  if (!renderer.getContext()) return noop;

  const isMobile = window.matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
  const maxPR = isMobile ? 1.5 : 2;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPR));
  renderer.autoClear = true;

  const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reducedMQ.matches;

  const initialTheme = opts.theme
    || (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  let themeTarget = initialTheme === 'light' ? 1 : 0;
  let themeVal = themeTarget;

  /* ---------- render target (scène linéaire HDR) ---------- */
  const rt = new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });

  /* ---------- scène principale ---------- */
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const quadGeo = new THREE.PlaneGeometry(2, 2);

  const blackTex = new THREE.DataTexture(new Uint8Array([10, 12, 16, 255]), 1, 1);
  blackTex.needsUpdate = true;

  const photoU = {
    tExt: { value: blackTex }, tInt: { value: blackTex }, tDepth: { value: blackTex },
    uHasDepth: { value: 0 }, uExtAspect: { value: 16 / 9 }, uIntAspect: { value: 16 / 9 },
    uAspect: { value: 1 }, uP: { value: 0 }, uT: { value: 0 }, uTime: { value: 0 },
    uTheme: { value: themeVal }, uIntro: { value: 0 }, uSweep: { value: 0 }, uSweepAmt: { value: 0 },
    uMouse: { value: new THREE.Vector2() }, uFog: { value: 1 }, uFly: { value: 0 },
    uExtFocal: { value: new THREE.Vector2(...CFG.extFocal) },
    uIntFocal: { value: new THREE.Vector2(...CFG.intFocal) },
  };
  const photoMat = new THREE.ShaderMaterial({
    uniforms: photoU, vertexShader: QUAD_VERT,
    fragmentShader: PHOTO_FRAG.replace('CFG_TEND', CFG.transEnd.toFixed(3)),
    depthTest: false, depthWrite: false,
  });
  const photo = new THREE.Mesh(quadGeo, photoMat);
  photo.frustumCulled = false;
  photo.renderOrder = 0;
  scene.add(photo);

  function makePoints(count, params) {
    const geo = new THREE.BufferGeometry();
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const u = {
      uTime: { value: 0 }, uDolly: { value: 0 }, uTanHalf: { value: tanHalf }, uAspect: { value: 1 },
      uResY: { value: 800 }, uSize: { value: params.size }, uFall: { value: params.fall },
      uSwirl: { value: params.swirl }, uFocus: { value: params.focus }, uAperture: { value: params.aperture },
      uDepthRange: { value: params.depth }, uOpacity: { value: 0 }, uMaxPx: { value: 140 },
      uTwinkle: { value: params.twinkle || 0 }, uMouse: { value: new THREE.Vector2() },
      uColor: { value: new THREE.Color() },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: u, vertexShader: POINTS_VERT, fragmentShader: POINTS_FRAG,
      transparent: true, depthTest: false, depthWrite: false,
      blending: params.additive ? THREE.AdditiveBlending : THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    if (params.additive) { mat.blending = THREE.CustomBlending; mat.blendDst = THREE.OneFactor; }
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    return pts;
  }

  const snow = makePoints(isMobile ? CFG.snowCountMobile : CFG.snowCount, {
    size: 0.016, fall: 0.42, swirl: 0.18, focus: 7.5, aperture: 0.045, depth: 26,
  });
  snow.renderOrder = 1;
  const motes = makePoints(CFG.moteCount, {
    size: 0.010, fall: -0.035, swirl: 0.35, focus: 3.2, aperture: 0.03, depth: 9, twinkle: 1, additive: true,
  });
  motes.renderOrder = 2;
  // v3 : ni neige ni poussières dorées

  /* ---------- passe finale ---------- */
  const finalScene = new THREE.Scene();
  const finalCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const finalU = {
    tScene: { value: rt.texture }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 },
    uIntro: { value: 0 }, uTheme: { value: themeVal }, uGrain: { value: 0.035 },
    uBg: { value: new THREE.Vector3(...CFG.bg[initialTheme === 'light' ? 'light' : 'dark']) },
  };
  const finalMat = new THREE.ShaderMaterial({
    uniforms: finalU, vertexShader: QUAD_VERT, fragmentShader: FINAL_FRAG,
    depthTest: false, depthWrite: false,
  });
  const finalQuad = new THREE.Mesh(quadGeo, finalMat);
  finalQuad.frustumCulled = false;
  finalScene.add(finalQuad);

  /* ---------- textures ---------- */
  const loader = new THREE.TextureLoader();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const textures = [];
  const listOf = (v, d) => (v ? [].concat(v) : []).concat(d);
  function prep(tex, color) {
    tex.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = Math.min(8, maxAniso);
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    textures.push(tex);
    return tex;
  }
  function loadFirst(urls) {
    return new Promise((resolve) => {
      let i = 0;
      const next = () => {
        if (i >= urls.length) return resolve(null);
        loader.load(urls[i++], resolve, undefined, next);
      };
      next();
    });
  }
  const imgs = opts.images || {};
  let loaded = false;
  let introStart = 0;
  let disposed = false;

  const ready = Promise.all([
    loadFirst(listOf(imgs.exterior, DEFAULTS.exterior)),
    loadFirst(listOf(imgs.interior, DEFAULTS.interior)),
    loadFirst(listOf(imgs.depth, DEFAULTS.depth)),
  ]).then(([ext, int, depth]) => {
    if (disposed) return false;
    if (ext) {
      photoU.tExt.value = prep(ext, true);
      photoU.uExtAspect.value = ext.image.width / ext.image.height;
    }
    if (int) {
      photoU.tInt.value = prep(int, true);
      photoU.uIntAspect.value = int.image.width / int.image.height;
    }
    if (depth) {
      photoU.tDepth.value = prep(depth, false);
      photoU.uHasDepth.value = 1;
    }
    // upload GPU maintenant pour éviter un à-coup au premier scroll
    textures.forEach((t) => renderer.initTexture(t));
    loaded = true;
    introStart = performance.now();
    if (reduced) { photoU.uIntro.value = finalU.uIntro.value = 1; requestRender(); }
    return !!(ext && int);
  }).catch(() => false);

  /* ---------- état ---------- */
  let pTarget = 0, pSmooth = 0;
  const mouseT = new THREE.Vector2(), mouse = new THREE.Vector2();
  let time = 0, last = performance.now();
  let visible = true, pageVisible = !document.hidden;
  let raf = 0, running = false;

  function resize() {
    const w = Math.max(1, canvas.clientWidth || canvas.parentElement?.clientWidth || window.innerWidth);
    const h = Math.max(1, canvas.clientHeight || canvas.parentElement?.clientHeight || window.innerHeight);
    renderer.setSize(w, h, false);
    const pr = renderer.getPixelRatio();
    rt.setSize(Math.round(w * pr), Math.round(h * pr));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    photoU.uAspect.value = w / h;
    finalU.uRes.value.set(w * pr, h * pr);
    for (const pts of [snow, motes]) {
      pts.material.uniforms.uAspect.value = w / h;
      pts.material.uniforms.uResY.value = h * pr;
      pts.material.uniforms.uMaxPx.value = 150 * pr;
    }
    requestRender();
  }

  function update(dt) {
    const k = reduced ? 1 : 1 - Math.exp(-dt * CFG.progressEase);
    pSmooth += (pTarget - pSmooth) * k;
    if (Math.abs(pTarget - pSmooth) < 1e-5) pSmooth = pTarget;
    const tk = reduced ? 1 : Math.min(1, dt / (CFG.themeDuration * 0.38));
    themeVal += (themeTarget - themeVal) * tk;
    if (Math.abs(themeTarget - themeVal) < 1e-4) themeVal = themeTarget;
    const mk = reduced ? 0 : 1 - Math.exp(-dt * CFG.mouseEase);
    mouse.lerp(mouseT, mk);

    const p = pSmooth;
    const t = smooth(CFG.transStart, CFG.transEnd, p);

    // intro : fondu + léger recul de caméra
    let intro = 0, introSweep = -1;
    if (loaded) {
      const s = reduced ? 10 : (performance.now() - introStart) / 1000;
      intro = 1;
      introSweep = clamp01((s - 0.9) / 4.2);
    }
    // balayage doré : une fois à l'arrivée, puis piloté par le scroll
    const scrollSweep = smooth(0.06, 0.58, p);
    let sweep, sweepAmt;
    if (p < 0.03 && introSweep >= 0 && introSweep < 1) {
      sweep = introSweep; sweepAmt = Math.sin(Math.PI * introSweep);
    } else {
      sweep = scrollSweep; sweepAmt = Math.sin(Math.PI * scrollSweep) * (1 - t);
    }

    photoU.uP.value = p;
    photoU.uFog.value = 1 - smooth(0.02, 0.36, p);
    photoU.uFly.value = p;
    photoU.uT.value = t;
    photoU.uTime.value = time;
    photoU.uTheme.value = themeVal;
    photoU.uIntro.value = intro;
    photoU.uSweep.value = sweep;
    photoU.uSweepAmt.value = 0;
    photoU.uMouse.value.copy(mouse);

    finalU.uTime.value = time;
    finalU.uIntro.value = intro;
    finalU.uTheme.value = themeVal;
    finalU.uGrain.value = 0;
    const bd = CFG.bg.dark, bl = CFG.bg.light;
    finalU.uBg.value.set(
      THREE.MathUtils.lerp(bd[0], bl[0], themeVal),
      THREE.MathUtils.lerp(bd[1], bl[1], themeVal),
      THREE.MathUtils.lerp(bd[2], bl[2], themeVal));

    const su = snow.material.uniforms;
    su.uTime.value = time;
    su.uDolly.value = p * 9.0 + t * 6.0;
    su.uMouse.value.copy(mouse);
    su.uOpacity.value = intro * (1 - smooth(0.0, 0.75, t)) * THREE.MathUtils.lerp(0.95, 0.75, themeVal);
    su.uColor.value.setRGB(
      THREE.MathUtils.lerp(0.78, 0.92, themeVal),
      THREE.MathUtils.lerp(0.86, 0.95, themeVal),
      THREE.MathUtils.lerp(1.05, 1.0, themeVal));

    const mu = motes.material.uniforms;
    mu.uTime.value = time;
    mu.uDolly.value = p * 2.0;
    mu.uMouse.value.copy(mouse);
    mu.uOpacity.value = intro * (0.55 + 0.9 * t) * THREE.MathUtils.lerp(1.0, 0.7, themeVal);
    mu.uColor.value.setRGB(1.6, 1.05, 0.5);
  }

  function render() {
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(finalScene, finalCam);
  }

  function frame(now) {
    raf = 0;
    if (!running) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    time += dt;
    update(dt);
    render();
    raf = requestAnimationFrame(frame);
  }
  function start() {
    if (running || reduced || !visible || !pageVisible || disposed) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }
  let pendingStatic = 0;
  function requestRender() {
    if (running || disposed) return;
    if (pendingStatic) return;
    pendingStatic = requestAnimationFrame(() => {
      pendingStatic = 0;
      if (disposed) return;
      update(1);
      render();
    });
  }

  /* ---------- évènements ---------- */
  const onPointer = (e) => {
    mouseT.set((e.clientX / window.innerWidth) * 2 - 1, -((e.clientY / window.innerHeight) * 2 - 1));
  };
  const finePointer = !window.matchMedia('(pointer: coarse)').matches;
  if (finePointer) window.addEventListener('pointermove', onPointer, { passive: true });

  const onVis = () => { pageVisible = !document.hidden; pageVisible ? start() : stop(); };
  document.addEventListener('visibilitychange', onVis);

  let io = null;
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver((entries) => {
      visible = entries[0].isIntersecting;
      visible ? start() : stop();
    }, { rootMargin: '100px' });
    io.observe(canvas);
  }
  let ro = null;
  if ('ResizeObserver' in window) { ro = new ResizeObserver(resize); ro.observe(canvas); }
  window.addEventListener('resize', resize);

  const onReduced = (e) => {
    reduced = e.matches;
    if (reduced) { stop(); requestRender(); } else start();
  };
  reducedMQ.addEventListener?.('change', onReduced);

  const onLost = (e) => { e.preventDefault(); stop(); };
  canvas.addEventListener('webglcontextlost', onLost);

  resize();
  if (reduced) requestRender(); else start();

  return {
    ready,
    // outil de test : avance la simulation de n images à 60 i/s (utile si rAF est suspendu)
    _step(n = 60) {
      for (let i = 0; i < n; i++) { time += 1 / 60; introStart -= 1000 / 60; update(1 / 60); }
      render();
    },
    setProgress(p) {
      pTarget = clamp01(+p || 0);
      if (!running) requestRender();
    },
    setTheme(mode) {
      themeTarget = mode === 'light' ? 1 : 0;
      if (!running) requestRender();
    },
    dispose() {
      disposed = true;
      stop();
      if (pendingStatic) cancelAnimationFrame(pendingStatic);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVis);
      reducedMQ.removeEventListener?.('change', onReduced);
      canvas.removeEventListener('webglcontextlost', onLost);
      io?.disconnect();
      ro?.disconnect();
      textures.forEach((t) => t.dispose());
      blackTex.dispose();
      quadGeo.dispose();
      photoMat.dispose(); finalMat.dispose();
      snow.geometry.dispose(); snow.material.dispose();
      motes.geometry.dispose(); motes.material.dispose();
      rt.dispose();
      renderer.dispose();
    },
  };
}

export default initHero;
