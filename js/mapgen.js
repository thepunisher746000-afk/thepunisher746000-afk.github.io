// La Forge : portage navigateur de projetS8/projet8 (main.cpp).
// Chaîne identique : blue-noise -> Voronoï -> Perlin sur les cellules -> WFC (AIR / TERRE / PIERRE).
// Les correctifs par rapport au C++ sont marqués  [FIX].
import { Delaunay } from 'd3-delaunay';
import { tr } from './i18n.js';

const VIDE = 0, AIR = 1, TERRE = 2, PIERRE = 3, LAVE = 4;
const BIT = (m) => 1 << m;
const W = 64, H = 36;                    // monde (unités), 16:9
const PXW = 320, PXH = 180;              // résolution « pixel art » du rendu

/* ───────────── RNG déterministe ───────────── */
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* [FIX] hash entier sur coordonnées quantifiées (le C++ faisait un reinterpret_cast d'un double en uint32 :
   comportement indéfini, et seuls les bits bas de la mantisse étaient lus). */
function hash2(x, y, seed) {
  let h = Math.imul(Math.round(x * 1024) | 0, 0x27d4eb2d) ^ Math.imul(Math.round(y * 1024) | 0, 0x165667b1) ^ seed;
  h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/* ───────────── Perlin sur cellules de Voronoï (struct Perlin du C++) ───────────── */
const smoothstep = (w) => (w <= 0 ? 0 : w >= 1 ? 1 : w * w * (3 - 2 * w));
function perlinAt(seed, cx, cy, nbrs) {
  const a = hash2(cx, cy, seed) * 2 * Math.PI;
  const gx = Math.cos(a), gy = Math.sin(a);
  let sum = 0, wsum = 0;
  const n = nbrs.length / 2;
  for (let i = 0; i < n; i++) {
    const ix = nbrs[2 * i], iy = nbrs[2 * i + 1];
    const s = gx * (ix - cx) + gy * (iy - cy);
    // [FIX] poids de Lagrange : le C++ écrasait num/den à chaque tour (num = ..., den = ...) au lieu de les multiplier.
    let num = 1, den = 1;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const jx = nbrs[2 * j], jy = nbrs[2 * j + 1];
      num *= Math.hypot(cx - jx, cy - jy);
      den *= Math.hypot(ix - jx, iy - jy);
    }
    if (den < 1e-9) continue;
    const li = num / den;
    sum += s * li; wsum += li;
  }
  return wsum < 1e-9 ? 0 : smoothstep(sum / wsum);
}

/* Bruit de valeur cohérent (fBm) : utilisé seulement par le mode « relief » ajouté au site. */
function valueNoise(seed, x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const r = (a, b) => hash2(a, b, seed);
  const a = r(xi, yi), b = r(xi + 1, yi), c = r(xi, yi + 1), d = r(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(seed, x, y, oct = 4) {
  let s = 0, amp = 0.5, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) { s += amp * valueNoise(seed + o * 101, x * f, y * f); norm += amp; amp *= 0.5; f *= 2; }
  return s / norm;
}

/* ───────────── Blue-noise ─────────────
   [FIX] le C++ tirait les points dans un carré max(w,h)² puis rognait : en 16:9 près de la moitié était perdue.
   Ici : meilleur candidat de Mitchell directement dans [0,W]x[0,H] (même rôle que la LUT LDBN). */
function blueNoise(n, rng) {
  const pts = new Float64Array(2 * n);
  const cs = Math.sqrt((W * H) / n), gw = Math.ceil(W / cs), gh = Math.ceil(H / cs);
  const grid = Array.from({ length: gw * gh }, () => []);
  const nearest2 = (x, y) => {
    const gx = Math.min(gw - 1, (x / cs) | 0), gy = Math.min(gh - 1, (y / cs) | 0);
    let best = Infinity;
    for (let r = 0; r < Math.max(gw, gh); r++) {
      if (best < ((r - 1) * cs) ** 2) break;
      for (let j = gy - r; j <= gy + r; j++) for (let i = gx - r; i <= gx + r; i++) {
        if (i < 0 || j < 0 || i >= gw || j >= gh || (Math.abs(i - gx) !== r && Math.abs(j - gy) !== r)) continue;
        for (const k of grid[j * gw + i]) { const d = (pts[2 * k] - x) ** 2 + (pts[2 * k + 1] - y) ** 2; if (d < best) best = d; }
      }
    }
    return best;
  };
  for (let k = 0; k < n; k++) {
    let bx = 0, by = 0, bd = -1;
    for (let c = 0; c < (k ? 10 : 1); c++) {
      const x = rng() * W, y = rng() * H, d = k ? nearest2(x, y) : 0;
      if (d > bd) { bd = d; bx = x; by = y; }
    }
    pts[2 * k] = bx; pts[2 * k + 1] = by;
    grid[Math.min(gh - 1, (by / cs) | 0) * gw + Math.min(gw - 1, (bx / cs) | 0)].push(k);
  }
  return pts;
}

/* ───────────── Règles WFC (make_rules du C++) ───────────── */
const RULES = {
  [TERRE]: { up: BIT(AIR), side: BIT(AIR) | BIT(TERRE), down: BIT(AIR) | BIT(TERRE) | BIT(PIERRE) },
  [PIERRE]: { up: BIT(AIR) | BIT(TERRE) | BIT(PIERRE), side: BIT(AIR) | BIT(PIERRE), down: BIT(AIR) | BIT(PIERRE) },
};
function reduce(poss, ngh, dir) {
  let out = 0;
  for (const m of [TERRE, PIERRE]) if ((poss & BIT(m)) && (RULES[m][dir] & ngh)) out |= BIT(m);
  return out;
}
const popcount = (x) => { let c = 0; while (x) { c += x & 1; x >>= 1; } return c; };

/* ───────────── Génération ───────────── */
export function generate({ seed = 1000, n = 700, relief = 0.6, original = false }) {
  const t0 = performance.now();
  const rng = mulberry32(seed);
  const sites = blueNoise(n, rng);
  const delaunay = new Delaunay(sites);
  const vor = delaunay.voronoi([0, 0, W, H]);

  // Centroïdes (moyenne des sommets, comme find_centroid) et voisins
  const cx = new Float64Array(n), cy = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const poly = vor.cellPolygon(i);
    if (!poly) { cx[i] = sites[2 * i]; cy[i] = sites[2 * i + 1]; continue; }
    let sx = 0, sy = 0; const k = poly.length - 1;
    for (let j = 0; j < k; j++) { sx += poly[j][0]; sy += poly[j][1]; }
    cx[i] = sx / k; cy[i] = sy / k;
  }
  const nbr = Array.from({ length: n }, (_, i) => [...vor.neighbors(i)]);
  // direction de chaque voisin, comme calculer_possibilites : dot(normalize(cell - voisin), ey)
  const nbrDir = nbr.map((list, i) => list.map((j) => {
    const dx = cx[i] - cx[j], dy = cy[i] - cy[j], l = Math.hypot(dx, dy) || 1, s = dy / l;
    return s > 0.4 ? 'up' : s < -0.4 ? 'down' : 'side';
  }));

  // PASSE 1 : Perlin -> AIR ou candidat {TERRE, PIERRE}
  const m = new Uint8Array(n), poss = new Uint8Array(n);
  const surf = (x) => H * (0.32 + 0.3 * relief * (fbm(seed ^ 0x5eed, x / W * 2.2, 0.5) - 0.5) * 2);
  for (let i = 0; i < n; i++) {
    const nb = new Float64Array(nbr[i].length * 2);
    nbr[i].forEach((j, k) => { nb[2 * k] = cx[j]; nb[2 * k + 1] = cy[j]; });
    const v = nb.length ? perlinAt(seed, cx[i], cy[i], nb) : 0;
    let air;
    if (original) air = v < 0.025;                                   // seuil du C++
    else {
      const depth = cy[i] - surf(cx[i]);
      // relief : ciel au-dessus d'une ligne d'horizon fBm, et le Perlin-cellule ne creuse plus que des grottes
      air = depth < 0 || (depth > 2.5 && v < 0.025 && fbm(seed + 7, cx[i] / 9, cy[i] / 9) < 0.42 + 0.1 * (1 - relief));
    }
    if (air) { m[i] = AIR; poss[i] = BIT(AIR); } else { m[i] = VIDE; poss[i] = BIT(TERRE) | BIT(PIERRE); }
  }

  // PASSE 2 : WFC
  const nghMask = (j) => (m[j] !== VIDE ? BIT(m[j]) : poss[j]);
  const recompute = (i) => {
    let p = poss[i];
    const L = nbr[i];
    for (let k = 0; k < L.length && p; k++) {
      const g = nghMask(L[k]);
      if (g) p = reduce(p, g, nbrDir[i][k]);
    }
    poss[i] = p;
  };
  // [FIX] repli cohérent : le C++ utilisait y < 25 (en dur) dans propager et y < width/2 dans la boucle principale
  const fallback = (i) => (cy[i] < H * 0.5 ? TERRE : PIERRE);
  let contradictions = 0, collapses = 0;
  const propagate = (start) => {
    const queue = nbr[start].filter((j) => m[j] === VIDE);
    while (queue.length) {
      const i = queue.shift();
      if (m[i] !== VIDE) continue;
      const old = poss[i];
      recompute(i);
      if (poss[i] === old) continue;
      if (popcount(poss[i]) === 1) m[i] = Math.log2(poss[i]);
      if (poss[i] === 0) { m[i] = fallback(i); contradictions++; }
      for (const j of nbr[i]) if (m[j] === VIDE) queue.push(j);
    }
  };
  // [FIX] perf : un seul calcul global initial, puis uniquement la propagation (le C++ recalculait
  // toutes les cellules à chaque itération, O(n²), dans une std::map indexée par des flottants).
  for (let i = 0; i < n; i++) if (m[i] === VIDE) recompute(i);
  for (;;) {
    let best = -1, bestC = 99;
    for (let i = 0; i < n; i++) {
      if (m[i] !== VIDE) continue;
      const c = popcount(poss[i]);
      if (c === 0) { best = i; bestC = 0; break; }
      if (c < bestC || (c === bestC && rng() < 0.15)) { bestC = c; best = i; }
    }
    if (best < 0) break;
    if (bestC === 0) { m[best] = fallback(best); contradictions++; }
    else {
      // [FIX] le C++ prenait toujours possibilites[0] : la graine n'avait aucun effet sur la WFC.
      // Tirage pondéré qui garde la préférence d'origine pour TERRE (1er de la liste).
      const both = (poss[best] & BIT(TERRE)) && (poss[best] & BIT(PIERRE));
      m[best] = both ? (rng() < 0.8 ? TERRE : PIERRE) : (poss[best] & BIT(TERRE) ? TERRE : PIERRE);
    }
    collapses++;
    propagate(best);
  }

  // Décor (site uniquement) : poches d'air profondes -> lave
  if (!original) for (let i = 0; i < n; i++) if (m[i] === AIR && cy[i] > H * 0.8 && cy[i] > surf(cx[i]) + 4) m[i] = LAVE;

  return { n, sites, delaunay, cx, cy, m, original, contradictions, collapses, ms: performance.now() - t0 };
}

/* ───────────── Rendu pixel art ───────────── */
const C = {
  sky0: [18, 8, 26], sky1: [70, 12, 26], cave: [10, 7, 12],
  terre: [[74, 42, 28], [58, 32, 22], [92, 54, 34]], grass: [[52, 66, 26], [120, 20, 24]],
  pierre: [[78, 74, 86], [64, 60, 72], [98, 94, 106]], mortar: [40, 37, 46],
  lave: [[192, 20, 31], [255, 106, 19], [246, 197, 68]], bone: [239, 220, 184], outline: [12, 8, 12], star: [239, 220, 184],
};

export function render(ctx, g, { showCells = false, seed = 0 } = {}) {
  const img = ctx.createImageData(PXW, PXH), d = img.data;
  const cell = new Int32Array(PXW * PXH), mat = new Uint8Array(PXW * PXH);
  let hint = 0;
  for (let y = 0; y < PXH; y++) for (let x = 0; x < PXW; x++) {
    hint = g.delaunay.find((x + 0.5) * W / PXW, (y + 0.5) * H / PXH, hint);
    cell[y * PXW + x] = hint; mat[y * PXW + x] = g.m[hint];
  }
  const solid = (v) => v === TERRE || v === PIERRE;
  const firstSolid = new Int32Array(PXW).fill(PXH);
  for (let x = 0; x < PXW; x++) for (let y = 0; y < PXH; y++) if (solid(mat[y * PXW + x])) { firstSolid[x] = y; break; }
  const put = (i, c) => { d[4 * i] = c[0]; d[4 * i + 1] = c[1]; d[4 * i + 2] = c[2]; d[4 * i + 3] = 255; };
  const h = (x, y, k = 0) => hash2(x, y, seed + k);

  for (let y = 0; y < PXH; y++) for (let x = 0; x < PXW; x++) {
    const i = y * PXW + x, v = mat[i];
    const above = y > 0 ? mat[i - PXW] : AIR;
    const edge = solid(v) && ((x > 0 && !solid(mat[i - 1])) || (x < PXW - 1 && !solid(mat[i + 1])) || !solid(above) || (y < PXH - 1 && !solid(mat[i + PXW])));
    let c;
    if (v === AIR || v === VIDE) {
      if (y < firstSolid[x] && !g.original) {     // version S8 : pas de ciel, l'air reste noir
        const t = y / PXH, dither = ((x + y) & 1) * 0.04;
        c = C.sky0.map((a, k) => Math.round(a + (C.sky1[k] - a) * Math.min(1, t * 1.4 + dither)));
        if (h(x, y, 3) > 0.995 && y < PXH * 0.5) c = C.star;
      } else c = C.cave;
    } else if (v === LAVE) {
      c = C.lave[(h(x >> 1, y >> 1, 5) * 3) | 0];
      if (y > 0 && mat[i - PXW] !== LAVE && h(x, 0, 9) > 0.4) c = C.lave[2];
    } else if (v === TERRE) {
      c = C.terre[(h(x, y, 1) * 3) | 0];
      if (!solid(above) && above !== LAVE) c = h(x, y, 2) > 0.85 ? C.grass[1] : C.grass[0];
      if (h(x >> 1, y >> 1, 4) > 0.993) c = C.bone;                                  // ossements enfouis
    } else {
      const row = y >> 2, off = (row & 1) * 4;
      c = (y % 4 === 0 || (x + off) % 8 === 0) ? C.mortar : C.pierre[(h(x >> 3, row, 6) * 3) | 0];
    }
    if (edge && v !== TERRE) c = C.outline;
    if (showCells && x < PXW - 1 && y < PXH - 1 && (cell[i] !== cell[i + 1] || cell[i] !== cell[i + PXW]))
      c = c.map((a) => Math.min(255, a + 70));
    put(i, c);
  }

  if (g.original) { ctx.putImageData(img, 0, 0); return; }
  // Lune
  const mx = Math.round(PXW * 0.82), my = 26;
  for (let y = -10; y <= 10; y++) for (let x = -10; x <= 10; x++) {
    const r = Math.hypot(x, y), i = (my + y) * PXW + mx + x;
    if (r <= 9 && mat[i] === AIR && my + y < firstSolid[mx + x]) put(i, Math.hypot(x + 4, y - 2) < 7 ? C.sky0 : [239, 205, 160]);
  }
  // Croix plantées sur les crêtes
  for (let x = 6; x < PXW - 6; x += 23 + ((h(x, 1, 8) * 30) | 0)) {
    const y0 = firstSolid[x];
    if (y0 >= PXH || y0 < 6 || mat[y0 * PXW + x] !== TERRE) continue;
    const pts = [[0, -1], [0, -2], [0, -3], [0, -4], [0, -5], [-1, -4], [1, -4]];
    for (const [dx, dy] of pts) put((y0 + dy) * PXW + x + dx, [150, 140, 150]);
  }
  ctx.putImageData(img, 0, 0);
}

/* ───────────── Interface ───────────── */
export function mountMapGen() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('map'), ctx = canvas.getContext('2d');
  const hud = $('map-hud');
  let last = null;
  const params = () => ({
    seed: Math.max(0, Number($('mg-seed').value) | 0), n: Number($('mg-n').value),
    relief: Number($('mg-relief').value), original: $('mg-orig').checked,
  });
  const forge = () => {
    const p = params();
    last = generate(p);
    render(ctx, last, { showCells: $('mg-cells').checked, seed: p.seed });
    hud.textContent = `${p.n} ${tr('cellules', 'cells')} · ${last.collapses} collapses · ${last.contradictions} contradictions · ${last.ms.toFixed(0)} ms`;
  };
  $('mg-n').addEventListener('input', (e) => { $('mg-n-out').value = e.target.value; });
  $('mg-relief').addEventListener('input', (e) => { $('mg-relief-out').value = e.target.value; });
  ['mg-n', 'mg-relief', 'mg-orig', 'mg-seed'].forEach((id) => $(id).addEventListener('change', forge));
  $('mg-cells').addEventListener('change', () => last && render(ctx, last, { showCells: $('mg-cells').checked, seed: params().seed }));
  $('mg-go').addEventListener('click', forge);
  $('mg-rand').addEventListener('click', () => { $('mg-seed').value = (Math.random() * 1e6) | 0; forge(); });
  $('mg-png').addEventListener('click', () => {
    const big = document.createElement('canvas'); big.width = PXW * 4; big.height = PXH * 4;
    const b = big.getContext('2d'); b.imageSmoothingEnabled = false; b.drawImage(canvas, 0, 0, big.width, big.height);
    const a = document.createElement('a'); a.download = `forge-${params().seed}.png`; a.href = big.toDataURL('image/png'); a.click();
  });
  forge();
}
