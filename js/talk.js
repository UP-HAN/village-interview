// 말(마이크)과 글(타자)로 대화하기: 입력을 받아 글로 바꾸고, 준비된 질문 가운데 뜻이 가장 가까운 것을 찾는다.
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

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export class Talk {
  constructor() {
    this.onText = null; this.onLive = null; this.rec = null; this.canHear = !!SR; this.vr = false;
    this.box = $('say'); this.mic = $('mic'); this.mic.hidden = !SR;
    $('chat').addEventListener('submit', (e) => { e.preventDefault(); this.send(); });
    this.box.addEventListener('input', () => { if (this.vr) this.live(this.box.value); });
    this.box.addEventListener('blur', () => { if (this.vr) this.send(); }); // 퀘스트 키보드는 닫히면 blur가 온다
    this.mic.addEventListener('click', () => this.listen());
  }
  live(t) { this.note(t); if (this.onLive) this.onLive(t); }
  note(t) { $('hint').textContent = t; }
  show(on) { $('chat').hidden = $('hint').hidden = !on; if (!on) { this.stop(); this.box.value = ''; this.box.blur(); } }
  ready(on) { this.box.disabled = this.mic.disabled = $('send').disabled = !on; if (!on) this.stop(); else if (!this.vr && matchMedia('(pointer:fine)').matches) this.box.focus({ preventScroll: true }); }
  type() { this.box.value = ''; this.box.focus(); }
  send() { const t = this.box.value.trim(); this.box.value = ''; if (t && this.onText) this.onText(t); }
  stop() { const r = this.rec; this.rec = null; this.mic.classList.remove('on'); this.mic.textContent = '말하기'; if (r) r.abort(); }
  async listen() {
    if (!SR) return; if (this.rec) { this.rec.stop(); return; } // 다시 누르면 말하기를 마친다
    const r = (this.rec = new SR()); let said = '', fail = '';
    r.lang = 'ko-KR'; r.interimResults = true; r.maxAlternatives = 1;
    // 기기 안에서 인식할 수 있으면 말소리를 밖으로 보내지 않는다
    try { if (SR.available && await SR.available({ langs: ['ko-KR'], processLocally: true }) === 'available') r.processLocally = true; } catch { /* 지원하지 않으면 브라우저 기본 방식 */ }
    if (this.rec !== r) return;
    r.onstart = () => { this.mic.classList.add('on'); this.mic.textContent = '듣는 중'; this.live('듣고 있어요. 질문을 말해 보세요.'); };
    r.onresult = (e) => { if (this.rec !== r) return; said = [...e.results].map((x) => x[0].transcript).join(' ').trim(); this.box.value = said; this.live(said); };
    r.onerror = (e) => { fail = { 'not-allowed': '마이크 사용이 허락되지 않았어요. 브라우저에서 허락하거나 글자로 써 주세요.', 'service-not-allowed': '이 기기에서는 음성 인식을 쓸 수 없어요. 글자로 써 주세요.', 'audio-capture': '마이크를 찾지 못했어요. 글자로 써 주세요.', 'language-not-supported': '한국어 음성 인식을 쓸 수 없어요. 글자로 써 주세요.', network: '음성 인식에 연결하지 못했어요. 글자로 써 주세요.', aborted: '' }[e.error] ?? '잘 듣지 못했어요. 다시 말해 볼까요?'; };
    r.onend = () => { if (this.rec !== r) return; this.stop(); if (said) this.send(); else this.live(fail || '잘 듣지 못했어요. 다시 말해 볼까요?'); };
    try { r.start(); } catch { this.stop(); this.live('음성 인식을 시작하지 못했어요. 글자로 써 주세요.'); }
  }
}
