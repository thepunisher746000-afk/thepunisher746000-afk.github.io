// Impossible Battle Boss, version navigateur.
// Portage allégé du jeu C++/olcPixelGameEngine : mêmes constantes, même arène, même IA du boss
// (attaque de la zone où se trouve le joueur ou invocation de boules de feu), mêmes minions guidés par A*.
// Les sprites viennent d'un atlas (assets/ibb) ; les masques de frappe du bras sont précalculés.

import { tr } from './i18n.js';

const XM = 600, YM = 450, ROWS = 12, COLS = 15;
const XS = (XM / COLS) | 0, YS = (YM / ROWS) | 0;
const MAP = [
  [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
  [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
  [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
  [1,0,0,0,2,2,0,0,0,2,2,0,0,0,1],
  [1,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
  [1,3,3,0,0,0,0,0,0,0,0,0,3,3,1],
  [4,0,0,0,0,0,0,0,0,0,0,0,0,0,4],
  [4,0,0,2,2,2,0,0,0,2,2,2,0,0,4],
  [4,0,0,0,0,0,0,0,0,0,0,0,0,0,4],
  [4,0,0,0,0,0,0,0,0,0,0,0,0,0,4],
  [4,0,0,0,0,0,0,0,0,0,0,0,0,0,4],
  [1,3,3,3,3,3,0,0,0,3,3,3,3,3,3],
];
const ONEWAY = 3, LADDER = 4;
// Version web : joueur et boss 20 % plus lents que dans le jeu C++ (180 px/s, 0,1 s/frame), saut 20 % moins haut
// (hauteur v²/2g : 680 · √0,8 ≈ 608 px/s -> ~132 px au lieu de ~165).
const GRAVITY = 1400, MAX_FALL = 700, SPEED = 144, JUMP = 608, CLIMB = 110;
const SPAWN = { x: 120, y: 300 }, HP = 5, INVULN = 1.2, ATK_ACTIVE = 3;
const BOSS_FRAME = 0.125, BOSS_IDLE = 3.125, BOSS_HIT0 = 4, BOSS_HIT1 = 11;
const MINION_SPEED = 70, MAX_MINIONS = 3;
// hitbox du joueur dans le repère de la frame idle (69x83), pieds à y = 76
const AX = 30, AY = 76, HB = { l: AX - 18, t: 14, r: AX + 18, b: AY };

const tiles = [];
MAP.forEach((row, i) => row.forEach((v, j) => { if (v) tiles.push({ l: j * XS, t: i * YS, r: j * XS + XS, b: i * YS + YS, type: v }); }));
// Le sol couvre aussi les dents d'os blanches qui débordent sur la fosse (x 238-275 et 328-365 dans le décor)
tiles.push({ l: 6 * XS, t: 11 * YS, r: 276, b: 12 * YS, type: ONEWAY }, { l: 328, t: 11 * YS, r: 9 * XS, b: 12 * YS, type: ONEWAY });
const overlaps = (l, t, r, b, o) => l < o.r && r > o.l && t < o.b && b > o.t;
// Murs d'os (cases 4) = échelles : on grimpe en se collant contre eux. Le haut de l'échelle se prolonge d'une case
// pour pouvoir prendre pied sur la plateforme au-dessus.
const ladders = [];
for (let j = 0; j < COLS; j++) {
  const rows = MAP.map((r, i) => (r[j] === LADDER ? i : -1)).filter((i) => i >= 0);
  if (rows.length) ladders.push({ l: j * XS, r: j * XS + XS, top: Math.min(...rows) * YS - YS, bot: (Math.max(...rows) + 1) * YS });
}

export async function mountIBB(stage, onProgress) {
  const base = 'assets/ibb/';
  const meta = await (await fetch(base + 'atlas.json')).json();
  onProgress?.(20);
  let loaded = 0;
  const pages = await Promise.all(Array.from({ length: meta.pages }, (_, k) => new Promise((res, rej) => {
    const im = new Image(); im.onload = () => { onProgress?.(20 + (++loaded / meta.pages) * 80); res(im); }; im.onerror = rej;
    im.src = `${base}atlas${k}.png`;
  })));
  const F = meta.frames;
  const draw = (ctx, name, x = 0, y = 0) => {
    const f = F[name]; if (!f) return;
    ctx.drawImage(pages[f[0]], f[1], f[2], f[3], f[4], Math.round(x + f[5]), Math.round(y + f[6]), f[3], f[4]);
  };
  // masques de frappe : bits sur une grille de meta.cell px
  const hit = {};
  for (const a in meta.hit) for (const i in meta.hit[a]) {
    const bin = atob(meta.hit[a][i]); const m = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) m[k] = bin.charCodeAt(k);
    hit[`${a}_${i}`] = m;
  }
  const maskAt = (m, cx, cy) => { const k = cy * meta.gw + cx; return (m[k >> 3] >> (7 - (k & 7))) & 1; };

  // ── animations du joueur : décalage pour garder les pieds sur l'ancre, comme cPlayer ──
  const anim = {};
  const defAnim = (key, prefix, n) => {
    const frames = Array.from({ length: n }, (_, i) => `${prefix}${i}`);
    const f0 = F[frames[0]];
    const off = { x: AX - Math.floor((f0[5] + f0[5] + f0[3]) / 2), y: AY - (f0[6] + f0[4]) };
    anim[key] = { frames, off };
  };
  for (const s of ['right', 'left']) { defAnim(`idle_${s}`, `idle_${s}`, 5); defAnim(`walk_${s}`, `walk_${s}`, 8); defAnim(`atk_${s}`, `atk_${s}`, 9); }

  // ── DOM ──
  const cv = document.createElement('canvas'); cv.width = XM; cv.height = YM; cv.className = 'px ibb-canvas'; cv.tabIndex = 0;
  stage.appendChild(cv);
  const ctx = cv.getContext('2d'); ctx.imageSmoothingEnabled = false;
  const touch = document.createElement('div'); touch.className = 'ibb-touch';
  touch.innerHTML = '<button data-k="left">◀</button><button data-k="right">▶</button><span></span><button data-k="down">▼</button><button data-k="up">▲</button><button data-k="atk">⚔</button>';
  stage.appendChild(touch);

  // ── entrées : capturées seulement quand le jeu a le focus ──
  const held = new Set(); let jumpPressed = false, atkPressed = false;
  const KEYS = { arrowleft: 'left', q: 'left', a: 'left', arrowright: 'right', d: 'right',
    arrowup: 'up', z: 'up', w: 'up', arrowdown: 'down', s: 'down', ' ': 'jump', j: 'atk', x: 'atk', enter: 'restart', r: 'restart' };
  // ↑ / Z / W : saute, ou grimpe contre un mur d'os ; Espace : saute toujours (y compris depuis l'échelle)
  const press = (k) => { if (k === 'jump' || k === 'up') jumpPressed = true; else if (k === 'atk') atkPressed = true; else if (k === 'restart') { if (over) restart(); } held.add(k); };
  cv.addEventListener('keydown', (e) => { const k = KEYS[e.key.toLowerCase()]; if (!k) return; e.preventDefault(); if (!e.repeat) press(k); });
  cv.addEventListener('keyup', (e) => { const k = KEYS[e.key.toLowerCase()]; if (k) held.delete(k); });
  cv.addEventListener('blur', () => held.clear());
  cv.addEventListener('pointerdown', (e) => { cv.focus(); if (e.pointerType === 'mouse') { if (over) restart(); else atkPressed = true; } });
  touch.querySelectorAll('button').forEach((b) => {
    const k = b.dataset.k;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); if (over) { restart(); return; } press(k); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => held.delete(k));
  });

  // ── état ──
  const P = { x: 0, y: 0, vx: 0, vy: 0, hp: HP, right: true, atk: false, ground: false, climb: false, coyote: 1, inv: 0, st: 'idle_right', fc: 0, ft: 0 };
  const B = { st: 'idle', fc: 0, ft: 0, idle: 0, fire: 0, zone: 0 };
  let minions = [], time = 0, over = false, groundF = 0, groundT = 0;
  let best = +localStorage.getItem('ibb-best') || 0;
  cv.ibb = { P, B };   // accès de débogage depuis la console

  const pBox = () => ({ l: P.x + HB.l, t: P.y + HB.t, r: P.x + HB.r, b: P.y + HB.b });
  const pCenter = () => { const b = pBox(); return { x: (b.l + b.r) / 2, y: (b.t + b.b) / 2 }; };
  const pDraw = () => ({ x: P.x + anim[P.st].off.x, y: P.y + anim[P.st].off.y });
  const setP = (st) => { if (st !== P.st) { P.st = st; P.fc = 0; P.ft = 0; } };
  const respawn = () => { Object.assign(P, { x: SPAWN.x, y: SPAWN.y, vx: 0, vy: 0, ground: false, climb: false, coyote: 1, atk: false }); setP(P.right ? 'idle_right' : 'idle_left'); };
  const damage = (n) => { if (P.inv > 0 || P.hp <= 0) return; P.hp = Math.max(0, P.hp - n); P.inv = INVULN; };
  function restart() {
    minions = []; P.hp = HP; P.inv = 0; P.right = true; respawn();
    Object.assign(B, { st: 'idle', fc: 0, ft: 0, idle: 0 }); time = 0; over = false;
  }

  function attackBox() {
    if (!P.atk || P.fc < ATK_ACTIVE) return null;
    const a = anim[P.st], f = F[a.frames[P.fc % a.frames.length]], d = pDraw();
    return { l: d.x + f[5], t: d.y + f[6], r: d.x + f[5] + f[3], b: d.y + f[6] + f[4] };
  }

  // déplacement axe par axe contre la grille (PLATFORMARIO = traversable par dessous)
  function moveAndCollide(dt) {
    P.x += P.vx * dt;
    let b = pBox();
    for (const o of tiles) {
      if (o.type === ONEWAY || !overlaps(b.l, b.t + 0.5, b.r, b.b - 0.5, o)) continue;
      if (P.vx > 0) P.x -= b.r - o.l; else if (P.vx < 0) P.x += o.r - b.l;
      b = pBox();
    }
    P.x = Math.min(Math.max(P.x, -HB.l), XM - HB.r);
    const prevBottom = pBox().b;
    P.y += P.vy * dt; b = pBox(); P.ground = false;
    for (const o of tiles) {
      if (!overlaps(b.l + 0.5, b.t, b.r - 0.5, b.b, o)) continue;
      if (o.type === ONEWAY) {
        if (!P.climb && P.vy >= 0 && prevBottom <= o.t + 0.5) { P.y -= b.b - o.t; P.vy = 0; P.ground = true; }
      } else if (P.vy > 0) { P.y -= b.b - o.t; P.vy = 0; P.ground = true; }
      else if (P.vy < 0) { P.y += o.b - b.t; P.vy = 0; }
      b = pBox();
    }
    if (b.t < 0) { P.y -= b.t; P.vy = Math.max(P.vy, 0); }
  }

  function updatePlayer(dt) {
    if (P.inv > 0) P.inv -= dt;
    if (atkPressed && !P.atk) { P.atk = true; P.st = P.right ? 'atk_right' : 'atk_left'; P.fc = 0; P.ft = 0; }
    const l = held.has('left'), r = held.has('right');
    const ix = l && !r ? -1 : r && !l ? 1 : 0;
    if (!P.atk && ix) P.right = ix > 0;
    P.vx = ix * SPEED;
    // échelle touchée : hitbox collée au mur d'os (à 3 px près) et pieds dans la hauteur de l'échelle
    const up = held.has('up'), down = held.has('down');
    // (avec ↓, on peut aussi attraper l'échelle depuis la plateforme qui est à son sommet)
    const ladderAt = () => {
      const b = pBox(), eps = down ? -1 : 0.5;
      return ladders.find((L) => (b.l <= L.r + 3 && b.r >= L.l - 3) && b.b > L.top + eps && b.b - HB.b + HB.t < L.bot);
    };
    let L = ladderAt();
    if (L && (up || (down && pBox().b < L.bot - 1)) && !P.climb) P.climb = true;   // ↓ : pas quand on est déjà en bas
    if (!L) P.climb = false;
    if (P.climb) {
      if (jumpPressed && !held.has('up')) { P.climb = false; P.vy = -JUMP; }      // Espace : saut depuis l'échelle
      else { P.vy = up ? -CLIMB : down ? CLIMB : 0; P.vx *= 0.6; jumpPressed = false; }
    }
    // au sol = posé pendant l'un des sous-pas de la frame précédente, avec ~80 ms de tolérance
    if (jumpPressed && !P.climb && P.coyote < 0.08 && P.vy >= 0) { P.vy = -JUMP; P.ground = false; P.coyote = 1; }
    let grounded = false;
    for (let rem = Math.min(dt, 0.25); rem > 1e-6; rem -= 1 / 120) {
      const s = Math.min(rem, 1 / 120);
      if (!P.climb) P.vy = Math.min(P.vy + GRAVITY * s, MAX_FALL);
      moveAndCollide(s);
      grounded ||= P.ground;
      if (P.climb) {
        L = ladderAt();
        const b = pBox();
        if (!L) { P.climb = false; continue; }
        if (b.b <= L.top + 0.5 && P.vy < 0) { P.y += L.top - b.b; P.vy = 0; P.climb = false; }  // en haut : on prend pied
        else if (b.b >= L.bot && P.vy > 0) { P.y -= b.b - L.bot; P.vy = 0; P.climb = false; P.ground = true; grounded = true; } // en bas
      }
    }
    P.ground = grounded;
    P.coyote = grounded ? 0 : P.coyote + dt;
    if (pBox().t > YM) { damage(1); respawn(); }   // chute dans la fosse de lave
    const idleOrWalk = () => { if (!P.atk) setP(`${ix ? 'walk' : 'idle'}_${P.right ? 'right' : 'left'}`); };
    idleOrWalk();
    P.ft += dt;
    if (P.ft >= (P.atk ? 0.06 : 0.1)) {
      P.ft = 0; P.fc++;
      if (P.atk && P.fc >= anim[P.st].frames.length) { P.atk = false; P.fc = 0; idleOrWalk(); }
      else P.fc %= anim[P.st].frames.length;
    }
  }

  function updateBoss(dt) {
    B.ft += dt; B.idle += dt; B.fireT = (B.fireT || 0) + dt;
    if (B.ft >= BOSS_FRAME) { B.ft = 0; B.fc++; }
    if (B.fireT >= 0.1) { B.fireT = 0; B.fire = (B.fire + 1) % 6; }   // les flammes gardent leur rythme
    if (B.st === 'idle') {
      if (B.idle >= BOSS_IDLE) {
        B.idle = 0; B.fc = 0; B.ft = 0;
        if (Math.random() < 0.5) {
          B.st = 'spawn';
          if (minions.length < MAX_MINIONS) minions.push({ x: 285, y: 100, fc: 0, ft: 0, dest: null });
        } else {
          const c = pCenter();
          B.zone = (c.y < YM / 3 ? 0 : c.y < 2 * YM / 3 ? 1 : 2) * 2 + (c.x < XM / 2 ? 0 : 1);
          B.st = 'atk';
        }
      }
    } else if (B.fc >= (B.st === 'spawn' ? 6 : 13)) { B.st = 'idle'; B.idle = 0; B.fc = 0; }
  }

  function bossHits(b) {
    if (B.st !== 'atk' || B.fc < BOSS_HIT0 || B.fc > BOSS_HIT1) return false;
    const m = hit[`${B.zone}_${B.fc}`], c = meta.cell;
    const x0 = Math.max(0, Math.floor(b.l / c)), x1 = Math.min(meta.gw - 1, Math.floor((b.r - 1) / c));
    const y0 = Math.max(0, Math.floor(b.t / c)), y1 = Math.min(meta.gh - 1, Math.floor((b.b - 1) / c));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (maskAt(m, x, y)) return true;
    return false;
  }

  // A* 4-connexe sur la grille, renvoie la première case du chemin (comme pathfind.cpp)
  const cellOf = (p) => ({ x: Math.min(COLS - 1, Math.max(0, Math.floor(p.x / XS))), y: Math.min(ROWS - 1, Math.max(0, Math.floor(p.y / YS))) });
  function firstStep(s, g) {
    const N = ROWS * COLS, cost = new Float32Array(N).fill(1e9), par = new Int16Array(N).fill(-1), closed = new Uint8Array(N);
    const si = s.y * COLS + s.x, gi = g.y * COLS + g.x;
    if (si === gi) return s;
    const open = [[Math.abs(s.x - g.x) + Math.abs(s.y - g.y), si]]; cost[si] = 0;
    while (open.length) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (open[k][0] < open[bi][0]) bi = k;
      const [, cur] = open.splice(bi, 1)[0];
      if (closed[cur]) continue;
      if (cur === gi) { let c = gi; while (par[c] !== si) c = par[c]; return { x: c % COLS, y: (c / COLS) | 0 }; }
      closed[cur] = 1;
      const cx = cur % COLS, cy = (cur / COLS) | 0;
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
        const ni = ny * COLS + nx;
        if ((ni !== gi && MAP[ny][nx]) || closed[ni]) continue;
        if (cost[cur] + 1 < cost[ni]) { cost[ni] = cost[cur] + 1; par[ni] = cur; open.push([cost[ni] + Math.abs(nx - g.x) + Math.abs(ny - g.y), ni]); }
      }
    }
    return null;
  }

  const mBox = (m) => ({ l: m.x + 3, t: m.y + 4, r: m.x + 26, b: m.y + 26 });
  function updateMinions(dt) {
    const wpn = attackBox(), pb = pBox(), pc = pCenter();
    minions = minions.filter((m) => {
      m.ft += dt; if (m.ft >= 0.1) { m.ft = 0; m.fc = (m.fc + 1) % 4; }
      const b = mBox(m), c = { x: (b.l + b.r) / 2, y: (b.t + b.b) / 2 }, cell = cellOf(c);
      if (!m.dest || (m.dest.x === cell.x && m.dest.y === cell.y)) m.dest = firstStep(cell, cellOf(pc));
      const tgt = !m.dest || (m.dest.x === cell.x && m.dest.y === cell.y) ? pc : { x: m.dest.x * XS + XS / 2, y: m.dest.y * YS + YS / 2 };
      const dx = tgt.x - c.x, dy = tgt.y - c.y, d = Math.hypot(dx, dy);
      if (d > 0.5) { const s = Math.min(d, MINION_SPEED * dt); m.x += dx / d * s; m.y += dy / d * s; }
      const nb = mBox(m);
      if (wpn && overlaps(nb.l, nb.t, nb.r, nb.b, wpn)) return false;           // coupé au marteau
      if (overlaps(nb.l, nb.t, nb.r, nb.b, pb)) { damage(1); return false; }     // explose au contact
      return true;
    });
  }

  function render() {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, XM, YM);
    const bg = B.st === 'idle' ? 'idle' : B.st === 'spawn' ? `spawn${Math.min(B.fc, 5)}` : `a${B.zone}b${Math.min(B.fc, 12)}`;
    draw(ctx, 'body'); draw(ctx, `fire${B.fire}`); draw(ctx, bg);
    draw(ctx, 'arena'); draw(ctx, 'ground'); draw(ctx, `lava${groundF + 1}`);
    const blink = P.inv > 0 && ((time * 10) | 0) % 2 === 0;
    if (!blink || over) { const d = pDraw(), a = anim[P.st]; draw(ctx, a.frames[P.fc % a.frames.length], d.x, d.y); }
    if (B.st === 'atk') draw(ctx, `a${B.zone}f${Math.min(B.fc, 12)}`);
    for (const m of minions) draw(ctx, `minion${m.fc}`, m.x, m.y);
    // HUD
    for (let i = 0; i < HP; i++) {
      ctx.fillStyle = i < P.hp ? '#c0141f' : '#3a3440'; ctx.fillRect(10 + i * 16, 10, 12, 12);
      ctx.strokeStyle = '#efdcb8'; ctx.lineWidth = 2; ctx.strokeRect(10 + i * 16, 10, 12, 12);
    }
    ctx.font = '22px VT323, monospace'; ctx.textAlign = 'right'; ctx.fillStyle = '#efdcb8';
    ctx.fillText(`${time.toFixed(1)} s   ${tr('record', 'best')} ${best.toFixed(1)} s`, XM - 10, 24);
    if (over) {
      ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(0, 0, XM, YM); ctx.textAlign = 'center';
      ctx.font = '64px "Metal Mania", serif'; ctx.fillStyle = '#c0141f'; ctx.fillText('GAME OVER', XM / 2, YM / 2 - 30);
      ctx.font = '26px VT323, monospace'; ctx.fillStyle = '#efdcb8';
      ctx.fillText(tr(`Survie : ${time.toFixed(1)} s   (record : ${best.toFixed(1)} s)`,
        `Survived: ${time.toFixed(1)} s   (best: ${best.toFixed(1)} s)`), XM / 2, YM / 2 + 14);
      ctx.fillStyle = '#9a8f86'; ctx.fillText(tr('Clic, R ou Entrée pour rejouer', 'Click, R or Enter to play again'), XM / 2, YM / 2 + 44);
    } else if (document.activeElement !== cv && !touchMode) {
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, YM / 2 - 26, XM, 44); ctx.textAlign = 'center';
      ctx.font = '26px VT323, monospace'; ctx.fillStyle = '#f6c544';
      ctx.fillText(tr('Pause : cliquer dans le jeu pour reprendre', 'Paused: click in the game to resume'), XM / 2, YM / 2 + 4);
    }
  }

  const touchMode = matchMedia('(pointer: coarse)').matches;
  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(cv);
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const active = visible && (document.activeElement === cv || touchMode);
    if (active && !over) {
      time += dt;
      updatePlayer(dt); updateMinions(dt); updateBoss(dt);
      if (bossHits(pBox())) damage(1);
      if (P.hp <= 0) { over = true; if (time > best) { best = time; localStorage.setItem('ibb-best', best.toFixed(2)); } }
      groundT += dt; if (groundT >= 0.1) { groundT = 0; groundF = (groundF + 1) % 3; }
    }
    jumpPressed = atkPressed = false;
    if (visible) render();
    requestAnimationFrame(frame);
  }
  restart();
  cv.focus({ preventScroll: true });
  requestAnimationFrame(frame);
}
