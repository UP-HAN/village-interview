// 글자판 · 카드 · 소리
import * as THREE from 'three';

const FONT = '"Pretendard","Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
const PX = 1500; // 1m당 화소(가까운 카드 기준)

// 어절 단위로만 줄을 바꾼다
function wrap(ctx, text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const next = line ? line + ' ' + word : word;
      if (line && ctx.measureText(next).width > maxW) { out.push(line); line = word; } else line = next;
    }
    out.push(line);
  }
  return out;
}

function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

// blocks: [{ t, size(m), weight, color, gap }] 를 가운데에 차례로 쌓는다. 넘치면 글자를 줄인다.
export function makePanel(w, h, opt = {}) {
  const ppm = opt.ppm || PX;
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * ppm); cv.height = Math.round(h * ppm);
  const ctx = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false })
  );
  mesh.renderOrder = opt.order ?? 2;
  mesh.userData.size = [w, h];
  mesh.draw = (o) => {
    const W = cv.width, H = cv.height, pad = (o.pad ?? 0.014) * ppm, r = (o.radius ?? 0.016) * ppm, lw = (o.line ?? 0.003) * ppm;
    ctx.clearRect(0, 0, W, H);
    if (o.bg) { roundRect(ctx, lw / 2, lw / 2, W - lw, H - lw, r); ctx.fillStyle = o.bg; ctx.fill(); }
    if (o.border) { ctx.lineWidth = lw; ctx.strokeStyle = o.border; ctx.setLineDash(o.dash ? [lw * 4, lw * 3] : []); roundRect(ctx, lw / 2, lw / 2, W - lw, H - lw, r); ctx.stroke(); ctx.setLineDash([]); }
    let scale = 1, laid, total;
    for (;;) {
      laid = []; total = 0;
      let wide = false;
      for (const b of o.blocks || []) {
        const px = b.size * ppm * scale;
        ctx.font = `${b.weight || 700} ${px}px ${FONT}`;
        const lines = wrap(ctx, b.t, W - pad * 2);
        if (lines.some((l) => ctx.measureText(l).width > W - pad * 2)) wide = true;
        const lh = px * 1.36, gap = (b.gap || 0) * ppm * scale;
        laid.push({ b, px, lines, lh, gap }); total += lines.length * lh + gap;
      }
      if ((total <= H - pad * 2 && !wide) || scale < 0.45) break;
      scale *= 0.94;
    }
    let y = o.top ? pad : (H - total) / 2;
    ctx.textBaseline = 'middle';
    for (const L of laid) {
      y += L.gap;
      ctx.font = `${L.b.weight || 700} ${L.px}px ${FONT}`; ctx.fillStyle = L.b.color || '#26323a';
      ctx.textAlign = L.b.align || o.align || 'center';
      const x = ctx.textAlign === 'left' ? pad : W / 2;
      for (const line of L.lines) { ctx.fillText(line, x, y + L.lh / 2); y += L.lh; }
    }
    tex.needsUpdate = true;
    return mesh;
  };
  mesh.free = () => { mesh.removeFromParent(); tex.dispose(); mesh.material.dispose(); mesh.geometry.dispose(); };
  return mesh;
}

// 두께가 있는 카드(앞면 글자, 뒤판)
export function makeCard(w, h, draw, color) {
  const g = new THREE.Group();
  const W = w * 0.985, H = h * 0.975, r = Math.min(draw.radius ?? 0.016, H / 2), sh = new THREE.Shape();
  sh.moveTo(-W / 2 + r, -H / 2); sh.lineTo(W / 2 - r, -H / 2); sh.absarc(W / 2 - r, -H / 2 + r, r, -Math.PI / 2, 0); sh.lineTo(W / 2, H / 2 - r); sh.absarc(W / 2 - r, H / 2 - r, r, 0, Math.PI / 2);
  sh.lineTo(-W / 2 + r, H / 2); sh.absarc(-W / 2 + r, H / 2 - r, r, Math.PI / 2, Math.PI); sh.lineTo(-W / 2, -H / 2 + r); sh.absarc(-W / 2 + r, -H / 2 + r, r, Math.PI, Math.PI * 1.5);
  const back = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.006, bevelEnabled: false, curveSegments: 5 }), new THREE.MeshLambertMaterial({ color }));
  back.position.z = -0.0075;
  const face = makePanel(w, h, { order: 4 });
  face.draw(draw);
  g.add(back, face);
  g.userData.half = new THREE.Vector3(w / 2, h / 2, 0.02);
  g.face = face;
  g.free = () => { g.removeFromParent(); face.free(); back.geometry.dispose(); back.material.dispose(); };
  return g;
}

// 소리: 파일 없이 만든 짧은 음
let ac;
export function wakeAudio() { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); }
function tone(f, t, d, v = 0.12, type = 'sine') {
  if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain(), s = ac.currentTime + t;
  o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(v, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + d);
  o.connect(g).connect(ac.destination); o.start(s); o.stop(s + d + 0.02);
}
export const sound = {
  pick: () => tone(520, 0, 0.09, 0.07, 'triangle'),
  place: () => { tone(660, 0, 0.14); tone(880, 0.07, 0.2); },
  no: () => { tone(300, 0, 0.16, 0.08); tone(250, 0.12, 0.2, 0.08); },
  talk: () => { tone(440, 0, 0.07, 0.05, 'triangle'); tone(500, 0.08, 0.07, 0.05, 'triangle'); },
  done: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.35, 0.1))
};
