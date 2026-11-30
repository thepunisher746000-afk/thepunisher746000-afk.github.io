// Point d'entrée : cartes projets, ambiance (braises, lave), chargement paresseux des démos.
import { PROJECTS, TAGS_EN } from './projects.js';
import { initI18n, lang, tr } from './i18n.js';

const $ = (s, el = document) => el.querySelector(s);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ───────────── Cartes des projets ───────────── */
let filter = 'all';
function applyFilter() {
  $('#cards').querySelectorAll('.card').forEach((c) =>
    c.classList.toggle('hide', filter !== 'all' && !c.dataset.cat.split(' ').includes(filter)));
}
function renderCards(shown = false) {
  const en = lang === 'en';
  $('#cards').innerHTML = PROJECTS.map((p) => `
    <article class="card reveal${shown ? ' in' : ''}" data-cat="${p.cat.join(' ')}">
      <div class="thumb">
        <img src="${p.img}" alt="" class="px ${p.imgClass || ''}" loading="lazy">
        ${p.demo ? `<span class="live">${tr('▶ JOUABLE ICI', '▶ PLAYABLE HERE')}</span>` : ''}
      </div>
      <div class="body">
        <h3>${(en && p.en?.title) || p.title}</h3>
        <p>${(en && p.en?.desc) || p.desc}</p>
        <div class="tags">${p.tags.map((t) => `<span>${(en && TAGS_EN[t]) || t}</span>`).join('')}</div>
        <div class="links">
          ${p.demo ? `<a class="btn small btn-blood" href="${p.demo}">${tr('Essayer', 'Try it')}</a>` : ''}
          ${p.repos.map((r) => `<a class="btn small" href="${r.url}" target="_blank" rel="noopener">${r.label}</a>`).join('')}
          ${p.repos.length ? '' : `<span class="hint">${tr('dépôt bientôt public', 'repository coming soon')}</span>`}
        </div>
      </div>
    </article>`).join('');
  applyFilter();
}
function setupFilters() {
  document.querySelectorAll('.chip').forEach((chip) => chip.addEventListener('click', () => {
    document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === chip));
    filter = chip.dataset.f; applyFilter();
  }));
}

/* ───────────── Braises (particules en pixels) ───────────── */
function embers() {
  const cv = $('#embers'), ctx = cv.getContext('2d');
  let W, H, parts = [];
  const resize = () => { W = cv.width = innerWidth >> 1; H = cv.height = innerHeight >> 1; };   // demi-résolution = gros pixels
  resize(); addEventListener('resize', resize);
  const spawn = () => ({ x: Math.random() * W, y: H + 4, vy: -(0.2 + Math.random() * 0.6),
    vx: (Math.random() - 0.5) * 0.3, life: 1, s: Math.random() < 0.2 ? 2 : 1 });
  for (let i = 0; i < 60; i++) { const p = spawn(); p.y = Math.random() * H; parts.push(p); }
  const tick = () => {
    ctx.clearRect(0, 0, W, H);
    for (const p of parts) {
      p.x += p.vx + Math.sin(p.y * 0.05) * 0.15; p.y += p.vy; p.life -= 0.0018;
      if (p.y < -4 || p.life <= 0) Object.assign(p, spawn());
      ctx.fillStyle = p.life > 0.6 ? '#f6c544' : p.life > 0.3 ? '#ff6a13' : '#c0141f';
      ctx.globalAlpha = Math.min(1, p.life * 1.5) * 0.8;
      ctx.fillRect(p.x | 0, p.y | 0, p.s, p.s);
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(tick);
  };
  if (!reduceMotion) tick();
}

/* ───────────── Lave du hero : surface physique ─────────────
   Surface = chaîne de ressorts (une colonne par pixel) avec propagation aux voisins, gouttes balistiques
   qui retombent et perturbent la surface, bulles qui remontent et éclatent. La souris remue la lave,
   un clic la fait gicler. */
function lava() {
  const cv = $('#lava'), ctx = cv.getContext('2d');
  const PX = 5, K = 0.02, DAMP = 0.035, SPREAD = 0.22, G = 0.045;
  let W, H, REST, img, h, v, crust;
  const drops = [], bubbles = [];
  const resize = () => {
    W = cv.width = Math.ceil(cv.clientWidth / PX); H = cv.height = Math.ceil(cv.clientHeight / PX);
    REST = H - 14; img = ctx.createImageData(W, H);
    h = new Float32Array(W); v = new Float32Array(W); crust = new Float32Array(W);
  };
  resize(); addEventListener('resize', resize);
  const pal = [[58, 5, 9], [110, 10, 18], [192, 20, 31], [255, 106, 19], [246, 197, 68], [255, 240, 200]];
  const surf = (x) => REST + h[Math.max(0, Math.min(W - 1, x | 0))];

  const splash = (x, force, n) => {
    for (let k = -2; k <= 2; k++) { const i = (x | 0) + k; if (i >= 0 && i < W) v[i] += force * (1 - Math.abs(k) / 3); }
    for (let k = 0; k < n; k++) drops.push({ x: x + (Math.random() - 0.5) * 3, y: surf(x) - 1,
      vx: (Math.random() - 0.5) * 0.9, vy: -(0.6 + Math.random() * Math.min(2.2, Math.abs(force) * 0.5)), hot: 1 });
  };

  const step = () => {
    // ressorts + amortissement
    for (let x = 0; x < W; x++) { v[x] += -K * h[x] - DAMP * v[x]; h[x] += v[x]; crust[x] = Math.max(0, crust[x] - 0.01); }
    // propagation : chaque colonne tire ses voisines (deux passes, gauche→droite puis droite→gauche)
    for (let pass = 0; pass < 2; pass++) {
      for (let x = 1; x < W; x++) { const d = SPREAD * (h[x] - h[x - 1]); v[x - 1] += d; v[x] -= d; }
      for (let x = W - 2; x >= 0; x--) { const d = SPREAD * (h[x] - h[x + 1]); v[x + 1] += d; v[x] -= d; }
    }
    // gouttes
    for (let i = drops.length - 1; i >= 0; i--) {
      const p = drops[i];
      p.vy += G; p.x += p.vx; p.y += p.vy; p.hot -= 0.006;
      if (p.x < 0 || p.x >= W) { drops.splice(i, 1); continue; }
      if (p.vy > 0 && p.y >= surf(p.x)) { v[p.x | 0] += p.vy * 0.35; crust[p.x | 0] = 1; drops.splice(i, 1); }
    }
    // bulles
    if (Math.random() < 0.04) bubbles.push({ x: Math.random() * W, y: H + 1, vy: 0.04 + Math.random() * 0.06, r: Math.random() < 0.3 ? 1 : 0 });
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i]; b.y -= b.vy; b.vy += 0.002;
      if (b.y <= surf(b.x) + 1) { splash(b.x, -0.5 - b.r, 1 + b.r * 2 + (Math.random() * 2 | 0)); bubbles.splice(i, 1); }
    }
  };

  const draw = (t) => {
    const d = img.data;
    for (let x = 0; x < W; x++) {
      const s = surf(x), slope = Math.abs(h[Math.min(W - 1, x + 1)] - h[Math.max(0, x - 1)]);
      for (let y = 0; y < H; y++) {
        const i = (y * W + x) * 4;
        if (y < s - 0.5) { d[i + 3] = 0; continue; }
        const depth = y - s;
        const n = Math.sin(x * 0.3 + t * 0.002) + Math.sin(y * 0.5 - t * 0.003 + x * 0.1) + Math.sin((x + y) * 0.15 + t * 0.001);
        let c = Math.floor((n + 3) / 6 * 3.2);                  // 0..3 dans la masse
        if (depth < 2) c += 2 + (slope > 0.6 ? 1 : 0);          // croûte brillante, plus vive là où ça bouge
        if (depth < 1 && crust[x] > 0.3) c = 5;
        if ((x * 7 + y * 13) % 5 === 0 && c > 0) c -= 1;        // tramage ordonné
        const col = pal[Math.max(0, Math.min(5, c))];
        d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    for (const b of bubbles) { if (b.y < surf(b.x) + 1) continue; ctx.fillStyle = '#f6c544'; ctx.fillRect(b.x | 0, b.y | 0, 1 + b.r, 1 + b.r); }
    for (const p of drops) { ctx.fillStyle = p.hot > 0.7 ? '#fff0c8' : p.hot > 0.4 ? '#f6c544' : '#ff6a13'; ctx.fillRect(p.x | 0, p.y | 0, 1, 1); }
  };

  // interaction : la souris qui frôle la surface pousse la lave dans le sens du mouvement
  const hero = $('#hero');
  let lastP = null;
  const toLava = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / PX, y: (e.clientY - r.top) / PX }; };
  hero.addEventListener('pointermove', (e) => {
    const p = toLava(e);
    if (lastP && p.x >= 0 && p.x < W) {
      const dy = p.y - lastP.y, dx = p.x - lastP.x, s = surf(p.x);
      if (Math.abs(p.y - s) < 3) {
        const i = p.x | 0; v[i] += Math.max(-3, Math.min(3, dy * 0.5));
        const speed = Math.hypot(dx, dy);
        if (speed > 2 && Math.random() < 0.5) splash(p.x, -0.3, 1 + (speed > 5 ? 2 : 0));
      }
    }
    lastP = p;
  });
  hero.addEventListener('pointerleave', () => { lastP = null; });
  hero.addEventListener('pointerdown', (e) => {
    if (e.target.closest('a, button')) return;
    const p = toLava(e);
    if (p.x >= 0 && p.x < W && p.y >= surf(p.x) - 4) splash(p.x, 3, 14);
  });

  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(cv);
  let acc = 0, last = performance.now();
  const loop = (t) => {
    if (visible) {
      acc += Math.min(100, t - last);
      while (acc >= 16.7) { step(); acc -= 16.7; }     // physique à pas fixe (60 Hz)
      draw(t);
    }
    last = t;
    requestAnimationFrame(loop);
  };
  draw(0);
  if (!reduceMotion) requestAnimationFrame(loop);
}

/* ───────────── Apparitions ───────────── */
function reveals() {
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.1 });
  document.querySelectorAll('.reveal, .panel, .sec-title').forEach((el) => { el.classList.add('reveal'); io.observe(el); });
}

/* ───────────── Démos à la demande ───────────── */
function summon(name, loader) {
  const box = document.querySelector(`.summon[data-for="${name}"]`);
  const btn = box.querySelector('button');
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    const bar = document.createElement('div'); bar.className = 'progress'; bar.innerHTML = '<i></i>';
    box.appendChild(bar);
    try {
      await loader((p) => { bar.firstChild.style.width = `${Math.round(p)}%`; });
      box.classList.add('gone');
    } catch (err) {
      console.error(err);
      btn.disabled = false; bar.remove();
      btn.textContent = tr('Échec du chargement : réessayer', 'Loading failed: try again');
    }
  });
}

initI18n();
renderCards();
setupFilters();
addEventListener('langchange', () => renderCards(true));
embers();
lava();
reveals();

summon('splat', async (progress) => {
  const { mountSplat } = await import('./splat.js');
  await mountSplat($('#splat-stage'), 'assets/splat/a014.splat', progress);
});
summon('ibb', async (progress) => {
  const { mountIBB } = await import('./ibb.js');
  await mountIBB($('#ibb-stage'), progress);
});
summon('mesh', async (progress) => {
  const { mountMeshApi } = await import('./meshapi/view.js');
  await mountMeshApi($('#mesh-stage'), progress);
});

// La forge est légère : on la charge quand on s'en approche.
const forgeIO = new IntersectionObserver(async ([e]) => {
  if (!e.isIntersecting) return;
  forgeIO.disconnect();
  const { mountMapGen } = await import('./mapgen.js');
  mountMapGen();
}, { rootMargin: '400px' });
forgeIO.observe($('#forge'));
