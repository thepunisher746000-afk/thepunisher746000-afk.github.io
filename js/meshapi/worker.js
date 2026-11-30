// Worker MeshAPI : tout le calcul hors du fil principal (l'interface ne gèle jamais).
import {
  MeshManager, parseOFF, parseOBJ, makeDumbbell, makeTorus, parseAST,
  EuclideanDist, GeodesicDist, CanSee, BottleNeck, RandomLabel, Addition, Subtraction, Multiplication,
} from './core.js?v=4';

let mgr = null;
const MAX_FACES = 400000;

async function load(spec) {
  let mesh;
  if (spec.kind === 'elephant') {
    const txt = await (await fetch(new URL('../../assets/meshes/elephant.off', import.meta.url))).text();
    mesh = parseOFF(txt);
  } else if (spec.kind === 'dumbbell') mesh = makeDumbbell(1, 0.2, 2, 32);
  else if (spec.kind === 'torus') mesh = makeTorus();
  else if (spec.kind === 'off') mesh = parseOFF(spec.text);
  else if (spec.kind === 'obj') mesh = parseOBJ(spec.text);
  if (!mesh || !mesh.nF) throw new Error('Maillage vide ou illisible');
  if (mesh.nF > MAX_FACES) throw new Error(`Trop de faces (${mesh.nF} > ${MAX_FACES})`);
  mgr = new MeshManager(mesh);
  const t0 = performance.now(); mesh.buildRayQuery();
  return {
    pos: mesh.pos.slice(), idx: mesh.idx.slice(),
    stats: { nV: mesh.nV, nE: mesh.nE, nF: mesh.nF, watertight: mesh.watertight, bvhMs: performance.now() - t0 },
    bbox: mesh.bbox,
  };
}

function defaultPick(m) {
  let best = 0;                                   // face la plus à gauche (pôle gauche de l'haltère)
  for (let f = 1; f < m.nF; f++) if (m.fc[3 * f] < m.fc[3 * best]) best = f;
  return { face: best, point: m.centroid(best), normal: m.normal(best) };
}

function run({ expr, pick, angle }) {
  const m = mgr.mesh;
  pick = pick || defaultPick(m);
  const diag = Math.hypot(m.bbox.max[0] - m.bbox.min[0], m.bbox.max[1] - m.bbox.min[1], m.bbox.max[2] - m.bbox.min[2]);
  // Le clic donne un point, sa normale et sa face. Chaque système en tire son paramètre :
  //   observateur extérieur (CanSee, Euclid), face source (Geodesic), point intérieur (BottleNeck).
  const p = pick.point, n = pick.normal;
  const outside = p.map((x, k) => x + n[k] * diag * 0.35);
  const inside = p.map((x, k) => x - n[k] * diag * 0.01);
  mgr.components.clear(); mgr.systems.clear();
  mgr.add_system('euclid', EuclideanDist(outside));
  mgr.add_system('geodesic', GeodesicDist(pick.face));
  mgr.add_system('cansee', CanSee(outside, angle));
  mgr.add_system('bottleneck', BottleNeck(inside));
  mgr.add_system('random', RandomLabel(0, 9, 1234));
  mgr.add_system('addition', Addition());
  mgr.add_system('subtraction', Subtraction());
  mgr.add_system('multiplication', Multiplication());

  const ast = parseAST(expr);
  const t0 = performance.now();
  const out = mgr.eval(ast);
  const ms = performance.now() - t0;
  const { data, kind } = mgr.components.get(out);
  let min = Infinity, max = -Infinity;
  for (const v of data) if (Number.isFinite(v)) { if (v < min) min = v; if (v > max) max = v; }
  const values = data.slice();
  return {
    values, kind, min, max, ms, out, pick,
    observer: /bottleneck/.test(expr) && !/cansee|euclid/.test(expr) ? inside : outside,
    components: [...mgr.components.keys()],
  };
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      const r = await load(data.spec);
      self.postMessage({ id: data.id, ok: true, ...r }, [r.pos.buffer, r.idx.buffer]);
    } else if (data.type === 'run') {
      const r = run(data);
      self.postMessage({ id: data.id, ok: true, ...r }, [r.values.buffer]);
    }
  } catch (err) {
    self.postMessage({ id: data.id, ok: false, error: err.message });
  }
};
