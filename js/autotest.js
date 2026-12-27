// 점검용: 브라우저 콘솔에서 (await import('./js/autotest.js')).run('fire') → 실제 포인터 이벤트로 한 직업을 끝까지 진행한다.
// 창이 가려져 있으면 브라우저가 화면 갱신을 늦추므로 직접 갱신한다
const S = async (ms) => { const e = performance.now() + ms; do { await new Promise((r) => setTimeout(r, 16)); __vi.frame(); } while (performance.now() < e); };
const scr = (v) => { v.project(__vi.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; };
const at = (it) => { const v = it.position.clone(); v.copy(it.userData.center); return scr(v.applyMatrix4(it.matrixWorld)); };
const zat = (z) => scr(z.mesh.getWorldPosition(z.mesh.position.clone()));
const ev = (t, [x, y]) => __vi.renderer.domElement.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', bubbles: true }));
async function drag(it, z) { const a = at(it), b = zat(z); ev('pointerdown', a); for (let i = 1; i <= 8; i++) { ev('pointermove', a.map((v, k) => v + (b[k] - v) * i / 8)); await S(16); } ev('pointerup', b); }
async function tap(it) { const a = at(it); ev('pointerdown', a); await S(30); ev('pointerup', a); }
async function until(f, ms = 9000) { const t = performance.now(); for (;;) { const r = f(); if (r) return r; if (performance.now() - t > ms) throw Error('시간 초과: ' + f); await S(50); } }
const items = () => [...__vi.input.items].filter((i) => i.userData.enabled), zone = () => __vi.input.zones.find((z) => z.enabled), btn = () => items().find((i) => i.userData.onClick);
const go = () => items().find((i) => i.userData.onClick && !i.userData.give);
const off = () => items().map(at).filter(([x, y]) => x < 0 || y < 0 || x > innerWidth || y > innerHeight).length;
export async function run(id, stopAt) {
  const log = []; __vi.renderer.domElement.setPointerCapture = () => {};
  const note = (n) => log.push(`${n}: 화면 밖 ${off()}`);
  await until(() => __vi.stage === 'walk'); await S(600); const c = __vi.chars[id].root, v = c.position.clone().setY(0.9);
  __vi.input.yaw = Math.atan2(-v.x, -v.z); await S(60); const xy = scr(v.clone()); ev('pointerdown', xy); await S(30); ev('pointerup', xy); // 멀리 있는 사람을 누르면 걸어간다
  const tb = await until(() => items().find((i) => i.userData.talk?.id === id)); await S(1500); note('말 걸기'); if (stopAt === 'walk') return log; await tap(tb);
  await until(() => __vi.stage === 'questions' && items().length === 5); await S(500); note('질문');
  const bad = items().find((i) => i.userData.bad), z0 = zone(); await drag(bad, z0); await S(400); log.push('불편한 질문 거절: ' + !z0.card);
  for (const c of items().filter((i) => !i.userData.bad).slice(0, 3)) { await drag(c, zone()); await S(250); }
  if (stopAt === 'questions') return log; await tap(await until(btn));
  await until(() => __vi.stage === 'interview'); let n = 0;
  while (n < 12) { await until(() => (!document.getElementById('say').disabled && items().some((i) => i.userData.give)) || go(), 12000); if (go()) break; await S(350); note('면담' + (n + 1) + ' 카드' + items().length); document.getElementById('say').value = items().find((i) => i.userData.give).userData.o.t.q; document.getElementById('chat').requestSubmit(); n++; await S(500); if (stopAt === 'interview' && n === 3) return log; }
  log.push('주고받은 말 ' + n); await tap(go());
  await until(() => __vi.stage === 'organize' && items().some((i) => i.userData.e)); await S(500); note('정리');
  const wrong = items()[0], wz = __vi.input.zones.find((z) => z.e !== wrong.userData.e); await drag(wrong, wz); await S(500); log.push('틀린 답 거절: ' + wz.enabled); if (stopAt === 'organize') return log;
  for (const c of items().filter((i) => i.userData.e)) { await drag(c, __vi.input.zones.find((z) => z.e === c.userData.e)); await S(250); }
  await until(() => __vi.stage === 'record' && btn()); await S(700); log.push('기록 완료'); if (stopAt === 'record') return log;
  await tap(btn()); await until(() => __vi.stage === 'walk'); return log;
}
