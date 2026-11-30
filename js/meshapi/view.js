// L'Ossuaire : affichage three.js des composants MeshAPI calculés dans le worker.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { tr } from '../i18n.js';

const RAMP = ['#0b0710', '#3a0509', '#c0141f', '#ff6a13', '#f6c544', '#efdcb8'].map((c) => new THREE.Color(c));
function ramp(t, out) {
  const x = Math.min(0.9999, Math.max(0, t)) * (RAMP.length - 1), i = Math.floor(x), f = x - i;
  return out.copy(RAMP[i]).lerp(RAMP[i + 1], f);
}
const PRESETS = {
  geodesic: 'geodesic', euclid: 'euclid', cansee: 'cansee', bottleneck: 'bottleneck', random: 'random',
};

export async function mountMeshApi(stage, onProgress) {
  const $ = (id) => document.getElementById(id);
  const hud = stage.querySelector('.hud');
  const worker = new Worker(new URL('./worker.js?v=5', import.meta.url), { type: 'module' });
  let reqId = 0;
  const pending = new Map();
  worker.onmessage = ({ data }) => { const p = pending.get(data.id); pending.delete(data.id); data.ok ? p.res(data) : p.rej(new Error(data.error)); };
  const call = (msg, transfer = []) => new Promise((res, rej) => { const id = ++reqId; pending.set(id, { res, rej }); worker.postMessage({ ...msg, id }, transfer); });

  // Rendu volontairement en demi-résolution + image-rendering: pixelated -> 3D « pixel art », et moins de pixels à calculer
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setPixelRatio(0.5);
  renderer.domElement.classList.add('px');
  stage.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#050307');
  scene.add(new THREE.HemisphereLight('#ffe2c4', '#2a0408', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 1.4); sun.position.set(2, 3, 4); scene.add(sun);
  const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.001, 1000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.autoRotate = true; controls.autoRotateSpeed = 0.8;
  controls.addEventListener('start', () => { controls.autoRotate = false; });

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0.05 });
  let mesh = null, geo = null, info = null, lastPick = null;
  const marker = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: '#f6c544' }));
  scene.add(marker);

  const resize = () => {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(stage); resize();

  const exprOf = () => ($('ma-sys').value === 'ast' ? $('ma-ast').value : PRESETS[$('ma-sys').value]);

  async function load(spec) {
    hud.textContent = tr('Chargement du maillage…', 'Loading mesh…');
    const r = await call({ type: 'load', spec });
    info = r;
    const { pos, idx } = r, nF = idx.length / 3;
    const p = new Float32Array(9 * nF);
    for (let f = 0; f < nF; f++) for (let k = 0; k < 3; k++) {
      const v = idx[3 * f + k]; p.set([pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]], 9 * f + 3 * k);
    }
    if (mesh) { scene.remove(mesh); geo.dispose(); }
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(9 * nF).fill(0.5), 3));
    geo.computeVertexNormals();
    mesh = new THREE.Mesh(geo, material);
    scene.add(mesh);
    const { min, max } = r.bbox;
    const c = new THREE.Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    const diag = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
    controls.target.copy(c);
    camera.position.copy(c).add(new THREE.Vector3(0.35, 0.3, 1).normalize().multiplyScalar(diag * 1.7));
    camera.near = diag / 1000; camera.far = diag * 20; camera.updateProjectionMatrix();
    marker.scale.setScalar(diag * 0.012);
    lastPick = null;
  }

  let running = false, queued = false;
  async function run() {
    if (!info) return;
    if (running) { queued = true; return; }
    running = true;
    try {
      const r = await call({ type: 'run', expr: exprOf(), pick: lastPick, angle: Number($('ma-angle').value) });
      lastPick = r.pick;
      const col = geo.getAttribute('color'), arr = col.array, tmp = new THREE.Color();
      const span = r.max - r.min || 1;
      for (let f = 0; f < r.values.length; f++) {
        const v = r.values[f];
        if (!Number.isFinite(v)) tmp.set('#2a2630');
        else if (r.kind === 'bool') tmp.set(v ? '#efdcb8' : '#3a0509');
        else ramp((v - r.min) / span, tmp);
        for (let k = 0; k < 3; k++) { arr[9 * f + 3 * k] = tmp.r; arr[9 * f + 3 * k + 1] = tmp.g; arr[9 * f + 3 * k + 2] = tmp.b; }
      }
      col.needsUpdate = true;
      marker.position.fromArray(r.observer);
      const s = info.stats;
      hud.textContent = `${s.nV} ${tr('sommets', 'vertices')} · ${s.nF} faces · ${s.watertight ? tr('étanche', 'watertight') : tr('non étanche', 'not watertight')} · BVH ${s.bvhMs.toFixed(0)} ms\n`
        + `${r.out} : ${r.ms.toFixed(1)} ms · min ${r.min.toFixed(3)} · max ${r.max.toFixed(3)}`;
    } catch (err) {
      hud.textContent = `⚠ ${err.message}`;
    } finally {
      running = false;
      if (queued) { queued = false; run(); }
    }
  }

  // Clic (sans glisser) = nouvel observateur / nouvelle source
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || !mesh) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(mesh)[0];
    if (!hit) return;
    lastPick = { face: hit.faceIndex, point: hit.point.toArray(), normal: hit.face.normal.toArray() };
    run();
  });

  // Contrôles du panneau
  $('ma-sys').addEventListener('change', () => { $('ma-ast-wrap').hidden = $('ma-sys').value !== 'ast'; run(); });
  $('ma-ast').addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
  $('ma-ast').addEventListener('change', run);
  let angleT;
  $('ma-angle').addEventListener('input', (e) => {
    $('ma-angle-out').value = `${e.target.value}°`;
    clearTimeout(angleT); angleT = setTimeout(() => { if (/cansee/.test(exprOf())) run(); }, 120);
  });
  $('ma-mesh').addEventListener('change', async () => { await load({ kind: $('ma-mesh').value }); run(); });
  $('ma-file').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const kind = file.name.toLowerCase().endsWith('.obj') ? 'obj' : 'off';
    try { await load({ kind, text: await file.text() }); run(); } catch (err) { hud.textContent = `⚠ ${err.message}`; }
  });

  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(stage);
  renderer.setAnimationLoop(() => { if (!visible) return; controls.update(); renderer.render(scene, camera); });

  onProgress?.(30);
  await load({ kind: $('ma-mesh').value });
  onProgress?.(80);
  await run();
  onProgress?.(100);
}
