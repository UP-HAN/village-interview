// 말(마이크)과 글(타자)로 대화하기: 입력을 받아 글로 바꾸고, 준비된 질문 가운데 뜻이 가장 가까운 것을 찾는다.
import { Voice } from './voice.js';
import { SAY, HELLO, CONSENT, THANKS, RUDE } from './phrases.js';
const $ = (id) => document.getElementById(id);
const flat = (s) => s.toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
const grams = (s) => { const r = new Set(); for (let i = 0; i < s.length - 1; i++) r.add(s.slice(i, i + 2)); return r; };
function alike(a, b) { const A = grams(a), B = grams(b); let n = 0; for (const g of A) if (B.has(g)) n++; return A.size + B.size ? (2 * n) / (A.size + B.size) : 0; }

// 알맞은 질문 찾기. 낱말(k)이 들어 있거나 문장이 비슷하면 점수가 오른다. boost: 지금 카드로 나와 있는 질문은 조금 유리하게
export function findQuestion(text, job, boost = new Set()) {
  const t = flat(text); let best = null, top = 0.95;
  for (const q of job.qs) for (const c of [q, q.more]) {
    const hit = c.k.filter((k) => t.includes(k)).length, s = hit + alike(t, flat(c.q)) * 1.8 + (boost.has(c) ? 0.25 : 0);
    if (hit + alike(t, flat(c.q)) * 1.8 >= 0.8 && s > top) { top = s; best = { c, parent: c === q ? null : q }; }
  }
  return best;
}
export const isRude = (text) => /월급|연봉|봉급|얼마나?(를)?(버|벌|받)|돈(을)?(많이|얼마)|몇살|나이가|나이는|연세|결혼|애인|더러|더럽|창피|부끄|장사가잘|옆가게|몸무게|못생|바보|멍청|꺼져|시끄/.test(flat(text));
export const isHello = (text) => /안녕|반갑|반가|처음뵙|만나서|면담하|면담을|찾아왔|찾아뵈|인터뷰/.test(flat(text));
export const isConsent = (text) => /녹음|녹화|기록해도|적어도|메모해도|받아적|써도/.test(flat(text));
export const isThanks = (text) => /고맙|고마워|고마웠|감사|안녕히/.test(flat(text));


// 알아들을 문장들. 어느 단계든 모두 함께 들어야, 관계없는 말이 인사나 허락 구하기로 잘못 들리지 않는다
const josa = (w, a, b) => w + ((w.charCodeAt(w.length - 1) - 0xac00) % 28 ? a : b);
export function questionList(j, extra = []) {
  const qs = j.qs.flatMap((q) => [q, q.more]).flatMap((c) => [c.q, ...(SAY[c.q] || [])]), who = josa(j.name, '은', '는'), be = josa(j.name, '이', '가');
  return [...qs, ...qs.filter((q) => /^(무슨|어떤 일|언제)/.test(q)).map((q) => who + ' ' + q), ...qs.filter((q) => q.startsWith('되려면')).map((q) => be + ' ' + q), ...HELLO, ...CONSENT, ...THANKS, ...RUDE, j.bad.q, ...extra];
}
// 들린 조각을 목록의 가장 비슷한 문장으로 되돌린다. 비슷한 문장이 없으면 관계없는 말로 보고 null
export function nearest(text, list) {
  let best = null, top = 0.6; const t = flat(text);
  for (const p of list) { const f = flat(p), s = f === t ? 2 : Math.min(t.length, f.length) / Math.max(t.length, f.length) < 0.65 ? 0 : alike(t, f); if (s > top) { top = s; best = p; } }
  return best;
}

const TAP = URL.createObjectURL(new Blob([`registerProcessor('tap', class extends AudioWorkletProcessor { constructor() { super(); this.b = new Float32Array(2048); this.n = 0; } process(i) { const c = i[0][0]; if (c) for (const v of c) { this.b[this.n++] = v; if (this.n === 2048) { this.port.postMessage(this.b.slice()); this.n = 0; } } return true; } });`], { type: 'text/javascript' }));

export class Talk {
  constructor() {
    this.onText = null; this.onLive = null; this.vr = false; this.list = []; this.voice = new Voice(); this.state = 'off'; this.run = null;
    this.canHear = !!(navigator.mediaDevices?.getUserMedia && window.AudioWorkletNode && window.caches);
    this.box = $('say'); this.mic = $('mic'); this.mic.hidden = !this.canHear;
    $('chat').addEventListener('submit', (e) => { e.preventDefault(); this.send(); });
    this.box.addEventListener('input', () => { if (this.vr) this.live(this.box.value); });
    this.box.addEventListener('blur', () => { if (this.vr) this.send(); }); // 퀘스트 키보드는 닫히면 blur가 온다
    this.mic.addEventListener('click', () => this.listen());
  }
  live(t) { this.note(t); if (this.onLive) this.onLive(t); }
  note(t) { $('hint').textContent = t; }
  show(on) { $('chat').hidden = $('hint').hidden = !on; if (!on) { this.stop(); this.box.value = ''; this.box.blur(); } }
  ready(on) { this.open = on; this.box.disabled = this.mic.disabled = $('send').disabled = !on; if (!on) this.stop(); else if (!this.vr && matchMedia('(pointer:fine)').matches) this.box.focus({ preventScroll: true }); }
  type() { this.stop(); this.box.value = ''; this.box.focus(); }
  send() { const t = this.box.value.trim(); this.box.value = ''; if (t && this.onText) this.onText(t); }
  label(t, on) { this.mic.textContent = t; this.mic.classList.toggle('on', !!on); }

  // 음성 인식 준비: 첫 화면의 단추나 첫 '말하기'에서 시작한다
  async prepare(onStep) {
    if (this.state === 'ready') return; this.state = 'loading';
    const step = (p) => { const t = p < 100 ? `음성 인식 내려받는 중 ${p}%` : '음성 인식 준비하는 중'; onStep?.(t); if (this.waiting) this.live(t + '. 그동안 글로 써도 돼요.'); };
    try { step(0); await this.voice.load(step); this.state = 'ready'; } catch (e) { console.warn('음성 인식 준비 실패', e); this.state = 'off'; throw e; }
  }
  async kept() { return this.canHear && this.voice.kept(); }
  stop() { const r = this.run; this.run = null; this.waiting = false; this.label('말하기'); if (r) { r.close(); r.ear?.cancel(); } }
  async listen() {
    if (!this.canHear || !this.open) return; if (this.run) { this.run.end?.(); return; } // 다시 누르면 말하기를 마친다
    if (this.state !== 'ready') {
      if (this.waiting) return; this.waiting = true; this.label('준비 중');
      try { await this.prepare(); if (this.waiting) this.live('준비됐어요. 말하기를 누르고 질문해 보세요.'); } catch { if (this.waiting) this.live('음성 인식을 준비하지 못했어요. 글로 써 주세요.'); }
      if (this.waiting) this.label('말하기'); this.waiting = false; return;
    }
    const me = (this.run = { close() {} }), list = this.list; let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { if (this.run === me) { this.stop(); this.live(e.name === 'NotAllowedError' ? '마이크 사용이 허락되지 않았어요. 브라우저에서 허락하거나 글로 써 주세요.' : '마이크를 찾지 못했어요. 글로 써 주세요.'); } return; }
    const ac = new AudioContext({ sampleRate: 16000 }); let shut = false;
    me.close = () => { if (shut) return; shut = true; stream.getTracks().forEach((t) => t.stop()); ac.close(); };
    if (this.run !== me) { me.close(); return; }
    try {
      await ac.audioWorklet.addModule(TAP); if (this.run !== me) { me.close(); return; }
      const ear = (me.ear = this.voice.open(list, (t) => { if (this.run === me) this.live('듣는 중: ' + t); })), src = ac.createMediaStreamSource(stream), tap = new AudioWorkletNode(ac, 'tap');
      let floor = 0.01, spoke = 0, quiet = 0, time = 0;
      me.end = async () => {
        if (me.ended) return; me.ended = true; me.close(); this.label('알아보는 중'); this.live('무슨 말인지 알아보는 중이에요.');
        const r = await ear.finish(); me.ear = null; if (this.run !== me) return; this.stop();
        const said = r.sure >= 0.7 && nearest(r.text, list);
        if (!said) { this.live('잘 듣지 못했어요. 카드의 질문을 보고 다시 말해 볼까요?'); return; }
        this.live(said); if (this.onText) this.onText(said);
      };
      tap.port.onmessage = ({ data }) => { // 128ms마다: 말이 끝나고 1.2초 조용하면 마친다
        if (me.ended) return; ear.feed(data); let e = 0; for (const v of data) e += v * v; e = Math.sqrt(e / data.length); time += 0.128;
        const loud = e > Math.max(0.008, floor * 2.5); if (loud) { spoke += 0.128; quiet = 0; } else { floor += (e - floor) * 0.1; quiet += 0.128; }
        if ((spoke > 0.25 && quiet > 1.2) || time > 14 || (spoke <= 0.25 && time > 8)) me.end();
      };
      src.connect(tap); await ac.resume(); this.label('듣는 중', true); this.live('듣고 있어요. 질문을 말해 보세요.');
    } catch (e) { console.warn(e); if (this.run === me) { this.stop(); this.live('마이크를 시작하지 못했어요. 글로 써 주세요.'); } else me.close(); }
  }
}
