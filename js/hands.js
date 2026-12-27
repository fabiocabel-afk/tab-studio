/* Tab Studio — "separar as mãos" no teclado (só para ver e imprimir)
   Uma trilha de teclado gravada numa pauta só vira pauta dupla de piano: clave de Sol (mão direita)
   em cima e clave de Fá (mão esquerda) embaixo, unidas pela chave. O arquivo não muda: o app monta
   uma cópia da partitura só para desenhar (o som é o mesmo: as notas são as mesmas, só mudam de pauta).

   Regra por acorde, parecida com a de um pianista:
   - acorde que uma mão alcança (até uma oitava): vai inteiro para uma mão — acima do Dó central é da
     direita, bem abaixo é da esquerda; na faixa do meio fica com a mão que estava mais perto;
   - acorde largo demais para uma mão: divide no maior "buraco" entre as notas (graves à esquerda);
   - nota ligada continua na mão da nota de onde vem a ligadura. */
(function (root) {
  'use strict';
  const MID_C = 60, LOW = 55, SPAN = 12;

  // mão de cada nota (Map nota → 'L' | 'R'), por voz, na ordem do tempo
  function assign(track) {
    const hand = new Map(), st = track.staves[0];
    const nv = Math.max(0, ...st.bars.map(b => b.voices.length));
    for (let v = 0; v < nv; v++) {
      let lastR = null, lastL = null;
      for (const bar of st.bars) {
        const voice = bar.voices[v]; if (!voice) continue;
        for (const beat of voice.beats) {
          const fresh = [];
          for (const n of beat.notes) {
            if (n.isTieDestination && n.tieOrigin && hand.has(n.tieOrigin)) hand.set(n, hand.get(n.tieOrigin));
            else fresh.push(n);
          }
          if (!fresh.length) continue;
          const ps = fresh.slice().sort((a, b) => a.realValue - b.realValue);
          const lo = ps[0].realValue, hi = ps[ps.length - 1].realValue;
          let cut = -1;   // índice: ps[0..cut] = esquerda, resto = direita
          if (hi - lo > SPAN) {
            // maior intervalo entre notas vizinhas (com as duas partes cabendo numa mão, se der)
            let best = -1, bestGap = -1;
            for (let i = 0; i < ps.length - 1; i++) {
              const gap = ps[i + 1].realValue - ps[i].realValue;
              const fits = ps[i].realValue - lo <= SPAN && hi - ps[i + 1].realValue <= SPAN;
              const score = gap + (fits ? 100 : 0);
              if (score > bestGap) { bestGap = score; best = i; }
            }
            cut = best;
          } else {
            const c = (lo + hi) / 2;
            let left;
            if (c >= MID_C) left = false;
            else if (c < LOW) left = true;
            else {
              // faixa do meio (Sol 3 ao Si 3): fica com a mão que estava mais perto
              const dR = lastR == null ? 99 : Math.abs(lastR - c), dL = lastL == null ? 99 : Math.abs(lastL - c);
              left = dL < dR;
            }
            cut = left ? ps.length - 1 : -1;
          }
          ps.forEach((n, i) => hand.set(n, i <= cut ? 'L' : 'R'));
          if (cut >= 0) lastL = ps[0].realValue;
          if (cut < ps.length - 1) lastR = ps[ps.length - 1].realValue;
        }
      }
    }
    return hand;
  }

  /* "Automático": separa só quando as duas mãos tocam de verdade (a mão mais fraca com pelo menos 10% das notas);
     senão fica uma pauta — clave de Fá quando a música é quase toda grave (3/4 das notas abaixo do Sol 3). */
  const MIN_SHARE = 0.10, LOW_SHARE = 0.75;
  function decide(track) {
    const hand = assign(track); let L = 0, R = 0, low = 0, n = 0;
    for (const [note, h] of hand) { if (note.isTieDestination) continue; n++; if (h === 'L') L++; else R++; if (note.realValue < LOW + 2) low++; }
    if (!n) return 'G';
    if (Math.min(L, R) / n >= MIN_SHARE) return 'two';
    return low / n >= LOW_SHARE ? 'F' : 'G';
  }

  let NEXT_ID = 2000000000;   // ids das cópias (não podem repetir os da pauta de cima)
  const g = (m, k) => (m instanceof Map ? m.get(k) : m[k]);
  const s = (m, k, v) => { if (m instanceof Map) m.set(k, v); else m[k] = v; };

  // pausas seguidas (o que sobrou de cada mão) viram pausas maiores e alinhadas: mais fácil de ler
  const tk = (d, dots) => (d > 0 ? 3840 / d : 3840 * -d) * (dots === 1 ? 1.5 : dots === 2 ? 1.75 : 1);
  function tidyRests(beats) {
    const out = []; let pos = 0, run = null;
    const isRest = b => !(g(b, 'notes') || []).length && !g(b, 'isempty') && !(g(b, 'tupletnumerator') > 0) && !g(b, 'gracetype');
    const flush = () => {
      if (!run) return;
      if (run.list.length < 2) { out.push(...run.list); run = null; return; }
      let p = run.start, left = run.len;
      while (left > 0.5) {
        let d = 64;
        for (const c of [1, 2, 4, 8, 16, 32, 64]) { const L = 3840 / c; if (L <= left + 0.5 && Math.abs(p % L) < 0.5) { d = c; break; } }
        const L = 3840 / d, b = structuredClone(run.list[0]);
        s(b, 'id', NEXT_ID++); s(b, 'duration', d); s(b, 'dots', 0); s(b, 'notes', []);
        if (p > run.start) { s(b, 'text', null); s(b, 'chordid', null); s(b, 'lyrics', null); s(b, 'automations', []); }
        out.push(b); p += L; left -= L;
      }
      run = null;
    };
    for (const b of beats) {
      const num = g(b, 'tupletnumerator'), den = g(b, 'tupletdenominator');
      const len = g(b, 'gracetype') ? 0 : tk(g(b, 'duration'), g(b, 'dots')) * (num > 0 && den > 0 ? den / num : 1);
      if (isRest(b)) { if (!run) run = { start: pos, len: 0, list: [] }; run.len += len; run.list.push(b); }
      else { flush(); out.push(b); }
      pos += len;
    }
    flush();
    return out;
  }
  /** partitura só para desenhar, com as trilhas "tracks" (índices) em pauta dupla; null se nada a fazer */
  /** tracks: índices das trilhas que viram pauta dupla; fTracks: trilhas que ficam numa pauta só, em clave de Fá */
  function build(score, tracks, at, settings, fTracks) {
    const ok = i => { const t = score.tracks[i]; return t && t.staves.length === 1; };
    const todo = tracks.filter(ok), fs = (fTracks || []).filter(i => ok(i) && !todo.includes(i));
    if (!todo.length && !fs.length) return null;
    const J = at.model.JsonConverter, Clef = at.model.Clef, Ott = at.model.Ottavia;
    const o = J.scoreToJsObject(score);
    const tj = g(o, 'tracks');
    for (const ti of fs) g(g(tj[ti], 'staves')[0], 'bars').forEach(bj => { s(bj, 'clef', Clef.F4); if (Ott && Ott.Regular != null) s(bj, 'clefottava', Ott.Regular); });
    for (const ti of todo) {
      const track = score.tracks[ti], hand = assign(track);
      const staves = g(tj[ti], 'staves'), s0 = staves[0], s1 = structuredClone(s0);
      staves.push(s1);
      const st = track.staves[0];
      [s0, s1].forEach((sj, which) => {
        const kept = [], idMap = new Map();
        s(sj, 'showtablature', false); s(sj, 'showstandardnotation', true); s(sj, 'showslash', false); s(sj, 'shownumbered', false);
        g(sj, 'bars').forEach((bj, bi) => {
          s(bj, 'clef', which ? Clef.F4 : Clef.G2); if (Ott && Ott.Regular != null) s(bj, 'clefottava', Ott.Regular);
          if (which) s(bj, 'id', NEXT_ID++);
          const bar = st.bars[bi];
          g(bj, 'voices').forEach((vj, vi) => {
            if (which) s(vj, 'id', NEXT_ID++);
            const voice = bar && bar.voices[vi];
            g(vj, 'beats').forEach((ej, ki) => {
              const beat = voice && voice.beats[ki];
              const keep = (g(ej, 'notes') || []).filter((nj, ni) => {
                const n = beat && beat.notes[ni];
                const h = n ? hand.get(n) || (n.realValue < MID_C ? 'L' : 'R') : 'R';
                // ligadura sem nota de origem (arquivo assim): desenha a nota sem a ligadura em vez de quebrar
                if (n && n.isTieDestination && !n.tieOrigin) s(nj, 'istiedestination', false);
                return which ? h === 'L' : h === 'R';
              });
              s(ej, 'notes', keep);
              keep.forEach(nj => kept.push(nj));
              if (which) {
                s(ej, 'id', NEXT_ID++); keep.forEach(nj => { const nid = NEXT_ID++; idMap.set(g(nj, 'id'), nid); s(nj, 'id', nid); });
                // o que é da música toda (cifra, texto, letra, mudanças) fica só na pauta de cima
                s(ej, 'chordid', null); s(ej, 'text', null); s(ej, 'lyrics', null); s(ej, 'automations', []); s(ej, 'showtimer', false); s(ej, 'showdynamics', false);
              }
            });
            const bs = g(vj, 'beats');
            if (vi > 0 && bs.every(x => !(g(x, 'notes') || []).length)) {
              // voz extra sem nada nesta mão: some (não enche a pauta de pausas)
              const e = structuredClone(bs[0]); s(e, 'id', NEXT_ID++); s(e, 'notes', []); s(e, 'isempty', true); s(e, 'duration', 1); s(e, 'dots', 0); s(e, 'tupletnumerator', -1); s(e, 'tupletdenominator', -1);
              s(vj, 'beats', [e]);
            } else s(vj, 'beats', tidyRests(bs));
          });
        });
        // ligações entre notas (ligadura, ligado, slide…) apontam por id: na cópia, ids novos; se a outra nota foi para a outra mão, a ligação sai
        const ids = new Set(kept.map(nj => g(nj, 'id')));
        kept.forEach(nj => {
          const keys = nj instanceof Map ? [...nj.keys()] : Object.keys(nj);
          keys.forEach(k => {
            if (!/noteid$/.test(k)) return;
            let v = g(nj, k); if (v == null || v === -1) return;
            if (idMap.has(v)) v = idMap.get(v);
            if (!ids.has(v)) { s(nj, k, -1); if (k === 'tieoriginnoteid') s(nj, 'istiedestination', false); if (k === 'sluroriginnoteid') s(nj, 'isslurdestination', false); }
            else s(nj, k, v);
          });
        });
      });
    }
    return J.jsObjectToScore(o, settings);
  }

  root.TabHands = { assign, build, decide };
})(typeof window !== 'undefined' ? window : this);
