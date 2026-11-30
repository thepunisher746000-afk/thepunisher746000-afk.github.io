// L'Autel : visualiseur 3DGS (même pile que viewer/bench.js de 3dgs-optimisation :
// three + @mkkellogg/gaussian-splats-3d piloté par notre propre boucle de rendu).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as GS from '@mkkellogg/gaussian-splats-3d';
import { FirstPerson } from './nav.js';
import { tr } from './i18n.js';

async function fetchWithProgress(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} : HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) { onProgress?.(60); return new Uint8Array(await res.arrayBuffer()); }
  // GitHub Pages sert le fichier en gzip : Content-Length = taille COMPRESSÉE, le flux décodé est plus gros.
  // On accumule donc les morceaux au lieu de pré-allouer, et la progression est seulement indicative.
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    onProgress?.(Math.min(90, (got / total) * 90));
  }
  const buf = new Uint8Array(got);
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.length; }
  return buf;
}

export async function mountSplat(stage, url, onProgress) {
  const hud = stage.querySelector('.hud');
  const t0 = performance.now();
  // Poses réelles de la capture (extraites de scene_A014_cameras.json, convention OpenCV monde -> caméra)
  const [bytes, cams] = await Promise.all([
    fetchWithProgress(url, onProgress),
    fetch(url.replace(/\.splat$/, '_cams.json')).then((r) => r.json()),
  ]);
  const tLoad = performance.now() - t0;

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  stage.prepend(renderer.domElement);

  const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.01, 200);
  camera.up.fromArray(cams.up);                 // +Z pour cette capture
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.rotateSpeed = 0.5;
  controls.maxDistance = 3;
  const nav = new FirstPerson(camera, renderer.domElement, stage);
  nav.speed = 0.6;

  let poseIdx = 0, anim = null;
  const goTo = (i, ms = 900) => {
    poseIdx = (i + cams.poses.length) % cams.poses.length;
    const p = cams.poses[poseIdx];
    const pos = new THREE.Vector3(...p.position), dir = new THREE.Vector3(...p.direction).normalize();
    // en orbite on recule un peu derrière la caméra filmée pour pivoter autour de ce qu'elle regardait
    const eye = nav.enabled ? pos : pos.clone().addScaledVector(dir, -0.15);
    const tgt = eye.clone().addScaledVector(dir, 0.6);
    anim = { t0: performance.now(), ms, p0: camera.position.clone(), p1: eye, q0: controls.target.clone(), q1: tgt };
    if (!ms) { camera.position.copy(eye); controls.target.copy(tgt); camera.lookAt(tgt); anim = null; if (nav.enabled) nav.sync(); }
  };
  goTo(0, 0);

  const viewer = new GS.Viewer({
    selfDrivenMode: false, renderer, camera, useBuiltInControls: false, rootElement: stage,
    // GitHub Pages n'envoie pas COOP/COEP : pas de SharedArrayBuffer -> tri par copie (fonctionne partout)
    sharedMemoryForWorkers: !!window.crossOriginIsolated, gpuAcceleratedSort: false,
    dynamicScene: false, sphericalHarmonicsDegree: 0,
    sceneRevealMode: GS.SceneRevealMode.Gradual, logLevel: GS.LogLevel.None,
  });
  const blobUrl = URL.createObjectURL(new Blob([bytes]));
  await viewer.addSplatScene(blobUrl, {
    format: GS.SceneFormat.Splat, showLoadingUI: false, progressiveLoad: false,
    splatAlphaRemovalThreshold: 5,
  });
  URL.revokeObjectURL(blobUrl);
  onProgress?.(100);

  const resize = () => {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(stage);
  resize();

  // Navigation
  const helpOrbit = document.getElementById('splat-help'), helpFp = document.getElementById('splat-help-fp');
  document.querySelectorAll('#autel [data-nav]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#autel [data-nav]').forEach((x) => x.classList.toggle('on', x === b));
    nav.enabled = b.dataset.nav === 'visite';
    controls.enabled = !nav.enabled;
    helpOrbit.hidden = nav.enabled; helpFp.hidden = !nav.enabled;
    if (nav.enabled) { nav.sync(); stage.focus({ preventScroll: true }); }
    else {
      const d = new THREE.Vector3(); camera.getWorldDirection(d);
      controls.target.copy(camera.position).addScaledVector(d, 0.6);
    }
  }));
  document.getElementById('splat-prev').addEventListener('click', () => goTo(poseIdx - 1));
  document.getElementById('splat-next').addEventListener('click', () => goTo(poseIdx + 1));
  const reset = () => { nav.speed = 0.6; goTo(0); };   // vue de départ
  document.getElementById('splat-reset').addEventListener('click', reset);
  stage.addEventListener('keydown', (e) => {
    if (e.key === 'r' || e.key === 'R') reset();
    if (e.key === 'n' || e.key === 'N') goTo(poseIdx + 1);
    if (e.key === 'p' || e.key === 'P') goTo(poseIdx - 1);
  });

  // Boucle : ne rend que si la section est visible
  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(stage);
  let last = performance.now(), frames = 0, acc = 0;
  const loop = (now) => {
    requestAnimationFrame(loop);
    if (!visible) { last = now; return; }
    const dt = Math.min(now - last, 100); last = now;
    if (anim) {
      let u = Math.min(1, (now - anim.t0) / anim.ms); u = u * u * (3 - 2 * u);
      camera.position.lerpVectors(anim.p0, anim.p1, u);
      controls.target.lerpVectors(anim.q0, anim.q1, u);
      camera.lookAt(controls.target);
      if (u >= 1) { anim = null; if (nav.enabled) nav.sync(); }
    } else if (nav.enabled) nav.update(dt); else controls.update();
    viewer.update(); viewer.render();
    frames++; acc += dt;
    if (acc > 500) {
      hud.textContent = `${Math.round((frames * 1000) / acc)} FPS · 114k ${tr('gaussiennes', 'Gaussians')} · ${tr('vue', 'view')} ${poseIdx + 1}/${cams.poses.length} · ${tr('chargé en', 'loaded in')} ${(tLoad / 1000).toFixed(1)} s`;
      frames = 0; acc = 0;
    }
  };
  requestAnimationFrame(loop);
}
