// 조작: VR 두 손 · 컨트롤러 · 마우스 · 터치를 모두 "집기 → 옮기기 → 놓기"로 바꾼다.
// 수업 흐름(main.js)은 어떤 기기인지 몰라도 된다.
import * as THREE from 'three';
import { sound, wakeAudio } from './ui.js';

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
const m4 = new THREE.Matrix4(), box = new THREE.Box3(), ray = new THREE.Ray();
const NEAR = 0.07;      // 손끝이 이만큼 가까우면 바로 집힘(m)
const JOINTS = ['wrist',
  'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip',
  ...['index', 'middle', 'ring', 'pinky'].flatMap((f) => ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'].map((p) => `${f}-finger-${p}`))];
const BONES = JOINTS.flatMap((n, i) => (i === 0 ? [] : [[/metacarpal/.test(n) ? 0 : i - 1, i]]));

export class Input {
  constructor({ renderer, camera, rig, scene, ui }) {
    Object.assign(this, { renderer, camera, rig, scene, ui });
    this.items = new Set(); this.zones = []; this.onDrop = null; this.onGround = null; this.free = false; // free: 사방 둘러보기, onGround: 바닥·사람을 가리켰을 때
    this.yaw = 0; this.pitch = -0.1; this.mouse = null; this.hover = null;
    this.initMouse(); this.initXR();
  }
  clear() { for (const g of this.grabbers()) g.held = null; this.items.clear(); this.zones = []; this.onDrop = null; this.hover = null; }
  grabbers() { return [this.mouseGrab, ...this.xr]; }

  // item.userData: half(반크기), center, home/goal(ui 안 자리), onClick(단추) 또는 onTap(카드를 톡 눌렀을 때)
  add(item, home) {
    const u = item.userData;
    u.center = u.center || new THREE.Vector3();
    u.home = home.clone(); u.goal = home.clone(); u.enabled = true; u.glow = 0;
    item.position.copy(home); this.items.add(item); this.ui.add(item);
    return item;
  }
  remove(item) { this.items.delete(item); for (const g of this.grabbers()) if (g.held === item) g.held = null; }

  hit(worldRay) {
    let best = null, bd = 9;
    for (const it of this.items) {
      const u = it.userData; if (!u.enabled) continue;
      m4.copy(it.matrixWorld).invert(); ray.copy(worldRay).applyMatrix4(m4);
      box.min.copy(u.center).sub(u.half); box.max.copy(u.center).add(u.half);
      if (ray.intersectBox(box, v1)) { const d = v1.applyMatrix4(it.matrixWorld).distanceTo(worldRay.origin); if (d < bd) { bd = d; best = it; } }
    }
    return best && { item: best, dist: bd };
  }
  near(p) {
    let best = null, bd = NEAR;
    for (const it of this.items) {
      const u = it.userData; if (!u.enabled) continue;
      m4.copy(it.matrixWorld).invert(); v1.copy(p).applyMatrix4(m4);
      box.min.copy(u.center).sub(u.half); box.max.copy(u.center).add(u.half);
      const d = box.distanceToPoint(v1); if (d < bd) { bd = d; best = it; }
    }
    return best;
  }
  // 눈에서 볼 때 겹치거나 실제로 가까우면 놓을 자리로 본다(깊이를 맞추기 어려운 마우스 배려)
  zoneFor(item) {
    this.camera.getWorldPosition(v3);
    const c = v1.copy(item.userData.center).applyMatrix4(item.matrixWorld).clone();
    let best = null, bs = 1;
    for (const z of this.zones) {
      if (!z.enabled) continue;
      const w = z.mesh.getWorldPosition(v2);
      const near = c.distanceTo(w) / 0.14;
      const ang = c.clone().sub(v3).angleTo(w.clone().sub(v3)) / (z.angle || 0.16);
      const s = Math.min(near, ang); if (s < bs) { bs = s; best = z; }
    }
    return best;
  }
  toUI(p) { return this.ui.worldToLocal(p.clone()); }

  start(g, item) {
    const u = item.userData;
    if (u.onClick) { sound.pick(); u.onClick(); return; }
    for (const o of this.grabbers()) if (o.held === item) o.held = null; // 다른 손에서 옮겨 쥐기
    g.held = item; sound.pick(); if (u.onPick) u.onPick();
  }
  drop(g) {
    const it = g.held; g.held = null; if (!it || !this.items.has(it)) return;
    const z = this.zoneFor(it);
    if (z && this.onDrop) this.onDrop(it, z); else it.userData.goal.copy(it.userData.home);
  }

  // ---------- 마우스 · 터치 ----------
  initMouse() {
    const el = this.renderer.domElement, g = (this.mouseGrab = { held: null });
    const rc = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(), off = new THREE.Vector3();
    let down = null;
    const cast = (e) => {
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, this.camera); this.mouse = { ray: rc.ray.clone(), touch: e.pointerType === 'touch' };
      return rc.ray;
    };
    const drag = () => {
      if (!g.held) return;
      const p = this.mouse.ray.intersectPlane(plane, v1);
      if (p) g.held.userData.goal.copy(this.toUI(p.add(off)));
    };
    el.addEventListener('pointerdown', (e) => {
      if (this.renderer.xr.isPresenting || down) return;
      wakeAudio(); el.setPointerCapture(e.pointerId);
      const h = this.hit(cast(e)); down = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, look: !h };
      if (!h) return;
      this.start(g, h.item);
      if (g.held) {
        this.camera.getWorldDirection(v2); const w = h.item.getWorldPosition(new THREE.Vector3());
        plane.setFromNormalAndCoplanarPoint(v2.clone().negate(), w);
        const p = this.mouse.ray.intersectPlane(plane, v1); off.copy(w).sub(p || w).addScaledVector(v2, -0.03);
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (this.renderer.xr.isPresenting) return;
      cast(e);
      if (!down || e.pointerId !== down.id) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y; down.moved += Math.abs(dx) + Math.abs(dy); down.x = e.clientX; down.y = e.clientY;
      if (down.look) {
        const y = this.yaw + dx * 0.003; this.yaw = this.free ? y : THREE.MathUtils.clamp(y, -1.5, 1.5);
        this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.003, -0.8, 0.6);
      } else drag();
    });
    const up = (e) => {
      if (!down || e.pointerId !== down.id) return;
      const it = g.held, tap = down.moved < 8, look = down.look; down = null;
      if (look && tap && this.onGround && e.type === 'pointerup') { this.onGround(cast(e)); return; }
      if (it && tap && it.userData.onTap) { g.held = null; it.userData.goal.copy(it.userData.home); it.userData.onTap(); return; }
      if (it) { it.position.copy(it.userData.goal); it.updateWorldMatrix(true, true); }
      this.drop(g);
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => { if (!down) this.mouse = null; });
  }

  // ---------- VR: 손과 컨트롤러 ----------
  initXR() {
    const sph = new THREE.SphereGeometry(1, 10, 8), cyl = new THREE.CylinderGeometry(1, 1, 1, 8);
    this.xr = [0, 1].map((i) => {
      const ctrl = this.renderer.xr.getController(i), grip = this.renderer.xr.getControllerGrip(i), hand = this.renderer.xr.getHand(i);
      this.rig.add(ctrl, grip, hand);
      const skin = new THREE.MeshLambertMaterial({ color: 0xf2c9a5 });
      const beads = new THREE.InstancedMesh(sph, skin, JOINTS.length), bones = new THREE.InstancedMesh(cyl, skin, BONES.length);
      for (const m of [beads, bones]) { m.frustumCulled = false; m.visible = false; this.scene.add(m); }
      const stick = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.09, 4, 10), new THREE.MeshLambertMaterial({ color: 0x4a5a63 }));
      stick.rotation.x = Math.PI / 2; stick.visible = false; grip.add(stick);
      const line = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 1, 6).translate(0, 0.5, 0).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
      line.visible = false; this.scene.add(line);
      const g = { held: null, ctrl, grip, hand, beads, bones, stick, line, src: null, off: new THREE.Vector3(), dist: 0 };
      ctrl.addEventListener('connected', (e) => { g.src = e.data; });
      ctrl.addEventListener('disconnected', () => { g.src = null; if (g.held) this.drop(g); });
      ctrl.addEventListener('selectstart', () => {
        wakeAudio(); const p = this.point(g); if (!p) return;
        const n = this.near(p), h = n ? null : this.hit(this.pointRay(g)), it = n || h?.item;
        if (!it) { g.aim = !!this.onGround; return; } // 바닥이나 사람을 가리켰다가 놓으면 이동
        this.start(g, it);
        if (g.held) { g.dist = n ? 0 : h.dist; g.off.copy(it.getWorldPosition(v2)).sub(n ? p : this.pointRay(g).at(h.dist, v3)); }
      });
      ctrl.addEventListener('selectend', () => {
        if (g.aim) { g.aim = false; if (this.onGround) this.onGround(this.pointRay(g)); return; }
        if (g.held) this.drop(g); });
      return g;
    });
  }
  isHand(g) { return !!g.src?.hand && !!g.hand.joints?.['index-finger-tip']?.visible; }
  // 집는 점: 손이면 엄지와 검지 사이, 컨트롤러면 쥔 자리
  point(g) {
    if (this.isHand(g)) {
      const j = g.hand.joints; return j['index-finger-tip'].getWorldPosition(new THREE.Vector3()).lerp(j['thumb-tip'].getWorldPosition(v2), 0.5);
    }
    return g.src && !g.src.hand ? g.ctrl.getWorldPosition(new THREE.Vector3()) : null;
  }
  pointRay(g) {
    return new THREE.Ray(g.ctrl.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0, 0, -1).transformDirection(g.ctrl.matrixWorld));
  }
  // 지금 바닥을 가리키는 광선(이동할 자리 표시용)
  aimRay() {
    if (!this.onGround) return null;
    if (this.renderer.xr.isPresenting) { const g = this.xr.find((x) => x.aim); return g ? this.pointRay(g) : null; }
    return this.mouse && !this.mouse.touch && !this.hover ? this.mouse.ray : null;
  }
  drawHand(g) {
    const on = this.isHand(g); g.beads.visible = g.bones.visible = on; g.stick.visible = !!g.src && !g.src.hand;
    if (!on) return;
    const P = JOINTS.map((n) => { const j = g.hand.joints[n]; return j ? { p: j.getWorldPosition(new THREE.Vector3()), r: j.jointRadius || 0.008 } : null; });
    const q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    P.forEach((a, i) => { m4.compose(a ? a.p : v1.set(0, -9, 0), q.identity(), s.setScalar(a ? a.r : 0.001)); g.beads.setMatrixAt(i, m4); });
    BONES.forEach(([a, b], i) => {
      const A = P[a], B = P[b]; if (!A || !B) return;
      const d = B.p.clone().sub(A.p), L = d.length(), r = Math.min(A.r, B.r) * 0.95;
      m4.compose(A.p.clone().add(B.p).multiplyScalar(0.5), q.setFromUnitVectors(up, d.divideScalar(L || 1)), s.set(r, L, r)); g.bones.setMatrixAt(i, m4);
    });
    g.beads.instanceMatrix.needsUpdate = g.bones.instanceMatrix.needsUpdate = true;
  }

  update(dt) {
    const vr = this.renderer.xr.isPresenting; const hot = new Set();
    for (const g of this.xr) {
      if (!vr) { g.line.visible = g.beads.visible = g.bones.visible = false; continue; }
      this.drawHand(g); g.line.visible = false;
      const p = this.point(g); if (!p) continue;
      if (g.held) {
        const at = g.dist ? this.pointRay(g).at(g.dist, v3) : p;
        g.held.userData.goal.copy(this.toUI(at.clone().add(g.off))); continue;
      }
      const n = this.near(p); if (n) { hot.add(n); continue; }
      const r = this.pointRay(g), h = this.hit(r);
      if (h || g.aim) { if (h) hot.add(h.item); g.line.visible = true; g.line.position.copy(r.origin); g.line.lookAt(v1.copy(r.origin).sub(r.direction)); g.line.scale.z = h ? h.dist : 4; }
    }
    this.hover = null;
    if (!vr && this.mouse && !this.mouseGrab.held) { const h = this.hit(this.mouse.ray); if (h) { hot.add(h.item); this.hover = h; } }
    const k = 1 - Math.exp(-dt * 18), heldSet = new Set(this.grabbers().map((g) => g.held).filter(Boolean));
    for (const it of this.items) {
      const u = it.userData; it.position.lerp(u.goal, heldSet.has(it) ? 1 - Math.exp(-dt * 35) : k);
      const want = heldSet.has(it) ? 1.06 : hot.has(it) ? 1.05 : 1; u.glow += (want - u.glow) * k; it.scale.setScalar((u.base || 1) * (u.glow || 1));
    }
    const over = new Set([...heldSet].map((it) => this.zoneFor(it)).filter(Boolean));
    const t = performance.now() / 1000;
    for (const z of this.zones) {
      z.mesh.visible = z.enabled || !!z.keep;
      const want = over.has(z) ? 1.1 : heldSet.size && z.enabled ? 1 + Math.sin(t * 5) * 0.025 : 1;
      z.s = (z.s ?? 1) + (want - (z.s ?? 1)) * k; z.mesh.scale.setScalar(z.s);
    }
  }
}
