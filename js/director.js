/* Tab Studio — "Câmera de show": o diretor automático das visões 3D.
   Quando a música abre, lê a trilha inteira (o app já sabe o que vai ser tocado) e monta um roteiro de
   câmeras: em que tick entra cada plano e para onde ele olha. Corte seco, como em show ao vivo:
   - corta só na virada de compasso (nunca no meio de um trecho rápido);
   - cada plano dura no mínimo ~3 s e no máximo ~11 s; não repete o mesmo plano duas vezes seguidas;
   - começo de parte (marcação do arquivo: "Solo", "Refrão"…) ou volta depois de silêncio = plano marcante;
   - a música escolhe o plano: solo / casas altas / bend → close no braço; acorde → mão da palheta ou aberto;
     virada nos tons → tons; bumbo duplo → pedal; mão esquerda ocupada no teclado → close nela…
   O roteiro é sempre o mesmo para a mesma música (sorteio com semente fixa). */
(function (root) {
  'use strict';
  const MIN_MS = 3200, MAX_MS = 11000;

  function rng(seedStr) {
    let h = 2166136261; for (let i = 0; i < seedStr.length; i++) { h ^= seedStr.charCodeAt(i); h = Math.imul(h, 16777619); }
    let a = h >>> 0;
    return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  const TOM = id => /^tom/.test(id), CYM = id => /^(crash|ride|china|splash)/.test(id);

  // o que acontece num trecho (um ou mais compassos)
  function features(bars, kind) {
    let ms = 0, n = 0, onsets = new Map(), fretSum = 0, fretN = 0, fmin = 99, fmax = -1, bend = 0, vib = 0, slide = 0;
    let tom = 0, cym = 0, kick = 0, snare = 0, lowN = 0, highN = 0, lowSum = 0, highSum = 0, pSum = 0;
    for (const b of bars) {
      ms += b.ms;
      for (const x of b.notes) {
        n++; onsets.set(x.t, (onsets.get(x.t) || 0) + 1);
        if (kind === 'drum') { const id = x.drum || ''; if (TOM(id)) tom++; else if (CYM(id)) cym++; else if (id === 'kick') kick++; else if (id === 'snare' || id === 'hihat') snare++; continue; }
        if (x.fret != null) { if (x.fret > 0) { fretSum += x.fret; fretN++; fmin = Math.min(fmin, x.fret); fmax = Math.max(fmax, x.fret); } }
        if (x.bend) bend++; if (x.vib) vib++; if (x.slide) slide++;
        if (x.pitch != null) { pSum += x.pitch; if (x.pitch < 60) { lowN++; lowSum += x.pitch; } else { highN++; highSum += x.pitch; } }
      }
    }
    const sec = Math.max(0.001, ms / 1000);
    return {
      ms, n, rate: n / sec, poly: onsets.size ? n / onsets.size : 0,
      fret: fretN ? fretSum / fretN : null, span: fretN ? fmax - fmin : 0, fx: (bend + vib) / Math.max(1, n), slide,
      tom: tom / Math.max(1, n), cym, kickRate: kick / sec, snare,
      low: lowN ? lowSum / lowN : null, high: highN ? highSum / highN : null, lowShare: n ? lowN / n : 0, pitch: n ? pSum / n : null
    };
  }

  // planos de cada instrumento e quando cada um combina
  function choose(kind, f, ctx, R) {
    const w = {};
    const add = (k, v) => { w[k] = (w[k] || 0) + v; };
    if (kind === 'drum') {
      if (!f.n) { add('kit', 5); add('top', 1); }
      else {
        add('player', 2); add('snare', 3); add('kit', 2); add('top', 1); add('cymbals', 1); add('toms', 0.5);
        if (f.tom > 0.22) add('toms', 7);
        if (f.kickRate > 4) add('kick', 6); else add('kick', 0.6);
        if (f.cym >= 2 && f.tom < 0.2) add('cymbals', 2);
      }
      if (ctx.big) { add('kit', 6); add('cymbals', 2); }
    } else if (kind === 'keys') {
      if (!f.n) { add('wide', 5); add('side', 1); }
      else {
        add('player', 2); add('wide', 1.5); add('top', 1); add('side', 1);
        if (f.high != null) add('right', 2 + (1 - f.lowShare) * 3 + (f.rate > 5 ? 2 : 0));
        if (f.low != null) add('left', 1 + f.lowShare * 4);
        if (f.poly >= 3) { add('side', 2); add('wide', 1); }
        if (f.rate > 7) add('top', 2);
      }
      if (ctx.big) add('wide', 6);
    } else {
      // guitarra, baixo, violão
      if (!f.n) { add('wide', 4); add('head', 1.5); add('over', 1.5); }
      else {
        add('neck', 3); add('hand', 2); add('over', 2); add('neckLow', 2); add('frontClose', 2); add('wide', 1); add('top', 1); add('head', 0.8);
        const solo = f.poly < 1.6 && ((f.fret != null && f.fret >= 8) || f.rate > 6);
        if (solo) { add('neck', 4); add('neckLow', 3); add('frontClose', 2); add('top', 1); }
        if (f.fx > 0.12) { add('neck', 4); add('frontClose', 2); }
        if (f.poly >= 2.5) { add('hand', 4); add('wide', 1.5); add('over', 1); }
        if (f.slide >= 2 || f.span >= 9) { add('over', 2); add('head', 1); }
        if (ctx.bass) { add('hand', 1.5); add('neckLow', 1); }
      }
      if (ctx.big) { add('wide', 6); add('neckLow', 1); }
    }
    delete w[ctx.prev];                       // nunca o mesmo plano duas vezes seguidas
    if (ctx.prev2 && w[ctx.prev2]) w[ctx.prev2] *= 0.45;   // e evita ficar alternando entre dois
    const keys = Object.keys(w).filter(k => w[k] > 0);
    let tot = keys.reduce((a, k) => a + w[k], 0), r = R() * tot;
    for (const k of keys) { r -= w[k]; if (r <= 0) return k; }
    return keys[0] || (kind === 'drum' ? 'kit' : 'wide');
  }
  function focusOf(kind, name, f) {
    if (kind === 'keys') {
      if (name === 'left') return f.low != null ? f.low : 48;
      if (name === 'right') return f.high != null ? f.high : 72;
      return f.pitch != null ? f.pitch : 60;
    }
    if (kind === 'drum') return null;
    return f.fret != null ? f.fret : 5;
  }

  /** roteiro: [{ tick, name, focus }] em ordem de tick */
  function plan(data, kind, seed) {
    const bars = (data && data.bars) || [];
    if (!bars.length) return [{ tick: 0, name: kind === 'drum' ? 'kit' : 'wide', focus: null }];
    const R = rng(String(seed || 'tab-studio') + '|' + kind);
    const bf = bars.map(b => features([b], kind));
    const out = [];
    let i = 0, prev = null, prev2 = null;
    while (i < bars.length) {
      // tamanho do plano: uma frase (2, 4 ou 8 compassos), entre o mínimo e o máximo de tempo
      const target = 4200 + R() * 4300;
      let j = i, ms = 0;
      while (j < bars.length) {
        ms += bars[j].ms; j++;
        if (j >= bars.length) break;
        const nb = bars[j], hadNotes = bf[j - 1].n > 0, willNotes = bf[j].n > 0;
        if (ms >= MAX_MS) break;
        if (ms >= MIN_MS) {
          if (nb.section) break;                                   // começa uma parte nova
          if (hadNotes !== willNotes) break;                       // entra ou sai o instrumento
          if (kind === 'drum' && bf[j].tom > 0.3 && bf[j - 1].tom <= 0.3) break;   // virada
          if (kind !== 'drum' && bf[j].fret != null && bf[j - 1].fret != null && Math.abs(bf[j].fret - bf[j - 1].fret) >= 6) break;   // a mão foi para outra região
          if (ms >= target && (j - i) % 2 === 0) break;            // fim de frase
        }
      }
      if (ms < MIN_MS * 0.6 && out.length && j >= bars.length) {
        // final curtinho: fica no plano anterior
        break;
      }
      const seg = bars.slice(i, j), f = features(seg, kind);
      const big = !!bars[i].section || (i > 0 && bf[i - 1].n === 0 && f.n > 0) || i === 0;
      // o primeiro plano é sempre o aberto (apresenta o instrumento, como na abertura de um show)
      const name = i === 0 ? (kind === 'drum' ? 'kit' : 'wide') : choose(kind, f, { prev, prev2, big, bass: data.bass }, R);
      out.push({ tick: bars[i].tick, name, focus: focusOf(kind, name, f) });
      prev2 = prev; prev = name; i = j;
    }
    return out;
  }
  function at(p, tick) {
    if (!p || !p.length) return null;
    let lo = 0, hi = p.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (p[mid].tick <= tick + 1) lo = mid; else hi = mid - 1; }
    return p[lo];
  }
  root.TabDirector = { plan, at, features };
})(typeof window !== 'undefined' ? window : this);
