// 마을 직업인 가상 면담(시험판): 준비 → 면담 → 정리
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { JOBS, TEXT } from './data.js';
import { makePanel, makeCard, sound, wakeAudio } from './ui.js';
import { Input } from './input.js';
import { Talk, questionList, findQuestion, isRude, isHello, isConsent, isThanks } from './talk.js';

const EYE = 1.45, V = (x, y, z) => new THREE.Vector3(x, y, z), rad = THREE.MathUtils.degToRad;
// 다시 시작하면(epoch가 바뀌면) 기다리던 이전 흐름은 깨어나지 않는다
const $ = (id) => document.getElementById(id);
const wait = (ms) => { const e = epoch; return new Promise((r) => setTimeout(() => { if (e === epoch) r(); }, ms)); };
const INK = '#26323a', SOFT = '#5b6a72', PAPER = '#fffaf0', ACCENT = '#e2683c', TEAL = '#2f7d80';

// ---------- 기본 장면 ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor');
document.getElementById('stage').append(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xbfe3f2); scene.fog = new THREE.Fog(0xbfe3f2, 26, 60);
const rig = new THREE.Group(), ui = new THREE.Group(), camera = new THREE.PerspectiveCamera(62, 1, 0.05, 90);
camera.rotation.order = 'YXZ'; rig.add(camera); scene.add(rig, ui);
scene.add(new THREE.HemisphereLight(0xeaf6ff, 0xc9b58f, 1.9));
const sun = new THREE.DirectionalLight(0xfff0d2, 2.2); sun.position.set(-9, 16, 9); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 1, far: 45 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target); sun.target.position.set(0, 0, -5);
const fade = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfdf6e8, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false }));
fade.renderOrder = 999; fade.visible = false; camera.add(fade);

const input = new Input({ renderer, camera, rig, scene, ui });
const talk = new Talk();
const chars = {}, done = new Set(); let table = null, hands = null, lift = 0, station = { pos: V(0, 0, 0), yaw: 0 }, epoch = 0, stage = 'title', fadeTo = 0, talkUntil = 0, waveUntil = 0, current = null;

// ---------- 모델 ----------
const dirOf = (j) => V(Math.sin(rad(j.angle)), 0, -Math.cos(rad(j.angle)));
function lambert(root, shadow = true) {
  const seen = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const conv = (m) => { if (!seen.has(m)) seen.set(m, new THREE.MeshLambertMaterial({ color: m.color, map: m.map, vertexColors: m.vertexColors, emissive: m.emissive, emissiveIntensity: m.emissiveIntensity, side: m.side, transparent: m.transparent, opacity: m.opacity })); return seen.get(m); };
    o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
    o.castShadow = o.receiveShadow = shadow;
  });
}
function standInChar(j) {
  const g = new THREE.Group(), m = new THREE.MeshLambertMaterial({ color: j.color }), s = new THREE.MeshLambertMaterial({ color: 0xf2c9a5 });
  const mk = (n, geo, mat, x, y) => { const o = new THREE.Mesh(geo, mat); o.name = `CHAR_${j.id}_${n}`; o.position.set(x, y, 0); g.add(o); };
  mk('body', new THREE.CapsuleGeometry(0.22, 0.7, 4, 12).translate(0, 0.6, 0), m, 0, 0); mk('head', new THREE.SphereGeometry(0.2, 16, 12).translate(0, 0.2, 0), s, 0, 1.2);
  mk('armL', new THREE.CapsuleGeometry(0.06, 0.4, 4, 8).translate(0, -0.25, 0), m, 0.28, 1.1); mk('armR', new THREE.CapsuleGeometry(0.06, 0.4, 4, 8).translate(0, -0.25, 0), m, -0.28, 1.1);
  return g;
}
async function load() {
  const L = new GLTFLoader(), get = (u) => L.loadAsync(u).then((g) => g.scene).catch((e) => { console.warn('모델 없음', u, e.message); return null; });
  const [town, hg] = await Promise.all([get('./models/town.glb'), get('./models/hands.glb')]);
  if (town) lambert(town);
  table = town?.getObjectByName('TABLE') || new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.8, 0.4).translate(0, 0.4, 0), new THREE.MeshLambertMaterial({ color: 0xd9b27c }));
  table.removeFromParent(); table.position.set(0, 0, 0);
  for (const j of JOBS) {
    const root = town?.getObjectByName(`CHAR_${j.id}`) || standInChar(j); root.removeFromParent();
    const part = (n) => root.getObjectByName(`CHAR_${j.id}_${n}`);
    part('head').traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = false; }); // 모자 그늘이 얼굴을 가리지 않게
    root.position.copy(dirOf(j)).multiplyScalar(8.6); root.rotation.y = -rad(j.angle); scene.add(root);
    chars[j.id] = { root, head: part('head'), armL: part('armL'), armR: part('armR'), seed: Math.random() * 9 };
    const sign = makePanel(2.5, 0.48, { ppm: 260, order: 0 });
    sign.draw({ blocks: [{ t: j.place, size: 0.27, weight: 800, color: '#3b2f28' }] }); sign.material.depthWrite = false;
    sign.position.copy(dirOf(j)).multiplyScalar(10.66).setY(3.3); sign.rotation.y = -rad(j.angle); scene.add(sign);
  }
  if (town) scene.add(town);
  else { const f = new THREE.Mesh(new THREE.CircleGeometry(28, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xa9cf8a })); f.receiveShadow = true; scene.add(f); }
  if (hg) { lambert(hg, false); hands = { open: hg.getObjectByName('HAND_open'), grab: hg.getObjectByName('HAND_grab'), root: new THREE.Group() }; for (const h of [hands.open, hands.grab]) { h.removeFromParent(); h.position.set(0, 0, 0); hands.root.add(h); } scene.add(hands.root); }
  renderer.shadowMap.needsUpdate = true;
}

// ---------- 자리 · 화면 전환 ----------
function placeRig() {
  ui.position.copy(station.pos).setY(lift); ui.rotation.y = station.yaw;
  if (!renderer.xr.isPresenting) { rig.position.copy(station.pos); rig.rotation.y = station.yaw; camera.position.set(0, EYE, 0); rig.updateMatrixWorld(true); return; }
  // VR: 지금 머리 자리와 보는 쪽이 정면이 되게 맞춘다
  const f = V(0, 0, -1).applyQuaternion(camera.quaternion), yaw = Math.atan2(-f.x, -f.z);
  rig.rotation.y = station.yaw - yaw;
  rig.position.copy(station.pos).sub(V(camera.position.x, 0, camera.position.z).applyAxisAngle(V(0, 1, 0), rig.rotation.y));
}
function recenter() { lift = renderer.xr.isPresenting ? THREE.MathUtils.clamp(camera.position.y - EYE, -0.5, 0.35) : 0; placeRig(); if (tableObj) tableObj.scale.y = (0.96 + lift) / 0.8, tableObj.position.y = -lift; if (bubble) bubble.position.y = 1.93 - lift; }
async function go(pos, yaw) { fadeTo = 1; fade.visible = true; await wait(380); clearUI(); station = { pos, yaw }; input.yaw = 0; input.pitch = -0.17; recenter(); }
const fadeIn = () => { fadeTo = 0; };

let tableObj = null, bubble = null, guide = null;
function clearUI() { talk.show(false); talk.onText = talk.onLive = null; input.clear(); input.free = false; input.onGround = null; tableObj = bubble = guide = null; for (const c of [...ui.children]) c.free ? c.free() : c.removeFromParent(); }
function put(mesh, x, y, z) { mesh.position.set(x, y, z); ui.add(mesh); return mesh; }
function setTable() { tableObj = table.clone(true); tableObj.position.set(0, -lift, -0.72); tableObj.scale.y = (0.96 + lift) / 0.8; ui.add(tableObj); }
function say(tag, text) {
  if (!guide) guide = put(makePanel(1.0, 0.2, { ppm: 1100 }), 0, 1.71, -1.1);
  guide.draw({ bg: '#26323a', blocks: [{ t: tag, size: 0.026, weight: 700, color: '#ffd27a' }, { t: text, size: 0.043, weight: 800, color: '#ffffff', gap: 0.004 }] });
}
function button(text, x, y, z, fn, { w = 0.34, h = 0.085, bg = ACCENT, size = 0.032 } = {}) {
  const c = makeCard(w, h, { bg, radius: 0.03, blocks: [{ t: text, size, weight: 800, color: '#fff' }] }, bg);
  c.userData.onClick = fn; return input.add(c, V(x, y, z));
}
function card(text, color, tag, w = 0.21, h = 0.125) {
  const blocks = tag ? [{ t: tag, size: 0.0135, weight: 800, color }] : [];
  return makeCard(w, h, { bg: PAPER, border: color, line: 0.0035, blocks: [...blocks, { t: text, size: 0.0205, weight: 700, color: INK, gap: tag ? 0.003 : 0 }] }, color);
}
function zone(mesh, x, y, z, extra = {}) { put(mesh, x, y, z); const zn = { mesh, enabled: true, ...extra }; input.zones.push(zn); return zn; }
function sideMenu() {
  if (!renderer.xr.isPresenting) return;
  const a = button('정면 맞추기', -0.62, 1.3, -0.45, recenter, { w: 0.19, h: 0.055, bg: '#5b6a72', size: 0.021 }), b = button('처음으로', -0.62, 1.22, -0.45, start, { w: 0.19, h: 0.055, bg: '#5b6a72', size: 0.021 });
  a.rotation.y = b.rotation.y = 0.9;
}
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [a[i], a[k]] = [a[k], a[i]]; } return a; };

// ---------- 마을을 걸어 다니며 만날 사람 찾기 ----------
const REACH = 7.4, NEAR = 3.1; // 걸을 수 있는 광장 반지름, 말을 걸 수 있는 거리(m)
const keys = new Set(); let walkTo = null, turnTo = null, snapReady = true;
const marker = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.3, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xe2683c, transparent: true, opacity: 0.85, depthWrite: false }));
marker.visible = false; scene.add(marker);
const headPos = () => camera.getWorldPosition(V(0, 0, 0)).setY(0);
const spotOf = (j) => dirOf(j).multiplyScalar(6.6);
// 가리킨 곳: 사람이면 그 앞자리, 바닥이면 그 자리
function aimAt(ray) {
  for (const j of JOBS) { const c = chars[j.id].root.position; if (ray.distanceSqToSegment(V(c.x, 0.2, c.z), V(c.x, 1.6, c.z)) < 0.12) return { pos: spotOf(j), job: j }; }
  const p = ray.intersectPlane(new THREE.Plane(V(0, 1, 0), 0), V(0, 0, 0));
  return p && p.length() < 11 ? { pos: p.clampLength(0, REACH) } : null;
}
function travel(ray) {
  const a = aimAt(ray); if (!a) return; sound.pick();
  if (renderer.xr.isPresenting) { rig.position.add(a.pos.clone().sub(headPos())); rig.position.y = 0; rig.updateMatrixWorld(true); fade.material.opacity = 1; fade.visible = true; fadeTo = 0; }
  else { walkTo = a.pos; turnTo = a.job ? -rad(a.job.angle) : null; }
}
addEventListener('keydown', (e) => { if (/^(Key[WASD]|Arrow)/.test(e.code) && stage === 'walk') { keys.add(e.code); e.preventDefault(); } });
addEventListener('keyup', (e) => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
function walkStep(dt) {
  marker.visible = false; if (stage !== 'walk') return;
  const on = (...c) => c.some((k) => keys.has(k)); let x = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft'), z = on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp'), speed = 2.6;
  if (renderer.xr.isPresenting) {
    speed = 1.7;
    for (const g of input.xr) {
      const ax = g.src?.hand ? null : g.src?.gamepad?.axes; if (!ax || ax.length < 4) continue;
      if (g.src.handedness === 'left') { if (Math.hypot(ax[2], ax[3]) > 0.2) { x = ax[2]; z = ax[3]; } }
      else if (Math.abs(ax[2]) < 0.3) snapReady = true;
      else if (Math.abs(ax[2]) > 0.7 && snapReady) { snapReady = false; const h = headPos(); rig.rotation.y -= Math.sign(ax[2]) * Math.PI / 6; rig.updateMatrixWorld(true); rig.position.add(h.sub(headPos())); }
    }
  }
  const step = V(0, 0, 0), h = headPos();
  if (x || z) {
    walkTo = turnTo = null; const f = camera.getWorldDirection(V(0, 0, 0)).setY(0).normalize();
    step.addScaledVector(f, -z).add(V(-f.z, 0, f.x).multiplyScalar(x)).clampLength(0, 1).multiplyScalar(speed * dt);
  } else if (walkTo) { step.copy(walkTo).sub(h); if (step.length() < 0.03) walkTo = null; step.clampLength(0, speed * 1.2 * dt); }
  if (step.lengthSq()) { const to = h.clone().add(step); if (to.length() > REACH && to.length() > h.length()) to.clampLength(0, REACH); rig.position.add(to.sub(h)); rig.updateMatrixWorld(true); }
  if (turnTo !== null) { const d = Math.atan2(Math.sin(turnTo - input.yaw), Math.cos(turnTo - input.yaw)); input.yaw += d * (1 - Math.exp(-dt * 4)); if (Math.abs(d) < 0.01) turnTo = null; }
  const r = input.aimRay(), a = r && aimAt(r); if (a) { marker.visible = true; marker.position.copy(a.pos).setY(0.04); }
}
async function findPerson() {
  await go(V(0, 0, 0), 0); ui.position.set(0, 0, 0); ui.rotation.y = 0; input.pitch = -0.06; current = null; keys.clear(); walkTo = turnTo = null;
  const board = put(makePanel(2.5, 0.52, { ppm: 480 }), 0, 2.45, -3.7), left = JOBS.length - done.size;
  board.draw({ bg: '#26323a', radius: 0.06, pad: 0.05, blocks: [{ t: '마을 둘러보기', size: 0.075, weight: 700, color: '#ffd27a' }, { t: !done.size ? '만나고 싶은 분을 찾아가 말을 걸어 보세요.' : left ? `아직 만나지 않은 분이 ${left}명 있어요.` : '모두 만났어요. 다시 찾아가도 좋아요.', size: 0.115, weight: 800, color: '#fff' }] });
  stage = 'walk'; input.free = true; input.onGround = travel; fadeIn();
  const j = await new Promise((ok) => {
    for (const j of JOBS) {
      const p = chars[j.id].root.position, tag = put(makePanel(0.62, 0.17, { ppm: 700 }), p.x, 1.86, p.z);
      tag.draw({ bg: PAPER, border: j.color, line: 0.009, radius: 0.05, blocks: [{ t: j.name + (done.has(j.id) ? ' ✓' : ''), size: 0.085, weight: 800 }] });
      const at = dirOf(j).multiplyScalar(8.0), b = button('말 걸기', at.x, 1.12, at.z, () => ok(j), { w: 0.52, h: 0.17, size: 0.075 });
      Object.assign(b.userData, { talk: j, tag, enabled: false }); b.visible = false;
    }
  });
  stage = 'meet'; input.onGround = null; keys.clear(); walkTo = null; current = j.id; waveUntil = performance.now() + 2200; talkUntil = performance.now() + 2200; sound.talk();
  for (const b of input.items) { b.userData.enabled = false; b.visible = false; if (b.userData.talk === j) b.userData.tag.visible = false; }
  const p = chars[j.id].root.position, say1 = put(makePanel(1.5, 0.3, { ppm: 700 }), p.x, 1.98, p.z); say1.lookAt(headPos().setY(1.98));
  say1.draw({ bg: '#fff', border: j.color, radius: 0.06, line: 0.012, pad: 0.04, blocks: [{ t: '저를 찾아왔군요! 궁금한 점을 먼저 정리해 볼까요?', size: 0.075, weight: 700 }] });
  await wait(2600); return j;
}
// 가까이 가면 '말 걸기'가 나타나고, 그 사람이 나를 바라본다
function villagers(dt) {
  const h = headPos(), k = 1 - Math.exp(-dt * 5);
  for (const j of JOBS) {
    const c = chars[j.id]; if (!c) continue; const p = c.root.position, near = stage === 'walk' && h.distanceTo(p) < NEAR;
    const want = near || (stage === 'meet' && current === j.id) ? Math.atan2(h.x - p.x, h.z - p.z) : -rad(j.angle), d = want - c.root.rotation.y;
    c.root.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * k;
  }
  if (stage !== 'walk') return;
  for (const b of input.items) { const j = b.userData.talk; if (!j) continue; const far = h.distanceTo(chars[j.id].root.position), near = far < NEAR; const k2 = THREE.MathUtils.clamp(far / 3.2, 1, 2.2); b.userData.tag.scale.setScalar(k2); b.userData.tag.position.y = 1.78 + 0.085 * k2; // 멀수록 이름표를 키운다
    b.userData.enabled = b.visible = near; b.rotation.y = b.userData.tag.rotation.y = Math.atan2(h.x - b.position.x, h.z - b.position.z); }
}

// ---------- 1 준비: 질문 셋 고르기 ----------
async function chooseQuestions(j) {
  await go(spotOf(j), -rad(j.angle)); stage = 'questions'; current = null; setTable(); sideMenu();
  const base = `면담 목적: ${j.name}의 일과 보람 알아보기`; say('1 준비 · 질문 고르기', `${j.name}에게 물어볼 질문을 세 개 골라 보세요.`);
  const goal = put(makePanel(0.8, 0.05), 0, 1.56, -0.95); goal.draw({ bg: '#fffaf0', pad: 0.004, blocks: [{ t: base, size: 0.029, weight: 700, color: TEAL }] });
  const slots = [0, 1, 2].map((i) => {
    const p = makePanel(0.27, 0.165); p.draw({ bg: 'rgba(255,250,240,.7)', border: TEAL, dash: true, blocks: [{ t: `${i + 1}번 질문`, size: 0.026, color: TEAL, weight: 800 }] });
    return zone(p, (i - 1) * 0.3, 1.435, -0.88, { angle: 0.15, keep: true, card: null });
  });
  fadeIn();
  return new Promise((ok) => {
    let goBtn = null;
    const refresh = () => {
      slots.forEach((s) => { s.enabled = !s.card; });
      const full = slots.every((s) => s.card);
      if (full && !goBtn) { goBtn = button('면담하러 가기', 0, 1.3, -0.72, () => ok(slots.map((s) => s.card.userData.q))); say('1 준비 · 질문 고르기', '질문을 다 골랐어요. 바꾸고 싶으면 다시 꺼내도 돼요.'); }
      if (!full && goBtn) { input.remove(goBtn); goBtn.free(); goBtn = null; }
    };
    const place = (c, s) => {
      const u = c.userData;
      if (u.bad) { sound.no(); u.goal.copy(u.home); say('1 준비 · 질문 고르기', j.bad.why); return; }
      if (s.card && s.card !== c) return; for (const o of slots) if (o.card === c) o.card = null;
      s.card = c; u.goal.copy(s.mesh.position).add(V(0, 0, 0.03)); sound.place(); refresh();
      if (!slots.every((x) => x.card)) say('1 준비 · 질문 고르기', `좋아요. ${slots.filter((x) => !x.card).length}개 더 골라 보세요.`);
    };
    const back = (c) => { const s = slots.find((x) => x.card === c); if (s) { s.card = null; refresh(); } };
    shuffle([...j.qs, { ...j.bad, bad: true }]).forEach((q, i) => {
      const c = card(q.q, j.color); Object.assign(c.userData, { q, bad: !!q.bad });
      c.userData.onPick = () => { c.userData.from = slots.some((x) => x.card === c); back(c); }; // 칸에서 꺼냈는지 기억
      c.userData.onTap = () => { const s = slots.find((x) => !x.card); if (c.userData.from) { c.userData.goal.copy(c.userData.home); return; } if (s) place(c, s); };
      const top = i < 3; input.add(c, V(top ? (i - 1) * 0.23 : (i - 3.5) * 0.23, top ? 1.19 : 1.05, top ? -0.66 : -0.62)); c.rotation.x = -0.25;
    });
    input.onDrop = (c, s) => place(c, s);
  });
}

// ---------- 2 면담 ----------
function speak(j, q, a) {
  const tall = 0.42;
  if (!bubble) bubble = put(makePanel(1.6, tall, { ppm: 700 }), 0, 1.93 - lift, -1.85);
  bubble.draw({ bg: '#ffffff', border: j.color, radius: 0.06, line: 0.012, pad: 0.05, blocks: [{ t: q || j.name, size: 0.05, weight: 700, color: q ? SOFT : j.color }, { t: a, size: 0.078, weight: 700, color: INK, gap: 0.012 }] });
  talkUntil = performance.now() + Math.min(6500, 1500 + a.length * 75); sound.talk();
}
async function interview(j, qs) {
  await go(dirOf(j).multiplyScalar(6.6), -rad(j.angle)); stage = 'interview'; current = j.id; setTable(); sideMenu(); fadeIn();
  const zn = { enabled: false }; // 지금 질문을 받을 수 있는지
  const tip = put(makePanel(0.86, 0.06), 0, 1.05, -0.56); tip.rotation.x = -0.5;
  tip.visible = renderer.xr.isPresenting; talk.vr = renderer.xr.isPresenting; talk.show(true); talk.ready(false);
  const hint = (t) => { talk.note(t); drawTip(t); };
  const drawTip = (t) => tip.draw({ bg: 'rgba(38,50,58,.9)', blocks: [{ t, size: 0.03, weight: 700, color: '#fff' }] });
  talk.onLive = drawTip; talk.list = questionList(j, Object.values(TEXT).map((t) => t.q));
  // VR 안에서는 말하기·키보드 단추를 오른쪽에 둔다
  const vrBtns = [];
  if (talk.vr) {
    if (talk.canHear) vrBtns.push(button('말하기', 0.6, 1.3, -0.5, () => talk.listen(), { w: 0.22, h: 0.075, bg: '#2b6f72', size: 0.028 }));
    if (renderer.xr.getSession().isSystemKeyboardSupported) vrBtns.push(button('키보드로 묻기', 0.6, 1.2, -0.5, () => { talk.type(); hint('키보드로 질문을 쓰고 완료를 눌러 보세요.'); }, { w: 0.22, h: 0.075, bg: '#2b6f72', size: 0.026 }));
    for (const b of vrBtns) b.rotation.y = -0.85;
  }
  const mute = talk.vr && !vrBtns.length; // 마이크도 키보드도 없는 헤드셋에서만 카드를 눌러 묻는다
  const again = (t, h) => { speak(j, t, h); };
  // 말이나 글을 카드와 연결한다. 준비한 질문이 아니어도 아는 내용이면 답하고, 모르면 다시 묻도록 돕는다
  const hear = (t, cs) => {
    if (!zn.enabled) return; const by = (f) => cs.find((c) => f(c.userData.o)), only = cs.length === 1 && cs[0].userData.o;
    if (isRude(t)) { sound.no(); again(t, '음, 그건 대답하기가 조금 어렵네요. 다른 질문을 해 줄래요?'); hint('상대가 불편하지 않을 질문으로 바꾸어 볼까요?'); return; }
    if (only?.t === TEXT.greet) { if (isHello(t)) cs[0].userData.give(t); else { sound.no(); hint('먼저 “안녕하세요?”라고 인사하고 찾아온 까닭을 말해 볼까요?'); } return; }
    if (only?.t === TEXT.consent) { if (isConsent(t)) cs[0].userData.give(t); else { sound.no(); hint('질문하기 전에 “녹음해도 될까요?”라고 여쭈어볼까요?'); } return; }
    const boost = new Set(cs.map((c) => c.userData.o.q || c.userData.o.follow).filter(Boolean)), m = findQuestion(t, j, boost);
    if (m) {
      const c = by((o) => o.q === m.c || o.follow === m.c); if (c) { c.userData.give(t); return; }
      again(t, m.c.a); hint('좋은 질문이에요. 준비한 질문도 이어서 여쭈어보세요.'); return;
    }
    if (isThanks(t)) { const c = by((o) => o.t === TEXT.thanks); if (c) c.userData.give(t); else { again(t, '저도 고마워요. 더 궁금한 점이 있나요?'); hint('아직 여쭈어보지 않은 질문이 남아 있어요.'); } return; }
    if (isHello(t)) { again(t, '네, 반가워요. 궁금한 점을 물어보세요.'); return; }
    sound.no(); again(t, '제가 잘 알아듣지 못했어요. 다른 말로 다시 물어봐 줄래요?'); hint('카드에 적힌 질문을 참고해 말하거나 써 보세요.');
  };
  const hand1 = (list) => new Promise((ok) => {
    const cs = list.map((o, i) => {
      const c = card(o.t.q, o.color || j.color, o.t.tag), n = list.length; c.rotation.x = -0.2; c.rotation.y = -(i - (n - 1) / 2) * 0.16;
      const give = async (said) => {
        if (!zn.enabled) return; zn.enabled = false; talk.ready(false); o.said = said; for (const it of cs) it.userData.enabled = false; sound.place(); c.userData.goal.y += 0.09;
        await wait(420); for (const x of cs) { input.remove(x); x.free(); } ok(o);
      };
      c.userData.o = o; c.userData.give = give; c.userData.onClick = () => { if (mute) give(); else hint('이 질문을 직접 말하거나 글로 써서 물어보세요.'); }; return input.add(c, V((i - (n - 1) / 2) * 0.225, 1.2, -0.62));
    });
    zn.enabled = true; talk.onText = (t) => hear(t, cs); talk.ready(true);
  });
  hint('먼저 인사하고 찾아온 까닭을 말해 보세요.');
  await wait(400); const g1 = await hand1([{ t: TEXT.greet, color: TEAL }]); waveUntil = performance.now() + 2200; speak(j, g1.said || '', j.hello); await wait(1500);
  hint('녹음하기 전에는 상대에게 허락을 구해요.'); const g2 = await hand1([{ t: TEXT.consent, color: TEAL }]); speak(j, g2.said || TEXT.consent.q, j.consent); await wait(1500);
  let left = [...qs], more = null; const asked = [];
  while (left.length || more) {
    hint(more ? '더 궁금한 점을 여쭙거나 다음 질문을 골라 물어보세요.' : '질문 하나를 골라 말하거나 글로 써서 물어보세요.');
    const list = left.map((q) => ({ t: { q: q.q }, q }));
    if (more) list.unshift({ t: { q: more.q, tag: '더 여쭤보기' }, color: '#8a5fb0', follow: more });
    if (!left.length) list.push({ t: TEXT.thanks, color: TEAL, end: true });
    const o = await hand1(list); if (o.end) { more = null; break; }
    if (o.follow) { speak(j, o.said || o.follow.q, o.follow.a); const e = asked.at(-1); e.more = o.follow; more = null; }
    else { speak(j, o.said || o.q.q, o.q.a); asked.push({ q: o.q }); left = left.filter((x) => x !== o.q); more = o.q.more; }
    await wait(1800);
    if (!left.length && !more) { hint('면담을 마치며 고마운 마음을 전해 보세요.'); await hand1([{ t: TEXT.thanks, color: TEAL }]); break; }
  }
  waveUntil = performance.now() + 2500; speak(j, TEXT.thanks.q, j.bye); hint('인사까지 잘 마쳤어요. 들은 내용을 정리해 볼까요?'); zn.enabled = false; talk.ready(false);
  for (const b of vrBtns) { input.remove(b); b.free(); }
  await new Promise((ok) => button('정리하러 가기', 0, 1.2, -0.62, ok));
  return asked;
}

// ---------- 3 정리 ----------
async function organize(j, asked) {
  await go(V(0, 0, 0), 0); stage = 'organize'; current = null; setTable(); sideMenu();
  say('3 정리 · 들은 내용 떠올리기', '질문에 알맞은 답을 찾아 아래 칸에 놓아 보세요.');
  asked.forEach((e, i) => {
    const h = put(makePanel(0.29, 0.1), (i - 1) * 0.31, 1.545, -0.88); h.draw({ bg: j.color, blocks: [{ t: e.q.q, size: 0.024, weight: 800, color: '#fff' }] });
    const s = makePanel(0.27, 0.165); s.draw({ bg: 'rgba(255,250,240,.7)', border: TEAL, dash: true, blocks: [{ t: '답 놓기', size: 0.026, weight: 800, color: TEAL }] });
    zone(s, (i - 1) * 0.31, 1.4, -0.88, { angle: 0.16, keep: true, e });
  });
  fadeIn();
  await new Promise((ok) => {
    let n = 0;
    shuffle(asked).forEach((e, i) => {
      const c = card(e.q.sum, TEAL); c.userData.e = e; c.rotation.x = -0.25;
      c.userData.onTap = () => say('3 정리 · 들은 내용 떠올리기', '카드를 끌어서 알맞은 질문 아래에 놓아 보세요.');
      input.add(c, V((i - 1) * 0.24, 1.13, -0.62));
    });
    input.onDrop = (c, z) => {
      if (c.userData.e !== z.e) { sound.no(); c.userData.goal.copy(c.userData.home); say('3 정리 · 들은 내용 떠올리기', '어떤 질문에 한 말이었는지 다시 떠올려 볼까요?'); return; }
      z.enabled = false; c.userData.enabled = false; c.userData.goal.copy(z.mesh.position).add(V(0, 0, 0.03)); sound.place();
      if (++n === asked.length) wait(900).then(ok); else say('3 정리 · 들은 내용 떠올리기', '맞아요. 나머지도 찾아보세요.');
    };
  });
  await go(V(0, 0, 0), 0); stage = 'record'; done.add(j.id); setTable(); sideMenu(); sound.done();
  say('3 정리 · 면담 기록', '새롭게 알게 된 점을 친구와 이야기해 보세요.');
  const rec = put(makePanel(0.98, 0.42, { ppm: 1100 }), 0, 1.38, -1.0);
  rec.draw({ bg: PAPER, border: j.color, pad: 0.03, align: 'left', blocks: [
    { t: `${j.name} 면담 기록`, size: 0.036, weight: 800, color: j.color, align: 'center' },
    ...asked.flatMap((e) => [{ t: '질문  ' + e.q.q, size: 0.0265, weight: 700, color: SOFT, gap: 0.01 }, { t: '답변  ' + e.q.sum, size: 0.0325, weight: 800 }])
  ] });
  fadeIn();
  await new Promise((ok) => {
    const more = done.size < JOBS.length;
    button(more ? '다른 분 만나기' : '다시 만나 보기', 0, 1.13, -0.68, ok);
  });
}

// ---------- 처음부터 끝까지 ----------
async function start() {
  const me = ++epoch, live = (x) => (me === epoch ? x : new Promise(() => {})); // 다시 시작하면 이전 흐름은 멈춘다
  for (;;) {
    const j = await live(await findPerson()); const qs = await live(await chooseQuestions(j));
    const asked = await live(await interview(j, qs)); await live(await organize(j, asked)); await live(0);
  }
}

// ---------- 매 장면 ----------
const clock = new THREE.Clock(); let xrFrames = -1;
function animate() {
  const dt = Math.min(clock.getDelta(), 0.05), now = performance.now(), t = now / 1000;
  if (renderer.xr.isPresenting) { if (xrFrames >= 0 && ++xrFrames === 12) { xrFrames = -1; recenter(); start(); } }
  else { camera.rotation.set(input.pitch, input.yaw, 0); if (stage === 'title') { rig.rotation.y = Math.sin(t * 0.12) * 0.5; } }
  walkStep(dt); villagers(dt); input.update(dt); $('tip').hidden = stage !== 'walk';
  for (const j of JOBS) {
    const c = chars[j.id]; if (!c?.head) continue; const s = t + c.seed, me = current === j.id, talk = me && now < talkUntil, wave = me && now < waveUntil, k = 1 - Math.exp(-dt * 8);
    const to = (o, x, z) => { if (!o) return; o.rotation.x += (x - o.rotation.x) * k; o.rotation.z += (z - o.rotation.z) * k; };
    to(c.head, talk ? Math.sin(s * 5) * 0.05 : Math.sin(s * 1.3) * 0.02, talk ? Math.sin(s * 2.1) * 0.05 : Math.sin(s * 0.9) * 0.03);
    to(c.armR, wave ? 0 : talk ? -0.75 + Math.sin(s * 3.2) * 0.22 : Math.sin(s * 1.3) * 0.03, wave ? -2.5 + Math.sin(s * 9) * 0.28 : talk ? -0.12 : -0.04);
    to(c.armL, talk ? -0.3 + Math.sin(s * 2.6) * 0.1 : -Math.sin(s * 1.3) * 0.03, 0.04);
  }
  if (hands) {
    const show = !renderer.xr.isPresenting && input.mouse && !input.mouse.touch && stage !== 'title'; hands.root.visible = !!show; renderer.domElement.style.cursor = show ? 'none' : '';
    if (show) {
      const held = input.mouseGrab.held; hands.open.visible = !held; hands.grab.visible = !!held;
      if (held) { const u = held.userData; hands.root.position.copy(V(u.half.x * 0.55, u.center.y - u.half.y * 0.75, 0.015).applyMatrix4(held.matrixWorld)); }
      else hands.root.position.copy(input.mouse.ray.at(input.hover ? input.hover.dist - 0.015 : 0.62, V(0, 0, 0)));
      camera.getWorldQuaternion(hands.root.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(1.0, 0.25, 0.25))); hands.root.scale.setScalar(0.62);
    }
  }
  if (fade.visible) { const m = fade.material; m.opacity += Math.sign(fadeTo - m.opacity) * Math.min(Math.abs(fadeTo - m.opacity), dt * 3.2); if (!fadeTo && m.opacity <= 0.001) fade.visible = false; }
  renderer.render(scene, camera);
}
function resize() {
  if (renderer.xr.isPresenting) return;
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h); camera.aspect = w / h;
  camera.fov = Math.min(100, Math.max(62, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(rad(37)) / camera.aspect)))); camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// ---------- 첫 화면 ----------
const enter = () => { $('title').hidden = true; $('bar').hidden = false; };
$('play').onclick = () => { wakeAudio(); enter(); start(); };
// 말하기 준비: 마이크 허락을 미리 받고(VR 안에서는 허락 창을 누르기 어렵다) 인식 모델을 받아 둔다
$('voice').onclick = async () => {
  const b = $('voice'); b.disabled = true;
  try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); } catch { b.disabled = false; b.textContent = '마이크를 허락하고 다시 누르기'; return; }
  try { await talk.prepare((t) => { b.textContent = t; }); b.textContent = '말하기 준비 완료'; } catch { b.disabled = false; b.textContent = '준비 실패, 다시 누르기'; }
};
$('home').onclick = () => start();
$('vr').onclick = async () => {
  wakeAudio();
  try {
    const s = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'], optionalFeatures: ['hand-tracking'] });
    s.addEventListener('end', () => { epoch++; lift = 0; stage = 'title'; clearUI(); station = { pos: V(0, 0, 0), yaw: 0 }; setTimeout(() => { placeRig(); resize(); }); fadeTo = 0; $('title').hidden = false; $('bar').hidden = true; });
    stage = 'enter'; enter(); /* 입력창이 화면에 있어야 퀘스트 키보드가 뜬다 */ await renderer.xr.setSession(s); xrFrames = 0;
  } catch (e) { $('note').textContent = 'VR을 시작하지 못했습니다. 헤드셋 연결을 확인해 주세요. (' + e.message + ')'; }
};
placeRig(); renderer.setAnimationLoop(animate);
await load();
$('voice').hidden = !talk.canHear; if (await talk.kept()) { $('voice').textContent = '말하기 준비하기 (내려받음)'; }
$('play').disabled = false; $('play').textContent = '화면으로 시작';
if (navigator.xr && await navigator.xr.isSessionSupported('immersive-vr').catch(() => false)) { $('vr').hidden = false; $('note').textContent = '헤드셋에서는 가고 싶은 곳을 가리키고 엄지와 검지를 맞댔다 떼면 이동합니다.'; }
window.__vi = { frame: animate, input, ui, camera, chars, renderer, scene, get stage() { return stage; } }; // 점검용
