// Langue du site (fr / en). Le HTML est écrit en français ; les éléments marqués data-i18n="clé"
// reçoivent la traduction anglaise ci-dessous. data-i18n-title / -alt / -aria pour les attributs.
// Les textes générés en JS passent par tr('fr', 'en').

const EN = {
  'meta.title': 'Noé Bezia — Forge, Bones & Pixels',
  'meta.desc': 'Portfolio of Noé Bezia: 3D Gaussian Splatting, procedural generation, geometry (CGAL), pixel art games.',
  'nav.projects': '<b>01</b> Projects',
  'nav.proc': '<b>03</b> Procedural',
  'nav.game': '<b>05</b> Game',
  'hero.kicker': '— Computer science engineer · Polytech Marseille —',
  'hero.tagline': 'Geometry, Gaussian Splatting, procedural generation<br>and hand-drawn pixel art games.',
  'hero.cta': '⚔ See the projects',
  'hero.skel': 'Skeleton with a hammer (home-made sprite)',
  'proj.title': '<span class="track">01</span> Projects',
  'proj.filter': 'Filter projects',
  'f.all': 'All', 'f.3d': '3D / Geometry', 'f.jeu': 'Games',
  'src': 'Source code',

  'gs.title': '<span class="track">02</span> 3D Gaussian Splatting <small>explorable scene</small>',
  'gs.h3': 'Room A014, captured then slimmed down',
  'gs.p': 'A real lab room filmed with a phone and reconstructed with <b>3D Gaussian Splatting</b>, then run through my <code>3dgs-optimisation</code> pipeline.',
  'gs.orig': '<span>Original</span><b>517,513</b> Gaussians · 122 MB (.ply)',
  'gs.here': '<span>Here</span><b>114,406</b> Gaussians · 3.7 MB (.splat)',
  'gs.recipe': '<span>Recipe</span>medium cleaning (<code>clean.py</code>), then 20 % pruning based on camera views with occlusion (<code>prune.py</code>)',
  'gs.orbit': 'Orbit', 'gs.walk': 'Walk',
  'gs.help': 'Drag: rotate · Wheel: zoom · Right click: pan.',
  'gs.helpfp': 'Click in the scene, then W/A/S/D (or Z/Q/S/D) to walk · E/C to go up/down · drag to look · Shift: faster · wheel: speed.',
  'gs.prev': '◀ Filmed view', 'gs.prevT': 'Previous filmed position (P)',
  'gs.next': 'Next ▶', 'gs.nextT': 'Next filmed position (N)',
  'gs.reset': '⟲ Reset', 'gs.resetT': 'Back to the starting view (R)',
  'gs.hint': 'The reconstruction is only accurate near the filmed positions: these buttons take you back there.',
  'gs.open': 'Open the door <small>(3.7 MB)</small>',

  'mg.title': '<span class="track">03</span> Procedural generation <small>Voronoi · Perlin · WFC</small>',
  'mg.h3': 'Procedural terrain cross-section',
  'mg.p': 'Browser port of my S8 project: <b>blue-noise sampling → Voronoi diagram → Perlin noise on the cells → Wave Function Collapse</b> (air / dirt / stone). “Relief” mode adds an fBm horizon and turns deep caves into lava.',
  'mg.seed': 'Seed', 'mg.cells': 'Cells', 'mg.relief': 'Relief',
  'mg.show': 'Show cells', 'mg.orig': 'Original S8 algorithm (no relief)',
  'mg.go': '⚒ Forge', 'mg.rand': '🎲 Seed',

  'ma.title': '<span class="track">04</span> MeshAPI <small>live</small>',
  'ma.h3': 'MeshAPI: components on simplices',
  'ma.p': 'My internship API (C++26 / CGAL) attaches <b>components</b> to the faces of a mesh and computes them with <b>systems</b> composed through an <b>AST</b>. Here, the core is ported to JS and runs in a Web Worker.',
  'ma.mesh': 'Mesh', 'ma.dumbbell': 'Dumbbell (bottleneck test)', 'ma.torus': 'Torus',
  'ma.sys': 'System / AST', 'ma.geo': 'GeodesicDist: Dijkstra over faces', 'ma.cansee': 'CanSee: ray visibility (BVH)',
  'ma.ast': 'Custom AST…', 'ma.angle': 'Max CanSee angle',
  'ma.hint': 'Click on the mesh to place the observer (or the source).',
  'ma.file': 'Load an .off / .obj',
  'ma.open': 'Wake the bones',

  'ibb.title': '<span class="track">05</span> Impossible Battle Boss <small>playable</small>',
  'ibb.h3': 'Survive as long as you can',
  'ibb.p': 'The boss cannot die. It strikes the area you are standing in or summons fireballs that hunt you down. One hammer blow destroys them. Falling into the pit costs a life point.',
  'ibb.move': '<span>Move</span>A / D or ← →',
  'ibb.jump': '<span>Jump</span>W, Space or ↑',
  'ibb.climb': '<span>Climb</span>↑ / ↓ (or W / S) against the bone walls, Space to jump off',
  'ibb.hit': '<span>Strike</span>click, J or X',
  'ibb.hint': 'Lighter web version of the C++ / olcPixelGameEngine game: same arena, same sprites, same boss and minion AI (A*), without the menu.',
  'ibb.open': 'Start the game <small>(0.4 MB)</small>',

  'ct.big': 'For a project or an internship: <a class="mail" href="mailto:noe.bezia@live.fr">noe.bezia@live.fr</a>',
  'ct.mail': '✉ Email me',
  'ct.credits': 'All sprites are hand-made in Aseprite. The site is static, with no framework and no build step.',
};

const KEY = 'lang';
export let lang = localStorage.getItem(KEY) || (navigator.language?.toLowerCase().startsWith('fr') ? 'fr' : 'en');
export const tr = (fr, en) => (lang === 'en' ? en : fr);

const FR = new Map();   // valeurs françaises d'origine, relevées une fois
const ATTRS = [['data-i18n', null], ['data-i18n-title', 'title'], ['data-i18n-alt', 'alt'], ['data-i18n-aria', 'aria-label']];

function apply() {
  document.documentElement.lang = lang;
  for (const [data, attr] of ATTRS) {
    document.querySelectorAll(`[${data}]`).forEach((el) => {
      const k = el.getAttribute(data), id = `${data}|${k}|${attr}`;
      if (!FR.has(el)) FR.set(el, {});
      const store = FR.get(el);
      if (!(id in store)) store[id] = attr ? el.getAttribute(attr) : el.innerHTML;
      const val = lang === 'en' && EN[k] != null ? EN[k] : store[id];
      if (attr) el.setAttribute(attr, val); else el.innerHTML = val;
    });
  }
  if (!FR.has(document)) FR.set(document, { title: document.title, desc: document.querySelector('meta[name=description]').content });
  const d = FR.get(document);
  document.title = lang === 'en' ? EN['meta.title'] : d.title;
  document.querySelector('meta[name=description]').content = lang === 'en' ? EN['meta.desc'] : d.desc;
  const btn = document.getElementById('lang');
  if (btn) { btn.textContent = lang === 'en' ? 'FR' : 'EN'; btn.title = lang === 'en' ? 'Passer le site en français' : 'Switch the site to English'; }
}

export function setLang(l) {
  lang = l; localStorage.setItem(KEY, l); apply();
  dispatchEvent(new CustomEvent('langchange', { detail: l }));
}

export function initI18n() {
  apply();
  document.getElementById('lang')?.addEventListener('click', () => setLang(lang === 'en' ? 'fr' : 'en'));
}
