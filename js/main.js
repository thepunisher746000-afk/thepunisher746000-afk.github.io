// Point d'entrée : cartes projets, ambiance (braises, lave), chargement paresseux des démos.
import { PROJECTS } from './projects.js';

const $ = (s, el = document) => el.querySelector(s);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ───────────── Cartes du Bestiaire ───────────── */
function renderCards() {
  const root = $('#cards');
  root.innerHTML = PROJECTS.map((p) => `
    <article class="card reveal" data-cat="${p.cat.join(' ')}">
      <div class="thumb">
        <img src="${p.img}" alt="" class="px ${p.imgClass || ''}" loading="lazy">
        ${p.demo ? '<span class="live">▶ JOUABLE ICI</span>' : ''}
      </div>
      <div class="body">
        <h3>${p.title}</h3>
        <p>${p.desc}</p>
        <div class="tags">${p.tags.map((t) => `<span>${t}</span>`).join('')}</div>
        <div class="links">
          ${p.demo ? `<a class="btn small btn-blood" href="${p.demo}">Essayer</a>` : ''}
          ${p.repos.map((r) => `<a class="btn small" href="${r.url}" target="_blank" rel="noopener">${r.label}</a>`).join('')}
          ${p.repos.length ? '' : '<span class="hint">dépôt bientôt public</span>'}
        </div>
      </div>
    </article>`).join('');

  document.querySelectorAll('.chip').forEach((chip) => chip.addEventListener('click', () => {
    document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === chip));
    const f = chip.dataset.f;
    root.querySelectorAll('.card').forEach((c) =>
      c.classList.toggle('hide', f !== 'all' && !c.dataset.cat.split(' ').includes(f)));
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

/* ───────────── Lave du hero (pixel art animé) ───────────── */
function lava() {
  const cv = $('#lava'), ctx = cv.getContext('2d');
  const PX = 5;
  let W, H, img;
  const resize = () => { W = cv.width = Math.ceil(cv.clientWidth / PX); H = cv.height = Math.ceil(cv.clientHeight / PX); img = ctx.createImageData(W, H); };
  resize(); addEventListener('resize', resize);
  const pal = [[7, 6, 10], [58, 5, 9], [110, 10, 18], [192, 20, 31], [255, 106, 19], [246, 197, 68], [255, 240, 200]];
  const draw = (t) => {
    const d = img.data;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const surf = H * 0.35 + Math.sin(x * 0.18 + t * 0.0015) * 2 + Math.sin(x * 0.07 - t * 0.001) * 3;
      let v;
      if (y < surf) v = 0;
      else {
        const n = Math.sin(x * 0.3 + t * 0.002) + Math.sin(y * 0.5 - t * 0.003 + x * 0.1) + Math.sin((x + y) * 0.15 + t * 0.001);
        v = 1 + Math.max(0, Math.min(5, Math.floor((n + 3) / 6 * 4 + (y - surf < 2 ? 2 : 0))));
        if ((x * 7 + y * 13) % 5 === 0 && v > 1) v -= 1;   // tramage ordonné
      }
      const c = pal[v], i = (y * W + x) * 4;
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  };
  const visible = { v: true };
  new IntersectionObserver(([e]) => { visible.v = e.isIntersecting; }).observe(cv);
  let last = 0;
  const loop = (t) => { if (visible.v && t - last > 80) { draw(t); last = t; } requestAnimationFrame(loop); };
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
      btn.textContent = 'Échec du rituel : réessayer';
    }
  });
}

renderCards();
embers();
lava();
reveals();

summon('splat', async (progress) => {
  const { mountSplat } = await import('./splat.js');
  await mountSplat($('#splat-stage'), 'assets/splat/a014.splat', progress);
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
