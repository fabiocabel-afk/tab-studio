/* Tab Studio — amplificador de verdade para as guitarras distorcidas (a trilha inteira, com as notas do acorde juntas).
 *
 * Por que assim: o tocador mistura todos os instrumentos antes de sair, e distorcer cada nota separada não soa como
 * guitarra distorcida (num amp de verdade as notas do acorde entram juntas na distorção e se misturam).
 * Então, para cada trilha de guitarra com overdrive/distorção:
 *  1. o app prepara o áudio só daquela trilha (o próprio motor de som gera, ~1 s para uma música inteira), já na
 *     velocidade escolhida;
 *  2. o tocador principal deixa essa trilha em silêncio, e o áudio preparado toca junto, sincronizado pela posição
 *     da música, passando por um amplificador ao vivo (Web Audio): pedal → 2 estágios de válvula (com
 *     sobreamostragem 4x) → caixa → grave/médio/agudo. Os controles respondem na hora.
 * Distorção e timbre no zero = som original (o amplificador fica "transparente").
 * Enquanto prepara (ou se algo falhar), a trilha toca normal pelo tocador principal — nunca fica muda. */
(function (root) {
  'use strict';
  const GEN_SR = 44100;             // o motor gera a 44,1 kHz (em taxas menores os filtros dos instrumentos "explodem")
  const SR = 22050;                 // e o app guarda a metade (a caixa do amp corta acima de ~7 kHz; sobra folga e economiza memória)
  // filtro passa-baixa para reduzir 44,1 → 22,05 kHz sem chiado (janela de Blackman, 63 pontos, corte em ~10 kHz)
  const HB = (() => { const N = 63, h = new Float32Array(N), fc = 0.225; let s = 0;
    for (let i = 0; i < N; i++) { const t = i - (N - 1) / 2, w = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (N - 1)); h[i] = (t === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * t) / (Math.PI * t)) * w; s += h[i]; }
    for (let i = 0; i < N; i++) h[i] /= s; return h; })();
  const CHUNK_MS = 250;             // pedaços do preparo (cada um traz a posição na música: base da sincronia)
  const MAX_ERR = 0.08;             // fora de sincronia além disso (s): reposiciona
  const FADE = 0.015;

  /* ---------- curva da válvula (o lado positivo satura mais macio: harmônicos pares) ---------- */
  const curves = new Map();
  function curve(k) {
    const key = Math.round(k * 100); if (curves.has(key)) return curves.get(key);
    const n = 4096, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1, v = x * k; c[i] = v >= 0 ? Math.tanh(v) : Math.tanh(v * 1.25) / 1.12; }
    curves.set(key, c); return c;
  }

  /* ---------- a cadeia do amplificador (a mesma no som ao vivo e na conta do volume) ---------- */
  function chain(ctx) {
    const N = {};
    const bq = (type, f, q, g) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q != null) b.Q.value = q; if (g != null) b.gain.value = g; return b; };
    N.in = ctx.createGain();
    N.preHp = bq('highpass', 20, 0.7); N.prePk = bq('peaking', 800, 0.8, 0);
    N.ws1 = ctx.createWaveShaper(); N.ws1.oversample = '4x';
    N.midHp = bq('highpass', 20, 0.7); N.midLp = bq('lowpass', 20000, 0.7);
    N.ws2 = ctx.createWaveShaper(); N.ws2.oversample = '4x';
    N.cabLp = bq('lowpass', 20000, 0.7); N.cab420 = bq('peaking', 420, 0.9, 0); N.cab2500 = bq('peaking', 2500, 1.0, 0); N.cab120 = bq('peaking', 120, 0.9, 0);
    N.low = bq('peaking', 150, 0.8, 0); N.mid = bq('peaking', 750, 0.8, 0); N.high = bq('highshelf', 2800, 0.7, 0);
    N.out = ctx.createGain();
    const seq = [N.in, N.preHp, N.prePk, N.ws1, N.midHp, N.midLp, N.ws2, N.cabLp, N.cab420, N.cab2500, N.cab120, N.low, N.mid, N.high, N.out];
    for (let i = 0; i < seq.length - 1; i++) seq[i].connect(seq[i + 1]);
    return N;
  }
  function params(o) {
    const a = Math.max(0, Math.min(100, +o.gain || 0)) / 100;
    return {
      a, preHp: a > 0 ? 90 + 160 * a : 20, prePk: 12 * a,
      // progressiva de ponta a ponta: 25% ≈ crunch leve, 50% ≈ distorção forte, 100% ≈ extrema
      k1: a > 0 ? 1 + 40 * Math.pow(a, 2.2) : 0, k2: a > 0 ? 1 + 2.5 * a * a : 0,
      midHp: a > 0 ? 70 : 20, midLp: a > 0 ? 9000 : 20000,
      // caixa: com mais ganho, mais "mordida" (2,5–3 kHz) e médio-grave mais cavado — o caráter de pedal de alto ganho
      cabLp: a > 0 ? 6500 : 20000, cab420: -6 * a, cab2500: 6 * a * a + 2 * a, cab120: 3 * a,
      low: +o.low || 0, mid: +o.mid || 0, high: +o.high || 0
    };
  }
  function apply(N, p, ctx, now) {
    const set = (prm, v) => { if (now == null) prm.value = v; else prm.setTargetAtTime(v, now, 0.03); };
    set(N.preHp.frequency, p.preHp); set(N.prePk.gain, p.prePk);
    N.ws1.curve = p.k1 ? curve(p.k1) : null; N.ws2.curve = p.k2 ? curve(p.k2) : null;
    set(N.midHp.frequency, p.midHp); set(N.midLp.frequency, Math.min(p.midLp, ctx.sampleRate * 0.45));
    set(N.cabLp.frequency, Math.min(p.cabLp, ctx.sampleRate * 0.45)); set(N.cab420.gain, p.cab420); set(N.cab2500.gain, p.cab2500); set(N.cab120.gain, p.cab120);
    set(N.low.gain, p.low); set(N.mid.gain, p.mid); set(N.high.gain, p.high);
  }

  /* ---------- volume: o amplificador muda o timbre, não o volume (mede num trecho e compensa) ---------- */
  async function makeup(stem, p) {
    if (!p.a && !p.low && !p.mid && !p.high) return 1;
    const len = Math.min(stem.loud.length, SR * 4);
    const off = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, len, SR);
    const b = off.createBuffer(1, len, SR); b.getChannelData(0).set(stem.loud.subarray(0, len));
    const s = off.createBufferSource(); s.buffer = b;
    const N = chain(off); apply(N, p, off, null); s.connect(N.in); N.out.connect(off.destination); s.start();
    const r = await off.startRendering(); const y = r.getChannelData(0);
    let ei = 0, eo = 0; const x = stem.loud; for (let i = 0; i < len; i++) { ei += x[i] * x[i]; eo += y[i] * y[i]; }
    return eo > 0 ? Math.min(8, Math.sqrt(ei / eo)) : 1;
  }

  /* ---------- o motor ---------- */
  function Engine(opts) {
    // opts: { api, ctx(), dest(), tracks() → [track], gainOf(track), panOf(track), onStatus(text), onOwn() (volumes mudaram) }
    // lat: o som que sai no alto-falante está À FRENTE da posição que o tocador informa — metade da reserva de áudio
    // dele (player.bufferTimeInMilliseconds, 500 ms → 250 ms). Medido com uma música de ritmo irregular (sem repetição,
    // para não "casar" com a nota vizinha): 242–262 ms em 100%, 75% e 50%, do parado e com salto tocando.
    const E = { stems: new Map(), key: '', building: null, playing: false, settings: { gain: 50, low: 0, mid: 0, high: 0 }, enabled: false, latSec: null };
    const lat = () => { if (E.latSec != null) return E.latSec; const b = opts.api.settings && opts.api.settings.player && opts.api.settings.player.bufferTimeInMilliseconds; return (b > 0 ? b : 500) * 0.5 / 1000; };
    let armedTick = null, seq = 0, sseq = 0;   // seq: preparo mais recente; sseq: regulagem mais recente
    const ctx = () => opts.ctx();

    E.owns = t => !!(E.enabled && !E.building && E.stems.has(t.index) && E.stems.get(t.index).chain);
    E.status = '';
    const status = s => { E.status = s; opts.onStatus && opts.onStatus(s); };

    // liga o áudio preparado ao amplificador (só quando a saída de som existe — o tocador a cria no primeiro play)
    function attach() {
      if (E.building || !E.stems.size) return false;
      const c = ctx(), d = opts.dest(); if (!c || !d) return false;
      let made = false;
      for (const st of E.stems.values()) {
        if (st.chain && st.chain.out.context !== c) {   // a saída de som mudou: refaz a ligação na saída nova
          stopOne(st); try { st.chain.out.disconnect(); st.pan && st.pan.disconnect(); } catch (e) { /* ok */ } st.chain = null; st.buf = null;
        }
        if (st.chain) continue;
        const buf = c.createBuffer(1, Math.max(1, st.pcm.length), SR); buf.getChannelData(0).set(st.pcm);
        const N = chain(c), pan = c.createStereoPanner();
        N.out.gain.value = 0; N.out.connect(pan); pan.connect(d);
        apply(N, params(E.settings), c, null);
        st.buf = buf; st.chain = N; st.pan = pan; made = true;
      }
      if (made) { E.mix(); opts.onOwn && opts.onOwn(); }
      return true;
    }
    E.attach = attach;
    function stopAll() { for (const st of E.stems.values()) stopOne(st); }
    function stopOne(st) {
      if (!st.src) return;
      const c = st.src.context || ctx(), t = c.currentTime;
      try { st.fade.gain.cancelScheduledValues(t); st.fade.gain.setValueAtTime(st.fade.gain.value, t); st.fade.gain.linearRampToValueAtTime(0, t + FADE); st.src.stop(t + FADE + 0.01); } catch (e) { /* já parou */ }
      st.src = null;
    }
    function secOfTick(st, tick) {
      const T = st.ticks, n = T.length; if (!n) return null;
      if (tick < T[0] || tick > st.endTick) return null;
      let lo = 0, hi = n - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (T[m] <= tick) lo = m; else hi = m - 1; }
      const t0 = T[lo], t1 = lo + 1 < n ? T[lo + 1] : st.endTick, s0 = st.secs[lo], s1 = lo + 1 < n ? st.secs[lo + 1] : st.pcm.length / SR;
      return t1 > t0 ? s0 + (s1 - s0) * (tick - t0) / (t1 - t0) : s0;
    }
    function startOne(st, sec) {
      const c = ctx(); if (!c || !st.chain) return;
      stopOne(st);
      if (sec == null || sec >= st.buf.duration - 0.02) return;
      const src = c.createBufferSource(); src.buffer = st.buf;
      const fade = c.createGain(); fade.gain.value = 0;
      src.connect(fade); fade.connect(st.chain.in);
      const t = c.currentTime + 0.005;
      fade.gain.setValueAtTime(0, t); fade.gain.linearRampToValueAtTime(1, t + FADE);
      const at0 = Math.max(0, sec + lat());
      src.start(t, at0);
      st.src = src; st.fade = fade; st.t0 = t; st.s0 = at0;
      src.onended = () => { if (st.src === src) st.src = null; };
    }
    // posição do tocador → onde cada áudio preparado deveria estar; corrige se escorregar
    E.onPos = (tick, isSeek) => {
      if (!E.enabled || !E.playing || E.building || !E.stems.size) return;
      attach();
      if (armedTick !== null) { if (tick === armedTick && !isSeek) return; armedTick = null; }   // contagem antes de começar: espera andar
      const c = ctx(); if (!c) return;
      for (const st of E.stems.values()) {
        if (!st.chain) continue;
        const want = secOfTick(st, tick);
        if (want == null) { stopOne(st); continue; }
        if (!st.src) { startOne(st, want); continue; }
        const cur = st.s0 + (c.currentTime - st.t0) - lat();
        if (isSeek || Math.abs(cur - want) > MAX_ERR) startOne(st, want);
      }
    };
    E.onState = (playing, tick) => {
      E.playing = playing;
      if (!playing) { stopAll(); armedTick = null; return; }
      armedTick = tick == null ? 0 : tick;
      attach();
    };
    E.setSettings = async o => {
      E.settings = Object.assign({}, E.settings, o);
      const c = ctx(), p = params(E.settings), my = ++sseq;
      for (const st of E.stems.values()) if (st.chain && c) apply(st.chain, p, c, c.currentTime);
      for (const st of E.stems.values()) { let m = 1; try { m = await makeup(st, p); } catch (e) { m = 1; } if (my !== sseq) return; st.mk = m; }
      E.mix();
    };
    E.mix = () => {   // volume/mudo/solo/pan da trilha mudaram
      const c = ctx(); if (!c) return;
      attach();
      // nível: volta ao original (o preparado foi normalizado) × compensação do amp × volume/mudo/solo da trilha
      const fin = (v, d) => (Number.isFinite(v) ? v : d);
      // teto de segurança: nenhuma conta pode virar um estouro de volume
      for (const st of E.stems.values()) if (st.chain) { st.chain.out.gain.setTargetAtTime(Math.min(8, Math.max(0, fin(st.peak * st.mk * opts.gainOf(st.track), 0))), c.currentTime, 0.03); st.pan.pan.setTargetAtTime(fin(opts.panOf(st.track), 0), c.currentTime, 0.03); }
    };
    function dropAll() { stopAll(); for (const st of E.stems.values()) { try { st.chain && st.chain.out.disconnect(); st.pan && st.pan.disconnect(); } catch (e) { /* ok */ } st.chain = null; st.buf = null; } E.stems.clear(); }
    E.disable = () => { E.enabled = false; seq++; E.building = null; dropAll(); E.key = ''; status(''); opts.onOwn && opts.onOwn(); };

    /** prepara (ou refaz) os áudios das trilhas. render(track, sampleRate, chunkMs) → pedaços (async iterável).
        O preparo não depende da saída de som; a ligação ao amplificador acontece no attach(). */
    E.rebuild = async (key, tracks, render, keepOld) => {
      E.enabled = true;
      if (key === E.key && (E.building || E.stems.size)) return;
      E.key = key; E.failedKey = null; const my = ++seq;
      // keepOld (só o banco/timbre mudou): o áudio que já está tocando continua até o novo ficar pronto — sem voltar para o som normal no meio
      const keep = !!keepOld && E.stems.size > 0 && !E.building && tracks.length > 0;
      if (!keep) { dropAll(); opts.onOwn && opts.onOwn(); }   // até ficar pronto, as trilhas tocam normal
      if (!tracks.length) { E.building = null; status(''); return; }
      const job = (async () => {
        status('preparando…');
        const out = new Map();
        for (const t of tracks) {
          const parts = [], ticks = [], secs = []; let n = 0, endTick = 0;
          const H = HB.length, hist = new Float32Array(H); let phase = 0, hp = 0;   // estado do filtro entre pedaços
          for await (const ch of render(t, GEN_SR, CHUNK_MS)) {
            if (my !== seq) return;
            const s = ch.samples, m = s.length >> 1, mono = new Float32Array((m + 1) >> 1); let k = 0;
            ticks.push(ch.currentTick); secs.push(n / SR); endTick = ch.endTick;
            for (let i = 0; i < m; i++) {
              // valores inválidos ou absurdos (o motor às vezes devolve lixo): ficam fora, nunca viram volume
              const v0 = (s[2 * i] + s[2 * i + 1]) * 0.5, v = Number.isFinite(v0) && Math.abs(v0) <= 4 ? v0 : 0;
              hist[hp] = v; hp = (hp + 1) % H;
              if (phase === 0) { let acc = 0; for (let j = 0; j < H; j++) acc += HB[j] * hist[(hp + j) % H]; mono[k++] = acc; }
              phase ^= 1;
            }
            const out = k === mono.length ? mono : mono.subarray(0, k);
            parts.push(out); n += out.length;
          }
          if (my !== seq) return;
          const d = new Float32Array(Math.max(1, n)); let k = 0, pk = 1e-9;
          for (const p of parts) { d.set(p, k); k += p.length; }
          for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(d[i]));
          if (pk < 1e-4) pk = 1;                           // trilha muda: nada a normalizar
          for (let i = 0; i < n; i++) d[i] /= pk;          // a válvula trabalha sempre no mesmo nível de entrada
          // trecho mais forte (4 s) para a conta do volume
          const W = SR, blocks = Math.floor(n / W); let best = 0, bi = 0;
          for (let b = 0; b < blocks; b++) { let e = 0; for (let i = b * W; i < (b + 1) * W; i++) e += d[i] * d[i]; if (e > best) { best = e; bi = b; } }
          const from = Math.max(0, Math.min(n - 4 * W, bi * W - W)), loud = d.slice(from, Math.min(n, from + 4 * W));
          out.set(t.index, { track: t, pcm: d, ticks: Float64Array.from(ticks), secs: Float64Array.from(secs), endTick, loud, chain: null, buf: null, pan: null, peak: pk, mk: 1 });
        }
        if (my !== seq) return;
        // volume: o preparado foi normalizado — o nível original (pico) volta junto com a compensação do amp
        const p = params(E.settings);
        for (const st of out.values()) { try { st.mk = await makeup(st, p); } catch (e) { st.mk = 1; } if (my !== seq) return; }
        if (keep) { stopAll(); for (const st of E.stems.values()) { try { st.chain && st.chain.out.disconnect(); st.pan && st.pan.disconnect(); } catch (e) { /* ok */ } } E.stems.clear(); E.swapping = null; }
        for (const [i, st] of out) E.stems.set(i, st);
        E.building = null;
        status('pronto');
        attach();                                         // se a saída de som já existe, as trilhas passam já para o amp
        if (E.playing) { armedTick = null; E.onPos(opts.api.tickPosition, true); }
      })().catch(e => { if (my === seq) { console.error(e); E.building = null; E.swapping = null; dropAll(); E.failedKey = E.key; E.key = ''; status('erro'); opts.onOwn && opts.onOwn(); } });
      if (keep) E.swapping = job; else E.building = job;
      return job;
    };
    return E;
  }
  root.TabStem = { Engine, _params: params, _curve: curve };
})(typeof window !== 'undefined' ? window : globalThis);
