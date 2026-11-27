// MeshAPI, cœur porté en JavaScript (sans dépendance).
// Même découpage que le C++ : Mesh (géométrie, « boîte noire »), MeshManager (composants), systèmes (ISystem),
// AST (composition). Différences voulues pour le web :
//   - composants en colonnes Float32Array (1 par composant) au lieu d'unordered_map<EntityID, variant> ;
//   - BVH à plat (tableaux typés) à la place de l'AABB tree CGAL pour les rayons ;
//   - une seule dimension exposée (faces, Dim::FACE) : la tétraédrisation CGAL Mesh_3 n'est pas portée.

/* ═════════════════════════════ Mesh ═════════════════════════════ */
export class Mesh {
  /** @param {Float32Array} pos  xyz par sommet  @param {Uint32Array} idx  3 indices par face */
  constructor(pos, idx) {
    this.pos = pos; this.idx = idx;
    this.nV = pos.length / 3; this.nF = idx.length / 3;
    this._derive();
  }

  _derive() {
    const { pos, idx, nF, nV } = this;
    this.fc = new Float32Array(3 * nF); this.fn = new Float32Array(3 * nF); this.fa = new Float32Array(nF);
    this.vn = new Float32Array(3 * nV);
    for (let f = 0; f < nF; f++) {
      const a = 3 * idx[3 * f], b = 3 * idx[3 * f + 1], c = 3 * idx[3 * f + 2];
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz);
      this.fa[f] = l / 2;
      if (l > 0) { nx /= l; ny /= l; nz /= l; }
      this.fn.set([nx, ny, nz], 3 * f);
      this.fc.set([(pos[a] + pos[b] + pos[c]) / 3, (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3, (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3], 3 * f);
      // Mesh::vertexNormal : somme des normales unitaires des faces incidentes
      for (const v of [a, b, c]) { this.vn[v] += nx; this.vn[v + 1] += ny; this.vn[v + 2] += nz; }
    }
    for (let v = 0; v < nV; v++) {
      const l = Math.hypot(this.vn[3 * v], this.vn[3 * v + 1], this.vn[3 * v + 2]);
      if (l > 1e-10) for (let k = 0; k < 3; k++) this.vn[3 * v + k] /= l;
    }
    // Adjacence face-face par arêtes partagées (faceNeighbors) + test watertight
    const edges = new Map();
    for (let f = 0; f < nF; f++) for (let e = 0; e < 3; e++) {
      const p = idx[3 * f + e], q = idx[3 * f + ((e + 1) % 3)];
      const key = p < q ? p * nV + q : q * nV + p;
      const l = edges.get(key);
      if (l) l.push(f); else edges.set(key, [f]);
    }
    const deg = new Uint32Array(nF + 1);
    let water = true;
    for (const l of edges.values()) {
      if (l.length !== 2) water = false;
      if (l.length === 2) { deg[l[0] + 1]++; deg[l[1] + 1]++; }
    }
    for (let f = 0; f < nF; f++) deg[f + 1] += deg[f];
    this.nbrOff = deg; this.nbr = new Uint32Array(deg[nF]);
    const fill = deg.slice(0, nF);
    for (const l of edges.values()) if (l.length === 2) { this.nbr[fill[l[0]]++] = l[1]; this.nbr[fill[l[1]]++] = l[0]; }
    this.watertight = water;
    this.nE = edges.size;
    // boîte englobante
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let v = 0; v < nV; v++) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pos[3 * v + k]); mx[k] = Math.max(mx[k], pos[3 * v + k]); }
    this.bbox = { min: mn, max: mx };
  }

  vertex(v) { return [this.pos[3 * v], this.pos[3 * v + 1], this.pos[3 * v + 2]]; }
  centroid(f) { return [this.fc[3 * f], this.fc[3 * f + 1], this.fc[3 * f + 2]]; }
  normal(f) { return [this.fn[3 * f], this.fn[3 * f + 1], this.fn[3 * f + 2]]; }

  /* ── BVH (remplace l'AABB tree CGAL, construit à la demande comme buildRayQuery) ── */
  buildRayQuery() {
    if (this.bvh) return this.bvh;
    const { nF, fc, pos, idx } = this;
    const order = new Uint32Array(nF); for (let i = 0; i < nF; i++) order[i] = i;
    const cap = 2 * nF + 1;
    const bmin = new Float32Array(3 * cap), bmax = new Float32Array(3 * cap);
    const left = new Int32Array(cap), start = new Uint32Array(cap), count = new Uint32Array(cap);
    let nodes = 0;
    const build = (s, e) => {
      const node = nodes++;
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      let c0 = [Infinity, Infinity, Infinity], c1 = [-Infinity, -Infinity, -Infinity];
      for (let i = s; i < e; i++) {
        const f = order[i];
        for (let k = 0; k < 3; k++) {
          const v = 3 * idx[3 * f + k];
          x0 = Math.min(x0, pos[v]); y0 = Math.min(y0, pos[v + 1]); z0 = Math.min(z0, pos[v + 2]);
          x1 = Math.max(x1, pos[v]); y1 = Math.max(y1, pos[v + 1]); z1 = Math.max(z1, pos[v + 2]);
          c0[k] = Math.min(c0[k], fc[3 * f + k]); c1[k] = Math.max(c1[k], fc[3 * f + k]);
        }
      }
      bmin.set([x0, y0, z0], 3 * node); bmax.set([x1, y1, z1], 3 * node);
      if (e - s <= 4) { left[node] = -1; start[node] = s; count[node] = e - s; return node; }
      const ext = [c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]];
      const ax = ext[0] > ext[1] ? (ext[0] > ext[2] ? 0 : 2) : (ext[1] > ext[2] ? 1 : 2);
      const mid = (c0[ax] + c1[ax]) / 2;
      let i = s, j = e - 1;
      while (i <= j) {
        if (fc[3 * order[i] + ax] < mid) i++;
        else { const t = order[i]; order[i] = order[j]; order[j] = t; j--; }
      }
      if (i === s || i === e) i = (s + e) >> 1;      // centroïdes confondus : coupe au milieu
      left[node] = build(s, i);
      start[node] = build(i, e);                     // pour un nœud interne, start = enfant droit
      count[node] = 0;
      return node;
    };
    build(0, nF);
    this.bvh = { bmin, bmax, left, start, count, order };
    return this.bvh;
  }

  _tri(f, ox, oy, oz, dx, dy, dz) {           // Möller–Trumbore, renvoie t ou -1
    const { pos, idx } = this;
    const a = 3 * idx[3 * f], b = 3 * idx[3 * f + 1], c = 3 * idx[3 * f + 2];
    const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
    const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) return -1;
    const inv = 1 / det;
    const tx = ox - pos[a], ty = oy - pos[a + 1], tz = oz - pos[a + 2];
    const u = (tx * px + ty * py + tz * pz) * inv; if (u < 0 || u > 1) return -1;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) * inv; if (v < 0 || u + v > 1) return -1;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    return t > 1e-7 ? t : -1;
  }

  /** Visite des triangles touchés par le rayon. visit(f, t) -> false pour arrêter. */
  _traverse(o, d, tmax, visit) {
    const { bmin, bmax, left, start, count, order } = this.buildRayQuery();
    const ix = 1 / d[0], iy = 1 / d[1], iz = 1 / d[2];
    const stack = [0];
    while (stack.length) {
      const n = stack.pop();
      let t0 = (bmin[3 * n] - o[0]) * ix, t1 = (bmax[3 * n] - o[0]) * ix; if (t0 > t1) [t0, t1] = [t1, t0];
      let u0 = (bmin[3 * n + 1] - o[1]) * iy, u1 = (bmax[3 * n + 1] - o[1]) * iy; if (u0 > u1) [u0, u1] = [u1, u0];
      let w0 = (bmin[3 * n + 2] - o[2]) * iz, w1 = (bmax[3 * n + 2] - o[2]) * iz; if (w0 > w1) [w0, w1] = [w1, w0];
      const enter = Math.max(t0, u0, w0, 0), exit = Math.min(t1, u1, w1, tmax.v);
      if (enter > exit) continue;
      if (left[n] < 0) {
        for (let i = start[n]; i < start[n] + count[n]; i++) {
          const f = order[i];
          const t = this._tri(f, o[0], o[1], o[2], d[0], d[1], d[2]);
          if (t > 0 && t <= tmax.v && visit(f, t) === false) return;
        }
      } else { stack.push(left[n], start[n]); }
    }
  }

  /** rayIntersectExclude : distance au premier obstacle (null si aucun), en ignorant la face source */
  rayIntersect(o, d, exclude = -1) {
    const tmax = { v: Infinity }; let hit = null;
    this._traverse(o, d, tmax, (f, t) => { if (f !== exclude && t < tmax.v) { tmax.v = t; hit = t; } });
    return hit;
  }

  /** isInsideMesh : parité des intersections, vote sur 3 directions (robuste aux rayons rasants) */
  isInside(p) {
    if (!this.watertight) return false;
    const dirs = [[0.5774, 0.5773, 0.5775], [-0.31, 0.83, -0.46], [0.12, -0.27, 0.955]];
    let votes = 0;
    for (const d of dirs) {
      let c = 0;
      this._traverse(p, d, { v: Infinity }, () => { c++; });
      votes += c & 1;
    }
    return votes >= 2;
  }
}

/* ═════════════════════════════ MeshManager ═════════════════════════════ */
export class MeshManager {
  constructor(mesh) {
    this.mesh = mesh;
    this.components = new Map();   // nom -> { data: Float32Array(nF), kind: 'float'|'bool'|'int' }
    this.systems = new Map();
  }
  setColumn(name, data, kind = 'float') { this.components.set(name, { data, kind }); }
  column(name) {
    const c = this.components.get(name);
    if (!c) throw new Error(`[MeshManager] composant inconnu : ${name}`);
    return c.data;
  }
  add_system(name, sys, overwrite = false) {
    if (!overwrite && this.systems.has(name)) throw new Error(`[MeshManager] système déjà enregistré : ${name}`);
    this.systems.set(name, sys);
  }
  apply(name, inputs = [], output = '') {
    const sys = this.systems.get(name);
    if (!sys) throw new Error(`[MeshManager] système inconnu : ${name}`);
    if (inputs.length < sys.arity) throw new Error(`[${sys.name}] ${sys.arity} entrée(s) requise(s)`);
    const out = output || sys.output;
    sys.apply(this, inputs, out);
    return out;
  }

  /** eval_node : évaluation post-ordre de l'AST, chaque nœud produit un composant nommé */
  eval(node, counter = { k: 0 }) {
    if (typeof node === 'string') {
      if (this.systems.has(node) && this.systems.get(node).arity === 0) return this.apply(node, [], `${node}#${counter.k++}`);
      if (this.components.has(node)) return node;
      throw new Error(`Inconnu dans l'AST : « ${node} »`);
    }
    const inputs = node.inputs.map((n) => this.eval(n, counter));
    return this.apply(node.system, inputs, node.output || `${node.system}#${counter.k++}`);
  }
}

/* ═════════════════════════════ Tas binaire (priority_queue) ═════════════════════════════ */
class Heap {
  constructor(max = false) { this.k = []; this.v = []; this.s = max ? -1 : 1; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key * this.s); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= k[i]) break; [k[p], k[i]] = [k[i], k[p]]; [v[p], v[i]] = [v[i], v[p]]; i = p; }
  }
  pop() {
    const k = this.k, v = this.v, top = [k[0] * this.s, v[0]];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      k[0] = lk; v[0] = lv; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]]; [v[m], v[i]] = [v[i], v[m]]; i = m;
      }
    }
    return top;
  }
}

/* ═════════════════════════════ Systèmes ═════════════════════════════ */
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export const EuclideanDist = (observer, output = 'euclid') => ({
  name: 'EuclideanDist', arity: 0, output,
  apply(mgr, _in, out) {
    const m = mgr.mesh, d = new Float32Array(m.nF);
    for (let f = 0; f < m.nF; f++) d[f] = dist3(m.centroid(f), observer);
    mgr.setColumn(out, d);
  },
});

export const GeodesicDist = (sourceFace, output = 'geodesic') => ({
  name: 'GeodesicDist', arity: 0, maxArity: 1, output,
  apply(mgr, inputs, out) {
    const m = mgr.mesh, n = m.nF;
    let src = sourceFace;
    if (inputs.length) {                       // source = face de valeur minimale du composant d'entrée
      const col = mgr.column(inputs[0]); let best = Infinity;
      for (let f = 0; f < n; f++) if (col[f] < best) { best = col[f]; src = f; }
    }
    // Float64 pendant Dijkstra : en float32, la valeur stockée est arrondie et le test « d > dist » (en double)
    // rejetterait des entrées valides. Converti en float32 seulement pour le composant final.
    const dist = new Float64Array(n).fill(Infinity);
    dist[src] = 0;
    const pq = new Heap(); pq.push(0, src);
    const { fc, nbrOff, nbr } = m;
    while (pq.size) {
      const [d, fi] = pq.pop();
      if (d > dist[fi]) continue;
      for (let k = nbrOff[fi]; k < nbrOff[fi + 1]; k++) {
        const fj = nbr[k];
        const nd = d + Math.hypot(fc[3 * fi] - fc[3 * fj], fc[3 * fi + 1] - fc[3 * fj + 1], fc[3 * fi + 2] - fc[3 * fj + 2]);
        if (nd < dist[fj]) { dist[fj] = nd; pq.push(nd, fj); }
      }
    }
    mgr.setColumn(out, Float32Array.from(dist));
  },
});

const CANSEE_RAY_EPSILON = 1e-3, CANSEE_NORMAL_THRESH = 0.1, CANSEE_MIN_DIST = 1e-6;
export const CanSee = (observer, maxAngleDeg = 80, output = 'cansee') => ({
  name: 'CanSee', arity: 0, output,
  apply(mgr, _in, out) {
    const m = mgr.mesh, res = new Float32Array(m.nF);
    const maxA = (maxAngleDeg * Math.PI) / 180, cosMax = Math.cos(maxA);
    const eps = CANSEE_RAY_EPSILON * Math.max(1, dist3(m.bbox.min, m.bbox.max));
    m.buildRayQuery();
    for (let f = 0; f < m.nF; f++) {
      const c = m.centroid(f), nrm = m.normal(f);
      const to = [observer[0] - c[0], observer[1] - c[1], observer[2] - c[2]];
      const L = Math.hypot(...to);
      if (L < CANSEE_MIN_DIST) { res[f] = 1; continue; }
      const dir = to.map((x) => x / L);
      const ndd = nrm[0] * dir[0] + nrm[1] * dir[1] + nrm[2] * dir[2];
      if (maxA > 0 && ndd <= cosMax) { res[f] = 0; continue; }
      const off = Math.abs(ndd) > CANSEE_NORMAL_THRESH ? dir : nrm;
      const o = [c[0] + eps * off[0], c[1] + eps * off[1], c[2] + eps * off[2]];
      const hit = m.rayIntersect(o, dir, f);
      res[f] = hit === null || hit >= dist3(o, observer) - eps ? 1 : 0;
    }
    mgr.setColumn(out, res, 'bool');
  },
});

export const RandomLabel = (min = 0, max = 10, seed = 42, output = 'random') => ({
  name: 'RandomLabel', arity: 0, output,
  apply(mgr, _in, out) {
    let a = seed >>> 0;
    const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const d = new Float32Array(mgr.mesh.nF);
    for (let f = 0; f < d.length; f++) d[f] = min + Math.floor(rnd() * (max - min + 1));
    mgr.setColumn(out, d, 'int');
  },
});

const binary = (name, op, output) => ({
  name, arity: 2, output,
  apply(mgr, inputs, out) {
    const a = mgr.column(inputs[0]), b = mgr.column(inputs[1]), r = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) r[i] = op(a[i], b[i]);
    mgr.setColumn(out, r);
  },
});
export const Addition = (o = 'add_out') => binary('Addition', (x, y) => x + y, o);
export const Subtraction = (o = 'sub_out') => binary('Subtraction', (x, y) => x - y, o);
export const Multiplication = (o = 'mul_out') => binary('Multiplication', (x, y) => x * y, o);

/* ── BottleNeck, mode 2-simplexes : Shrinking Ball (Ma et al. 2012) + widest path (BottleNeck.cpp) ── */
const MAX_SHRINK_ITERS = 30, SHRINK_DELTA = 1e-5, NORMAL_MIN_LENGTH = 1e-10, INSIDE_TEST_EPS = 1e-3, BN_INF = 3.4e38;

class SpatialGrid {
  constructor(pts, cellSz) {
    this.pts = pts; this.cs = cellSz; this.inv = 1 / cellSz; this.cells = new Map();
    for (let i = 0; i < pts.length / 3; i++) {
      const k = this.key(...this.cellOf(pts[3 * i], pts[3 * i + 1], pts[3 * i + 2]));
      const l = this.cells.get(k); if (l) l.push(i); else this.cells.set(k, [i]);
    }
  }
  cellOf(x, y, z) { return [Math.floor(x * this.inv), Math.floor(y * this.inv), Math.floor(z * this.inv)]; }
  key(ix, iy, iz) { return (Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791)) | 0; }
  nearest(c, skip) {
    const [cx, cy, cz] = this.cellOf(...c), P = this.pts;
    let best2 = Infinity, bestI = -1;
    for (let r = 0; r <= 64; r++) {
      if (r >= 2 && bestI >= 0) { const b = (r - 1) * this.cs; if (best2 <= b * b) break; }
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r && Math.abs(dz) !== r) continue;
        const l = this.cells.get(this.key(cx + dx, cy + dy, cz + dz)); if (!l) continue;
        for (const v of l) {
          if (v === skip) continue;
          const d2 = (c[0] - P[3 * v]) ** 2 + (c[1] - P[3 * v + 1]) ** 2 + (c[2] - P[3 * v + 2]) ** 2;
          if (d2 < best2) { best2 = d2; bestI = v; }
        }
      }
    }
    return [bestI, best2];
  }
  inRadius(c, r, skip) {
    const r2 = r * r, [cx, cy, cz] = this.cellOf(...c), rad = Math.ceil(r * this.inv) + 1, P = this.pts, out = [];
    const seen = new Set();
    for (let dx = -rad; dx <= rad; dx++) for (let dy = -rad; dy <= rad; dy++) for (let dz = -rad; dz <= rad; dz++) {
      const k = this.key(cx + dx, cy + dy, cz + dz);
      if (seen.has(k)) continue; seen.add(k);                 // collisions de hash : ne pas compter deux fois
      const l = this.cells.get(k); if (!l) continue;
      for (const v of l) if (v !== skip && (c[0] - P[3 * v]) ** 2 + (c[1] - P[3 * v + 1]) ** 2 + (c[2] - P[3 * v + 2]) ** 2 <= r2) out.push(v);
    }
    return out;
  }
}

export const BottleNeck = (observer, output = 'bottleneck') => ({
  name: 'BottleNeck', arity: 0, output,
  apply(mgr, _in, out) {
    const m = mgr.mesh, nV = m.nV, P = m.pos, N = m.vn;
    const r0 = dist3(m.bbox.min, m.bbox.max);
    const cellSize = (r0 / Math.cbrt(nV)) * 1.5;
    const vGrid = new SpatialGrid(P, cellSize);
    const ma = new Float32Array(nV), mc = new Float32Array(P);
    for (let vi = 0; vi < nV; vi++) {
      const p = [P[3 * vi], P[3 * vi + 1], P[3 * vi + 2]], n = [N[3 * vi], N[3 * vi + 1], N[3 * vi + 2]];
      if (Math.hypot(...n) < NORMAL_MIN_LENGTH) continue;
      let dir;
      if (m.watertight) {
        const tp = p.map((x, k) => x + INSIDE_TEST_EPS * r0 * n[k]);
        dir = m.isInside(tp) ? n : n.map((x) => -x);
      } else {
        const to = observer.map((x, k) => x - p[k]);
        dir = to[0] * n[0] + to[1] * n[1] + to[2] * n[2] > 0 ? n : n.map((x) => -x);
      }
      let r = r0, c = p.map((x, k) => x + r * dir[k]);
      for (let it = 0; it < MAX_SHRINK_ITERS; it++) {
        const [bj, d2] = vGrid.nearest(c, vi);
        if (bj < 0 || d2 >= (r - SHRINK_DELTA) ** 2) break;
        const pq = [P[3 * bj] - p[0], P[3 * bj + 1] - p[1], P[3 * bj + 2] - p[2]];
        const denom = 2 * (dir[0] * pq[0] + dir[1] * pq[1] + dir[2] * pq[2]);
        if (denom < 1e-6) break;
        const nr = (pq[0] ** 2 + pq[1] ** 2 + pq[2] ** 2) / denom;
        if (nr <= 0 || nr > r0) break;
        r = nr; c = p.map((x, k) => x + r * dir[k]);
      }
      ma[vi] = Math.max(0, r); mc.set(c, 3 * vi);
    }
    // graphe hybride : recouvrement des boules + arêtes du maillage
    const maGrid = new SpatialGrid(mc, cellSize * 4);
    const adj = Array.from({ length: nV }, () => []);
    for (let f = 0; f < m.nF; f++) {
      const a = m.idx[3 * f], b = m.idx[3 * f + 1], c = m.idx[3 * f + 2];
      adj[a].push(b, c); adj[b].push(a, c); adj[c].push(a, b);
    }
    const graph = Array.from({ length: nV }, () => []);
    for (let vi = 0; vi < nV; vi++) {
      if (ma[vi] < 1e-6) continue;
      const ci = [mc[3 * vi], mc[3 * vi + 1], mc[3 * vi + 2]];
      for (const vj of maGrid.inRadius(ci, 2 * ma[vi], vi)) {
        if (ma[vj] < 1e-6) continue;
        const d2 = (ci[0] - mc[3 * vj]) ** 2 + (ci[1] - mc[3 * vj + 1]) ** 2 + (ci[2] - mc[3 * vj + 2]) ** 2;
        if (d2 < (ma[vi] + ma[vj]) ** 2) graph[vi].push(vj);
      }
      for (const vj of adj[vi]) if (ma[vj] > 1e-6) graph[vi].push(vj);
    }
    // widest path depuis les boules qui contiennent l'observateur
    const bn = new Float64Array(nV);
    const pq = new Heap(true);
    for (let vi = 0; vi < nV; vi++) {
      if (ma[vi] < 1e-6) continue;
      const d2 = (mc[3 * vi] - observer[0]) ** 2 + (mc[3 * vi + 1] - observer[1]) ** 2 + (mc[3 * vi + 2] - observer[2]) ** 2;
      if (d2 < ma[vi] ** 2) { bn[vi] = ma[vi]; pq.push(ma[vi], vi); }
    }
    if (!pq.size) {
      let best = Infinity, sv = -1;
      for (let vi = 0; vi < nV; vi++) {
        if (ma[vi] < 1e-6) continue;
        const d2 = (mc[3 * vi] - observer[0]) ** 2 + (mc[3 * vi + 1] - observer[1]) ** 2 + (mc[3 * vi + 2] - observer[2]) ** 2;
        if (d2 < best) { best = d2; sv = vi; }
      }
      if (sv >= 0) { bn[sv] = BN_INF; pq.push(BN_INF, sv); }
    }
    while (pq.size) {
      const [b, vi] = pq.pop();
      if (b < bn[vi]) continue;
      for (const ni of graph[vi]) {
        const nb = Math.min(b, ma[ni]);
        if (nb > bn[ni]) { bn[ni] = nb; pq.push(nb, ni); }
      }
    }
    const res = new Float32Array(m.nF);
    for (let f = 0; f < m.nF; f++) {
      let best = m.idx[3 * f];
      for (let k = 1; k < 3; k++) { const v = m.idx[3 * f + k]; if (ma[v] > ma[best]) best = v; }
      const v = bn[best];
      res[f] = v > 1e37 ? 0 : v;
    }
    mgr.setColumn(out, res);
  },
});

/* ═════════════════════════════ AST : parseur d'expressions ═════════════════════════════
   expr := nom | nom '(' expr (',' expr)* ')'        ex. mul(cansee, sub(geodesic, euclid)) */
const ALIASES = { add: 'addition', sub: 'subtraction', mul: 'multiplication' };
export function parseAST(src) {
  const toks = src.match(/[A-Za-z_][\w#]*|[(),]/g) || [];
  let i = 0;
  const expr = () => {
    const name = toks[i++];
    if (!name || !/^[A-Za-z_]/.test(name)) throw new Error('Expression invalide');
    const sys = (ALIASES[name.toLowerCase()] || name.toLowerCase());
    if (toks[i] !== '(') return sys;
    i++;
    const inputs = [];
    if (toks[i] !== ')') for (;;) { inputs.push(expr()); if (toks[i] === ',') i++; else break; }
    if (toks[i++] !== ')') throw new Error('Parenthèse fermante manquante');
    return inputs.length ? { system: sys, inputs } : sys;
  };
  const ast = expr();
  if (i !== toks.length) throw new Error(`Jeton inattendu : « ${toks[i]} »`);
  return ast;
}

/* ═════════════════════════════ Chargement / génération ═════════════════════════════ */
export function parseOFF(text) {
  const t = text.replace(/#.*$/gm, '').split(/\s+/).filter(Boolean);
  let i = 0;
  if (/^[A-Z]*OFF$/.test(t[0])) i++;
  const nv = +t[i++], nf = +t[i++]; i++;
  const pos = new Float32Array(3 * nv);
  for (let v = 0; v < 3 * nv; v++) pos[v] = +t[i++];
  const idx = [];
  for (let f = 0; f < nf; f++) {
    const k = +t[i++], poly = [];
    for (let j = 0; j < k; j++) poly.push(+t[i++]);
    for (let j = 1; j + 1 < k; j++) idx.push(poly[0], poly[j], poly[j + 1]);   // éventail
    // couleurs optionnelles en fin de ligne : ignorées si présentes (rare dans les tests)
  }
  return new Mesh(pos, Uint32Array.from(idx));
}

export function parseOBJ(text) {
  const pos = [], idx = [];
  for (const line of text.split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'v') pos.push(+p[1], +p[2], +p[3]);
    else if (p[0] === 'f') {
      const nv = pos.length / 3;
      const vs = p.slice(1).map((s) => { const n = parseInt(s, 10); return n < 0 ? nv + n : n - 1; });
      for (let j = 1; j + 1 < vs.length; j++) idx.push(vs[0], vs[j], vs[j + 1]);
    }
  }
  return new Mesh(Float32Array.from(pos), Uint32Array.from(idx));
}

/** Haltère de generate_dumbbell.cpp, CORRIGÉE.
 *  Bug d'origine : l'anneau du tube (rayon r, à x = ±(L - √(R²-r²))) était relié directement à un anneau
 *  de rayon ≈ R pris à l'équateur de la sphère : les « sphères » étaient des cônes + demi-sphères.
 *  Ici la calotte part de l'angle θ0 = atan2(r, √(R²-r²)), où la sphère a exactement le rayon du tube. */
export function makeDumbbell(R = 1, r = 0.2, L = 2, seg = 32) {
  const pos = [], idx = [];
  const ring = (x, rad) => { const s = pos.length / 3; for (let j = 0; j < seg; j++) { const a = (2 * Math.PI * j) / seg; pos.push(x, rad * Math.cos(a), rad * Math.sin(a)); } return s; };
  const quad = (a, b) => { for (let j = 0; j < seg; j++) { const j1 = (j + 1) % seg; idx.push(a + j, b + j, a + j1, a + j1, b + j, b + j1); } };
  const xj = Math.sqrt(R * R - r * r), th0 = Math.atan2(r, xj);
  const tubeRings = seg;
  const rings = [];
  // calotte gauche : du pôle (θ=π) vers la jonction (θ=θ0)
  const capRings = seg / 2;
  const lp = pos.length / 3; pos.push(-L - R, 0, 0);
  for (let i = capRings - 1; i >= 1; i--) { const th = th0 + ((Math.PI - th0) * i) / capRings; rings.push(ring(-L + R * Math.cos(th), R * Math.sin(th))); }
  for (let i = 0; i <= tubeRings; i++) rings.push(ring(-L + xj + ((2 * (L - xj)) * i) / tubeRings, r));
  for (let i = 1; i < capRings; i++) { const th = th0 + ((Math.PI - th0) * i) / capRings; rings.push(ring(L - R * Math.cos(th), R * Math.sin(th))); }
  const rp = pos.length / 3; pos.push(L + R, 0, 0);
  for (let j = 0; j < seg; j++) idx.push(lp, rings[0] + ((j + 1) % seg), rings[0] + j);
  for (let k = 0; k + 1 < rings.length; k++) quad(rings[k], rings[k + 1]);
  const last = rings[rings.length - 1];
  for (let j = 0; j < seg; j++) idx.push(rp, last + j, last + ((j + 1) % seg));
  return orientOutward(new Mesh(Float32Array.from(pos), Uint32Array.from(idx)), (c) => {
    const inTube = Math.abs(c[0]) < L - xj;
    return inTube ? [c[0], 0, 0] : [Math.sign(c[0]) * L, 0, 0];
  });
}

export function makeTorus(R = 1, r = 0.38, nu = 72, nv = 28) {
  const pos = [], idx = [];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const u = (2 * Math.PI * i) / nu, v = (2 * Math.PI * j) / nv;
    pos.push((R + r * Math.cos(v)) * Math.cos(u), r * Math.sin(v), (R + r * Math.cos(v)) * Math.sin(u));
  }
  const id = (i, j) => (i % nu) * nv + (j % nv);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) idx.push(id(i, j), id(i, j + 1), id(i + 1, j), id(i + 1, j), id(i, j + 1), id(i + 1, j + 1));
  return orientOutward(new Mesh(Float32Array.from(pos), Uint32Array.from(idx)), (c) => {
    const l = Math.hypot(c[0], c[2]) || 1; return [(c[0] / l) * R, 0, (c[2] / l) * R];
  });
}

/** Retourne les faces dont la normale pointe vers le « squelette » donné (orientation sortante garantie). */
function orientOutward(mesh, skeleton) {
  const idx = mesh.idx;
  for (let f = 0; f < mesh.nF; f++) {
    const c = mesh.centroid(f), s = skeleton(c), n = mesh.normal(f);
    if ((c[0] - s[0]) * n[0] + (c[1] - s[1]) * n[1] + (c[2] - s[2]) * n[2] < 0) {
      const t = idx[3 * f + 1]; idx[3 * f + 1] = idx[3 * f + 2]; idx[3 * f + 2] = t;
    }
  }
  return new Mesh(mesh.pos, idx);
}
