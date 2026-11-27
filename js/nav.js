// Navigation « visite » à la première personne. Reprise de viewer/nav.js (3dgs-optimisation)
// avec un correctif pour une page de portfolio : le clavier n'est capturé QUE lorsque la scène a le focus
// (sinon ZQSD/Espace/flèches étaient volés à toute la page dès que le mode visite était actif).
import * as THREE from 'three';

const KEYS = {
  fwd: ['z', 'w', 'arrowup'], back: ['s', 'arrowdown'], left: ['q', 'a'], right: ['d'],
  up: ['e', ' '], down: ['c'], turnL: ['arrowleft'], turnR: ['arrowright'],
};

export class FirstPerson {
  constructor(camera, dom, focusEl = dom) {
    this.camera = camera;
    this.dom = dom;
    this.enabled = false;
    this.speed = 1.2;
    this.keys = new Set();
    this.yaw = 0;
    this.pitch = 0;
    this.drag = null;
    const active = () => this.enabled && document.activeElement === focusEl;
    focusEl.addEventListener('keydown', (e) => {
      if (!active()) return;
      const k = e.key.toLowerCase();
      if (Object.values(KEYS).some((l) => l.includes(k))) { this.keys.add(k); e.preventDefault(); }
      if (e.shiftKey) this.keys.add('shift');
    });
    focusEl.addEventListener('keyup', (e) => { this.keys.delete(e.key.toLowerCase()); if (!e.shiftKey) this.keys.delete('shift'); });
    focusEl.addEventListener('blur', () => this.keys.clear());
    dom.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      focusEl.focus({ preventScroll: true });
      this.drag = { x: e.clientX, y: e.clientY };
      dom.setPointerCapture(e.pointerId);
    });
    dom.addEventListener('pointermove', (e) => {
      if (!this.enabled || !this.drag) return;
      const s = 0.004 * (this.camera.fov / 50);
      this.yaw -= (e.clientX - this.drag.x) * s;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - (e.clientY - this.drag.y) * s));
      this.drag = { x: e.clientX, y: e.clientY };
      this.orient();
    });
    dom.addEventListener('pointerup', () => { this.drag = null; });
    dom.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.speed *= e.deltaY < 0 ? 1.2 : 1 / 1.2;
    }, { passive: false });
  }

  basis() {
    const up = this.camera.up.clone().normalize();
    const ref = Math.abs(up.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const e1 = ref.sub(up.clone().multiplyScalar(ref.dot(up))).normalize();
    const e2 = new THREE.Vector3().crossVectors(up, e1);
    return { up, e1, e2 };
  }

  forward() {
    const { up, e1, e2 } = this.basis();
    return e1.multiplyScalar(Math.cos(this.pitch) * Math.cos(this.yaw))
      .add(e2.multiplyScalar(Math.cos(this.pitch) * Math.sin(this.yaw)))
      .add(up.multiplyScalar(Math.sin(this.pitch)));
  }

  sync() {
    const { up, e1, e2 } = this.basis();
    const f = new THREE.Vector3();
    this.camera.getWorldDirection(f);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, f.dot(up))));
    this.yaw = Math.atan2(f.dot(e2), f.dot(e1));
  }

  orient() { this.camera.lookAt(this.camera.position.clone().add(this.forward())); }

  /** @returns {boolean} true si la caméra a bougé */
  update(dt) {
    if (!this.enabled || !this.keys.size) return false;
    const k = (list) => list.some((x) => this.keys.has(x));
    const s = this.speed * (this.keys.has('shift') ? 3 : 1) * dt / 1000;
    const { up, e1, e2 } = this.basis();
    const h = e1.multiplyScalar(Math.cos(this.yaw)).add(e2.multiplyScalar(Math.sin(this.yaw)));
    const right = new THREE.Vector3().crossVectors(h, up);
    const move = new THREE.Vector3();
    if (k(KEYS.fwd)) move.add(h);
    if (k(KEYS.back)) move.sub(h);
    if (k(KEYS.right)) move.add(right);
    if (k(KEYS.left)) move.sub(right);
    if (k(KEYS.up)) move.add(up);
    if (k(KEYS.down)) move.sub(up);
    if (move.lengthSq()) this.camera.position.addScaledVector(move.normalize(), s);
    if (k(KEYS.turnL)) this.yaw += 1.6 * dt / 1000;
    if (k(KEYS.turnR)) this.yaw -= 1.6 * dt / 1000;
    this.orient();
    return true;
  }
}
