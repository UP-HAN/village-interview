// 기기 안에서만 작동하는 한국어 음성 인식(Vosk). 말소리는 이 기기 밖으로 나가지 않는다.
// 수업에서 쓸 문장으로 범위를 좁혀야 빠르고 정확하므로, 들을 문장을 그때그때 넘겨준다.
const BASE = new URL('../vendor/vosk/', import.meta.url).href, STORE = 'village-voice-1', RATE = 16000;
const clean = (s) => s.replace(/[^가-힣 ]/g, ' ').replace(/ +/g, ' ').trim();

export class Voice {
  constructor() { this.model = null; this.loading = null; this.words = null; this.seg = new Map(); }
  // 처음 한 번 내려받고, 다음부터는 기기에 저장된 것을 쓴다
  async fetchModel(onProgress) {
    const url = BASE + 'ko.tar.gz', store = await caches.open(STORE).catch(() => null), kept = store && await store.match(url);
    if (kept) return kept.blob();
    const r = await fetch(url); if (!r.ok) throw Error('모델 ' + r.status);
    const total = +r.headers.get('content-length') || 86910171, parts = []; let got = 0; const rd = r.body.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onProgress?.(Math.min(99, Math.round((got / total) * 100))); }
    const blob = new Blob(parts, { type: 'application/gzip' });
    if (store) await store.put(url, new Response(blob, { headers: { 'content-type': 'application/gzip' } })).catch(() => {}); // 저장 공간이 모자라면 이번만 쓴다
    return blob;
  }
  // 이미 내려받아 두었는지
  async kept() { try { return !!(await (await caches.open(STORE)).match(BASE + 'ko.tar.gz')); } catch { return false; } }
  load(onProgress) {
    return (this.loading ??= (async () => {
      if (!window.Vosk) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = BASE + 'vosk.js'; s.onload = ok; s.onerror = () => no(Error('엔진')); document.head.append(s); });
      const [blob, words] = await Promise.all([this.fetchModel(onProgress), fetch(BASE + 'words.txt').then((r) => r.text())]);
      onProgress?.(100); this.words = new Set(words.split('\n'));
      const url = URL.createObjectURL(blob);
      try { this.model = await window.Vosk.createModel(url, -1); } finally { URL.revokeObjectURL(url); }
    })().catch((e) => { this.loading = null; throw e; }));
  }
  // 어절을 모델이 아는 가장 적은 수의 조각으로 나눈다
  pieces(w) {
    if (this.seg.has(w)) return this.seg.get(w);
    const best = [[]]; for (let i = 1; i <= w.length; i++) { best[i] = null; for (let k = Math.max(0, i - 8); k < i; k++) if (best[k] && this.words.has(w.slice(k, i)) && (!best[i] || best[k].length + 1 < best[i].length)) best[i] = [...best[k], w.slice(k, i)]; }
    this.seg.set(w, best[w.length]); return best[w.length];
  }
  grammar(list) {
    const out = new Set(); for (const s of list) { const p = clean(s).split(' ').map((w) => this.pieces(w)); if (p.every(Boolean)) out.add(p.flat().join(' ')); }
    return JSON.stringify([...out, '<UNK>', '<SPOKEN_NOISE>']);
  }
  // 문장 목록 가운데 들린 것. 돌려주는 값: { text, sure(0~1) }
  open(list, onPartial) {
    const r = new this.model.KaldiRecognizer(RATE, this.grammar(list)), parts = [], conf = []; let done = null;
    r.setWords(true);
    r.on('partialresult', (m) => { if (m.result.partial) onPartial?.(m.result.partial.replace(/<[^>]+>/g, '').trim()); });
    r.on('result', (m) => { for (const w of m.result.result || []) { parts.push(w.word); conf.push(w.conf); } if (done && m.result) { clearTimeout(done.t); done.t = setTimeout(done.end, 60); } });
    return {
      feed: (f) => r.acceptWaveformFloat(f, RATE),
      finish: () => new Promise((ok) => { done = { end: () => { r.remove(); const bad = parts.filter((w) => w[0] === '<').length; ok({ text: parts.filter((w) => w[0] !== '<').join(' '), sure: conf.length ? conf.reduce((a, b) => a + b, 0) / conf.length : 0, bad }); } }; r.acceptWaveformFloat(new Float32Array(4800), RATE); r.retrieveFinalResult(); }),
      cancel: () => r.remove()
    };
  }
}
