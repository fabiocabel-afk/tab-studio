/* Tab Studio — editor para celular (modo edição).
 * A partitura do app (alphaTab) é convertida para um modelo leve, editado aqui com a pauta própria.
 * Ao concluir/salvar, só os compassos alterados voltam para uma cópia da partitura original:
 * batidas e notas que vieram do arquivo são reaproveitadas (com tudo o que o editor ainda não mexe,
 * como dinâmica, acentos, notas de enfeite), e só os campos editados mudam. */
(function (root) {
  'use strict';
  const OPEN = { cur: null };
  const DRUMMIDI = { snare: 38, hho: 46, hhc: 42, hhp: 44, kick: 36, kick2: 35, t1: 50, t2: 48, t3: 47, t4: 45, f1: 43, f2: 41, ride: 51, rideb: 53, china: 52, crash2: 49, crash: 57 };
  const MIDIDRUM = { 35: 'kick2', 36: 'kick', 37: 'snare', 38: 'snare', 39: 'snare', 40: 'snare', 41: 'f2', 42: 'hhc', 43: 'f1', 44: 'hhp', 45: 't4', 46: 'hho', 47: 't3', 48: 't2', 49: 'crash2', 50: 't1', 51: 'ride', 52: 'china', 53: 'rideb', 54: 'hhc', 55: 'crash', 56: 'rideb', 57: 'crash', 59: 'ride' };
  // peças de bateria padrão (mesma tabela do alphaTab/Guitar Pro): nome, linha na pauta, cabeças de nota
  const ARTIC = { 38: ['Snare', 3, 57508, 57507, 57506], 46: ['Charley', -1, 57523, 57523, 57523], 42: ['Charley', -1, 57513, 57513, 57513], 44: ['Charley', 9, 57513, 57513, 57513],
    36: ['Kick Drum', 7, 57508, 57507, 57506], 35: ['Acoustic Kick Drum', 8, 57508, 57507, 57506], 50: ['Tom Very High', 1, 57508, 57507, 57506], 48: ['Tom High', 2, 57508, 57507, 57506],
    47: ['Tom Medium', 4, 57508, 57507, 57506], 45: ['Tom Low', 5, 57508, 57507, 57506], 43: ['Tom Very Low', 6, 57508, 57507, 57506], 41: ['Very Low Floor Tom', 5, 57508, 57507, 57506],
    51: ['Ride', 0, 57513, 57513, 57513], 53: ['Ride', 0, 57565, 57565, 57565], 52: ['China', -3, 57593, 57593, 57593], 49: ['Crash High', -2, 57592, 57592, 57592], 57: ['Crash Medium', -1, 57592, 57592, 57592] };
  function mkArt(M, midi, list) {
    const d = ARTIC[midi];
    if (d) return new M.InstrumentArticulation(d[0], d[1], midi, d[2], d[3], d[4], -1, 1, midi);
    const a = new M.InstrumentArticulation(); if (list.length) Object.assign(a, list[0]); a.outputMidiNumber = midi; a.id = 2000 + midi; a.elementType = 'drum' + midi; return a;
  }
  const SLOUT = { 1: 'shift', 2: 'legato', 3: 'outUp', 4: 'outDown' }, SLIN = { 1: 'inBelow', 2: 'inAbove' }, HT = { 1: 'N', 2: 'A', 3: 'P', 4: 'T', 5: 'S' };
  const SLOUT_R = { shift: 1, legato: 2, outUp: 3, outDown: 4 }, SLIN_R = { inBelow: 1, inAbove: 2 }, HT_R = { N: 1, A: 2, P: 3, T: 4, S: 5 };
  // tira as ligações com a original (para o que foi copiado/colado virar novo)
  function fresh(o) { if (Array.isArray(o)) return o.map(fresh); if (o && typeof o === 'object') { const r = {}; for (const k in o) if (k[0] !== '_') r[k] = fresh(o[k]); return r; } return o; }
  const progOf = t => t.playbackInfo ? t.playbackInfo.program : 0;
  const kindOfTrack = t => { const st = t.staves[0], p = progOf(t); if (st.isPercussion) return 'drum'; if (!st.tuning.length) return 'keys'; if (p >= 32 && p <= 39) return 'bass'; if ((p >= 24 && p <= 31) || (p >= 104 && p <= 107)) return 'gtr'; return 'keys'; };
  const pk = n => JSON.stringify([n.s, n.f, n.m, n.p]);
  const rk = bt => JSON.stringify([bt.d, !!bt.dot, bt.dd || 0, bt.tup || 0, bt.tn || 0, bt.td || 0, bt.wh || null]);
  const nk = n => JSON.stringify([n.s, n.f, n.m, n.p, n.fx || null]);
  const fxk = n => JSON.stringify(n.fx || null);

  /* ---------- partitura do app → modelo ---------- */
  function importScore(score) {
    const song = { title: score.title || '', subtitle: score.subTitle || '', artist: score.artist || '', album: score.album || '', words: score.words || '', music: score.music || '', copyright: score.copyright || '', tab: score.tab || '', instructions: score.instructions || '', notice: score.notices || '', tempo: Math.round(score.tempo || 120) };
    if (score.__ts && Array.isArray(score.__ts.keys) && score.__ts.keys.length) song.keys = score.__ts.keys.map(k => ({ root: +k.root || 0, scale: String(k.scale || 'Maior') }));   // tons da música (formato .tbs)
    const tracks = [], keys = [], vkeys = [], metas = [], tunings = [];
    score.tracks.forEach((t, ti) => {
      const st = t.staves[0], kind = kindOfTrack(t), ns = st.tuning.length;
      const col = t.color && t.color.rgba ? t.color.rgba.slice(0, 7).toLowerCase() : '#8a4fc0';
      const tr = { name: t.name || ('Trilha ' + (ti + 1)), color: col, prog: kind === 'drum' ? 'drums' : progOf(t), kind, bars: [], _ti: ti };
      if (kind === 'gtr' || kind === 'bass') { tr.tuning = st.tuning.slice(); tr.clef = kind === 'bass' ? 'bass' : 'treble'; tr.shift = -(st.displayTranspositionPitch || 0); }
      if (kind === 'keys') { tr.shift = -(st.displayTranspositionPitch || 0); }
      let lowSum = 0, lowN = 0;
      // uma voz de um compasso → batidas do editor (vozes 2–4 vazias viram [])
      const convV = (v, vi) => {
        const out = []; let grace = [];
        if (vi > 0 && (!v || v.isEmpty || v.beats.every(be => be.isEmpty))) return out;
        (v ? v.beats : []).forEach((be, k) => {
          if (be.graceType) { grace.push(k); return; }
          const bt = { d: be.duration, dot: be.dots > 0, notes: [], _r: k };
          if (be.dots > 1) bt.dd = be.dots;
          if (be.tupletNumerator > 0) { if (be.tupletNumerator === 3 && be.tupletDenominator === 2) bt.tup = 3; else { bt.tn = be.tupletNumerator; bt.td = be.tupletDenominator; } }
          if (be.whammyBarPoints && be.whammyBarPoints.length) bt.wh = be.whammyBarPoints.map(p => Math.round(p.value));
          if (grace.length) { bt._g = grace; grace = []; }
          try { const ch = be.chord; if (ch && ch.name) bt.chord = ch.name; } catch (e) { /* sem acorde */ }
          be.notes.forEach((n, j) => {
            let nn;
            if (kind === 'drum') { const m = n.realValue; nn = { p: MIDIDRUM[m] || 'snare', _r: [k, j] }; }
            else {
              const fx = {};
              if (kind === 'keys') nn = { m: n.isStringed ? st.tuning[ns - n.string] + n.fret : n.calculateRealValue(false, false), fx, _r: [k, j] };
              else nn = { s: ns - n.string, f: n.fret, fx, _r: [k, j] };
              if (n.hasBend && n.bendPoints) { let BPs = n.bendPoints.map(p => [Math.round(p.offset * 1000) / 1000, Math.round(p.value)]); if (BPs.length === 4 && BPs[1][0] === BPs[2][0]) BPs.splice(2, 1); fx.bend = BPs.map(p => p[1]); const T = BPs.map(p => p[0]), L = T.length; if (!T.every((t, k) => t === (L > 1 ? Math.round(k / (L - 1) * 60) : 0))) fx.bendT = T; }
              if (n.vibrato) fx.vib = n.vibrato > 1 ? 2 : 1;
              if (n.slideOutType && SLOUT[n.slideOutType]) fx.slide = SLOUT[n.slideOutType]; else if (n.slideInType && SLIN[n.slideInType]) fx.slide = SLIN[n.slideInType];
              if (n.harmonicType && HT[n.harmonicType]) fx.harm = (n.harmonicType === 2 || n.harmonicType === 4) ? { t: HT[n.harmonicType], o: [12, 7, 5].reduce((a, o) => Math.abs(o - n.harmonicValue) < Math.abs(a - n.harmonicValue) ? o : a, 12) } : { t: HT[n.harmonicType] };
              if (n.isPalmMute) fx.pm = 1; if (n.isLetRing) fx.ring = 1; if (n.isDead) fx.dead = 1; if (n.isHammerPullOrigin) fx.hp = 1; if (n.isTieDestination) fx.tie = 1; if (be.tap) fx.tap = 1;
              if (kind === 'keys') { lowSum += nn.m; lowN++; }
            }
            nn._k = nk(nn); bt.notes.push(nn);
          });
          bt._k = rk(bt);
          out.push(bt);
        });
        return out;
      };
      st.bars.forEach(bar => { const out = convV(bar.voices[0], 0); if (!out.length) out.push({ d: 1, dot: false, notes: [], _r: -1, _k: '' }); tr.bars.push(out); });
      // vozes 2, 3 e 4 (como no Guitar Pro): tr.vx[k] = compassos daquela voz ([] = voz vazia no compasso)
      for (let k = 1; k <= 3; k++) { const arr = st.bars.map(bar => convV(bar.voices[k], k)); if (arr.some(bb => bb.length)) { tr.vx = tr.vx || [null, null, null, null]; tr.vx[k] = arr; } }
      if (kind === 'keys') tr.clef = (lowN && lowSum / lowN < 55) || (st.bars[0] && st.bars[0].clef === 3) ? 'bass' : 'treble';
      if (kind === 'drum') tr.clef = 'treble';
      tracks.push(tr);
      keys.push(tr.bars.map(b => JSON.stringify(b)));
      vkeys.push([null, 1, 2, 3].map(k => k && tr.vx && tr.vx[k] ? tr.vx[k].map(b => JSON.stringify(vNorm(b))) : null));
      metas.push(JSON.stringify([tr.name, tr.color])); tunings.push(tr.tuning ? tr.tuning.join() : '');
    });
    return { ts: score.__ts || null, song, songKey: JSON.stringify(song), tracks, keys, vkeys, metas, tunings, nBars: score.masterBars.length, nTracks: score.tracks.length };
  }
  // ficha sem o mapa de compassos (_bm: [compasso original ou -1, numerador, denominador, anacruse])
  // voz 2–4 de um compasso: só pausas = voz vazia
  function vNorm(bb) { return bb && bb.some(bt => bt.notes && bt.notes.length) ? bb : []; }
  const vKeyOf = (t, k, bi) => JSON.stringify(vNorm(t.vx && t.vx[k] ? t.vx[k][bi] : null));
  function songKey(s) { const c = Object.assign({}, s); delete c._bm; return JSON.stringify(c); }
  function bmIdentity(S, IMP) { const bm = S.song._bm; return !bm || (bm.length === IMP.nBars && bm.every((x, i) => x[0] === i)); }
  // com outra voz ativa no editor, t.bars é aquela voz e a voz 1 fica em t.vx[0]: aqui volta tudo ao lugar (sem mexer no editor)
  function canon(S) {
    const v = S.c && S.c.v; if (!v) return S.tracks;
    return S.tracks.map(t => { if (!t.vx) return t; const vx = t.vx.slice(); vx[v] = t.bars; const bars = vx[0] || t.bars; vx[0] = null; return Object.assign({}, t, { bars, vx }); });
  }
  function isDirty(S, IMP) {
    S = Object.assign({}, S, { tracks: canon(S) });
    if (songKey(S.song) !== IMP.songKey) return true;
    if (!bmIdentity(S, IMP)) return true;
    if (S.tracks.length !== IMP.nTracks) return true;
    return S.tracks.some((t, ti) => { const o = t._ti; if (o !== ti) return true;
      return JSON.stringify([t.name, t.color]) !== IMP.metas[o] || (t.tuning ? t.tuning.join() : '') !== IMP.tunings[o] || t.bars.length !== IMP.keys[o].length || t.bars.some((b, bi) => JSON.stringify(b) !== IMP.keys[o][bi])
        || [1, 2, 3].some(k => t.bars.some((_, bi) => vKeyOf(t, k, bi) !== (IMP.vkeys && IMP.vkeys[o] && IMP.vkeys[o][k] ? IMP.vkeys[o][k][bi] : '[]'))); });
  }

  /* ---------- modelo → cópia da partitura original ---------- */
  function writeBack(at, baseJson, IMP, S, settings) {
    S = Object.assign({}, S, { tracks: canon(S) });
    const M = at.model, sc = M.JsonConverter.jsonToScore(baseJson, settings);
    // ficha
    const s = S.song, s0 = JSON.parse(IMP.songKey);
    const F = { title: 'title', subtitle: 'subTitle', artist: 'artist', album: 'album', words: 'words', music: 'music', copyright: 'copyright', tab: 'tab', instructions: 'instructions', notice: 'notices' };
    for (const k in F) if (s[k] !== s0[k]) sc[F[k]] = s[k];
    // dados do Tab Studio que não existem no Guitar Pro (vão no .tbs): tons da música
    { const ts = Object.assign({}, IMP.ts || {}); if (s.keys && s.keys.length) ts.keys = s.keys.map(k => ({ root: k.root, scale: k.scale })); else delete ts.keys; if (Object.keys(ts).length) sc.__ts = ts; }
    if (s.tempo !== s0.tempo) { const mb = sc.masterBars[0]; const a = mb.tempoAutomations.find(x => x.ratioPosition === 0); if (a) a.value = s.tempo; else mb.tempoAutomations.unshift(M.Automation.buildTempoAutomation(false, 0, s.tempo, 2)); }
    // compassos inseridos/excluídos/movidos: cada compasso original leva junto o que é dele (seção, repetição, andamento, outras vozes)
    const bmap = S.song._bm ? S.song._bm.map(x => x[0]) : null;
    if (bmap && !bmIdentity(S, IMP)) {
      const oldMB = sc.masterBars.slice(), oldBars = sc.tracks.map(t => t.staves.map(st => st.bars.slice())), keptO = new Set(bmap.filter(o => o >= 0));
      // mudança de andamento num compasso excluído passa para o próximo compasso que ficou (o resto da música continua no andamento certo)
      oldMB.forEach((mb, o) => {
        if (keptO.has(o) || !mb.tempoAutomations.length) return;
        let o2 = o + 1; while (o2 < oldMB.length && !keptO.has(o2)) o2++; if (o2 >= oldMB.length) return;
        const tgt = oldMB[o2]; if (!tgt.tempoAutomations.some(a => a.ratioPosition === 0)) tgt.tempoAutomations.unshift(M.Automation.buildTempoAutomation(false, 0, mb.tempoAutomations[mb.tempoAutomations.length - 1].value, 2));
      });
      const near = i => { for (let d = 1; d < bmap.length; d++) { if (i - d >= 0 && bmap[i - d] >= 0) return bmap[i - d]; if (i + d < bmap.length && bmap[i + d] >= 0) return bmap[i + d]; } return -1; };
      const newMB = bmap.map((o, i) => {
        if (o >= 0) return oldMB[o];
        const mb = new M.MasterBar(), r = oldMB[near(i)] || oldMB[0]; mb.timeSignatureNumerator = S.song._bm[i][1]; mb.timeSignatureDenominator = S.song._bm[i][2];
        if (r) mb.tripletFeel = r.tripletFeel; return mb;
      });
      if (!newMB[0].tempoAutomations.some(a => a.ratioPosition === 0)) newMB[0].tempoAutomations.unshift(M.Automation.buildTempoAutomation(false, 0, S.song.tempo || sc.tempo || 120, 2));
      newMB.forEach(mb => { if (mb.isAnacrusis && mb !== newMB[0]) mb.isAnacrusis = false; });
      sc.masterBars = newMB;
      sc.tracks.forEach((t, ti) => t.staves.forEach((st, si) => {
        const ob = oldBars[ti][si];
        st.bars = bmap.map((o, i) => {
          if (o >= 0) return ob[o];
          const rb = ob[near(i)] || ob[0], bar = new M.Bar(); bar.clef = rb ? rb.clef : M.Clef.G2;
          if (rb) { bar.keySignature = rb.keySignature; bar.keySignatureType = rb.keySignatureType; }
          const vc = rb ? rb.voices.length : 1;
          for (let v = 0; v < vc; v++) { const voice = new M.Voice(); const e = new M.Beat(); e.duration = M.Duration.Whole; e.isEmpty = v > 0; voice.addBeat(e); bar.addVoice(voice); }
          return bar;
        });
      }));
    }
    // compassos novos no fim
    const want = Math.max(...S.tracks.map(t => t.bars.length));
    while (sc.masterBars.length < want) {
      const ref = sc.masterBars[sc.masterBars.length - 1], mb = new M.MasterBar();
      mb.timeSignatureNumerator = ref.timeSignatureNumerator; mb.timeSignatureDenominator = ref.timeSignatureDenominator;
      sc.addMasterBar(mb);
      for (const t of sc.tracks) for (const st of t.staves) {
        const rb = st.bars[st.bars.length - 1], bar = new M.Bar(); bar.clef = rb ? rb.clef : M.Clef.G2;
        if (rb) { bar.keySignature = rb.keySignature; bar.keySignatureType = rb.keySignatureType; }
        const vc = rb ? rb.voices.length : 1;
        for (let v = 0; v < vc; v++) { const voice = new M.Voice(); const e = new M.Beat(); e.duration = M.Duration.Whole; e.isEmpty = v > 0; voice.addBeat(e); bar.addVoice(voice); }
        st.addBar(bar);
      }
    }
    // trilhas: as originais (pelo _ti) na nova ordem, as removidas saem, as novas são criadas do zero
    const kept = new Set(S.tracks.map(t => t._ti).filter(x => x != null)), usedCh = new Set();
    S.tracks.forEach(tr => { if (tr._ti != null) { const pi = sc.tracks[tr._ti].playbackInfo; usedCh.add(pi.primaryChannel); usedCh.add(pi.secondaryChannel); } });
    const freeCh = () => { for (let c = 0; c < 64; c++) if (c !== 9 && !usedCh.has(c)) { usedCh.add(c); return c; } return 0; };
    const list = S.tracks.map(tr => tr._ti != null ? sc.tracks[tr._ti] : newTrack(M, sc, tr, freeCh));
    const map = S.tracks.map(tr => tr._ti != null ? tr._ti : -1);
    S.tracks.forEach((tr, ti) => {
      const t = list[ti], o = tr._ti, isNewT = o == null;
      const baseKeys = isNewT ? [] : IMP.keys[o];
      const [nm0, col0] = isNewT ? ['', ''] : JSON.parse(IMP.metas[o]);
      if (tr.name !== nm0) { t.name = tr.name; t.shortName = tr.name.substring(0, 10); }
      if (tr.color !== col0) { const h = tr.color.replace('#', ''); t.color = new M.Color(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 255); }
      const st = t.staves[0];
      // afinação nova: as notas que o editor não mexe (apojaturas, outras vozes) acompanham
      let forceAll = false;
      if (!isNewT && tr.tuning && tr.tuning.join() !== IMP.tunings[o]) {
        const oldT = st.tuning.slice(), nsO = oldT.length, nT = tr.tuning, nsN = nT.length, bySound = tr._tmode !== 'frets' || nsO !== nsN;
        forceAll = nsO !== nsN;
        if (bySound || forceAll) for (const bar of st.bars) bar.voices.forEach((v, vi) => v.beats.forEach(b2 => { if (vi === 0 && !b2.graceType) return; b2.notes.forEach(q => {
          if (!(q.string > 0)) return; const m = oldT[nsO - q.string] + q.fret; let best = null;
          nT.forEach((op, k) => { const f = m - op; if (f >= 0 && (best === null || f < best.f)) best = { k, f }; }); if (!best) best = { k: nsN - 1, f: 0 };
          q.string = nsN - best.k; q.fret = best.f; }); }));
        st.stringTuning.tunings = nT.slice(); try { st.stringTuning.name = ''; } catch (e) { /* ok */ }
      }
      const ns = st.tuning.length;
      const writeVoice = (mbar, bi, vi, baseK) => {
        const ob = bmap ? bmap[bi] : bi, key = vi ? JSON.stringify(vNorm(mbar)) : JSON.stringify(mbar);
        if (!forceAll && ob != null && ob >= 0 && key === (baseK ? baseK[ob] : (vi ? '[]' : null))) return;
        const bar = st.bars[bi]; if (!bar) return;
        if (vi) {   // vozes 2–4: cria as que faltam; voz vazia = uma batida vazia (é assim no Guitar Pro)
          if (!vNorm(mbar).length) { if (bar.voices[vi]) { const vv = bar.voices[vi]; vv.beats = []; const e = new M.Beat(); e.duration = M.Duration.Whole; e.isEmpty = true; vv.addBeat(e); } return; }
          while (bar.voices.length <= vi) { const vv = new M.Voice(); const e = new M.Beat(); e.duration = M.Duration.Whole; e.isEmpty = true; vv.addBeat(e); bar.addVoice(vv); }
        }
        let voice = bar.voices[vi]; if (!voice) { voice = new M.Voice(); bar.addVoice(voice); }
        const old = voice.beats.slice(), used = new Set();
        const nb = [];
        mbar.forEach(bt => {
          if (bt._g) bt._g.forEach(k => { if (old[k] && !used.has(old[k])) { used.add(old[k]); nb.push(old[k]); } });
          let be = bt._r != null && bt._r >= 0 ? old[bt._r] : null;
          if (be && used.has(be)) be = null;
          if (!be) { be = new M.Beat(); be.isEmpty = false; }
          used.add(be);
          if (!bt._k || rk(bt) !== bt._k || !be.voice) {
            be.duration = bt.d; be.dots = bt.dot ? (bt.dd || 1) : 0;
            if (bt.tup) { be.tupletNumerator = 3; be.tupletDenominator = 2; } else if (bt.tn) { be.tupletNumerator = bt.tn; be.tupletDenominator = bt.td; } else { be.tupletNumerator = -1; be.tupletDenominator = -1; }
            be.whammyBarPoints = null; be.maxWhammyPoint = null; be.minWhammyPoint = null;
            if (bt.wh && ns) bt.wh.forEach((v, k) => be.addWhammyBarPoint(new M.BendPoint(bt.wh.length > 1 ? Math.round(k / (bt.wh.length - 1) * 60) : 0, v)));
            if (!bt.wh) be.whammyBarType = 0;
          }
          be.isEmpty = false;
          // notas: reaproveita as originais (mesmo que tenham trocado de batida dentro do compasso)
          const notes = [];
          let tap = false;
          bt.notes.forEach(n => {
            let no = null;
            if (n._r) { const ob = old[n._r[0]]; no = ob ? ob.notes[n._r[1]] || null : null; if (no && notes.includes(no)) no = null; }
            const isNew = !no; if (!no) no = new M.Note();
            const changedPos = isNew || forceAll || pk(n) !== JSON.stringify(JSON.parse(n._k).slice(0, 4));
            if (changedPos) {
              if (tr.kind === 'drum') {
                const midi = DRUMMIDI[n.p] || 38, list = t.percussionArticulations;
                if (ns && isNew) { let smp = NaN; for (const bb of st.bars) { for (const vv of bb.voices) for (const b2 of vv.beats) { const q = b2.notes.find(x => x.string > 0); if (q) { smp = q.string; break; } } if (smp > 0) break; } no.string = smp > 0 ? smp : ns; }   // arquivos antigos guardam a bateria "na corda"
                if (!list.length && !isNewT) no.percussionArticulation = midi;   // trilha antiga sem lista (alphaTex): número da peça direto
                else { let idx = list.findIndex(a => a.outputMidiNumber === midi); if (idx < 0) { list.push(mkArt(M, midi, list)); idx = list.length - 1; } no.percussionArticulation = idx; }
              } else if (n.s != null && ns) { no.string = ns - n.s; no.fret = n.f; no.octave = NaN; no.tone = NaN; }
              else if (n.m != null) {
                if (ns) { let best = null; st.tuning.forEach((o, k) => { const f = n.m - o; if (f >= 0 && (best === null || f < best.f)) best = { s: k, f }; }); if (!best) best = { s: 0, f: Math.max(0, n.m - st.tuning[0]) }; no.string = ns - best.s; no.fret = best.f; }
                else { no.octave = Math.floor(n.m / 12); no.tone = n.m % 12; }
              }
            }
            if (tr.kind !== 'drum' && (isNew || fxk(n) !== JSON.stringify(JSON.parse(n._k)[4]))) applyFx(M, no, n.fx || {}, ns);
            if (n.fx && n.fx.tap) tap = true;
            notes.push(no);
          });
          be.notes = []; be.noteStringLookup && be.noteStringLookup.clear && be.noteStringLookup.clear();
          notes.forEach(no => be.addNote(no));
          if (tr.kind !== 'drum' && bt.notes.length) be.tap = tap;
          nb.push(be);
        });
        voice.beats = []; nb.forEach(be => voice.addBeat(be));
        if (!nb.length) { const e = new M.Beat(); e.duration = M.Duration.Whole; if (vi) e.isEmpty = true; voice.addBeat(e); }
      };
      tr.bars.forEach((mbar, bi) => writeVoice(mbar, bi, 0, baseKeys));
      for (let k = 1; k <= 3; k++) { const had = !isNewT && IMP.vkeys && IMP.vkeys[o] && IMP.vkeys[o][k]; if (!(tr.vx && tr.vx[k]) && !had) continue; tr.bars.forEach((_, bi) => writeVoice(tr.vx && tr.vx[k] ? (tr.vx[k][bi] || []) : [], bi, k, had || null)); }
      // todas as barras da pauta com o mesmo número de vozes (o alphaTab e o Guitar Pro esperam assim)
      { const mx = Math.max(1, ...st.bars.map(bar => bar.voices.length)); st.bars.forEach(bar => { while (bar.voices.length < mx) { const vv = new M.Voice(); const e = new M.Beat(); e.duration = M.Duration.Whole; e.isEmpty = true; vv.addBeat(e); bar.addVoice(vv); } }); }
    });
    // nova lista de trilhas (índices refeitos); ajustes "por trilha" da folha de estilo acompanham
    const ss = sc.stylesheet; ['perTrackChordDiagramsOnTop', 'perTrackDisplayTuning', 'perTrackMultiBarRest'].forEach(k => {
      const v = ss && ss[k]; if (!v) return;
      if (v instanceof Map) { const nm = new Map(); map.forEach((o, i) => { if (o >= 0 && v.has(o)) nm.set(i, v.get(o)); }); ss[k] = nm; }
      else if (v instanceof Set) { const nm = new Set(); map.forEach((o, i) => { if (o >= 0 && v.has(o)) nm.add(i); }); ss[k] = nm; } });
    sc.tracks = []; list.forEach(t => sc.addTrack(t));
    const out = M.JsonConverter.jsObjectToScore(M.JsonConverter.scoreToJsObject(sc), settings);
    out.__map = map; if (sc.__ts) out.__ts = sc.__ts; return out;
  }
  function newTrack(M, sc, tr, freeCh) {
    const t = new M.Track(), drum = tr.kind === 'drum';
    t.name = tr.name; t.shortName = tr.name.substring(0, 10);
    t.playbackInfo.program = drum ? 0 : (+tr.prog || 0);
    if (drum) { t.playbackInfo.primaryChannel = 9; t.playbackInfo.secondaryChannel = 9; } else { t.playbackInfo.primaryChannel = freeCh(); t.playbackInfo.secondaryChannel = freeCh(); }
    t.playbackInfo.volume = 15; t.playbackInfo.balance = 8;
    t.ensureStaveCount(1); const st = t.staves[0];
    if (drum) { st.isPercussion = true; st.showTablature = false; st.showStandardNotation = true; }
    else if (tr.tuning) { st.stringTuning.tunings = tr.tuning.slice(); st.showTablature = true; st.showStandardNotation = true; st.displayTranspositionPitch = -(tr.shift || 0); }
    else { st.showTablature = false; st.showStandardNotation = true; st.displayTranspositionPitch = -(tr.shift || 0); }
    const clef = drum ? M.Clef.Neutral : tr.clef === 'bass' ? M.Clef.F4 : M.Clef.G2;
    for (let i = 0; i < sc.masterBars.length; i++) { const bar = new M.Bar(); bar.clef = clef; const v = new M.Voice(); const e = new M.Beat(); e.duration = M.Duration.Whole; v.addBeat(e); bar.addVoice(v); st.addBar(bar); }
    return t;
  }
  function applyFx(M, no, fx, ns) {
    no.bendPoints = null; no.maxBendPoint = null; no.bendType = 0;
    if (fx.bend && fx.bend.length) fx.bend.forEach((v, k) => no.addBendPoint(new M.BendPoint(Array.isArray(fx.bendT) && fx.bendT.length === fx.bend.length ? fx.bendT[k] : fx.bend.length > 1 ? Math.round(k / (fx.bend.length - 1) * 60) : 0, v)));
    no.vibrato = fx.vib ? (fx.vib > 1 ? 2 : 1) : 0;
    const sl = fx.slide === 1 || fx.slide === true ? 'shift' : fx.slide;
    no.slideOutType = sl && SLOUT_R[sl] ? SLOUT_R[sl] : 0; no.slideInType = sl && SLIN_R[sl] ? SLIN_R[sl] : 0;
    if (fx.harm && HT_R[fx.harm.t] && ns) { no.harmonicType = HT_R[fx.harm.t]; no.harmonicValue = fx.harm.t === 'N' ? no.fret : (fx.harm.o || 12); } else { no.harmonicType = 0; no.harmonicValue = 0; }
    no.isPalmMute = !!fx.pm; no.isLetRing = !!fx.ring; no.isDead = !!fx.dead; no.isHammerPullOrigin = !!fx.hp; no.isTieDestination = !!fx.tie;
  }

  /* ---------- som (modo Leve), carregado uma vez ---------- */
  const ENG = { st: 'off', p: null, synth: null, out: null, key: '', cache: null, midiKey: '', posFn: null, onFinish: null };
  /* O som roda como o tocador do app: sintetizador num "trabalhador" separado + saída de áudio própria (worklet).
     Rodando na mesma linha da tela (como antes), no celular o desenho da pauta atrasava o áudio e o som saía picotado. */
  function engLoad(url, mkPlayer) {
    if (ENG.p) return ENG.p;
    ENG.st = 'loading';
    ENG.p = fetch(url).then(r => { if (!r.ok) throw new Error('banco de sons: ' + r.status); return r.arrayBuffer(); })
      .then(buf => new Promise((res, rej) => {
        const A = window.alphaTab; let sy = null, out = null;
        try { sy = mkPlayer ? mkPlayer() : null; if (sy) out = sy.output; } catch (e) { console.warn('tocador separado indisponível:', e); sy = null; }
        if (!sy) { out = new A.synth.AlphaSynthScriptProcessorOutput(); sy = new A.synth.AlphaSynth(out, 300); }
        const to = setTimeout(() => rej(new Error('o banco de sons demorou demais')), 20000);
        sy.soundFontLoaded.on(() => { clearTimeout(to); res({ sy, out }); }); sy.loadSoundFont(new Uint8Array(buf), false);
      }))
      .then(({ sy, out }) => {
        ENG.synth = sy; ENG.out = out; ENG.st = 'ready'; sy.masterVolume = 1;
        sy.positionChanged.on(e => { if (ENG.posFn) ENG.posFn(e.currentTick); });
        sy.finished.on(() => { if (ENG.onFinish) ENG.onFinish(); });
      })
      .catch(e => { ENG.p = null; if (mkPlayer) { console.warn('tocador separado falhou, usando o simples:', e); return engLoad(url, null); } ENG.st = 'fail'; console.warn('som do editor indisponível:', e); });
    return ENG.p;
  }

  function open(score, opts) {
    opts = opts || {};
    const STAGE = opts.stage || 1;
    if (OPEN.cur) OPEN.cur.api.close();
    const AC = new AbortController();
    const on = (t, ty, fn, o) => t.addEventListener(ty, fn, o === true ? { capture: true, signal: AC.signal } : Object.assign({}, o || {}, { signal: AC.signal }));
    const WRAP = document.createElement('div'); WRAP.id = 'edm';
    WRAP.innerHTML = "<div class=\"phone\" id=\"phone\">\n    <div class=\"top\">\n      <div class=\"row1\"><button class=\"ibx done\" id=\"doneBtn\">✓ Concluir</button><div class=\"song\" id=\"songLbl\"></div><button class=\"ib\" id=\"songBtn\">♫</button>\n        <div class=\"seg\" id=\"view\"><button data-v=\"tab\">Tab</button><button data-v=\"both\" class=\"on\">Ambas</button><button data-v=\"score\">Pauta</button></div></div>\n      <div class=\"row2\"><div class=\"tline\"><div class=\"tl-open\" id=\"tlLine\"><span class=\"tl-arrow\">▶</span><span class=\"tl-dot\"></span><span class=\"tl-name\"></span><span class=\"tl-bar\"></span></div><button class=\"vchip\" id=\"vChip\">V1</button><div class=\"tl-strip\" id=\"tlStrip\"></div></div></div>\n    </div>\n    <div class=\"sheetwrap\" id=\"sheetWrap\"><div class=\"sheet\" id=\"sheet\"><svg id=\"svg\"></svg><span class=\"focus-tag\" id=\"focusTag\"></span></div><div class=\"zbar\" id=\"zbar\" hidden><button class=\"zout\" id=\"zOut\" aria-label=\"Voltar ao tamanho normal\">1× Voltar</button></div></div><div class=\"holdbar\" id=\"holdBar\" hidden><span class=\"hl\">Segurar</span><button data-ha=\"minus\" aria-label=\"Segurar menos\">−</button><b id=\"holdLen\"></b><button data-ha=\"plus\" aria-label=\"Segurar mais\">＋</button><span class=\"hseg\"><button data-hm=\"one\">Esta nota</button><button data-hm=\"all\">Todas da batida</button></span><button data-ha=\"off\" id=\"holdOff\">Soltar</button></div>\n    <div class=\"ibar\" id=\"ibar\">\n      <div class=\"grp\" id=\"padMode\"><button data-v=\"notes\" class=\"on\" aria-label=\"Notas\">✎</button><button data-v=\"nav\" aria-label=\"Compasso e trilha\">⇅</button><button data-v=\"sel\" aria-label=\"Selecionar\">⬚</button></div>\n      <button class=\"ic play\" id=\"playBtn\" aria-label=\"Ouvir\">▶<small id=\"hearBadge\" hidden>todas</small><small class=\"lpb\" id=\"loopBadge\" hidden>🔁</small></button>\n      <button class=\"ic undoB\" id=\"undoBtn\" aria-label=\"Desfazer\">↶</button><button class=\"ic redoB\" id=\"redoBtn\" aria-label=\"Refazer\">↷</button>\n      <button class=\"ic\" id=\"delBtn\" aria-label=\"Apagar\">⌫</button>\n      <button class=\"chip\" id=\"keyChip\"></button>\n      <button class=\"ic nbeat\" id=\"nbBtn\" aria-label=\"Nova batida\">♪<b>+</b></button><button class=\"ic info\" id=\"infoBtn\" aria-label=\"Ajuda\">i</button>\n    </div>\n    <div class=\"ctrl\">\n      <div class=\"pad\" id=\"pad\">\n        <button class=\"blank\"></button><button data-d=\"up\">▲</button><button class=\"blank\"></button>\n        <button data-d=\"left\">◀</button><button class=\"c\" data-d=\"mid\" id=\"midBtn\"></button><button data-d=\"right\">▶</button>\n        <button class=\"blank\"></button><button data-d=\"down\">▼</button><button class=\"blank\"></button>\n      </div>\n      <div class=\"card\" id=\"actsEdit\">\n        <div class=\"c1\" id=\"cardHead\"></div>\n        <div class=\"c2\" id=\"cardMain\"></div>\n        <div class=\"c3\" id=\"cardTags\"></div><div class=\"cwarn\" id=\"cardWarn\" hidden></div>\n        <div class=\"c4\"><span id=\"padLbl\"></span></div>\n        <div class=\"c5\"><button id=\"addHere\">＋ Nota</button><button id=\"barBtn\">▦ Compasso</button><button id=\"pasteBtn\" hidden>Colar</button><button id=\"pasteMixBtn\" hidden>Combinar</button></div>\n      </div>\n      <div class=\"card\" id=\"actsSel\" hidden>\n        <div class=\"seg\" id=\"selMode\"><button data-v=\"range\" class=\"on\">Trecho</button><button data-v=\"jump\">Salteado</button></div>\n        <div class=\"c1\" id=\"selInfo\"></div>\n        <div class=\"sgrid\"><button id=\"copyBtn\">Copiar</button><button id=\"cutBtn\">Recortar</button><button id=\"paste2Btn\">Colar</button><button id=\"pasteMix2Btn\">Combinar</button><button id=\"selDelBtn\">Apagar</button><button id=\"trBtn\" class=\"hl\">Transpor…</button><button id=\"selClrBtn\">Limpar</button></div>\n      </div>\n    </div>\n    <div class=\"kbwrap\">\n    <div class=\"tabs\" id=\"tabs\"><button data-k=\"frets\"><b>#</b>Casas</button><button data-k=\"piano\"><b>𝄚</b>Piano</button><button data-k=\"drums\"><b>◎</b>Bateria</button><button data-k=\"chords\"><b>♬</b>Acordes</button><button data-k=\"rhythm\"><b>♩</b>Ritmo</button><button data-k=\"fx\"><b>〰</b>Efeitos</button></div>\n    <div class=\"kbd\" id=\"kbd\"></div>\n    </div>\n    <div class=\"tpback\" id=\"tpBack\" hidden></div>\n    <div class=\"tpanel\" id=\"tPanel\" hidden></div>\n    <div class=\"toast\" id=\"edToast\"></div>\n    <div class=\"tipbg\" id=\"tipBg\"><div class=\"tip\" id=\"tip\"></div></div>\n    <div class=\"sheetbg\" id=\"sheetbg\"><div class=\"bs\" id=\"bs\"></div></div>\n  </div>";
    (opts.mount || document.body).appendChild(WRAP);
    const ROOT = WRAP;

    'use strict';
    const $ = id => ROOT.querySelector('#' + id);
    const NAMES = ['Dó', 'Dó♯', 'Ré', 'Ré♯', 'Mi', 'Fá', 'Fá♯', 'Sol', 'Sol♯', 'Lá', 'Lá♯', 'Si'];
    const CIF = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    const SCALES = { 'Menor (natural)': [0, 2, 3, 5, 7, 8, 10], 'Maior': [0, 2, 4, 5, 7, 9, 11], 'Pentatônica menor': [0, 3, 5, 7, 10], 'Pentatônica maior': [0, 2, 4, 7, 9], 'Blues': [0, 3, 5, 6, 7, 10], 'Todas as notas': [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
    const COLORS = ['#642A90', '#8a4fc0', '#FF9901', '#99CC33', '#EC357D', '#0164C9', '#3fb6a8', '#c9c2d6'];
    const DRUMS = [['crash', 'Prato'], ['crash2', 'Prato 2'], ['china', 'China'], ['ride', 'Condução'], ['rideb', 'Sino da condução'], ['hho', 'Chimbal aberto'],
      ['hhc', 'Chimbal'], ['hhp', 'Chimbal pé'], ['t1', 'Tom 1'], ['t2', 'Tom 2'], ['t3', 'Tom 3'], ['t4', 'Tom 4'],
      ['snare', 'Caixa'], ['f1', 'Surdo 1'], ['f2', 'Surdo 2'], ['kick', 'Bumbo'], ['kick2', 'Bumbo 2']];
    const DRUMPOS = { crash: 10, crash2: 11, china: 12, ride: 8, rideb: 8, hho: 9, hhc: 9, hhp: -1, t1: 8, t2: 7, t3: 6, t4: 4, snare: 5, f1: 3, f2: 2, kick: 1, kick2: 0 };
    const DRUMX = { crash: 1, crash2: 1, china: 1, ride: 1, hho: 1, hhc: 1, hhp: 1 };
    const TUNINGS = { gtr: [['E padrão (E A D G B E)', [64, 59, 55, 50, 45, 40]], ['Meio tom abaixo (Eb)', [63, 58, 54, 49, 44, 39]], ['Ré (D G C F A D)', [62, 57, 53, 48, 43, 38]], ['Drop D (D A D G B E)', [64, 59, 55, 50, 45, 38]], ['Drop C (C G C F A D)', [62, 57, 53, 48, 43, 36]], ['7 cordas (B E A D G B E)', [64, 59, 55, 50, 45, 40, 35]], ['7 cordas Drop A', [64, 59, 55, 50, 45, 40, 33]]],
      bass: [['4 cordas E padrão', [43, 38, 33, 28]], ['4 cordas Ré (D)', [41, 36, 31, 26]], ['4 cordas Drop D', [43, 38, 33, 26]], ['5 cordas (B E A D G)', [43, 38, 33, 28, 23]], ['5 cordas Ré (A D G C F)', [41, 36, 31, 26, 21]], ['6 cordas (B E A D G C)', [48, 43, 38, 33, 28, 23]]] };
    const pname = m => CIF[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
    const HISTORY = 5000;
    const GM = [
      ['Pianos', ['Piano acústico', 'Piano brilhante', 'Piano elétrico de cauda', 'Piano honky-tonk', 'Piano elétrico 1', 'Piano elétrico 2', 'Cravo', 'Clavinete']],
      ['Percussão com notas', ['Celesta', 'Glockenspiel', 'Caixinha de música', 'Vibrafone', 'Marimba', 'Xilofone', 'Sinos tubulares', 'Dulcimer']],
      ['Órgãos e sanfonas', ['Órgão drawbar', 'Órgão percussivo', 'Órgão de rock', 'Órgão de igreja', 'Órgão de palheta', 'Acordeão', 'Gaita', 'Acordeão tango']],
      ['Violões e guitarras', ['Violão nylon', 'Violão aço', 'Guitarra jazz', 'Guitarra limpa', 'Guitarra abafada', 'Guitarra overdrive', 'Guitarra distorcida', 'Harmônicos de guitarra']],
      ['Baixos', ['Baixo acústico', 'Baixo de dedo', 'Baixo de palheta', 'Baixo fretless', 'Baixo slap 1', 'Baixo slap 2', 'Baixo synth 1', 'Baixo synth 2']],
      ['Cordas de orquestra', ['Violino', 'Viola', 'Violoncelo', 'Contrabaixo', 'Cordas em trêmolo', 'Cordas em pizzicato', 'Harpa', 'Tímpanos']],
      ['Conjuntos e vozes', ['Orquestra de cordas 1', 'Orquestra de cordas 2', 'Cordas synth 1', 'Cordas synth 2', 'Coro "aah"', 'Voz "ooh"', 'Voz synth', 'Orquestra (ataque)']],
      ['Metais', ['Trompete', 'Trombone', 'Tuba', 'Trompete com surdina', 'Trompa', 'Naipe de metais', 'Metais synth 1', 'Metais synth 2']],
      ['Saxofones e palhetas', ['Sax soprano', 'Sax alto', 'Sax tenor', 'Sax barítono', 'Oboé', 'Corne inglês', 'Fagote', 'Clarinete']],
      ['Flautas', ['Flautim', 'Flauta', 'Flauta doce', 'Flauta de pã', 'Garrafa soprada', 'Shakuhachi', 'Assobio', 'Ocarina']],
      ['Synth solo', ['Lead quadrada', 'Lead dente de serra', 'Lead calliope', 'Lead chiff', 'Lead charango', 'Lead voz', 'Lead quintas', 'Lead baixo + lead']],
      ['Synth fundo (pad)', ['Pad new age', 'Pad quente', 'Pad polysynth', 'Pad coral', 'Pad arco', 'Pad metálico', 'Pad halo', 'Pad varredura']],
      ['Synth efeitos', ['Chuva', 'Trilha sonora', 'Cristal', 'Atmosfera', 'Brilho', 'Goblins', 'Ecos', 'Ficção científica']],
      ['Étnicos', ['Cítara', 'Banjo', 'Shamisen', 'Koto', 'Kalimba', 'Gaita de foles', 'Rabeca', 'Shanai']],
      ['Percussivos', ['Sininho', 'Agogô', 'Steel drum', 'Bloco de madeira', 'Taiko', 'Tom melódico', 'Tambor synth', 'Prato invertido']],
      ['Efeitos sonoros', ['Ruído de traste', 'Respiração', 'Ondas do mar', 'Pássaro', 'Telefone', 'Helicóptero', 'Aplausos', 'Tiro']],
      ['Bateria', ['Bateria padrão']]
    ];
    const kindOf = prog => prog === 'drums' ? 'drum' : prog >= 24 && prog <= 31 ? 'gtr' : prog >= 32 && prog <= 39 ? 'bass' : 'keys';
    const progName = p => p === 'drums' ? 'Bateria padrão' : GM[Math.floor(p / 8)][1][p % 8];

    const B = (d, notes, extra) => Object.assign({ d, dot: false, notes: notes || [] }, extra || {});
    const N = (s, f, fx) => ({ s, f, fx: fx || {} });
    const TUN = { gtr6: [64, 59, 55, 50, 45, 40], gtr7: [64, 59, 55, 50, 45, 40, 35], bass4: [43, 38, 33, 28], bass5: [43, 38, 33, 28, 23] };
    const S = {
      view: 'both', focus: 'tab', selMode: 'range', sel: null, clip: null, trMode: 'dia', hOff: 12, hRing: true, kb: 'frets', move: false, step: 'scale', hear: 'one', root: 9, scale: 'Pentatônica menor', oct: 4, padMode: 'notes', chRoot: 9, chType: 'm',
      song: { title: 'Riff em Lá menor', subtitle: '', artist: 'Exemplo', album: '', words: '', music: '', copyright: '', tab: '', instructions: '', notice: '', tempo: 100 },
      tracks: [
        { name: 'Guitarra', color: '#642A90', prog: 30, kind: 'gtr', tuning: TUN.gtr6, clef: 'treble', shift: 12,
          bars: [
            [B(8, [N(5, 5)]), B(8, [N(4, 7)]), B(8, [N(3, 7)]), B(8, [N(4, 7)]), B(8, [N(5, 8)]), B(8, [N(4, 7)]), B(4, [N(3, 5)])],
            [B(8, [N(2, 5)]), B(8, [N(2, 7, { bend: [0, 4, 2, 3] })]), B(4, [N(1, 5)]), B(8, [N(2, 7)]), B(8, [N(2, 5)]), B(4, [N(3, 7, { vib: 2, ring: 1 })])],
            [B(4, [N(5, 5), N(4, 7)], { chord: 'A5' }), B(4, [N(5, 8), N(4, 10)], { chord: 'C5' }), B(4, [N(5, 10), N(4, 12)], { chord: 'D5' }), B(4, [N(0, 12, { harm: { t: 'N' }, ring: 1 }), N(1, 12, { harm: { t: 'N' }, ring: 1 }), N(2, 12, { harm: { t: 'N' }, ring: 1 })])],
            [B(8, [N(3, 7)]), B(8, [N(3, 9)]), B(8, [N(2, 8)]), B(8, [N(2, 10)]), B(2, [N(1, 10, { vib: 1 })])]
          ] },
        { name: 'Baixo', color: '#FF9901', prog: 33, kind: 'bass', tuning: TUN.bass4, clef: 'bass', shift: 12,
          bars: [
            [B(4, [N(3, 5)]), B(4, [N(3, 5)]), B(4, [N(2, 3)]), B(4, [N(2, 5)])],
            [B(4, [N(1, 5)]), B(4, [N(1, 5)]), B(4, [N(2, 7)]), B(4, [N(2, 5)])],
            [B(2, [N(3, 5)]), B(2, [N(3, 8)])],
            [B(4, [N(2, 0)]), B(4, [N(2, 3)]), B(2, [N(3, 5)])]
          ] },
        { name: 'Bateria', color: '#99CC33', prog: 'drums', kind: 'drum',
          bars: [0, 1, 2, 3].map(() => [0, 1, 2, 3, 4, 5, 6, 7].map(i => B(8, (i % 4 === 0 ? [{ p: 'kick' }] : i % 4 === 2 ? [{ p: 'snare' }] : []).concat([{ p: 'hhc' }])))) }
      ],
      c: { t: 0, b: 0, i: 0, s: 5, step: 30 },
      hist: [], redo: [], play: null
    };
    // a música aberta no app (as referências _r/_k/_g ligam cada batida/nota à original)
    const IMP = importScore(score);
    S.song = IMP.song; S.tracks = IMP.tracks; S.root = (((opts.keyFifths || 0) * 7) % 12 + 12) % 12; S.scale = 'Todas as notas'; S.keyAct = 0; if (S.song.keys && S.song.keys[0]) { S.root = S.song.keys[0].root; S.scale = S.song.keys[0].scale; }   // abre no tom principal guardado na música
    S.c.t = Math.max(0, Math.min(opts.track || 0, S.tracks.length - 1));
    // mapa dos compassos: [compasso original (ou -1 = novo), numerador, denominador, anacruse]; vai junto no desfazer
    S.song._bm = score.masterBars.map((mb, i) => [i, mb.timeSignatureNumerator, mb.timeSignatureDenominator, mb.isAnacrusis ? 1 : 0]);
    const MBI = score.masterBars.map((mb, i) => ({ sec: mb.section ? (mb.section.text || mb.section.marker || 'seção') : '', rs: !!mb.isRepeatStart, re: mb.repeatCount > 0, alt: mb.alternateEndings > 0, tempo: i > 0 && mb.tempoAutomations.length > 0 }));
    const T = () => S.tracks[S.c.t];
    const bar = () => T().bars[S.c.b];
    const beat = () => bar()[S.c.i];
    const pitched = () => T().kind !== 'drum';
    const stringed = () => T().kind === 'gtr' || T().kind === 'bass';

    const inScale = m => SCALES[S.scale].includes(((m - S.root) % 12 + 12) % 12);
    const isRoot = m => ((m - S.root) % 12 + 12) % 12 === 0;
    const cls = m => isRoot(m) ? 'root' : inScale(m) ? 'in' : 'out';

    const LET = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6], ACC = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0], NAT = [0, 2, 4, 5, 7, 9, 11];
    const REF = { treble: 30, bass: 18 };
    const stepW = w => (Math.floor(w / 12) - 1) * 7 + LET[((w % 12) + 12) % 12];
    const stepOf = (tr, m) => stepW(m + (tr.shift || 0));
    const accOf = m => ACC[((m % 12) + 12) % 12];
    function midiOfStep(tr, st) {
      const oct = Math.floor(st / 7), l = ((st % 7) + 7) % 7; let m = (oct + 1) * 12 + NAT[l] - (tr.shift || 0);
      if (!inScale(m)) { if (inScale(m + 1)) m += 1; else if (inScale(m - 1)) m -= 1; }
      return m;
    }
    const pitchOf = (tr, n) => n.m != null ? n.m : tr.tuning[n.s] + n.f;
    const nameOf = m => NAMES[((m % 12) + 12) % 12] + ' ' + (Math.floor(m / 12) - 1);

    /* som simples, só para a prévia; tudo passa por "master" para poder parar na hora */
    let ac = null, master = null;
    const actx = () => { if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; };
    const out = () => { const c = actx(); if (!master) { master = c.createGain(); master.connect(c.destination); } return master; };
    /* efeitos no som */
    const HARM_N = { 3: 31, 4: 28, 5: 24, 7: 19, 9: 28, 12: 12, 16: 28, 19: 19, 24: 24 };
    const HABBR = { N: 'N.H.', A: 'A.H.', P: 'P.H.', T: 'T.H.', S: 'S.H.' };
    const bendOf = n => { const b = n && n.fx && n.fx.bend; return Array.isArray(b) ? b : b ? [0, 4] : null; };
    const QT = q => { const w = Math.floor(q / 4), f = ['', '¼', '½', '¾'][q % 4]; return w ? w + f : (f || '0'); };
    function bendLabel(b) { if (!b) return ''; const p = []; if (b[0]) p.push('pré ' + QT(b[0])); for (let k = 1; k < b.length; k++) { const d = b[k] - b[k - 1]; if (d) p.push((d > 0 ? '↑' : '↓') + QT(b[k])); } return p.join(' ') || 'bend'; }
    function soundPitch(tr, n) {
      const m = pitchOf(tr, n), h = n.fx && n.fx.harm; if (!h) return m;
      if (h.t === 'N') return n.s != null ? tr.tuning[n.s] + (HARM_N[n.f] != null ? HARM_N[n.f] : 12) : m + 12;
      if (h.t === 'P') return m + 19; if (h.t === 'S') return m;
      return m + ({ 12: 12, 7: 19, 5: 24 }[h.o || 12]);
    }
    const SLD = { shift: ['/', 'Slide (troca de nota)'], legato: ['⌒/', 'Slide ligado'], outDown: ['↘', 'Sai deslizando para baixo'], outUp: ['↗', 'Sai deslizando para cima'], inBelow: ['⤴', 'Entra vindo de baixo'], inAbove: ['⤵', 'Entra vindo de cima'] };
    const slideOf = n => { const v = n && n.fx && n.fx.slide; return v === 1 || v === true ? 'shift' : v || null; };
    const ptsOf = (b, len, T) => b.map((v, k) => [(T && T.length === b.length ? T[k] / 60 : b.length > 1 ? k / (b.length - 1) : 0) * len, v / 2]);
    const mk = (tr, n, t, len, bt) => {
      const fx = n.fx || {}, b = bendOf(n), sl = slideOf(n); let curve = b ? ptsOf(b, len, fx.bendT) : [];
      if (bt && bt.wh) curve = ptsOf(bt.wh, len);
      if (sl === 'outDown' || sl === 'outUp') curve = [[0, 0], [len * 0.6, 0], [len, sl === 'outDown' ? -5 : 5]];
      if (sl === 'inBelow' || sl === 'inAbove') curve = [[0, sl === 'inBelow' ? -3 : 3], [Math.min(0.09, len * 0.4), 0]];
      return { t, end: t + len, m: soundPitch(tr, n), curve, vib: fx.vib || 0, ring: fx.ring ? 1 : 0, harm: fx.harm ? fx.harm.t : '', pm: !!fx.pm, dead: !!fx.dead, hp: !!fx.hp || !!fx.tap, kind: tr.kind, prog: tr.prog };
    };
    // transforma as batidas em "sons": nota ligada emenda na anterior; "deixar soar" dura até a mesma corda tocar de novo
    function buildEvents(tr, fromBar) {
      const out = [], open = {}, marks = []; let t = 0;
      for (let b = fromBar; b < tr.bars.length; b++) tr.bars[b].forEach((bt, i) => {
        const len = beatLen(bt); marks.push([t, b, i]);
        for (const n of bt.notes) {
          if (tr.kind === 'drum') { out.push({ drum: n.p, t }); continue; }
          const fx = n.fx || {}, key = n.s != null ? 's' + n.s : 'm' + n.m, prev = open[key], bnd = bendOf(n);
          if (fx.tie && prev) {
            if (bnd) bnd.forEach((v, k) => prev.curve.push([t - prev.t + (bnd.length > 1 ? k / (bnd.length - 1) : 0) * len, v / 2]));
            else if (prev.curve.length) prev.curve.push([t - prev.t + len, prev.curve[prev.curve.length - 1][1]]);
            prev.end = Math.max(prev.end, t + len); prev.vib = Math.max(prev.vib, fx.vib || 0); if (fx.ring) { prev.ring = 1; prev.end = Infinity; } continue;
          }
          if (prev && prev.end > t) prev.end = t;
          const e = mk(tr, n, t, len, bt); if (e.ring) e.end = Infinity; out.push(e); open[key] = e;
        }
        t += len;
      });
      for (const e of out) if (e.end === Infinity) e.end = Math.max(e.t + 0.3, Math.min(t + 1.2, e.t + 6));
      return { ev: out, marks, end: t };
    }
    function voice(e, base) {
      const c = actx(), t0 = base + e.t, len = Math.max(0.06, e.end - e.t);
      if (e.drum) return drum(e.drum, t0);
      if (e.dead) return drum('hhc', t0);
      const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(), h = !!e.harm && e.harm !== 'S';
      o.type = h ? 'sine' : e.kind === 'bass' ? 'triangle' : e.kind === 'keys' ? (e.prog < 8 ? 'triangle' : 'square') : 'sawtooth';
      o.frequency.value = 440 * Math.pow(2, (e.m - 69) / 12);
      o.detune.setValueAtTime(e.curve.length ? e.curve[0][1] * 100 : 0, t0);
      for (let k = 1; k < e.curve.length; k++) o.detune.linearRampToValueAtTime(e.curve[k][1] * 100, t0 + Math.max(0.01, e.curve[k][0]));
      if (e.vib) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = e.vib > 1 ? 4.6 : 5.8; lg.gain.value = e.vib > 1 ? 70 : 28; l.connect(lg); lg.connect(o.detune); l.start(t0 + Math.min(0.12, len * 0.25)); l.stop(t0 + len + 0.1); }
      const peak = (e.kind === 'bass' ? 0.35 : h ? 0.22 : 0.16) * (e.hp ? 0.6 : 1), dl = e.pm ? Math.min(len, 0.14) : len;
      f.type = 'lowpass'; f.frequency.setValueAtTime(e.pm ? 700 : e.kind === 'bass' ? 900 : h ? 6000 : 2600, t0); f.frequency.exponentialRampToValueAtTime(e.pm ? 300 : 400, t0 + Math.max(0.1, dl));
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(peak, t0 + 0.005); g.gain.exponentialRampToValueAtTime(0.001, t0 + Math.max(0.15, dl));
      o.connect(f); f.connect(g); g.connect(out()); o.start(t0); o.stop(t0 + Math.max(0.15, dl) + 0.05);
      if (e.harm === 'S') voice(Object.assign({}, e, { harm: 'N', m: e.m + 19 }), base);
    }
    function tone(m, t, len, kind, prog) { voice({ t: 0, end: len, m, curve: [], vib: 0, harm: '', kind, prog }, t); }
    const TOMF = { t1: 260, t2: 220, t3: 185, t4: 155, f1: 120, f2: 95 };
    function drum(p, t) {
      const c = actx(), g = c.createGain(); g.connect(out());
      if (TOMF[p]) { const o = c.createOscillator(), f0 = TOMF[p]; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.66, t + 0.22); g.gain.setValueAtTime(0.42, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.32); o.connect(g); o.start(t); o.stop(t + 0.36); return; }
      if (p === 'rideb') { const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 820; g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5); o.connect(g); o.start(t); o.stop(t + 0.55); return; }
      if (p === 'kick2') p = 'kick';
      if (p === 'kick') { const o = c.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.15); g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25); o.connect(g); o.start(t); o.stop(t + 0.3); return; }
      if (p === 'tom1' || p === 'tom2') { const o = c.createOscillator(); o.frequency.setValueAtTime(p === 'tom1' ? 220 : 130, t); o.frequency.exponentialRampToValueAtTime(p === 'tom1' ? 150 : 85, t + 0.2); g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.connect(g); o.start(t); o.stop(t + 0.35); return; }
      const len = { snare: 0.18, hhc: 0.05, hhp: 0.04, hho: 0.3, crash: 1.0, crash2: 0.9, china: 0.8, ride: 0.4 }[p] || 0.1;
      const buf = c.createBuffer(1, Math.floor(c.sampleRate * len), c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const s = c.createBufferSource(); s.buffer = buf; const f = c.createBiquadFilter(); f.type = p === 'snare' ? 'bandpass' : 'highpass'; f.frequency.value = p === 'snare' ? 1800 : 7000;
      g.gain.setValueAtTime(p === 'snare' ? 0.45 : 0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); s.connect(f); f.connect(g); s.start(t);
    }
    const dotF = bt => bt.dot ? (bt.dd === 2 ? 1.75 : 1.5) : 1, tupF = bt => bt.tup ? 2 / 3 : bt.tn > 0 ? bt.td / bt.tn : 1;
    const beatLen = bt => (4 / bt.d) * dotF(bt) * tupF(bt) * (60 / (S.song.tempo || 100));
    // ouvir a batida inteira onde a nota entrou: a nota nova junto com as que já estão lá (acorde)
    function previewBeat(tr, bt) {
      const ns = JSON.parse(JSON.stringify(bt.notes || [])); if (!ns.length) return;
      if (atHear(tr, [{ d: ns.some(n => n.fx && n.fx.ring) ? 2 : 4, notes: ns }])) return;
      const c = actx(); ns.forEach(n => { if (tr.kind === 'drum') return drum(n.p, c.currentTime); const e = mk(tr, n, 0, 0.8); if (e.ring) e.end = 1.8; voice(e, c.currentTime); });
    }
    function preview(tr, n) { if (atHear(tr, [{ d: n.fx && n.fx.ring ? 2 : 4, notes: [JSON.parse(JSON.stringify(n))] }])) return; const c = actx(); if (tr.kind === 'drum') return drum(n.p, c.currentTime); const e = mk(tr, n, 0, 0.8); if (e.ring) e.end = 1.8; voice(e, c.currentTime); }

    /* ---------- som do app: modo Leve (alphaTab + Sonivox), igual ao tocador principal ---------- */
  /* som do app (modo Leve): monta a partitura do alphaTab a partir do modelo da prévia e toca com o Sonivox */
    const ATS = (() => {
    const DRUMMIDI = { snare: 38, hho: 46, hhc: 42, hhp: 44, kick: 36, kick2: 35, t1: 50, t2: 48, t3: 47, t4: 45, f1: 43, f2: 41, ride: 51, rideb: 53, china: 52, crash2: 49, crash: 57 };
    const SLOUT = { shift: 1, legato: 2, outUp: 3, outDown: 4 }, SLIN = { inBelow: 1, inAbove: 2 }, HT = { N: 1, A: 2, P: 3, T: 4, S: 5 };
    const tk = bt => (3840 / bt.d) * (bt.dot ? (bt.dd === 2 ? 1.75 : 1.5) : 1) * (bt.tup ? 2 / 3 : bt.tn > 0 ? bt.td / bt.tn : 1);
    function timeSig(T) { if (!T) return [4, 4]; if (T % 960 === 0) return [T / 960, 4]; if (T % 480 === 0) return [T / 480, 8]; if (T % 240 === 0) return [T / 240, 16]; return [4, 4]; }
    // tracks: modelo da prévia; devolve { midi, barStart[], chans[] }
    function build(tracks, tempo, withV) {
      const A = window.alphaTab, M = A.model, set = new A.Settings();
      const score = new M.Score();
      const nb = Math.max(...tracks.map(t => t.bars.length));
      for (let b = 0; b < nb; b++) {
        const mb = new M.MasterBar(); const T = Math.max(0, ...tracks.map(t => (t.bars[b] || []).reduce((a, bt) => a + tk(bt), 0)));
        const [n, d] = timeSig(Math.round(T)); mb.timeSignatureNumerator = n; mb.timeSignatureDenominator = d;
        if (!b) mb.tempoAutomations.push(M.Automation.buildTempoAutomation(false, 0, tempo, 2));
        score.addMasterBar(mb);
      }
      let nextCh = 0; const chans = [];
      tracks.forEach(src => {
        const t = new M.Track(); t.name = src.name || ''; score.addTrack(t);
        const drum = src.kind === 'drum'; let ch = 9;
        if (!drum) { if (nextCh === 9) nextCh++; ch = nextCh++ % 16; if (ch === 9) ch = 10; }
        chans.push(ch);
        t.playbackInfo.program = drum ? 0 : src.prog; t.playbackInfo.primaryChannel = ch; t.playbackInfo.secondaryChannel = ch; t.playbackInfo.volume = 15; t.playbackInfo.balance = 8;
        const st = new M.Staff(); t.addStaff(st);
        const artIdx = {};
        if (drum) st.isPercussion = true;
        if (src.tuning) st.stringTuning.tunings = src.tuning.slice();
        const ns = src.tuning ? src.tuning.length : 0;
        for (let b = 0; b < nb; b++) {
          const bar = new M.Bar(); st.addBar(bar);
          // todas as barras da pauta com o mesmo número de vozes (voz sem nada = uma batida vazia)
          const vlist = [src.bars[b] || [{ d: 1, notes: [] }]];
          if (withV && src.vx) for (let k = 1; k <= 3; k++) { if (!src.vx[k] || !src.vx[k].some(bb => bb && bb.some(x => x.notes.length))) continue; const vb = src.vx[k][b]; vlist.push(vb && vb.some(x => x.notes.length) ? vb : null); }
          for (const beats of vlist) { const v = new M.Voice(); bar.addVoice(v);
          if (!beats) { const e = new M.Beat(); e.duration = 1; e.isEmpty = true; v.addBeat(e); continue; }
          for (const bt of beats) {
            const be = new M.Beat(); be.duration = bt.d; be.dots = bt.dot ? 1 : 0;
            if (bt.tup) { be.tupletNumerator = 3; be.tupletDenominator = 2; } else if (bt.tn > 0) { be.tupletNumerator = bt.tn; be.tupletDenominator = bt.td; }
              if (bt.dd) be.dots = bt.dd;
            if (bt.wh && src.tuning) bt.wh.forEach((val, k) => be.addWhammyBarPoint(new M.BendPoint(bt.wh.length > 1 ? Math.round(k / (bt.wh.length - 1) * 60) : 0, val)));
            let tap = false;
            for (const n of bt.notes) {
              const no = new M.Note(), fx = n.fx || {};
              if (drum) {
                const mid = DRUMMIDI[n.p] || 38;
                if (artIdx[mid] == null) { const ia = new M.InstrumentArticulation(); ia.outputMidiNumber = mid; ia.staffLine = 0; ia.elementType = 'drum' + mid; ia.id = 1000 + mid; t.percussionArticulations.push(ia); artIdx[mid] = t.percussionArticulations.length - 1; }
                no.percussionArticulation = artIdx[mid];
              } else if (n.s != null && ns) { no.string = ns - n.s; no.fret = n.f; }
              else { const m = n.m != null ? n.m : 60; no.octave = Math.floor(m / 12); no.tone = m % 12; }
              if (!drum) {
                const bd = Array.isArray(fx.bend) ? fx.bend : fx.bend ? [0, 4] : null;
                if (bd) bd.forEach((val, k) => no.addBendPoint(new M.BendPoint(Array.isArray(fx.bendT) && fx.bendT.length === bd.length ? fx.bendT[k] : bd.length > 1 ? Math.round(k / (bd.length - 1) * 60) : 0, val)));
                if (fx.vib) no.vibrato = fx.vib > 1 ? 2 : 1;
                const sl = fx.slide === 1 || fx.slide === true ? 'shift' : fx.slide;
                if (sl && SLOUT[sl]) no.slideOutType = SLOUT[sl]; if (sl && SLIN[sl]) no.slideInType = SLIN[sl];
                if (fx.harm && HT[fx.harm.t] && no.string > 0) { no.harmonicType = HT[fx.harm.t]; no.harmonicValue = fx.harm.t === 'N' ? n.f : (fx.harm.o || 12); }
                if (fx.pm) no.isPalmMute = true; if (fx.ring) no.isLetRing = true; if (fx.dead) no.isDead = true;
                if (fx.hp) no.isHammerPullOrigin = true; if (fx.tie) no.isTieDestination = true; if (fx.tap) tap = true;
              }
              be.addNote(no);
            }
            if (tap) be.tap = true;
            v.addBeat(be);
          }
          }
        }
      });
      score.finish(set);
      const midi = new A.midi.MidiFile(), gen = new A.midi.MidiFileGenerator(score, set, new A.midi.AlphaSynthMidiFileHandler(midi));
      gen.generate();
      const barStart = gen.tickLookup.masterBars.map(m => m.start);
      return { midi, barStart, chans, endTick: gen.tickLookup.masterBars.length ? gen.tickLookup.masterBars[gen.tickLookup.masterBars.length - 1].end : 0 };
    }
    return { build, tk };
  })();

    const AT = ENG; AT.key = ''; AT.cache = null; AT.midiKey = ''; AT.posFn = null;
    AT.onFinish = () => { if (S.play && S.play.at && !(AT.synth && AT.synth.isLooping && loopRange())) stopPlay(false); };   // em loop, o fim do trecho não para (o som volta sozinho)
    function atLoad() { return engLoad(opts.sfUrl || 'soundfont/sonivox.sf3', opts.mkPlayer).then(() => atWarm()); }
    /* deixa o sintetizador com uma música (vazia) carregada: sem isso a primeira prévia de nota sai muda.
       A promessa só termina depois de carregada, para o ▶ não confundir com o carregamento dele. */
    // instrumentos (programa) e peças de bateria que uma lista de trilhas usa
    function progKeys(trs) { const s = new Set(); trs.forEach(t => { if (t.kind === 'drum') [t.bars].concat((t.vx || []).filter(Boolean)).flat().forEach(b => (b || []).forEach(bt => bt.notes.forEach(n => s.add('k' + n.p)))); else s.add('p' + (+t.prog || 0)); }); return s; }
    function atWarm() {
      const sy = AT.synth; if (!sy || sy.isReadyForPlayback) return;
      if (AT.warmP) return AT.warmP;
      AT.warmP = new Promise(res => {
        try { AT.midiKey = ''; const once = () => { sy.midiLoaded.off(once); setTimeout(res, 0); }; sy.midiLoaded.on(once); setTimeout(res, 3000);
          AT.have = progKeys(S.tracks); sy.loadMidiFile(ATS.build(S.tracks, S.song.tempo || 120).midi); } catch (e) { console.warn(e); res(); }
      });
      return AT.warmP;
    }
    on(window, 'pointerdown', () => { atLoad(); }, { once: true, passive: true }); setTimeout(() => { if (OPEN.cur) atLoad(); }, 400);
    const atActivate = () => { try { if (AT.out && AT.out.activate) AT.out.activate(); } catch (e) { /* ok */ } };
    // toca um trechinho (prévia de nota, acorde, bend…) com o som do app; devolve false se ainda não carregou
    function atHear(tr, beats, tempo) {
      if (AT.st !== 'ready') { atLoad(); return false; }
      try {
        const r = ATS.build([Object.assign({}, tr, { bars: [beats] })], tempo || 120), sy = AT.synth;
        const go = () => { atActivate(); for (let ch = 0; ch < 16; ch++) sy.setChannelMute(ch, false); r.chans.forEach(ch => sy.setChannelVolume(ch, 1)); sy.playOneTimeMidiFile(r.midi); };
        atActivate();
        const need = progKeys([Object.assign({}, tr, { bars: [beats] })]);
        if (sy.isReadyForPlayback && [...need].some(k => !AT.have || !AT.have.has(k))) {   // instrumento ainda não preparado: carrega a música com ele junto
          const all = S.tracks.concat([Object.assign({}, tr, { bars: [beats] })]);
          AT.midiKey = ''; AT.have = progKeys(all);
          const once = () => { sy.midiLoaded.off(once); setTimeout(go, 60); }; sy.midiLoaded.on(once); sy.loadMidiFile(ATS.build(all, tempo || 120).midi);
          return true;
        }
        if (!sy.isReadyForPlayback) { AT.have = need; AT.midiKey = ''; const once = () => { sy.midiLoaded.off(once); setTimeout(go, 60); }; sy.midiLoaded.on(once); sy.loadMidiFile(r.midi); } else go();
        return true;
      } catch (e) { console.warn(e); return false; }
    }
    function atKey() { const d = state(); return S.song.tempo + '|v' + (S.c.v || 0) + '|' + d.tracks.map(x => x.meta + ':' + x.ids.join('.')).join('|'); }
    function playAT() {
      const sy = AT.synth, key = atKey();
      if (AT.key !== key) { AT.cache = ATS.build(canon(S), S.song.tempo || 120, true); AT.key = key; }
      const r = AT.cache, tr = T(), LP = loopRange(), b0 = LP ? LP.a : S.c.b, i0 = LP ? 0 : Math.min(S.c.i, tr.bars[b0].length - 1), start = (r.barStart[b0] || 0) + tr.bars[b0].slice(0, i0).reduce((a, bt) => a + ATS.tk(bt), 0);   // começa na batida do cursor
      // linha do tempo da trilha atual, em ticks, para o marcador mostarda
      const tl = []; for (let b = b0; b < tr.bars.length; b++) { let t = r.barStart[b]; tr.bars[b].forEach((bt, i) => { tl.push([t, b, i]); t += ATS.tk(bt); }); }
      const go = () => {
        applyMutes();
        sy.tickPosition = start; atActivate();
        S.play = { b: b0, i: i0, at: true };
        AT.posFn = tick => {
          if (!S.play || !S.play.at || tick < start - 5) return;
          let lo = 0, hi = tl.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (tl[mid][0] <= tick) lo = mid; else hi = mid - 1; }
          const cur = tl[lo]; if (cur && (cur[1] !== S.play.b || cur[2] !== S.play.i)) { S.play.b = cur[1]; S.play.i = cur[2]; render(); }
          if (tick >= r.endTick - 2) stopPlay(false);
        };
        $('playBtn').firstChild.textContent = '■'; $('playBtn').classList.add('stop'); render();
        try {   // loop: o som volta sozinho para o começo do trecho
          if (LP) { const e = LP.b + 1 < r.barStart.length ? r.barStart[LP.b + 1] : r.endTick; sy.playbackRange = { startTick: r.barStart[LP.a] || 0, endTick: e }; sy.isLooping = true; }
          else { sy.playbackRange = null; sy.isLooping = false; }
        } catch (e) { /* ok */ }
        sy.play(); sy.tickPosition = start;
        setTimeout(() => { if (S.play && S.play.at && sy.tickPosition < start - 5) sy.tickPosition = start; }, 60);
      };
      if (AT.midiKey !== key) { AT.midiKey = key; AT.have = progKeys(S.tracks); const once = () => { sy.midiLoaded.off(once); setTimeout(go, 0); }; sy.midiLoaded.on(once); sy.loadMidiFile(r.midi); }
      else go();
    }

    /* ouvir daqui, com o marcador mostarda */
    let raf = 0, stopAt = 0, timeline = [], playWait = false;
    // liga/desliga as outras trilhas na hora, mesmo tocando
    // ouvindo todas: a trilha que está na tela fica bem mais alta (as outras bem baixinhas, só de fundo), para dar para ouvir nota por nota
    const BG_VOL = 0.2;
    function applyMutes() { if (!AT.synth || !AT.cache) return; S._mt = S.c.t; AT.cache.chans.forEach((ch, k) => { AT.synth.setChannelMute(ch, S.hear !== 'all' && k !== S.c.t); AT.synth.setChannelVolume(ch, S.hear === 'all' && k !== S.c.t ? BG_VOL : 1); }); }
    /* loop: repete do compasso a até o b (inclusive) enquanto não parar */
    S.loop = { on: false, a: 0, b: 0 };
    function loopRange() { const n = T().bars.length; if (!S.loop.on || !n) return null; const a = Math.max(0, Math.min(S.loop.a, n - 1)); return { a, b: Math.max(a, Math.min(S.loop.b, n - 1)) }; }
    const inLoop = b => { const L = loopRange(); return !!L && b >= L.a && b <= L.b; };
    function loopHtml() {
      const n = T().bars.length, L = S.loop, opts = sel => Array.from({ length: n }, (_, k) => `<option value="${k}" ${k === sel ? 'selected' : ''}>compasso ${k + 1}</option>`).join('');
      return `<div class="loopbox"><button class="lp-tog${L.on ? ' on' : ''}" id="tipLoop">🔁 Repetir um trecho (loop): <b>${L.on ? 'ligado' : 'desligado'}</b></button>
        <div class="lp-range" id="lpRange" ${L.on ? '' : 'hidden'}><label>Do <select id="lpA">${opts(L.a)}</select></label><label>até o <select id="lpB">${opts(L.b)}</select></label></div></div>`;
    }
    function loopChanged() { render(); if (S.play) { stopPlay(false); const L = loopRange(); if (L) { S.c.b = L.a; S.c.i = 0; } play(); } }
    function loopToggle() {
      const n = T().bars.length; S.loop.on = !S.loop.on;
      if (S.loop.on) {   // sugestão: do compasso escolhido (ou do trecho selecionado) até o seguinte
        const sl = selList(), cb = S.play ? S.play.b : S.c.b;
        if (sl.length) { S.loop.a = Math.min(...sl.map(x => x[0])); S.loop.b = Math.max(...sl.map(x => x[0])); if (S.loop.b === S.loop.a) S.loop.b = Math.min(n - 1, S.loop.a + 1); }
        else { S.loop.a = cb; S.loop.b = Math.min(n - 1, cb + 1); }
      }
      const tb = $('tipLoop'), rg = $('lpRange');
      if (tb) { tb.classList.toggle('on', S.loop.on); tb.querySelector('b').textContent = S.loop.on ? 'ligado' : 'desligado'; }
      if (rg) { rg.hidden = !S.loop.on; $('lpA').value = S.loop.a; $('lpB').value = S.loop.b; }
      toast(S.loop.on ? 'Loop: compassos ' + (S.loop.a + 1) + ' a ' + (S.loop.b + 1) : 'Loop desligado');
      loopChanged();
    }
    function setHear(v) {
      S.hear = v; toast(v === 'all' ? (S.play ? 'Tocando todas as trilhas' : 'O ▶ vai tocar todas as trilhas') : (S.play ? 'Tocando só ' : 'O ▶ vai tocar só ') + T().name);
      if (S.play && S.play.at) applyMutes(); else if (S.play) { const b = S.play.b, i = S.play.i; stopPlay(); S.c.b = b; S.c.i = i; play(); }
      render();
    }
    function fromStart() {
      const was = !!S.play; if (was) stopPlay(false);
      S.c.b = 0; S.c.i = 0; S.move = false; syncCursorFromBeat(); render();
      if (was) play(); else toast('Cursor no começo da música');
    }
    function stopPlay(cut) {
      cancelAnimationFrame(raf);
      if (cut !== false && S.play) { S.c.b = S.play.b; S.c.i = S.play.i; S.move = false; syncCursorFromBeat(); }   // parar = cursor fica onde a música parou
      if (S.play && S.play.at && AT.synth) { AT.posFn = null; try { AT.synth.stop(); } catch (e) { /* ok */ } try { AT.synth.isLooping = false; AT.synth.playbackRange = null; } catch (e) { /* ok */ } }
      S.play = null; try { if (window.TabWake) window.TabWake.release(); } catch (e) { /* ok */ }
      if (cut !== false && master) { try { master.disconnect(); } catch (e) { /* ok */ } master = null; }
      $('playBtn').firstChild.textContent = '▶'; $('playBtn').classList.remove('stop'); render();
    }
    function play() {
      if (S.play) return stopPlay();
      if (playWait) return;
      try { if (window.TabWake) window.TabWake.request(); } catch (e) { /* ok */ }   // tela não apaga enquanto toca
      if (AT.st === 'ready') return playAT();
      if (AT.st !== 'fail') { playWait = true; toast('Carregando o som do app…'); $('playBtn').firstChild.textContent = '…'; atLoad().then(() => { playWait = false; $('playBtn').firstChild.textContent = '▶'; if (AT.st === 'ready') playAT(); else { toast('Som do app indisponível — usando o som simples'); playOld(); } }); return; }
      playOld();
    }
    function playOld() {
      const c = actx(), base = c.currentTime + 0.08; let end = 0;
      const list = S.hear === 'all' ? S.tracks : [T()]; timeline = [];
      const evs = [];
      for (const tr of list) { const r = buildEvents(tr, S.c.b); for (const e of r.ev) evs.push(e); if (tr === T()) timeline = r.marks.map(m => [m[0] + base, m[1], m[2]]); end = Math.max(end, r.end); }
      evs.sort((a, z) => a.t - z.t); let k = 0;
      const feed = () => { const lim = c.currentTime - base + 1.5; while (k < evs.length && evs[k].t < lim) voice(evs[k++], base); };   // agenda só o próximo 1,5 s
      feed(); stopAt = base + end; S.play = { b: S.c.b, i: 0 };
      $('playBtn').firstChild.textContent = '■'; $('playBtn').classList.add('stop');
      const tick = () => {
        const now = c.currentTime; if (now >= stopAt) return stopPlay(false); feed();
        let lo = 0, hi = timeline.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (timeline[mid][0] <= now) lo = mid; else hi = mid - 1; } const cur = timeline[lo];
        if (cur && (cur[1] !== S.play.b || cur[2] !== S.play.i)) { S.play = { b: cur[1], i: cur[2] }; render(); }
        raf = requestAnimationFrame(tick);
      };
      render(); raf = requestAnimationFrame(tick);
    }

    /* desfazer / refazer */
    // cada compasso vira um texto guardado uma vez só; cada passo do histórico guarda só os números dos compassos
    const INT = new Map(), STR = []; let lastD = null;
    const iid = x => { const k0 = INT.get(x); if (k0 != null) return k0; STR.push(x); INT.set(x, STR.length - 1); return STR.length - 1; };
    function state() {
      const prev = lastD;
      const tracks = S.tracks.map((t, ti) => {
        const meta = Object.assign({}, t); delete meta.bars; const ids = t.bars.map(b => iid(JSON.stringify(b)));
        const same = a => a && a.length === ids.length && a.every((v, k) => v === ids[k]);
        const p = prev && (same(prev.tracks[ti] && prev.tracks[ti].ids) ? prev.tracks[ti] : prev.tracks.find(x => same(x.ids)));
        return { meta: iid(JSON.stringify(meta)), ids: p ? p.ids : ids };
      });
      return { tracks, c: JSON.stringify(S.c), song: iid(JSON.stringify(S.song)) };
    }
    let snap = function () { const d = state(); S.hist.push(d); lastD = d; if (S.hist.length > HISTORY) S.hist.shift(); S.redo = []; };
    function restore(d) { S.tracks = d.tracks.map(x => Object.assign(JSON.parse(STR[x.meta]), { bars: x.ids.map(id => JSON.parse(STR[id])) })); S.c = JSON.parse(d.c); S.song = JSON.parse(STR[d.song]); lastD = d; if (S.c.t >= S.tracks.length) S.c.t = 0; S.move = false; }
    function undo() { if (S.play) stopPlay(); if (!S.hist.length) return toast('Nada para desfazer'); S.redo.push(state()); restore(S.hist.pop()); render(); }
    // tudo de uma vez: cada passo continua no outro lado (o ↷ / ↶ desfaz o atalho, passo a passo ou tudo)
    function undoAll() { if (S.play) stopPlay(); const n = S.hist.length; if (!n) return toast('Nada para desfazer'); let cur = state(); while (S.hist.length) { S.redo.push(cur); cur = S.hist.pop(); } restore(cur); render(); toast(n + (n === 1 ? ' passo desfeito' : ' passos desfeitos') + ' — o ↷ refaz'); }
    function redoAll() { if (S.play) stopPlay(); const n = S.redo.length; if (!n) return toast('Nada para refazer'); let cur = state(); while (S.redo.length) { S.hist.push(cur); cur = S.redo.pop(); } restore(cur); render(); toast(n + (n === 1 ? ' passo refeito' : ' passos refeitos')); }
    function redo() { if (S.play) stopPlay(); if (!S.redo.length) return toast('Nada para refazer'); S.hist.push(state()); restore(S.redo.pop()); render(); }

    let tt = 0;
    function toast(m) { const e = $('edToast'); e.textContent = m; e.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('show'), 1700); }
    function nope(m) { if (navigator.vibrate) navigator.vibrate(60); const p = $('pad'); p.classList.remove('shake'); void p.offsetWidth; p.classList.add('shake'); if (m) toast(m); }

    /* desenho */
    let W = 372; const PADL = 26, HS = 4;   // W muda com a largura da tela (largura do desenho em unidades)
    let G = { bars: [] };   // geometria da última tela: onde cada compasso e batida ficou
    function layout() {
      const tr = T(), st = stringed();
      const zl = S.zoom && S.zoom.layer, showScore = zl ? zl === 'score' : (!st || S.view !== 'tab'), showTab = zl ? zl === 'tab' : (st && S.view !== 'score');
      let y = 10; const L = { showScore, showTab };
      if (showScore) {
        // espaço em cima/embaixo da pauta conforme as notas mais agudas/graves da página
        let hi = 8, lo = 0;
        if (tr.kind !== 'drum') { const p0 = S.zoom ? 0 : (S.win || 0), nb0 = S.zoom ? tr.bars.length : 3; for (let k = 0; k < nb0; k++) (tr.bars[p0 + k] || []).forEach(bt => bt.notes.forEach(n => { const v = stepOf(tr, pitchOf(tr, n)) - REF[tr.clef]; if (v > hi) hi = v; if (v < lo) lo = v; })); }
        L.scoreTop = y + Math.min(84, Math.max(32, (hi - 8) * HS + 34)); L.scoreBot = L.scoreTop + 8 * HS; y = L.scoreBot + Math.min(70, Math.max(32, -lo * HS + 30));
      }
      // espaço do bend em cima da tablatura (curvas e setas como na tela de tocar); os textos (vibrato, soar…) sobem junto
      L.bx = 0;
      if (showTab) { let mv = 0; const p0 = S.zoom ? 0 : (S.win || 0), nb = S.zoom ? tr.bars.length : 3; for (let k = 0; k < nb; k++) (tr.bars[p0 + k] || []).forEach(bt => bt.notes.forEach(n => { const b = bendOf(n); if (b) b.forEach(v => { if (v > mv) mv = v; }); })); if (mv > 0) L.bx = Math.round(BND.top + mv * BND.h + 11); }
      if (showTab) { L.tabTop = y + (showScore ? 24 : S.zoom ? 26 : 30) + L.bx; L.sgap = 13; L.tabBot = L.tabTop + (tr.tuning.length - 1) * L.sgap; y = L.tabBot + (showScore ? 18 : 44); }
      // outras trilhas: uma linha fina para cada (até 4), mostrando onde elas têm notas nestes compassos
      const ot = S.tracks.map((t, k) => k).filter(k => k !== S.c.t).slice(0, 4);
      if (ot.length && !S.zoom) { L.ot = ot; L.otTop = y + 4; y = L.otTop + ot.length * 15 + 2; }
      L.h = S.zoom ? y : Math.max(y, 213); return L;
    }
    // posição das batidas dentro de um compasso de largura bw
    function beatXs(bt, bw) {
      const ws = bt.map(b => (1 / b.d) * dotF(b) * tupF(b) + 0.06 + (bendPts(b) ? 0.08 + bendPts(b) * 0.035 : 0)), tot = ws.reduce((a, b) => a + b, 0), inner = bw - 30; let acc = 0;
      return ws.map(w => { const x = 14 + (acc + w / 2) / tot * inner; acc += w; return x; });
    }
    const bendPts = b => b.notes.reduce((m, n) => { const q = bendOf(n); return q ? Math.max(m, q.length) : m; }, 0);   // batida com bend ganha espaço para a curva (mais pontos, mais espaço)
    const barMin = bb => 30 + Math.max(4, nOnsets(bb)) * 16 + bb.reduce((a, b) => a + (bendPts(b) ? 10 + bendPts(b) * 8 : 0), 0);   // largura mínima para as notas não encostarem
    // janela contínua: 1, 2 ou 3 compassos, o que couber; anda um compasso por vez acompanhando o cursor
    function frame(tr, avail) {
      const fb = S.play ? S.play.b : S.c.b, room = W - PADL - 6;
      const fit = w0 => { let n = 0, sum = 0; while (n < 3 && tr.bars[w0 + n]) { const m = barMin(tr.bars[w0 + n]); if (n && sum + m > room) break; sum += m; n++; } return Math.max(1, n); };
      let win = S.win == null ? fb : Math.min(S.win, tr.bars.length - 1); let n = fit(win);
      if (fb < win) { win = fb; n = fit(win); }
      else if (fb > win + n - 1) { if (S.play) win = fb; else { win = fb; while (win > 0 && fit(win - 1) >= fb - win + 2) win--; } n = fit(win); }
      S.win = win;
      const bars = [], list = []; for (let k = 0; k < n; k++) list.push(win + k);
      const lastIn = list[list.length - 1] === tr.bars.length - 1 && !S.play, room2 = lastIn ? room - 34 : room;
      const mins = list.map(b => barMin(tr.bars[b])), tot = mins.reduce((a, b) => a + b, 0); let x = PADL;
      list.forEach((b, k) => { const w = room2 * mins[k] / tot; bars.push({ b, x0: x, w, xs: beatXs(tr.bars[b], w) }); x += w; });
      return { bars, plusX: lastIn ? x + 17 : null };
    }
    function render() {
      if (S.c.t >= S.tracks.length) S.c.t = S.tracks.length - 1; S.c.b = Math.max(0, Math.min(S.c.b, T().bars.length - 1)); S.c.i = Math.max(0, Math.min(S.c.i, bar().length - 1));
      const tr = T(), svg = $('svg'), drumT = tr.kind === 'drum';
      if (S.winT !== S.c.t) { S.winT = S.c.t; S.win = null; }
      if (!stringed()) S.focus = 'score'; else if (S.view === 'tab') S.focus = 'tab'; else if (S.view === 'score') S.focus = 'score';
      if (S.zoom) { const ls = zLayersOf(tr); if (!ls.includes(S.zoom.layer)) S.zoom.layer = ls[0]; S.focus = S.zoom.layer; }
      // ocupa toda a largura: a escala vem da altura disponível; a largura em unidades (W) vem da tela
      const box = $('sheet'), bw = box.clientWidth || 372, avail = box.clientHeight || 9999;
      let L, sc;
      box.classList.toggle('zoom', !!S.zoom); $('zbar').hidden = !S.zoom;
      if (S.zoom) { L = layout(); sc = zoomScale(L, avail); G = zframe(tr, box, sc, bw); }
      else {
        L = layout(); sc = Math.max(0.72, Math.min(1.3, avail / L.h)); W = bw / sc; G = frame(tr); L = layout(); sc = Math.max(0.72, Math.min(1.3, avail / L.h)); W = bw / sc; G = frame(tr); S.normSc = sc;
        svg.setAttribute('viewBox', '0 0 ' + W + ' ' + L.h); svg.style.width = '100%'; svg.style.margin = ''; svg.style.height = Math.min(avail, L.h * sc) + 'px'; if (box.scrollLeft) box.scrollLeft = 0;
      }
      let h = '';
      const ink = '#1d1729', lineC = '#8e82a3', curCol = S.move ? '#FF9901' : '#8a4fc0', mus = '#D4A72C';
      const vis = []; G.bars.forEach(g => g.xs.forEach((x, i) => vis.push({ b: g.b, i, x: g.x0 + x, bt: tr.bars[g.b][i] })));
      const nextOn = (b, i, s, tieOk) => { const j = vis.findIndex(v => v.b === b && v.i === i); for (let q = j + 1; q < vis.length; q++) { const n = vis[q].bt.notes.find(o => o.s === s); if (n && !(tieOk && n.fx && n.fx.tie)) return vis[q].x - 7; if (!tieOk && q === j + 1 && !n) return vis[q].x - 7; } return W - 8; };
      for (const g of G.bars) {
        const bi = g.b, bb = tr.bars[bi], x0 = g.x0, bw = g.w, xs = g.xs;
        const topY = (L.showScore ? L.scoreTop : L.tabTop - L.bx);
        h += `<text x="${x0 + 2}" y="${topY - 22}" font-size="9" fill="#b0399a">${bi + 1}</text>`;
        { const is = barIssue(tr, bi); if (is) { const c = issueCol(is), yb = L.showScore ? (L.showTab ? L.tabBot + 6 : L.scoreBot + 6) : L.tabBot + 36;
          h += `<rect class="barbad" x="${x0 + 2}" y="${yb}" width="${bw - 4}" height="3.2" rx="1.6" fill="${c}"/><text class="barbadtxt" x="${x0 + bw - 3}" y="${topY - 22}" font-size="8.5" font-weight="700" text-anchor="end" fill="${c}">${issueTxt(is)}</text>`; } }
        if (L.showScore) h += `<line x1="${x0 + bw}" y1="${L.scoreTop}" x2="${x0 + bw}" y2="${L.scoreBot}" stroke="${lineC}"/>`;
        if (L.showTab) h += `<line x1="${x0 + bw}" y1="${L.tabTop}" x2="${x0 + bw}" y2="${L.tabBot}" stroke="${lineC}"/>`;
        // tercinas: um colchete com "3" por grupo
        { let acc = 0, gs = -1, unit = 0; const yT = L.showScore ? L.scoreTop - 13 : L.tabTop - L.bx - 34;
          bb.forEach((bt, i) => { if (!bt.tup) { acc = 0; gs = -1; return; } const u = (1 / bt.d) * (bt.dot ? 1.5 : 1); if (gs < 0) { gs = i; unit = u; acc = 0; } acc += u;
            if (acc >= unit * 3 - 1e-6 || i === bb.length - 1 || !bb[i + 1].tup) { const xa = x0 + xs[gs] - 5, xb = x0 + xs[i] + 5; h += `<path class="tupl" d="M${xa} ${yT + 4}V${yT}H${xb}V${yT + 4}" fill="none" stroke="#6b5a86" stroke-width=".9"/><text x="${(xa + xb) / 2}" y="${yT - 1.5}" font-size="8.5" font-style="italic" font-weight="700" text-anchor="middle" fill="#6b5a86" stroke="#f7f4fb" stroke-width="3" paint-order="stroke">3</text>`; gs = -1; acc = 0; } }); }
        const stems = []; h += ghostBar(tr, g, L);
        bb.forEach((bt, i) => {
          const x = x0 + xs[i], cur = bi === S.c.b && i === S.c.i && !S.play, playing = S.play && S.play.b === bi && S.play.i === i;
          if (bt.wh) h += `<text class="whlab" x="${x}" y="${(L.showTab ? L.tabTop - L.bx - 34 : L.scoreTop - 24)}" font-size="8" text-anchor="middle" fill="#b0399a">alav. ${whLabel(bt.wh)}</text>`;
          if (!L.showTab && tr.kind === 'keys') { const lb = bt.notes.map(n => bendLabel(bendOf(n))).find(Boolean); if (lb) h += `<text class="fxlab" x="${x}" y="${L.scoreTop - 16}" font-size="8" text-anchor="middle" fill="#6b5a86">${lb}</text>`; }
          const col = (c, op, foc, cl) => {
            if (L.showScore) h += `<rect class="${cl}" x="${x - 9}" y="${L.scoreTop - 26}" width="18" height="${L.scoreBot - L.scoreTop + 52}" rx="5" fill="${c}" opacity="${foc === 'score' || foc === 'all' ? op : op * 0.45}"/>`;
            if (L.showTab) h += `<rect class="${cl}" x="${x - 9}" y="${L.tabTop - 8}" width="18" height="${L.tabBot - L.tabTop + 16}" rx="5" fill="${c}" opacity="${foc === 'tab' || foc === 'all' ? op : op * 0.45}"/>`;
          };
          if (selHas(bi, i)) col('#EC357D', 0.26, 'all', 'selcol');
          if (cur) col(curCol, 0.22, S.focus, 'curcol');
          if (playing) col(mus, 0.42, 'all', 'playcol');
          if (bt.chord) h += `<text class="chordname" x="${x}" y="${topY - 22}" font-size="10" font-weight="700" text-anchor="middle" fill="#642A90">${bt.chord}</text>`;
          if (L.showScore) {
            if (!bt.notes.length) h += restGlyph(x, L.scoreTop + 4 * HS + (VDIR == null ? 0 : VDIR ? -8 : 8), bt.d);   // com outras vozes, a pausa sai do caminho
            else if (drumT) {
              for (const n of bt.notes) { const y = L.scoreBot - DRUMPOS[n.p] * HS; h += DRUMX[n.p] ? `<path d="M${x - 3.5} ${y - 3.5}l7 7M${x + 3.5} ${y - 3.5}l-7 7" stroke="${ink}" stroke-width="1.5"/>` : `<ellipse cx="${x}" cy="${y}" rx="4.3" ry="3.3" fill="${ink}" transform="rotate(-20 ${x} ${y})"/>`; if (n.p === 'crash') h += ledger(x, L.scoreBot, 12); }
              const ys = bt.notes.map(n => L.scoreBot - DRUMPOS[n.p] * HS); if (bt.d >= 2) stems.push({ i, x, minY: Math.min(...ys), maxY: Math.max(...ys), d: bt.d, drum: true });
            } else {
              const ref = REF[tr.clef]; let minY = 1e9, maxY = -1e9;
              for (const n of bt.notes) {
                const m = pitchOf(tr, n), st = stepOf(tr, m), y = L.scoreBot - (st - ref) * HS; minY = Math.min(minY, y); maxY = Math.max(maxY, y);
                h += ledgers(x, st, ref, L.scoreBot);
                const hollow = bt.d <= 2, c = cls(m) === 'out' ? '#b53a3a' : ink;
                h += n.fx && n.fx.harm ? `<path class="harmhead" d="M${x - 5} ${y}L${x} ${y - 4.2}L${x + 5} ${y}L${x} ${y + 4.2}Z" fill="${hollow || n.fx.harm.t === 'N' ? '#f7f4fb' : c}" stroke="${c}" stroke-width="1.4"/>` : `<ellipse cx="${x}" cy="${y}" rx="4.6" ry="3.4" fill="${hollow ? 'none' : c}" stroke="${c}" stroke-width="1.4" transform="rotate(-20 ${x} ${y})"/>`;
                if (accOf(m)) h += `<text x="${x - 13}" y="${y + 4}" font-size="11" fill="${c}">♯</text>`;
                if (bt.dot) h += `<circle cx="${x + 8}" cy="${y}" r="1.4" fill="${ink}"/>`;
              }
              if (bt.d >= 2) stems.push({ i, x, minY, maxY, d: bt.d });
            }
          }
          if (L.showTab) {
            for (const n of bt.notes) {
              const fx = n.fx || {}, y = L.tabTop + n.s * L.sgap, m = pitchOf(tr, n), c = cls(m);
              const txt = fx.dead ? 'x' : fx.harm ? (fx.harm.t === 'N' ? '<' + n.f + '>' : n.f + '<' + (n.f + (fx.harm.t === 'A' || fx.harm.t === 'T' ? (fx.harm.o || 12) : 0)) + '>') : fx.tie ? '(' + n.f + ')' : String(n.f), w = txt.length * 6 + 4;
              h += `<rect x="${x - w / 2}" y="${y - 6}" width="${w}" height="12" fill="#f7f4fb"/><text class="tabnum" x="${x}" y="${y + 4}" font-size="11" font-weight="700" text-anchor="middle" fill="${c === 'out' ? '#b53a3a' : ink}">${esc(txt)}</text>`;
              if (bendOf(n)) h += bendSvg(bendOf(n), bendPosOf(bendOf(n), fx.bendT), x, y, w, i < xs.length - 1 ? x0 + xs[i + 1] - 9 : x0 + bw - 5, L.tabTop);
              const lab = [slideOf(n) ? SLD[slideOf(n)][0] : '', fx.hp ? 'H/P' : '', fx.tap ? 'T' : '', fx.harm && fx.harm.t !== 'N' ? HABBR[fx.harm.t] : ''].filter(Boolean).join(' ');
              if (lab) h += `<text class="fxlab" x="${x}" y="${L.tabTop - L.bx - 8}" font-size="8" text-anchor="middle" fill="#6b5a86">${lab}</text>`;
              if (fx.ring) { const xe = nextOn(bi, i, n.s, true); h += `<text x="${x - 6}" y="${L.tabTop - L.bx - 24}" font-size="7" fill="#6b5a86">soar</text><line class="ringline" x1="${x + 11}" x2="${xe}" y1="${L.tabTop - L.bx - 26}" y2="${L.tabTop - L.bx - 26}" stroke="#6b5a86" stroke-dasharray="3 2"/>`; }
              if (fx.vib) { const xe = fx.ring ? nextOn(bi, i, n.s, true) : Math.max(x + 14, nextOn(bi, i, n.s, false)), a = fx.vib > 1 ? 3.2 : 1.8, pd = fx.vib > 1 ? 4 : 3; let d = `M${x - 4} ${L.tabTop - L.bx - 17}`; for (let xx = x - 4, up = 1; xx < xe; xx += pd, up = -up) d += `q${pd / 2} ${-a * up} ${pd} 0`; h += `<path class="vibline" d="${d}" fill="none" stroke="#6b5a86" stroke-width="${fx.vib > 1 ? 1.6 : 1.1}"/>`; }
            }
            if (!bt.notes.length) h += `<text x="${x}" y="${(L.tabTop + L.tabBot) / 2 + 3}" font-size="9" text-anchor="middle" fill="#9a8fb0">𝄽</text>`;
            else if (!L.showScore && bt.d >= 2) stems.push({ i, x, d: bt.d, tab: true });   // só tablatura: o ritmo vai embaixo
          }
          if (cur && S.focus === 'tab' && L.showTab) h += `<rect x="${x - 9}" y="${L.tabTop + S.c.s * L.sgap - 7}" width="18" height="14" rx="4" fill="none" stroke="${curCol}" stroke-width="2"/>`;
          if (cur && S.focus === 'score' && L.showScore && !drumT) { const y = L.scoreBot - (S.c.step - REF[tr.clef]) * HS; h += `<ellipse cx="${x}" cy="${y}" rx="7.5" ry="5.5" fill="none" stroke="${curCol}" stroke-width="2"/>`; }
        });
        h += drawStems(stems, bb, bi, L, ink);
      }
      G.hh = []; h += holdMarks(tr, L);
      if (L.ot) L.ot.forEach((k, r) => {
        const t2 = S.tracks[k], yy = L.otTop + r * 15 + 7;
        h += `<g class="otrow" data-ot="${k}"><rect x="2" y="${yy - 6.5}" width="${W - 4}" height="13" rx="6.5" fill="${t2.color}" opacity=".1"/><circle cx="8" cy="${yy}" r="3.5" fill="${t2.color}"/><text x="14" y="${yy + 2.6}" font-size="7" font-weight="700" fill="#5b4d73">${esc((t2.name || '').slice(0, 2))}</text>`;
        for (const g of G.bars) { const bb2 = t2.bars[g.b]; if (!bb2) continue; const xs2 = beatXs(bb2, g.w); bb2.forEach((bt, i) => { if (bt.notes.length) h += `<rect class="otnote" x="${g.x0 + xs2[i] - 3}" y="${yy - 3}" width="6" height="6" rx="1.5" fill="${t2.color}"/>`; });
          const is2 = barIssue(t2, g.b); if (is2) h += `<circle class="otbad" cx="${g.x0 + g.w - 5}" cy="${yy}" r="3.2" fill="${issueCol(is2)}"/>`; }
        h += '</g>';
      });
      if (L.showTab) {   // palm mute: um "PM" por grupo, com linha tracejada
        let g0 = null; const pmY = L.tabTop - L.bx - 26, flush = (xe) => { if (g0 == null) return; h += `<text class="pmlab" x="${g0 - 6}" y="${pmY + 3}" font-size="7.5" font-weight="700" fill="#6b5a86">PM</text>` + (xe - g0 > 16 ? `<line x1="${g0 + 8}" x2="${xe}" y1="${pmY}" y2="${pmY}" stroke="#6b5a86" stroke-dasharray="2 2"/>` : ''); g0 = null; };
        vis.forEach((v, q) => { const pm = v.bt.notes.some(n => n.fx && n.fx.pm); if (pm && g0 == null) g0 = v.x; if (!pm) flush(vis[q - 1] ? vis[q - 1].x + 4 : v.x); });
        flush(vis.length ? vis[vis.length - 1].x + 4 : 0);
      }
      const XE = G.plusX ? G.plusX - 17 : W - 6; let lines = '';
      if (L.showScore) for (let j = 0; j < 5; j++) lines += `<line x1="${PADL}" x2="${XE}" y1="${L.scoreTop + j * 2 * HS}" y2="${L.scoreTop + j * 2 * HS}" stroke="${lineC}" stroke-width=".8"/>`;
      if (L.showTab) { for (let j = 0; j < tr.tuning.length; j++) lines += `<line x1="${PADL}" x2="${XE}" y1="${L.tabTop + j * L.sgap}" y2="${L.tabTop + j * L.sgap}" stroke="${lineC}" stroke-width=".8"/>`;
        tr.tuning.forEach((m, j) => { lines += `<text x="5" y="${L.tabTop + j * L.sgap + 3.5}" font-size="8.5" fill="#8e82a3">${CIF[m % 12]}</text>`; }); }
      if (L.showScore) lines += drumT ? `<rect x="10" y="${L.scoreTop + 8}" width="2.5" height="16" fill="${ink}"/><rect x="15" y="${L.scoreTop + 8}" width="2.5" height="16" fill="${ink}"/>` : `<text x="4" y="${L.scoreBot - 1}" font-size="30" fill="${ink}" font-family="serif">${tr.clef === 'bass' ? '𝄢' : '𝄞'}</text>`;
      lines += `<line x1="${PADL}" y1="${L.showScore ? L.scoreTop : L.tabTop}" x2="${PADL}" y2="${L.showTab ? L.tabBot : L.scoreBot}" stroke="${lineC}"/>`;
      if (G.plusX) { const ya = L.showScore ? L.scoreTop : L.tabTop, yb = L.showTab ? L.tabBot : L.scoreBot, cy = (ya + yb) / 2;
        h += `<g class="addbar"><circle cx="${G.plusX}" cy="${cy}" r="12" fill="#642A90"/><path d="M${G.plusX - 6} ${cy}h12M${G.plusX} ${cy - 6}v12" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></g>`; }
      svg.innerHTML = lines + h;
      if (S.zoom) updZbar();
      $('songLbl').innerHTML = esc(S.song.title || 'Sem título') + (S.song.artist ? '<small>' + esc(S.song.artist) + '</small>' : '');
      const curB = S.play ? S.play.b : S.c.b, ln = $('tlLine');
      ln.querySelector('.tl-dot').style.background = tr.color; ln.querySelector('.tl-name').textContent = tr.name;
      ln.querySelector('.tl-bar').textContent = (S.zoom && !S.play ? zCenterBar().b + 1 : curB + 1) + '/' + tr.bars.length;
      renderStrip(curB);
      if (!$('tPanel').hidden) renderTP();
      ROOT.querySelectorAll('#view button').forEach(b => { b.classList.toggle('on', b.dataset.v === (stringed() ? S.view : 'score')); b.disabled = !stringed(); });
      $('focusTag').textContent = S.play ? 'tocando' : drumT ? 'bateria' : !stringed() ? 'partitura' : S.view === 'both' ? (S.focus === 'tab' ? 'mexendo na tablatura' : 'mexendo na partitura') : '';
      ROOT.querySelectorAll('#padMode button').forEach(b => b.classList.toggle('on', b.dataset.v === S.padMode));
      const pad = $('pad'); pad.classList.toggle('move', S.padMode === 'notes' && S.move); pad.classList.toggle('navm', S.padMode !== 'notes');
      $('midBtn').innerHTML = S.padMode === 'nav' ? 'TRI&shy;LHA' : S.padMode === 'sel' ? 'MAR&shy;CAR' : S.move ? 'MO&shy;VER' : 'NAVE&shy;GAR';
      renderCard();
      $('padLbl').textContent = S.padMode === 'nav' ? '◀▶ compasso · ▲▼ trilha · meio: editar a trilha' : S.padMode === 'sel' ? (S.selMode === 'range' ? '◀▶ estende o trecho · meio: marca/desmarca' : '◀▶ anda · meio: marca/desmarca') : S.move ? 'Movendo a nota · meio: soltar' : '◀▶ nota · ▲▼ ' + (S.focus === 'tab' ? 'corda' : 'linha') + ' · meio: mover';
      const badge = n => n ? '<small>' + (n > 999 ? '999+' : n) + '</small>' : '';
      $('undoBtn').innerHTML = '↶' + badge(S.hist.length); $('undoBtn').disabled = !S.hist.length;
      $('redoBtn').innerHTML = '↷' + badge(S.redo.length); $('redoBtn').disabled = !S.redo.length;
      { const nk = (S.song.keys || []).length; $('keyChip').classList.toggle('alt', nk > 1 && S.keyAct > 0); $('keyChip').dataset.n = nk > 1 ? (S.keyAct + 1) + '/' + nk : ''; }
      $('keyChip').textContent = '♯ ' + CIF[S.root] + (/Maior|maior|Todas/.test(S.scale) ? '' : 'm') + ({ 'Pentatônica menor': ' penta', 'Pentatônica maior': ' penta', 'Blues': ' blues', 'Todas as notas': ' crom.' }[S.scale] || '');
      $('hearBadge').hidden = S.hear !== 'all'; { const L = loopRange(), lb = $('loopBadge'); lb.hidden = !L; if (L) lb.textContent = '🔁' + (L.a + 1) + (L.b > L.a ? '–' + (L.b + 1) : ''); }
      if (S.play && S.play.at && S._mt !== S.c.t) applyMutes();
      $('actsEdit').hidden = S.padMode === 'sel'; $('actsSel').hidden = S.padMode !== 'sel';
      ROOT.querySelectorAll('#selMode button').forEach(b => b.classList.toggle('on', b.dataset.v === S.selMode));
      const nSel = selCount(), clipTxt = S.clip ? (S.clip.whole ? S.clip.bars.length + ' comp.' : S.clip.beats.length + ' bat.') : '';
      $('selInfo').textContent = nSel ? nSel + (nSel > 1 ? ' batidas selecionadas' : ' batida selecionada') : S.selMode === 'range' ? 'Toque no início e no fim do trecho' : 'Toque nas batidas que quiser';
      $('pasteBtn').hidden = !S.clip; $('pasteBtn').textContent = 'Colar (' + clipTxt + ')'; $('paste2Btn').textContent = 'Colar'; $('paste2Btn').disabled = !S.clip; $('pasteMixBtn').hidden = !S.clip; $('pasteMix2Btn').disabled = !S.clip;
      ['copyBtn', 'cutBtn', 'selDelBtn', 'selClrBtn'].forEach(id => { $(id).disabled = !nSel; });
      renderKbd();
    }
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const durName = bt => ({ 1: 'semibreve', 2: 'mínima', 4: 'semínima', 8: 'colcheia', 16: 'semicolcheia', 32: 'fusa' }[bt.d] || '') + (bt.dot ? ' pontuada' : '') + (bt.tup ? ' (tercina)' : '');
    function ledger(x, bot, step) { return `<line x1="${x - 7}" x2="${x + 7}" y1="${bot - step * HS}" y2="${bot - step * HS}" stroke="#1d1729"/>`; }
    function ledgers(x, st, ref, bot) { let s = ''; for (let k = ref - 2; k >= st; k -= 2) s += ledger(x, bot, k - ref); for (let k = ref + 10; k <= st; k += 2) s += ledger(x, bot, k - ref); return s; }
    /* hastes: colcheias (e menores) do mesmo tempo ficam ligadas por barras; a nota sozinha leva bandeirinha.
       Só tablatura: o ritmo (hastes e barras) aparece embaixo das cordas. */
    function drawStems(stems, bb, bi, L, ink) {
      if (!stems.length) return '';
      const lev = d => d >= 64 ? 4 : d >= 32 ? 3 : d >= 16 ? 2 : d >= 8 ? 1 : 0;
      const pos = []; let acc = 0; bb.forEach((bt, k) => { pos[k] = acc; acc += ATS.tk(bt); });
      const m = (S.song._bm && S.song._bm[bi]) || [-1, 4, 4], win = m[2] === 8 && m[1] % 3 === 0 && m[1] > 3 ? 1440 : 960;   // 6/8, 9/8, 12/8: grupos de 3 colcheias
      const groups = []; let g = [];
      stems.forEach(st => {
        const pv = g[g.length - 1];
        if (lev(st.d) < 1) { if (g.length) groups.push(g); g = []; groups.push([st]); return; }
        if (pv && (st.i !== pv.i + 1 || Math.floor(pos[st.i] / win + 1e-6) !== Math.floor(pos[pv.i] / win + 1e-6))) { groups.push(g); g = []; }
        g.push(st);
      });
      if (g.length) groups.push(g);
      const mid = L.scoreTop + 4 * HS, rTop = L.tabBot + 7, rLen = 24;
      let out = '';
      for (const gr of groups) {
        const tab = gr[0].tab, drum = gr[0].drum;
        const up = tab ? false : drum ? (VDIR != null ? VDIR : true) : VDIR != null ? VDIR : gr.reduce((a, q) => a + (q.minY + q.maxY) / 2, 0) / gr.length > mid;
        const sx = q => tab ? q.x : up ? q.x + (drum ? 4 : 4.2) : q.x - 4.2;
        const from = q => tab ? rTop : up ? q.maxY : q.minY;
        const ideal = q => tab ? rTop + rLen : up ? q.minY - 24 : q.maxY + 24;
        if (gr.length === 1) {
          const q = gr[0], e = ideal(q);
          out += `<line class="stem" x1="${sx(q)}" y1="${from(q)}" x2="${sx(q)}" y2="${e}" stroke="${ink}"/>` + flags(sx(q), e, q.d, up ? 1 : -1);
          if (tab && bb[q.i].dot) out += `<circle cx="${q.x + 5}" cy="${e - 3}" r="1.4" fill="${ink}"/>`;
          continue;
        }
        const a = gr[0], z = gr[gr.length - 1], xa = sx(a), xb = sx(z);
        let y1 = ideal(a), y2 = ideal(z); const lim = 7; if (y2 - y1 > lim) y2 = y1 + lim; if (y1 - y2 > lim) y2 = y1 - lim;
        const by = x => xb === xa ? y1 : y1 + (y2 - y1) * (x - xa) / (xb - xa);
        if (!tab) { let sh = 0; for (const q of gr) { const need = up ? (q.minY - 19) - by(sx(q)) : by(sx(q)) - (q.maxY + 19); if (need < sh) sh = need; } y1 += up ? sh : -sh; y2 += up ? sh : -sh; }
        for (const q of gr) { out += `<line class="stem" x1="${sx(q)}" y1="${from(q)}" x2="${sx(q)}" y2="${by(sx(q))}" stroke="${ink}"/>`; if (tab && bb[q.i].dot) out += `<circle cx="${q.x + 4}" cy="${by(sx(q)) - 7}" r="1.4" fill="${ink}"/>`; }
        const bar = (xs1, xs2, k) => { const o = (k - 1) * 5.2 * (up ? 1 : -1), t = 3.1 * (up ? 1 : -1), ya = by(xs1) + o, yb = by(xs2) + o; return `<path class="beam" d="M${xs1} ${ya}L${xs2} ${yb}L${xs2} ${yb + t}L${xs1} ${ya + t}Z" fill="${ink}"/>`; };
        out += bar(xa, xb, 1);
        const L2 = gr.map(q => lev(q.d));
        for (let k = 2; k <= 4; k++) for (let j = 0; j < gr.length; j++) {   // barras de baixo: uma por trecho seguido; nota sozinha ganha um toquinho
          if (L2[j] < k) continue;
          let e = j; while (e + 1 < gr.length && L2[e + 1] >= k) e++;
          if (e > j) out += bar(sx(gr[j]), sx(gr[e]), k);
          else { const q = gr[j], dx = j + 1 < gr.length ? 7 : -7; out += bar(Math.min(sx(q), sx(q) + dx), Math.max(sx(q), sx(q) + dx), k); }
          j = e;
        }
      }
      return out;
    }
    function flags(x, y, d, dir) { let s = ''; const n = d >= 32 ? 3 : d >= 16 ? 2 : d >= 8 ? 1 : 0; for (let k = 0; k < n; k++) s += `<path d="M${x} ${y + dir * k * 6} q 7 ${dir * 5} 6 ${dir * 13}" fill="none" stroke="#1d1729" stroke-width="1.3"/>`; return s; }
    function restGlyph(x, y, d) { return d <= 2 ? `<rect x="${x - 5}" y="${y - (d === 1 ? 4 : 0)}" width="10" height="4" fill="#1d1729"/>` : `<path d="M${x - 2} ${y - 9} l5 5 -4 4 5 5 -6 -2 2 6" fill="none" stroke="#1d1729" stroke-width="1.6"/>`; }

    /* arrastar na pauta: ◀▶ compasso, ▲▼ trilha (como virar páginas) */
    let sw0 = null;
    function swipeTo(dir, cls) {
      if (S.play) stopPlay();
      const t0 = S.c.t, b0 = S.c.b; nav(dir);
      if (S.c.t === t0 && S.c.b === b0) return;
      if (S.c.t === t0) toast('Compasso ' + (S.c.b + 1) + ' de ' + T().bars.length);
      const svg = $('svg'); svg.classList.remove('sw-l', 'sw-r', 'sw-u', 'sw-d'); void svg.offsetWidth; svg.classList.add(cls);
    }
    /* ---------- lupa: segurar ½ s na pauta amplia o "andar" tocado (partitura ou tablatura) numa faixa contínua ----------
       ampliado: arrastar para os lados anda pela faixa (com embalo); para cima/baixo troca de andar (e de trilha);
       tocar escolhe a nota; pinça ajusta o tamanho (fechar bem volta ao normal); "1× Voltar" sai */
    const ZK_KEY = 'tabstudio.edZoomK';
    S.zk = (() => { try { const v = +localStorage.getItem(ZK_KEY); return v > 0.3 && v < 3 ? v : 1; } catch (e) { return 1; } })();
    const isStrT = t => t.kind === 'gtr' || t.kind === 'bass';
    function zLayersOf(t) { return !isStrT(t) ? ['score'] : S.view === 'tab' ? ['tab'] : S.view === 'score' ? ['score'] : ['score', 'tab']; }
    function zLayers() { const out = []; S.tracks.forEach((t, k) => zLayersOf(t).forEach(l => out.push({ t: k, l }))); return out; }
    const zBase = L => S.zoom.layer === 'tab' ? 40 / L.sgap : 24 / (2 * HS);   // ~40 px entre as cordas; ~24 px entre as linhas da pauta
    function zoomScale(L, avail) { return Math.max(0.9, Math.min(zBase(L) * S.zk, avail / L.h)); }
    // posições de todos os compassos numa linha só; desenha só os que estão perto da tela
    function zframe(tr, box, sc, bw) {
      const pos = []; let x = PADL; tr.bars.forEach((bb, b) => { const w = barMin(bb) * 1.1; pos.push({ x0: x, w }); x += w; });
      const plus = !S.play, Wt = x + (plus ? 40 : 12); W = Wt; S.zoom.sc = sc; S.zoom.pos = pos;
      const svg = $('svg'), L = layout(); svg.setAttribute('viewBox', '0 0 ' + Wt + ' ' + L.h); svg.style.width = (Wt * sc) + 'px'; svg.style.height = Math.min(box.clientHeight || 9999, L.h * sc) + 'px'; svg.style.margin = '';
      const curX = (b, i) => { const p = pos[b], bb = tr.bars[b]; if (!p || !bb) return 0; return p.x0 + (beatXs(bb, p.w)[i] || p.w / 2); };
      const key = S.play ? 'p' + S.play.b + ':' + S.play.i : S.c.t + ':' + S.c.b + ':' + S.c.i + ':' + S.zoom.layer;
      if (S.zoom.center) { const c = S.zoom.center, p = pos[Math.min(c.b, pos.length - 1)]; box.scrollLeft = (p.x0 + c.frac * p.w) * sc - (c.off != null ? c.off : bw / 2); S.zoom.center = null; S.zoom.lastKey = key; }
      else if (S.zoom.anchor) { const a = S.zoom.anchor; box.scrollLeft = a.u * sc - a.off; S.zoom.anchor = null; S.zoom.lastKey = key; }
      else if (key !== S.zoom.lastKey) {   // cursor (ou o som) mudou: a faixa acompanha para ele não sumir
        S.zoom.lastKey = key; const b = S.play ? S.play.b : S.c.b, i = S.play ? S.play.i : S.c.i, px = curX(b, i) * sc;
        if (px < box.scrollLeft + 36 || px > box.scrollLeft + bw - 36) box.scrollLeft = px - (S.play ? bw * 0.3 : bw / 2);
      }
      const u0 = box.scrollLeft / sc, vw = bw / sc, r0 = Math.max(0, u0 - vw), r1 = Math.min(Wt, u0 + 2 * vw);
      const bars = []; pos.forEach((p, b) => { if (p.x0 + p.w >= r0 && p.x0 <= r1) bars.push({ b, x0: p.x0, w: p.w, xs: beatXs(tr.bars[b], p.w) }); });
      const last = pos[pos.length - 1];
      return { bars, plusX: plus && last && last.x0 + last.w <= r1 + 1 ? last.x0 + last.w + 17 : null, r0, r1, W: Wt };
    }
    function zCenterBar() { const box = $('sheet'), u = (box.scrollLeft + box.clientWidth / 2) / S.zoom.sc, P = S.zoom.pos || []; let b = P.findIndex(p => u < p.x0 + p.w); if (b < 0) b = P.length - 1; const p = P[Math.max(0, b)]; return { b: Math.max(0, b), frac: p ? Math.max(0, Math.min(1, (u - p.x0) / p.w)) : 0 }; }
    function updZbar() {
      // (a etiqueta "trilha · andar · compasso" saiu: cobria o começo dos bends/vibratos; a trilha e o compasso já aparecem lá em cima)
      const tl = $('tlLine'), cb = zCenterBar().b; if (tl) tl.querySelector('.tl-bar').textContent = (cb + 1) + '/' + T().bars.length;
    }
    function zoomAt(cx, cy) {
      const svg = $('svg'), r = svg.getBoundingClientRect(), kk = W / r.width, x = (cx - r.left) * kk, y = (cy - r.top) * kk, L = layout();
      if (L.ot && y >= L.otTop - 2) return;   // nas linhas das outras trilhas, não
      const layer = L.showTab && y >= L.tabTop - 10 ? 'tab' : L.showScore ? 'score' : 'tab';
      const g = G.bars.find(q => x < q.x0 + q.w) || G.bars[G.bars.length - 1]; if (!g) return;
      const box = $('sheet'), off = cx - box.getBoundingClientRect().left;
      S.zoom = { layer, center: { b: g.b, frac: Math.max(0, Math.min(1, (x - g.x0) / g.w)), off: Math.max(40, Math.min(box.clientWidth - 40, off)) }, lastKey: null };
      if (navigator.vibrate) navigator.vibrate(15);
      render(); toast('Ampliado: ' + (layer === 'tab' ? 'tablatura' : 'partitura') + ' — arraste para andar; ▲▼ troca de andar');
    }
    function zoomOut() { if (!S.zoom) return; S.zoom = null; S.win = null; render(); }
    $('zOut').addEventListener('click', e => { e.stopPropagation(); zoomOut(); });
    function zoomStep(dir) {
      const L = zLayers(), i = L.findIndex(x => x.t === S.c.t && x.l === S.zoom.layer), j = i + dir;
      if (j < 0 || j >= L.length) return nope(dir < 0 ? 'Já está no primeiro andar' : 'Já está no último andar');
      const to = L[j], c = zCenterBar(); if (S.play) stopPlay();
      if (to.t !== S.c.t) goTrack(to.t);
      S.zoom.layer = to.l; S.zoom.center = { b: c.b, frac: c.frac };
      render(); toast(T().name + ' · ' + (to.l === 'tab' ? 'tablatura' : 'partitura'));
      const svg = $('svg'); svg.classList.remove('sw-l', 'sw-r', 'sw-u', 'sw-d'); void svg.offsetWidth; svg.classList.add(dir > 0 ? 'sw-u' : 'sw-d');
    }
    let zRaf = 0;
    function zScrolled() { if (!S.zoom || zRaf) return; zRaf = requestAnimationFrame(() => { zRaf = 0; if (!S.zoom) return; const box = $('sheet'), sc = S.zoom.sc, u0 = box.scrollLeft / sc, vw = box.clientWidth / sc, u1 = u0 + vw;
      if ((G.r0 > 0 && u0 < G.r0 + vw * 0.5) || (G.r1 < W && u1 > G.r1 - vw * 0.5)) render(); else updZbar(); }); }
    const PT = new Map(); let lpT = 0, lpDone = false, pan = null, pinch = null, inert = 0;
    function pinchTo(r, mx, my) {
      const box = $('sheet'), off = mx - box.getBoundingClientRect().left;
      if (!S.zoom) { if (r > 1.25) { zoomAt(mx, my); const [a, b] = [...PT.values()]; pinch.d0 = Math.hypot(a.x - b.x, a.y - b.y) || 1; pinch.zk0 = S.zk; } return; }
      pinch.r = r; const zk = Math.max(0.3, Math.min(2.5, pinch.zk0 * r)); if (Math.abs(zk - S.zk) < 0.01) return;
      S.zoom.anchor = { u: (box.scrollLeft + off) / S.zoom.sc, off }; S.zk = zk; render();
    }
    function endPinch() {
      if (!pinch) return; const p = pinch; pinch = null;
      if (S.zoom && (p.r < 0.55 || S.zoom.sc < (S.normSc || 1.1) * 1.08)) { S.zk = p.zk0 > 0.6 ? p.zk0 : 1; zoomOut(); }
      try { localStorage.setItem(ZK_KEY, String(S.zk)); } catch (e) { /* ok */ }
    }
    $('sheet').addEventListener('scroll', zScrolled);
    $('sheet').addEventListener('pointerdown', e => {
      PT.set(e.pointerId, { x: e.clientX, y: e.clientY }); cancelAnimationFrame(inert);
      if (PT.size === 2) { clearTimeout(lpT); sw0 = null; pan = null; const [a, b] = [...PT.values()]; pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, zk0: S.zoom && S.zoom.sc ? S.zoom.sc / zBase(layout()) : S.zk }; return; }
      if (PT.size > 2) return;
      sw0 = { x: e.clientX, y: e.clientY, t: Date.now() }; lpDone = false;
      pan = S.zoom ? { x: e.clientX, sl: $('sheet').scrollLeft, on: false, h: [[e.clientX, performance.now()]] } : null;
      clearTimeout(lpT); const cx = e.clientX, cy = e.clientY;
      if (!S.zoom) lpT = setTimeout(() => { if (!sw0 || PT.size !== 1) return; lpDone = true; sw0 = null; if (S.play) stopPlay(); zoomAt(cx, cy); }, 500);
    });
    $('sheet').addEventListener('pointermove', e => {
      if (!PT.has(e.pointerId)) return; PT.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && PT.size === 2) { const [a, b] = [...PT.values()]; pinchTo(Math.hypot(a.x - b.x, a.y - b.y) / pinch.d0, (a.x + b.x) / 2, (a.y + b.y) / 2); return; }
      if (sw0 && Math.hypot(e.clientX - sw0.x, e.clientY - sw0.y) > 10) clearTimeout(lpT);
      if (pan && sw0) { const dx = e.clientX - pan.x, dy = e.clientY - sw0.y;
        if (!pan.on && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) pan.on = true;
        if (pan.on) { $('sheet').scrollLeft = pan.sl - dx; pan.h.push([e.clientX, performance.now()]); if (pan.h.length > 6) pan.h.shift(); zScrolled(); } }
    });
    const ptEnd = e => { PT.delete(e.pointerId); if (pinch) { if (PT.size < 2) { endPinch(); sw0 = null; pan = null; } return true; } return false; };
    $('sheet').addEventListener('pointercancel', e => { clearTimeout(lpT); sw0 = null; pan = null; ptEnd(e); });
    $('sheet').addEventListener('pointerup', e => {
      clearTimeout(lpT);
      if (ptEnd(e)) return;
      if (lpDone) { lpDone = false; sw0 = null; return; }   // o "segurar" já ampliou
      if (pan && pan.on) {   // soltou arrastando: continua andando um pouco (embalo)
        const h = pan.h, a = h[0], z = h[h.length - 1], dt = Math.max(1, z[1] - a[1]); let v = (a[0] - z[0]) / dt * 16; pan = null; sw0 = null;
        const box = $('sheet'); const step = () => { if (Math.abs(v) < 0.5) return; box.scrollLeft += v; v *= 0.93; zScrolled(); inert = requestAnimationFrame(step); }; if (Math.abs(v) > 2) inert = requestAnimationFrame(step);
        return;
      }
      pan = null;
      if (!sw0) return; const dx = e.clientX - sw0.x, dy = e.clientY - sw0.y, ax = Math.abs(dx), ay = Math.abs(dy); sw0 = null;
      if (Math.max(ax, ay) < 40) return tapAt(e); // pequeno: é um toque normal
      if (S.zoom) { if (ay > ax * 1.2) zoomStep(dy < 0 ? 1 : -1); return; }
      if (ax > ay * 1.2) swipeTo(dx < 0 ? 'right' : 'left', dx < 0 ? 'sw-l' : 'sw-r');
      else if (ay > ax * 1.2) swipeTo(dy < 0 ? 'down' : 'up', dy < 0 ? 'sw-u' : 'sw-d');
    });
    function tapAt(ev) {
      if (S.play) stopPlay();
      const svg = $('svg'), r = svg.getBoundingClientRect(), k = W / r.width, x = (ev.clientX - r.left) * k, y = (ev.clientY - r.top) * k, L = layout(), tr = T();
          if (L.ot && y >= L.otTop - 2) { const k = L.ot[Math.floor((y - L.otTop) / 15)]; if (k != null) { goTrack(k); render(); return toast('Trilha: ' + T().name); } return; }
      { const hh = (G.hh || []).find(q => Math.hypot(q.x - x, q.y - y) < 11); if (hh) return holdAct(hh.a); }
      if (G.plusX && x > G.plusX - 16) return addBarEnd();
      const g = G.bars.find(q => x < q.x0 + q.w) || G.bars[G.bars.length - 1]; if (!g) return; const bi = g.b;
      const xs = g.xs.map(v => v + g.x0); let best = 0; xs.forEach((v, i) => { if (Math.abs(v - x) < Math.abs(xs[best] - x)) best = i; });
      S.c.b = bi; S.c.i = best; S.move = false;
      if (S.padMode === 'sel') { selTap(bi, best); syncCursorFromBeat(); return render(); }
      if (L.showTab && y >= L.tabTop - 10) { S.focus = 'tab'; S.c.s = Math.max(0, Math.min(tr.tuning.length - 1, Math.round((y - L.tabTop) / L.sgap))); }
      else if (L.showScore && tr.kind !== 'drum') { S.focus = 'score'; S.c.step = Math.round((L.scoreBot - y) / HS) + REF[tr.clef]; }
      syncCursorFromBeat(); render();
    }
    function syncCursorFromBeat() {
      const bt = beat(), tr = T(); if (!bt || !pitched() || !bt.notes.length) return;
      if (S.focus === 'tab') { const n = bt.notes.find(n => n.s === S.c.s); if (n) S.c.step = stepOf(tr, pitchOf(tr, n)); }
      else { const n = bt.notes.reduce((a, n) => !a || Math.abs(stepOf(tr, pitchOf(tr, n)) - S.c.step) < Math.abs(stepOf(tr, pitchOf(tr, a)) - S.c.step) ? n : a, null); if (n && Math.abs(stepOf(tr, pitchOf(tr, n)) - S.c.step) <= 1) { if (n.s != null) S.c.s = n.s; S.c.step = stepOf(tr, pitchOf(tr, n)); } }
    }
    function noteAtCursor() {
      const bt = beat(), tr = T(); if (!bt || !pitched()) return null;
      if (S.focus === 'tab') return bt.notes.find(n => n.s === S.c.s) || null;
      return bt.notes.find(n => stepOf(tr, pitchOf(tr, n)) === S.c.step) || null;
    }

    /* ---------- compassos (valem para todas as trilhas: os compassos andam juntos) ---------- */
    const BM = () => { if (!S.song._bm) S.song._bm = T().bars.map(() => [-1, 4, 4, 0]); return S.song._bm; };
    const capOf = b => { const m = BM()[b] || BM()[BM().length - 1] || [-1, 4, 4, 0]; return 3840 * m[1] / m[2]; };
    const barLenT = bb => bb.reduce((a, bt) => a + ATS.tk(bt), 0);
    const RESTS = [1, 2, 4, 8, 16, 32, 64];
    // pausas que completam um trecho, alinhadas ao tempo (a maior pausa que começa "no lugar certo" a cada passo)
    function restsFor(ticks, pos) { const out = []; let r = Math.round(ticks), at = Math.round(pos || 0), guard = 0;
      while (r > 1 && guard++ < 200) { const d = RESTS.find(d => { const v = 3840 / d; return v <= r + 0.5 && at % v < 0.5; }) || RESTS.find(d => 3840 / d <= r + 0.5); if (!d) break; const v = 3840 / d; out.push(B(d)); r -= v; at += v; }
      return out.length ? out : [B(4)]; }
    /* depois de mudar a duração (como no Guitar Pro): as pausas logo depois da batida "pivô" são refeitas
       para o compasso fechar certinho; se não houver pausa para tirar, o compasso fica passando (o cursor não perde nada) */
    function fitBar(tr, b, pivot) {
      const bb = tr.bars[b], m = BM()[b]; if (!bb || (m && m[3])) return;
      const cap = capOf(b), p = pivot == null ? (tr === T() && b === S.c.b ? S.c.i : bb.length - 1) : pivot;
      let e = p + 1; while (e < bb.length && !bb[e].notes.length && !bb[e].tup && !bb[e].tn && !bb[e].chord) e++;
      const run = bb.slice(p + 1, e), others = barLenT(bb) - barLenT(run);
      if (others > cap + 1) { if (run.length) bb.splice(p + 1, run.length); return; }
      const fill = cap - others > 1 ? restsFor(cap - others, barLenT(bb.slice(0, p + 1))) : [];
      bb.splice(p + 1, run.length, ...fill);
    }
    function insertBars(at, n, ts) {
      const ref = ts || BM()[Math.max(0, Math.min(at - 1, BM().length - 1))] || BM()[0] || [-1, 4, 4, 0];
      for (let k = 0; k < n; k++) BM().splice(at + k, 0, [-1, ref[1], ref[2], 0]);
      S.tracks.forEach(t => { for (let k = 0; k < n; k++) t.bars.splice(at + k, 0, restsFor(capOf(at + k))); });
      S.tracks.forEach(t => { if (t.vx) t.vx.forEach((a, vk) => { if (a) for (let k = 0; k < n; k++) a.splice(at + k, 0, vk === 0 ? restsFor(capOf(at + k)) : []); }); });
      S.sel = null; S.win = null;
    }
    const occAny = b => S.tracks.filter(t => (t.bars[b] || []).some(bt => bt.notes.length));
    // atalho na pauta: nova batida logo depois da do cursor (mesma duração); as pausas do fim se ajustam
    // ♪+ faz exatamente o mesmo que "Nova batida" do teclado Ritmo
    function newBeatHere() { if (S.play) stopPlay(); snap(); bar().splice(S.c.i + 1, 0, B(beat().d)); S.c.i++; fitBar(T(), S.c.b); syncCursorFromBeat(); render(); }
    function addBarEnd() { if (S.play) stopPlay(); snap(); const at = T().bars.length; insertBars(at, 1); S.c.b = at; S.c.i = 0; syncCursorFromBeat(); render(); toast('Compasso ' + (at + 1) + ' criado'); }
    function barMenu(view) {
      if (S.play) stopPlay();
      const b = S.c.b, n = T().bars.length, q = S.bmQ || 1, cl = S.barClip;
      if (view === 'del') {
        const who = occAny(b).map(t => esc(t.name)), o = BM()[b][0], mi = o >= 0 ? MBI[o] : null, marks = [];
        if (mi) { if (mi.sec) marks.push('a marca de seção "' + esc(mi.sec) + '"'); if (mi.rs || mi.re) marks.push('o sinal de repetição'); if (mi.alt) marks.push('a casa de final alternativo'); if (mi.tempo) marks.push('a mudança de andamento (ela passa para o compasso seguinte)'); }
        return openBS(`<h3><button class="back" data-bm="menu">‹</button>Excluir o compasso ${b + 1}?</h3>
          <p class="hint" style="margin-top:0">Ele sai de <b>todas as trilhas</b> e os compassos da direita andam uma casa para a esquerda — todos juntos, sem desalinhar.</p>
          ${who.length ? `<p class="hint">Tem notas em: <b>${who.join(', ')}</b>.</p>` : ''}${marks.length ? `<p class="hint">Também sai: ${marks.join('; ')}.</p>` : ''}
          <p class="hint">Dá para voltar com Desfazer (↶).</p>
          <div class="bmg"><button data-bm="menu">Cancelar</button><button data-bm="delok" class="bmdanger">Excluir compasso</button></div>`);
      }
      openBS(`<h3>Compasso ${b + 1} <small style="color:var(--mute);font-weight:400;font-size:12px">de ${n}</small></h3>
        <div class="bmq"><span>Quantos compassos adicionar</span><button data-bq="-1">−</button><b id="bmQ">${q}</b><button data-bq="1">+</button></div>
        <div class="bmg"><button data-bm="left">⇤ Adicionar à esquerda</button><button data-bm="right">Adicionar à direita ⇥</button></div>
        <p class="hint">Adicionar e excluir valem para <b>todas as trilhas</b> — os compassos andam juntos.</p>
        <div class="bmg"><button data-bm="copy">⧉ Copiar<small>só ${esc(T().name)}</small></button><button data-bm="copyall">⧉ Copiar<small>todas as trilhas</small></button></div>
        ${cl ? `<div class="bmg"><button data-bm="pastehere">Colar aqui<small>troca o conteúdo deste</small></button><button data-bm="pastenew">Colar como novo<small>à direita deste</small></button></div><div class="bmg"><button data-bm="pastemix">⧉+ Colar combinando<small>junta com o que já está aqui</small></button></div><p class="hint">Copiado: compasso ${cl.n} (${cl.all ? 'todas as trilhas' : esc(cl.tracks[0].name)}).</p>` : ''}
        <div class="bmg"><button data-bm="clear">⌫ Limpar compasso<small>esvazia em ${esc(T().name)}</small></button><button data-bm="del" class="bmdanger">🗑 Excluir compasso<small>de todas as trilhas</small></button></div>`);
    }
    function pasteBar(b) {
      const cl = S.barClip; let fail = 0, skip = 0;
      const put = (src, dst) => { if ((src.kind === 'drum') !== (dst.kind === 'drum')) { skip++; return; } dst.bars[b] = src.bar.map(bt => { const r = conv(src, dst, bt.notes, src.bar); fail += r.fail; return Object.assign(JSON.parse(JSON.stringify(bt)), { notes: r.notes }); }); };
      if (cl.all) cl.tracks.forEach((src, k) => { if (S.tracks[k]) put(src, S.tracks[k]); }); else put(cl.tracks[0], T());
      return { fail, skip };
    }
    function barAct(a) {
      const tr = T(), b = S.c.b;
      if (a === 'menu') return barMenu();
      if (a === 'del') return barMenu('del');
      if (a === 'left' || a === 'right') { const q = S.bmQ || 1; snap(); insertBars(a === 'left' ? b : b + 1, q, BM()[b]); S.c.b = a === 'left' ? b : b + 1; S.c.i = 0; closeBS(); syncCursorFromBeat(); render(); return toast(q + (q > 1 ? ' compassos adicionados' : ' compasso adicionado') + (a === 'left' ? ' à esquerda' : ' à direita')); }
      if (a === 'copy' || a === 'copyall') {
        const pick = t => ({ kind: t.kind, tuning: t.tuning, name: t.name, bar: JSON.parse(JSON.stringify(t.bars[b])) });
        S.barClip = { all: a === 'copyall', n: b + 1, ts: BM()[b].slice(), tracks: a === 'copyall' ? S.tracks.map(pick) : [pick(tr)] };
        closeBS(); render(); return toast('Compasso ' + (b + 1) + ' copiado' + (a === 'copyall' ? ' (todas as trilhas)' : '') + ' — vá até outro compasso e use Colar no menu Compasso');
      }
      if (a === 'pastehere' || a === 'pastenew') {
        if (!S.barClip) return nope('Nada copiado ainda');
        snap(); let at = b; if (a === 'pastenew') { at = b + 1; insertBars(at, 1, S.barClip.ts); }
        const r = pasteBar(at); S.c.b = at; S.c.i = 0; closeBS(); syncCursorFromBeat(); render();
        return toast('Colado no compasso ' + (at + 1) + (r.fail ? ` — ${r.fail} nota(s) não couberam` : '') + (r.skip ? ` — ${r.skip} trilha(s) de outro tipo ficaram como estavam` : ''));
      }
      if (a === 'pastemix') {
        if (!S.barClip) return nope('Nada copiado ainda');
        snap(); let fail = 0, skip = 0, tup = 0; const cl = S.barClip;
        const mixIn = (src, dst) => { if ((src.kind === 'drum') !== (dst.kind === 'drum')) { skip++; return; } let T = 0; src.bar.forEach(bt => { const L = ATS.tk(bt); if (T + L <= capOf(b) + 0.5) { const r = mergeSpan(dst, b, T, bt, src); fail += r.fail || 0; if (r.tup) tup++; } T += L; }); };
        if (cl.all) cl.tracks.forEach((src, k) => { if (S.tracks[k]) mixIn(src, S.tracks[k]); }); else mixIn(cl.tracks[0], tr);
        S.c.i = 0; closeBS(); syncCursorFromBeat(); render();
        return toast('Combinado no compasso ' + (b + 1) + (fail ? ` — ${fail} nota(s) não couberam` : '') + (tup ? ` — ${tup} batida(s) com tercina/quiáltera não combinaram` : '') + (skip ? ` — ${skip} trilha(s) de outro tipo ficaram como estavam` : ''));
      }
      if (a === 'clear') { snap(); tr.bars[b] = restsFor(capOf(b)); S.c.i = 0; S.sel = null; closeBS(); syncCursorFromBeat(); render(); return toast('Compasso ' + (b + 1) + ' limpo em ' + tr.name); }
      if (a === 'delok') {
        if (tr.bars.length <= 1) { closeBS(); return nope('A música precisa de pelo menos um compasso — use Limpar compasso'); }
        snap(); BM().splice(b, 1); S.tracks.forEach(t => { t.bars.splice(b, 1); if (t.vx) t.vx.forEach(a => { if (a) a.splice(b, 1); }); }); S.sel = null; S.win = null;
        S.c.b = Math.min(b, tr.bars.length - 1); S.c.i = 0; closeBS(); syncCursorFromBeat(); render(); return toast('Compasso ' + (b + 1) + ' excluído de todas as trilhas');
      }
    }
    $('bs').addEventListener('click', e => {
      const q = e.target.closest('[data-bq]'); if (q) { S.bmQ = Math.max(1, Math.min(64, (S.bmQ || 1) + +q.dataset.bq)); const el = $('bmQ'); if (el) el.textContent = S.bmQ; return; }
      const m = e.target.closest('[data-bm]'); if (m) barAct(m.dataset.bm);
    });
    $('barBtn').onclick = () => barMenu();
    $('nbBtn').onclick = () => newBeatHere();
    function goBeat(dir) {
      const tr = T(); let { b, i } = S.c; i += dir;
      if (i < 0) { if (b === 0) return nope(); b--; i = tr.bars[b].length - 1; }
      else if (i >= tr.bars[b].length) { if (b === tr.bars.length - 1) { snap(); insertBars(tr.bars.length, 1); toast('Novo compasso'); } b++; i = 0; }
      S.c.b = b; S.c.i = i; syncCursorFromBeat();
    }
    function noteNav(d) {
      const tr = T();
      if (!S.move) {
        if (d === 'left') goBeat(-1); else if (d === 'right') goBeat(1);
        else if (S.focus === 'tab' && stringed()) { const s = S.c.s + (d === 'up' ? -1 : 1); if (s < 0 || s >= tr.tuning.length) return nope(); S.c.s = s; const n = beat().notes.find(n => n.s === s); if (n) S.c.step = stepOf(tr, pitchOf(tr, n)); }
        else if (pitched()) { S.c.step += d === 'up' ? 1 : -1; const n = noteAtCursor(); if (n && n.s != null) S.c.s = n.s; }
        return render();
      }
      const bt = beat(), n = noteAtCursor();
      if (!pitched()) return nope('Na bateria, ligue/desligue as peças no teclado');
      if (!n) { S.move = false; render(); return nope('Não há nota no cursor para mover'); }
      if (d === 'up' || d === 'down') {
        if (S.focus === 'tab') {
          const s = n.s + (d === 'up' ? -1 : 1); if (s < 0 || s >= tr.tuning.length) return nope('Não há corda ' + (d === 'up' ? 'acima' : 'abaixo'));
          const f = pitchOf(tr, n) - tr.tuning[s];
          if (f < 0 || f > 24) return nope('Essa nota não existe na corda ' + (d === 'up' ? 'de cima' : 'de baixo'));
          if (bt.notes.some(o => o !== n && o.s === s)) return nope('Essa corda já tem nota aqui');
          snap(); n.s = s; n.f = f; S.c.s = s; preview(tr, n);
        } else {
          const m0 = pitchOf(tr, n); let m = m0 + (d === 'up' ? 1 : -1);
          if (S.step === 'scale') { while (!inScale(m) && Math.abs(m - m0) < 12) m += d === 'up' ? 1 : -1; }
          const pos = place(tr, m, n.s, bt, n); if (!pos) return nope('Fora do alcance do instrumento');
          snap(); Object.assign(n, pos); if (pos.s != null) S.c.s = pos.s; S.c.step = stepOf(tr, m); preview(tr, n);
        }
      } else {
        const bar_ = bar(), j = S.c.i + (d === 'left' ? -1 : 1); if (j < 0 || j >= bar_.length) return nope('Fim do compasso');
        snap(); const other = bar_[j], k = n.s != null ? other.notes.findIndex(o => o.s === n.s) : -1;
        bt.notes.splice(bt.notes.indexOf(n), 1); if (k >= 0) bt.notes.push(other.notes.splice(k, 1)[0]); other.notes.push(n); S.c.i = j;
      }
      render();
    }
    function place(tr, m, prefS, bt, self, barArr) {
      if (!tr.tuning) return (m >= 21 && m <= 108) ? { m } : null;
      const fs = (barArr || bar()).flatMap(b => b.notes).map(n => n.f).filter(f => f > 0), hand = fs.length ? fs.reduce((a, b) => a + b, 0) / fs.length : 5;
      let best = null;
      tr.tuning.forEach((o, s) => {
        const f = m - o; if (f < 0 || f > 24) return; if (bt && bt.notes.some(x => x !== self && x.s === s)) return;
        const cost = (s === prefS ? -3 : 0) + Math.abs(f - hand) * 0.5 + (f === 0 ? -1 : 0);
        if (!best || cost < best.cost) best = { s, f, cost };
      });
      return best ? { s: best.s, f: best.f } : null;
    }

    function goTrack(t) {
      S.c.t = t; const tr = T(); if (stringed() && S.view !== 'score') S.focus = 'tab'; S.c.b = Math.min(S.c.b, tr.bars.length - 1); S.c.i = Math.min(S.c.i, tr.bars[S.c.b].length - 1);
      if (tr.tuning) S.c.s = Math.min(S.c.s, tr.tuning.length - 1);
      if (tr.kind !== 'drum') S.c.step = REF[tr.clef] + 4;
      S.kb = tr.kind === 'drum' ? 'drums' : stringed() ? (S.kb === 'drums' || S.kb === 'piano' ? 'frets' : S.kb) : (S.kb === 'drums' || S.kb === 'frets' ? 'piano' : S.kb);
      S.move = false; syncCursorFromBeat();
    }
    function nav(d) {
      if (d === 'left' || d === 'right') { const b = S.c.b + (d === 'left' ? -1 : 1); if (b < 0 || b >= T().bars.length) return nope(d === 'left' ? 'Já é o primeiro compasso' : 'Já é o último compasso'); S.c.b = b; S.c.i = 0; syncCursorFromBeat(); }
      else { const t = S.c.t + (d === 'up' ? -1 : 1); if (t < 0 || t >= S.tracks.length) return nope(d === 'up' ? 'Já é a primeira trilha' : 'Já é a última trilha'); goTrack(t); toast(T().name); }
      render();
    }

    function setFret(f) {
      const tr = T(); if (!stringed()) return nope(tr.kind === 'drum' ? 'Esta é a bateria: use o teclado Bateria' : 'Este instrumento não tem casas: use o Piano');
      const bt = beat(), n = bt.notes.find(n => n.s === S.c.s), m = tr.tuning[S.c.s] + f;
      if (n && n.f === f) { snap(); bt.notes.splice(bt.notes.indexOf(n), 1); render(); return toast('Casa ' + f + ' tirada da corda ' + (S.c.s + 1)); }
      if (n) { snap(); n.f = f; S.c.step = stepOf(tr, m); previewBeat(tr, bt); return render(); }   // outra casa na mesma corda: troca (os efeitos da nota continuam)
      snap(); splitRest(bt); bt.notes.push(N(S.c.s, f));
      S.c.step = stepOf(tr, m); previewBeat(tr, bt); render();
    }
    function putPitch(m) {
      const tr = T(); if (!pitched()) return nope('Esta é a bateria: use o teclado Bateria');
      const bt = beat(), pitchOf = o => o.m != null ? o.m : (o.s != null && tr.tuning ? tr.tuning[o.s] + o.f : null);
      const same = bt.notes.find(o => pitchOf(o) === m);
      if (same) { snap(); bt.notes.splice(bt.notes.indexOf(same), 1); S.c.step = stepOf(tr, m); render(); return toast(pname(m) + ' tirada da batida'); }   // tocar de novo tira
      const pos = place(tr, m, S.c.s, bt, null);
      if (!pos) return nope(tr.tuning ? 'Essa nota não cabe numa corda livre desta batida' : 'Essa nota não cabe neste instrumento');
      snap(); splitRest(bt); bt.notes.push(Object.assign({ fx: {} }, pos));
      if (pos.s != null) S.c.s = pos.s; S.c.step = stepOf(tr, m); previewBeat(tr, bt); render();
    }
    function toggleDrum(p) {
      if (T().kind !== 'drum') return nope('Vá para a trilha de bateria (Compasso·Trilha ▼)');
      snap(); const bt = beat(), k = bt.notes.findIndex(n => n.p === p); if (k >= 0) bt.notes.splice(k, 1); else { splitRest(bt); bt.notes.push({ p }); previewBeat(T(), bt); } render();
    }
    function del() { const bt = beat(); const n = noteAtCursor(); snap(); if (n) bt.notes.splice(bt.notes.indexOf(n), 1); else { bt.notes = []; delete bt.chord; } render(); }
    // acordes: forma de pestana com a tônica na 6ª corda (forma de Mi) ou na 5ª (forma de Lá)
    const CT = { '': { e: [0, 0, 1, 2, 2, 0], a: [0, 2, 2, 2, 0, null], k: [0, 4, 7] }, m: { e: [0, 0, 0, 2, 2, 0], a: [0, 1, 2, 2, 0, null], k: [0, 3, 7] }, 7: { e: [0, 0, 1, 0, 2, 0], a: [0, 2, 0, 2, 0, null], k: [0, 4, 7, 10] }, m7: { e: [0, 0, 0, 0, 2, 0], a: [0, 1, 0, 2, 0, null], k: [0, 3, 7, 10] }, 5: { e: [null, null, null, null, 2, 0], a: [null, null, null, 2, 0, null], k: [0, 7] }, sus4: { e: [0, 0, 2, 2, 2, 0], a: [0, 3, 2, 2, 0, null], k: [0, 5, 7] } };
    const CTN = [['', 'Maior'], ['m', 'Menor'], ['7', 'Com 7'], ['m7', 'Menor 7'], ['5', 'Power'], ['sus4', 'Sus4']];
    function putChord() {
      const tr = T(), r = S.chRoot, ty = CT[S.chType], name = CIF[r] + S.chType;
      if (tr.kind === 'drum') return nope('A bateria não tem acordes');
      const bt = beat(); snap(); splitRest(bt);
      if (tr.kind === 'gtr') {
        const fe = ((r - 40) % 12 + 12) % 12, fa = ((r - 45) % 12 + 12) % 12, useE = fe <= fa + 1;
        const base = useE ? fe : fa, shape = useE ? ty.e : ty.a; bt.notes = [];
        shape.forEach((o, s) => { if (o != null && s < tr.tuning.length) bt.notes.push(N(s, base + o)); });
      } else if (tr.kind === 'bass') { const p = place(tr, 36 + r > 52 ? 24 + r : 36 + r, 3, null, null); bt.notes = p ? [Object.assign({ fx: {} }, p)] : []; }
      else bt.notes = ty.k.map(iv => ({ m: 60 + r + iv - (r > 7 ? 12 : 0), fx: {} }));
      bt.chord = name; if (!atHear(tr, [{ d: 2, notes: JSON.parse(JSON.stringify(bt.notes)) }])) { const c = actx(); bt.notes.forEach((n, i) => tone(pitchOf(tr, n), c.currentTime + i * 0.025, 0.9, tr.kind, tr.prog)); }
      if (bt.notes.length) { const lo = bt.notes.reduce((a, n) => pitchOf(tr, n) < pitchOf(tr, a) ? n : a); if (lo.s != null) S.c.s = lo.s; S.c.step = stepOf(tr, pitchOf(tr, lo)); }
      render(); toast('Acorde ' + name);
    }

    function renderKbd() {
      const k = $('kbd'), tr = T(), sel = noteAtCursor(), selM = sel ? pitchOf(tr, sel) : null;
      if (!kbOk(S.kb)) S.kb = tr.kind === 'drum' ? 'drums' : stringed() ? 'frets' : 'piano';
      ROOT.querySelectorAll('#tabs button').forEach(b => { const okk = kbOk(b.dataset.k); b.classList.toggle('on', b.dataset.k === S.kb); b.classList.toggle('off', !okk); b.setAttribute('aria-disabled', okk ? 'false' : 'true'); });
      const info = sel ? `Nota do cursor: <b>${nameOf(selM)}</b>${sel.s != null ? ` · corda ${sel.s + 1}, casa ${sel.f}` : ''}` : '';
      if (S.kb === 'frets') {
        if (!stringed()) { k.innerHTML = `<div class="warn">${tr.kind === 'drum' ? 'A bateria não tem casas. Use o teclado <b>Bateria</b>.' : 'Este instrumento não tem casas. Use o teclado <b>Piano</b>.'}</div>`; return; }
        const open = tr.tuning[S.c.s], cur = beat().notes.find(n => n.s === S.c.s);
        let h = `<div class="kinfo octrow"><button data-str="-1" aria-label="corda anterior"${S.c.s <= 0 ? ' disabled' : ''}>◀</button><span>Corda ${S.c.s + 1} (${CIF[open % 12]})</span><button data-str="1" aria-label="próxima corda"${S.c.s >= tr.tuning.length - 1 ? ' disabled' : ''}>▶</button>${cur ? `<span>· marcada: <b>casa ${cur.f}</b> (${nameOf(open + cur.f)})</span>` : '<span>· vazia</span>'}</div><div class="frets">`;
        for (let f = 0; f <= 24; f++) { const m = open + f; h += `<button class="k ${cls(m)} ${cur && cur.f === f ? 'sel' : ''}" data-f="${f}">${f}<small>${NAMES[m % 12]}</small></button>`; }
        h += `<button class="k w" data-act="rest">pausa</button><button class="k w" data-act="del">apagar</button><button class="k" data-act="x">x</button></div>`;
        k.innerHTML = h;
      } else if (S.kb === 'piano') {
        if (!pitched()) { k.innerHTML = '<div class="warn">A bateria não tem notas de piano. Use o teclado <b>Bateria</b>.</div>'; return; }
        if (selM != null && (selM < (S.oct + 1) * 12 || selM >= (S.oct + 3) * 12)) S.oct = Math.max(1, Math.min(6, Math.floor(selM / 12) - 1 - (selM % 12 < 6 ? 1 : 0)));
        const lo = (S.oct + 1) * 12, wk = [0, 2, 4, 5, 7, 9, 11], bkOff = { 1: 0, 3: 1, 6: 3, 8: 4, 10: 5 }, ww = 100 / 14;
        let h = `<div class="kinfo octrow"><button data-oct="-1">◀</button><span>${NAMES[0]} ${S.oct} a ${NAMES[11]} ${S.oct + 1}</span><button data-oct="1">▶</button><span>${info}</span></div><div class="piano">`;
        for (let o = 0; o < 2; o++) wk.forEach((pc, j) => { const m = lo + o * 12 + pc, x = (o * 7 + j) * ww; h += `<div class="wk ${cls(m)} ${m === selM ? 'sel' : ''}" data-m="${m}" style="left:${x}%;width:${ww}%">${NAMES[pc]}</div>`; });
        for (let o = 0; o < 2; o++) for (const pc of [1, 3, 6, 8, 10]) { const m = lo + o * 12 + pc, x = (o * 7 + bkOff[pc] + 1) * ww - ww * 0.32; h += `<div class="bk ${cls(m)} ${m === selM ? 'sel' : ''}" data-m="${m}" style="left:${x}%;width:${ww * 0.64}%"></div>`; }
        k.innerHTML = h + '</div>';
      } else if (S.kb === 'drums') {
        const on = tr.kind === 'drum' ? new Set(beat().notes.map(n => n.p)) : new Set();
        k.innerHTML = (tr.kind === 'drum' ? '<div class="kinfo">Em verde: as peças que tocam nesta batida. Toque para ligar/desligar.</div>' : '<div class="kinfo">Este teclado é da trilha de bateria (Compasso·Trilha ▼)</div>') +
          '<div class="drums">' + DRUMS.map(([p, n]) => `<button data-p="${p}" class="${on.has(p) ? 'on' : ''}">${n}</button>`).join('') + '</div>';
      } else if (S.kb === 'chords') {
        if (tr.kind === 'drum') { k.innerHTML = '<div class="warn">A bateria não tem acordes.</div>'; return; }
        const bt = beat(), ck = S.c.t + '|' + S.c.b + '|' + S.c.i + '|' + bt.chord; if (bt.chord && S.chSync !== ck) { S.chSync = ck; const mm = /^([A-G]#?)(.*)$/.exec(bt.chord); if (mm && CT[mm[2]]) { S.chRoot = CIF.indexOf(mm[1]); S.chType = mm[2]; } }
        k.innerHTML = `<div class="kinfo">${bt.chord ? `Acorde nesta batida: <b>${bt.chord}</b>` : 'Escolha a nota e o tipo; o acorde entra na batida do cursor'}</div>` +
          '<div class="roots">' + CIF.map((c, i) => `<button data-root="${i}" class="${cls(i + 60)} ${i === S.chRoot ? 'on' : ''}">${c}</button>`).join('') + '</div>' +
          '<div class="ctypes">' + CTN.map(([t, n]) => `<button data-ctype="${t}" class="${t === S.chType ? 'on' : ''}">${n}</button>`).join('') + '</div>' +
          `<button class="add" data-act="chord">Pôr ${CIF[S.chRoot] + S.chType} na batida</button>`;
      } else if (S.kb === 'rhythm') {
        const bt = beat() || {};
        const D = [[1, '𝅝', 'Semibreve'], [2, '𝅗𝅥', 'Mínima'], [4, '♩', 'Semínima'], [8, '♪', 'Colcheia'], [16, '𝅘𝅥𝅯', 'Semicolch.'], [32, '𝅘𝅥𝅰', 'Fusa']];
        k.innerHTML = '<div class="kinfo">Duração da batida do cursor · notas novas em pausa entram como <b>' + ({ 1: 'semibreve', 2: 'mínima', 4: 'semínima', 8: 'colcheia', 16: 'semicolcheia', 32: 'fusa', 64: 'semifusa' }[S.dur || 4] || '') + '</b></div><div class="grid2">' + D.map(([d, g, n]) => `<button data-dur="${d}" class="${bt.d === d ? 'on' : ''}"><span class="g">${g}</span>${n}</button>`).join('') +
          `<button data-act="dot" class="${bt.dot ? 'on' : ''}"><span class="g">•</span>Ponto</button><button data-act="tup" class="${bt.tup ? 'on' : ''}"><span class="g">³</span>Tercina</button><button data-act="rest"><span class="g">𝄽</span>Pausa</button><button data-act="addbeat"><span class="g">＋</span>Nova batida</button><button data-act="delbeat" class="delb"><span class="g">－</span>Apagar batida</button></div>` +
          `<div class="kinfo" style="margin-top:9px">Mover na partitura anda: <span class="seg"><button data-step="scale" class="${S.step === 'scale' ? 'on' : ''}">pela escala</button><button data-step="semi" class="${S.step === 'semi' ? 'on' : ''}">meio em meio tom</button></span></div>`;
      } else {
        if (!pitched()) { k.innerHTML = '<div class="warn">A bateria não tem esses efeitos.</div>'; return; }
        const tg = targets(), some = key => tg.some(x => x.n.fx && x.n.fx[key]), all = key => tg.length && tg.every(x => x.n.fx && x.n.fx[key]);
        const st = key => all(key) ? 'on' : some(key) ? 'half' : '', vib = tg.length ? Math.max(...tg.map(x => (x.n.fx || {}).vib || 0)) : 0;
        const b0 = tg.find(x => bendOf(x.n)), h0 = tg.find(x => x.n.fx && x.n.fx.harm);
        const who = !tg.length ? 'Ponha o cursor numa nota ou selecione um trecho' : selCount() ? `Aplicando em <b>${tg.length} nota${tg.length > 1 ? 's' : ''} selecionada${tg.length > 1 ? 's' : ''}</b>` : 'Aplicando na nota do cursor (<b>' + nameOf(selM) + '</b>)';
        const F = [
          ['data-fxo="bend"', b0 ? 'on' : '', '↗', 'Bend…', b0 ? bendLabel(bendOf(b0.n)) : ''],
          ['data-fxv="1"', vib ? 'on' : '', vib > 1 ? '≈' : '~', 'Vibrato', ['', 'leve', 'largo'][vib]],
          ['data-fx="ring"', st('ring'), '┅', 'Deixar soar', ''],
          ['data-fxo="harm"', h0 ? 'on' : '', '◇', 'Harmônico…', h0 ? HABBR[h0.n.fx.harm.t] : ''],
          ['data-fx="tie"', st('tie'), '⌒', 'Ligada', ''],
          ['data-fxo="slide"', some('slide') ? 'on' : '', '/', 'Slide…', (() => { const x = tg.find(y => slideOf(y.n)); return x ? SLD[slideOf(x.n)][0] : ''; })()],
          ['data-fx="tap"', st('tap'), 'T', 'Tapping', ''],
          ['data-fx="hp"', st('hp'), 'H/P', 'Hammer/Pull', ''],
          ['data-fx="pm"', st('pm'), 'PM', 'Palm mute', ''],
          ['data-fx="dead"', st('dead'), 'x', 'Abafada', ''],
          ['data-fxo="wh"', beatTargets().some(b => b.wh) ? 'on' : '', '⤵', 'Alavanca…', (beatTargets().find(b => b.wh) || {}).wh ? whLabel(beatTargets().find(b => b.wh).wh) : '']];
        k.innerHTML = '<div class="kinfo">' + who + '</div><div class="grid2">' + F.map(([a, c, g, nm, sub]) => `<button ${a} class="${c}"><span class="g">${g}</span>${nm}${sub ? '<small>' + sub + '</small>' : ''}</button>`).join('') + '</div>' +
          '<div class="hint">Dica: em <b>Selecionar</b>, marque um trecho e o efeito vai para todas as notas dele (ex.: harmônico num acorde inteiro).</div>';
      }
    }
    $('kbd').addEventListener('click', e => {
      const b = e.target.closest('[data-f],[data-m],[data-p],[data-dur],[data-act],[data-fx],[data-fxv],[data-fxo],[data-oct],[data-str],[data-step],[data-root],[data-ctype]'); if (!b) return;
      if (S.play) stopPlay();
      const d = b.dataset;
      if (d.f != null) return setFret(+d.f);
      if (d.m != null) return putPitch(+d.m);
      if (d.p) return toggleDrum(d.p);
      if (d.oct) { S.oct = Math.max(1, Math.min(6, S.oct + +d.oct)); return renderKbd(); }
      if (d.str) { const tr = T(); if (!stringed()) return; const s = S.c.s + +d.str; if (s < 0 || s >= tr.tuning.length) return nope(); S.c.s = s; S.focus = 'tab'; S.move = false; const n = beat().notes.find(n => n.s === s); if (n) S.c.step = stepOf(tr, pitchOf(tr, n)); return render(); }
      if (d.step) { S.step = d.step; return render(); }
      if (d.root != null) { S.chRoot = +d.root; return renderKbd(); }
      if (d.ctype != null) { S.chType = d.ctype; return renderKbd(); }
      if (d.dur) { S.dur = +d.dur; if (selList().length) return rhythmSel(bt => { bt.d = +d.dur; }, 'duração'); snap(); beat().d = +d.dur; fitBar(T(), S.c.b); return render(); }
      if (d.fx) { const tg = targets(); if (!tg.length) return nope('Ponha o cursor numa nota ou selecione um trecho'); snap(); const on = !tg.every(x => x.n.fx && x.n.fx[d.fx]); tg.forEach(x => { x.n.fx = x.n.fx || {}; if (on) x.n.fx[d.fx] = 1; else delete x.n.fx[d.fx]; }); if (on) preview(T(), tg[0].n); return render(); }
      if (d.fxv) { const tg = targets(); if (!tg.length) return nope('Ponha o cursor numa nota ou selecione um trecho'); const lv = (Math.max(...tg.map(x => (x.n.fx || {}).vib || 0)) + 1) % 3; snap(); tg.forEach(x => { x.n.fx = x.n.fx || {}; if (lv) x.n.fx.vib = lv; else delete x.n.fx.vib; }); if (lv) preview(T(), tg[0].n); toast(['Vibrato desligado', 'Vibrato leve', 'Vibrato largo'][lv]); return render(); }
      if (d.fxo === 'bend') return openBend();
      if (d.fxo === 'slide') return slideSheet();
      if (d.fxo === 'wh') return openWh();
      if (d.fxo === 'harm') return harmSheet();
      const a = d.act;
      if (a === 'rest') { snap(); beat().notes = []; delete beat().chord; render(); }
      else if (a === 'del') del();
      else if (a === 'x') { if (!stringed()) return; snap(); const bt = beat(), n = bt.notes.find(n => n.s === S.c.s); if (n) { n.fx = n.fx || {}; if (n.fx.dead) delete n.fx.dead; else n.fx.dead = 1; } else bt.notes.push(N(S.c.s, 0, { dead: 1 })); render(); }
      else if (a === 'dot') { if (selList().length) { const on = !selList().every(([b, i]) => T().bars[b][i].dot); return rhythmSel(bt => { bt.dot = on; if (!on) delete bt.dd; }, on ? 'ponto' : 'sem ponto'); } snap(); beat().dot = !beat().dot; fitBar(T(), S.c.b); render(); }
      else if (a === 'tup') { if (selList().length) { const on = !selList().every(([b, i]) => T().bars[b][i].tup || T().bars[b][i].tn); return rhythmSel(bt => { delete bt.tn; delete bt.td; if (on) bt.tup = 3; else delete bt.tup; }, on ? 'tercina' : 'sem tercina'); } snap(); const bt = beat(); if (bt.tup || bt.tn) { delete bt.tup; delete bt.tn; delete bt.td; } else { bt.tup = 3; bar().splice(S.c.i + 1, 0, B(bt.d, [], { tup: 3, dot: bt.dot }), B(bt.d, [], { tup: 3, dot: bt.dot })); } fitBar(T(), S.c.b, bt.tup ? S.c.i + 2 : S.c.i); render(); toast(bt.tup ? 'Tercina: 3 notas no tempo de 2' : 'Sem tercina'); }
      else if (a === 'addbeat') { snap(); bar().splice(S.c.i + 1, 0, B(beat().d)); S.c.i++; fitBar(T(), S.c.b); render(); }
      else if (a === 'delbeat') delBeats();
      else if (a === 'chord') putChord();
    });
    // apaga a batida do cursor (ou as selecionadas): as seguintes andam para a esquerda e o fim do compasso vira pausa
    function delBeats() {
      const tr = T(), L = selList(), list = L.length ? L : (beat() ? [[S.c.b, S.c.i]] : []); if (!list.length) return;
      snap(); const by = {}; let n = 0;
      list.forEach(([b, i]) => { (by[b] = by[b] || []).push(i); });
      Object.keys(by).forEach(k => { const b = +k, bb = tr.bars[b]; by[b].sort((x, y) => y - x).forEach(i => { if (bb[i]) { bb.splice(i, 1); n++; } });
        if (!bb.some(x => x.notes.length)) bb.splice(0, bb.length, ...restsFor(capOf(b))); else fitBar(tr, b, bb.length - 1); });
      if (L.length) { S.sel = null; S.c.b = Math.min(...list.map(x => x[0])); S.c.i = Math.min(...list.filter(x => x[0] === S.c.b).map(x => x[1])); }
      S.c.i = Math.max(0, Math.min(S.c.i, tr.bars[S.c.b].length - 1));
      syncCursorFromBeat(); render(); toast(n > 1 ? n + ' batidas apagadas' : 'Batida apagada');
    }

    /* ---------- seleção ---------- */
    const sk = (b, i) => b + ':' + i;
    const selHas = (b, i) => !!(S.sel && S.sel.t === S.c.t && S.sel.keys.has(sk(b, i)));
    const selCount = () => S.sel && S.sel.t === S.c.t ? selList().length : 0;
    // aplica uma mudança de ritmo em todas as batidas marcadas; cada compasso mexido se completa (ou encolhe) depois da última marcada
    // nota posta numa pausa maior que a duração escolhida: a nota ocupa só a duração escolhida e o resto continua pausa
    function splitRest(bt) {
      if (!bt || bt.notes.length || bt.tup || bt.tn) return;
      const want = { d: S.dur || 4, notes: [] };
      if (ATS.tk(bt) <= ATS.tk(want) + 1) return;
      bt.d = want.d; bt.dot = false; delete bt.dd;
      const b = T().bars.indexOf(bar()); if (b >= 0) fitBar(T(), b);
    }
    /* ---------- compasso certo? (falta tempo, sobra tempo, tercina incompleta) ---------- */
    function barIssue(tr, b) {
      const bb = tr.bars[b], m = BM()[b]; if (!bb || (m && m[3])) return null;
      let acc = 0, unit = 0, gs = -1;
      for (let i = 0; i < bb.length; i++) {
        const bt = bb[i];
        if (!bt.tup) { if (gs >= 0) return { kind: 'tup', i: gs }; continue; }
        const u = (1 / bt.d) * (bt.dot ? 1.5 : 1); if (gs < 0) { gs = i; unit = u; acc = 0; } acc += u;
        if (acc >= unit * 3 - 1e-6) gs = -1;
      }
      if (gs >= 0) return { kind: 'tup', i: gs };
      const len = barLenT(bb), cap = capOf(b);
      if (len < cap - 1) return { kind: 'short', ticks: cap - len };
      if (len > cap + 1) return { kind: 'over', ticks: len - cap };
      return null;
    }
    const temposTxt = t => { const q = Math.round(t / 240); if (!q) return 'um pouquinho'; const w = Math.floor(q / 4), f = ['', '¼', '½', '¾'][q % 4]; return (w ? w + (f ? ' e ' + f : '') : f) + (q <= 4 ? ' tempo' : ' tempos'); };
    const issueTxt = is => is.kind === 'short' ? 'falta ' + temposTxt(is.ticks) : is.kind === 'over' ? 'sobra ' + temposTxt(is.ticks) : 'tercina incompleta';
    const issueCol = is => is.kind === 'short' ? '#FF9901' : '#d1344f';
    function fixBar(kind) {
      const tr = T(), b = S.c.b, bb = tr.bars[b], is = barIssue(tr, b); if (!is) return;
      snap();
      if (is.kind === 'short') { bb.push(...restsFor(is.ticks, barLenT(bb))); toast('Compasso ' + (b + 1) + ' completado com pausas'); }
      else if (is.kind === 'tup') {
        const g0 = bb[is.i], u = (1 / g0.d) * (g0.dot ? 1.5 : 1); let acc = 0, e = is.i; while (e < bb.length && bb[e].tup) { acc += (1 / bb[e].d) * (bb[e].dot ? 1.5 : 1); e++; }
        const miss = Math.round((u * 3 - acc) / u); for (let k = 0; k < miss; k++) bb.splice(e + k, 0, B(g0.d, [], { tup: 3, dot: g0.dot }));
        fitBar(tr, b, e + miss - 1); toast('Tercina completada com pausas');
      } else {   // sobra: as últimas batidas vão para o começo do próximo compasso
        const cap = capOf(b), moved = []; let len = barLenT(bb);
        while (len > cap + 1 && bb.length > 1) { const last = bb.pop(); len -= ATS.tk(last); moved.unshift(last); }
        if (len > cap + 1) { bb.push(...moved); S.hist.pop(); return nope('Esta batida sozinha já é maior que o compasso: encurte a duração dela'); }
        if (len < cap - 1) bb.push(...restsFor(cap - len, len));
        const nb = b + 1; if (nb >= tr.bars.length) insertBars(nb, 1);
        const b2 = tr.bars[nb]; b2.splice(0, 0, ...moved); fitBar(tr, nb, moved.length - 1);
        S.c.i = Math.min(S.c.i, bb.length - 1);
        toast(moved.length + (moved.length > 1 ? ' batidas foram' : ' batida foi') + ' para o compasso ' + (nb + 1));
      }
      syncCursorFromBeat(); render();
    }
    // lista de compassos errados em todas as trilhas
    // no Concluir, só avisa dos compassos que mudaram nesta edição (os que já vieram assim no arquivo ficam só marcados)
    function newIssues() { return allIssues().filter(x => { const t = S.tracks[x.ti], o = t._ti, K = o != null && IMP.keys[o]; return !K || !K.includes(JSON.stringify(t.bars[x.b])); }); }
    function allIssues() { const out = []; S.tracks.forEach((t, ti) => t.bars.forEach((bb, b) => { const is = barIssue(t, b); if (is) out.push({ ti, b, is }); })); return out; }
    function issuesSheet() {
      const L = newIssues(), byT = {};
      L.forEach(x => { (byT[x.ti] = byT[x.ti] || []).push(x); });
      openBS(`<h3>Compassos com o tempo errado</h3><p class="hint" style="margin-top:0">Todo compasso precisa fechar certinho no tamanho dele. Estes, que você mexeu, não fecham:</p><div class="list">` +
        Object.entries(byT).map(([ti, xs]) => xs.slice(0, 12).map(x => `<div class="li"><div class="t"><b>${esc(S.tracks[ti].name)} · compasso ${x.b + 1}</b><small style="color:${issueCol(x.is)}">${issueTxt(x.is)}</small></div><button class="mini" data-goiss="${ti}:${x.b}">Ir até lá</button></div>`).join('') + (xs.length > 12 ? `<p class="hint">… e mais ${xs.length - 12} em ${esc(S.tracks[ti].name)}</p>` : '')).join('') +
        `</div><div class="row3"><button data-goiss="cancel">Continuar editando</button><button data-finishforce="1" style="background:var(--pri);border-color:var(--pri);color:#fff;font-weight:600">Concluir assim mesmo</button></div>`);
    }
    $('bs').addEventListener('click', e => {
      const g = e.target.closest('[data-goiss]'); if (g) { closeBS(); if (g.dataset.goiss === 'cancel') return; const [ti, b] = g.dataset.goiss.split(':').map(Number); goTrack(ti); S.padMode = 'notes'; S.c.b = b; S.c.i = 0; syncCursorFromBeat(); render(); return; }
      const f = e.target.closest('[data-finishforce]'); if (f) { closeBS(); finishForce(); }
    });
    function finishForce() { finish(true); }
    function rhythmSel(fn, what) {
      const tr = T(), sl = selList(); snap();
      sl.forEach(([b, i]) => fn(tr.bars[b][i]));
      const last = {}; sl.forEach(([b, i]) => { last[b] = Math.max(last[b] == null ? -1 : last[b], i); });
      const over = [];
      Object.keys(last).forEach(b => { b = +b; fitBar(tr, b, last[b]); const m = BM()[b]; if (!(m && m[3]) && barLenT(tr.bars[b]) > capOf(b) + 1) over.push(b + 1); });
      render(); toast(sl.length + (sl.length === 1 ? ' batida' : ' batidas') + ': ' + what + (over.length ? ' — ' + (over.length === 1 ? 'o compasso ' : 'os compassos ') + over.join(', ') + ' passou do tamanho (não havia pausa depois para encolher)' : ''));
    }
    function selClear() { S.sel = { t: S.c.t, keys: new Set(), anchor: null, done: true }; }
    function selFix() { if (!S.sel || S.sel.t !== S.c.t) selClear(); }
    function selList() { if (!S.sel || S.sel.t !== S.c.t) return []; const tr = T(); return [...S.sel.keys].map(k => k.split(':').map(Number)).filter(([b, i]) => tr.bars[b] && tr.bars[b][i]).sort((a, z) => a[0] - z[0] || a[1] - z[1]); }
    function between(a, z) {
      const lt = (p, q) => p[0] < q[0] || (p[0] === q[0] && p[1] < q[1]), [s0, e0] = lt(z, a) ? [z, a] : [a, z], tr = T(), out = []; let b = s0[0], i = s0[1];
      for (;;) { out.push(sk(b, i)); if (b === e0[0] && i === e0[1]) break; i++; if (i >= tr.bars[b].length) { b++; i = 0; if (b >= tr.bars.length) break; } }
      return out;
    }
    function selTap(b, i) {
      selFix(); const s = S.sel;
      if (S.selMode === 'jump') { const k = sk(b, i); if (s.keys.has(k)) s.keys.delete(k); else s.keys.add(k); s.anchor = [b, i]; return; }
      if (!s.anchor || s.done) { s.keys = new Set([sk(b, i)]); s.anchor = [b, i]; s.done = false; toast('Início marcado — toque no fim do trecho'); }
      else { s.keys = new Set(between(s.anchor, [b, i])); s.done = true; toast(s.keys.size + ' batidas selecionadas'); }
    }
    function selPad(d) {
      selFix(); const s = S.sel, tr = T();
      if (d === 'left' || d === 'right') {
        let { b, i } = S.c; if (!s.anchor) s.anchor = [b, i]; i += d === 'left' ? -1 : 1;
        if (i < 0) { if (b === 0) return nope(); b--; i = tr.bars[b].length - 1; } else if (i >= tr.bars[b].length) { if (b === tr.bars.length - 1) return nope(); b++; i = 0; }
        S.c.b = b; S.c.i = i; if (S.selMode === 'range') { s.keys = new Set(between(s.anchor, [b, i])); s.done = true; }
      } else if (d === 'mid') { const k = sk(S.c.b, S.c.i); if (s.keys.has(k)) s.keys.delete(k); else s.keys.add(k); s.anchor = [S.c.b, S.c.i]; s.done = true; }
      else return noteNav(d);
      syncCursorFromBeat(); render();
    }
    // notas que recebem efeito/transposição: as selecionadas, senão a do cursor
    function targets() {
      const tr = T(); if (!pitched()) return [];
      const L = selList(); if (L.length) return L.flatMap(([b, i]) => tr.bars[b][i].notes.map(n => ({ n, bt: tr.bars[b][i], b })));
      const n = noteAtCursor(); return n ? [{ n, bt: beat(), b: S.c.b }] : [];
    }

    /* ---------- copiar e colar ---------- */
    function copySel(cut) {
      const L = selList(); if (!L.length) return nope('Selecione um trecho primeiro');
      const tr = T(), bars = [...new Set(L.map(p => p[0]))];
      const whole = bars.every((b, k) => tr.bars[b].every((_, i) => S.sel.keys.has(sk(b, i))) && (k === 0 || b === bars[k - 1] + 1));
      S.clip = { from: { kind: tr.kind, tuning: tr.tuning, name: tr.name }, whole, bars: whole ? bars.map(b => JSON.parse(JSON.stringify(tr.bars[b]))) : null, beats: L.map(([b, i]) => JSON.parse(JSON.stringify(tr.bars[b][i]))) };
      if (cut) { snap(); L.forEach(([b, i]) => { const bt = tr.bars[b][i]; bt.notes = []; delete bt.chord; }); }
      render(); toast((cut ? 'Recortado: ' : 'Copiado: ') + (whole ? bars.length + (bars.length > 1 ? ' compassos' : ' compasso') : L.length + ' batidas') + ' — leve o cursor e toque Colar');
    }
    function conv(src, dst, notes, barArr) {
      if (dst.kind === 'drum') return { notes: JSON.parse(JSON.stringify(notes)), fail: 0 };
      const res = { notes: [], fail: 0 }, tmp = { notes: res.notes };
      notes.map(n => ({ n, m: pitchOf(src, n) })).sort((a, z) => z.m - a.m).forEach(({ n, m }) => {
        const pref = n.s != null && dst.tuning && src.tuning && src.tuning.length === dst.tuning.length ? n.s : null;
        const pos = place(dst, m, pref, tmp, null, barArr); if (!pos) { res.fail++; return; }
        const nn = Object.assign({ fx: JSON.parse(JSON.stringify(n.fx || {})) }, pos); if (!dst.tuning) delete nn.fx.harm; res.notes.push(nn);
      });
      return res;
    }
    function paste(mode) {
      if (S.play) stopPlay();
      const cl = S.clip; if (!cl) return nope('Nada copiado ainda');
      const tr = T(); if ((cl.from.kind === 'drum') !== (tr.kind === 'drum')) return nope(tr.kind === 'drum' ? 'Notas não colam na bateria' : 'Bateria só cola em trilha de bateria');
      snap(); let fail = 0; const keys = [];
      const ensure = b => { while (b >= tr.bars.length) insertBars(tr.bars.length, 1); };
      let tup = 0, over = 0; const mix = mode === 'mix';
      if (cl.whole && !mix) {   // compassos inteiros: troca o compasso todo (como antes)
        cl.bars.forEach((src, k) => { const b = S.c.b + k; ensure(b); const nb = src.map(bt => { const r = conv(cl.from, tr, bt.notes, src); fail += r.fail; return Object.assign(JSON.parse(JSON.stringify(bt)), { notes: r.notes }); }); tr.bars[b] = nb; nb.forEach((_, i) => keys.push(sk(b, i))); });
        S.c.i = 0;
      } else {
        // pelo TEMPO: começa no cursor e ocupa exatamente o tempo do que foi copiado (colcheias numa pausa de semibreve ficam no mesmo compasso)
        const groups = cl.whole ? cl.bars : [cl.beats];
        let b = S.c.b, T = cl.whole ? 0 : tline(tr.bars[b])[Math.min(S.c.i, tr.bars[b].length - 1)].a;
        groups.forEach((beats, gi) => {
          if (cl.whole && gi > 0) { b++; T = 0; }
          beats.forEach(src => {
            const L = ATS.tk(src); ensure(b);
            if (T >= capOf(b) - 0.5 || T + L > capOf(b) + 0.5) { if (L > capOf(b + 1 < tr.bars.length ? b + 1 : b) + 0.5) { over++; return; } b++; T = 0; ensure(b); }
            const r = mix ? mergeSpan(tr, b, T, src, cl.from) : replaceSpan(tr, b, T, src, cl.from);
            fail += r.fail || 0; if (r.tup) tup++;
            const k = tline(tr.bars[b]).findIndex(x => Math.abs(x.a - T) < 0.5); if (k >= 0) keys.push(sk(b, k));
            T += L;
          });
        });
        S.c.i = Math.min(S.c.i, tr.bars[S.c.b].length - 1);
      }
      S.padMode = 'sel'; S.move = false; S.sel = { t: S.c.t, keys: new Set(keys), anchor: null, done: true }; syncCursorFromBeat();
      render(); toast((mix ? 'Combinado em ' : 'Colado em ') + tr.name + (fail ? ` — ${fail} nota(s) não couberam` : '') + (tup ? ` — ${tup} batida(s) com tercina/quiáltera não combinaram (ritmos diferentes)` : '') + (over ? ` — ${over} batida(s) maiores que o compasso ficaram de fora` : '') + ' · já selecionado');
    }
    /* ---------- colar pelo tempo: peças ---------- */
    function tline(bb) { let t = 0; return bb.map(bt => { const a = t; t += ATS.tk(bt); return { bt, a, z: t }; }); }
    // divide um tempo em figuras exatas (como as pausas); null se não der certinho (tercinas)
    function exactChunks(ticks, pos) { const out = []; let r = Math.round(ticks), at = Math.round(pos || 0), g = 0;
      while (r > 0 && g++ < 64) { const d = RESTS.find(d => { const v = 3840 / d; return v <= r && at % v === 0; }) || RESTS.find(d => 3840 / d <= r); if (!d) return null; const v = 3840 / d; out.push(d); r -= v; at += v; }
      return r === 0 ? out : null; }
    // continuação ligada de uma nota (o som segue, sem tocar de novo)
    function tieCopy(n) { if (n.p != null) return null; const fx = { tie: true }; ['pm', 'ring', 'harm'].forEach(k => { if (n.fx && n.fx[k]) fx[k] = JSON.parse(JSON.stringify(n.fx[k])); }); return Object.assign(n.m != null ? { m: n.m } : { s: n.s, f: n.f }, { fx }); }
    // pedaço de uma batida: [at, at+len); cont = é continuação (notas ligadas); asRest = vira pausa
    function cutBeat(bt, at, len, cont, asRest) {
      const ch = exactChunks(len, at); if (!ch) return null;
      return ch.map((d, k) => { const notes = asRest ? [] : (k === 0 && !cont ? JSON.parse(JSON.stringify(bt.notes)) : bt.notes.map(tieCopy).filter(Boolean)); const o = { d, dot: false, notes }; if (k === 0 && !cont && bt.chord) o.chord = bt.chord; return o; });
    }
    // garante que uma batida comece exatamente em "tick" (corta a que passa por ele); false se não der (tercinas)
    function splitAt(tr, b, tick, tailRest) {
      const bb = tr.bars[b], L = tline(bb), k = L.findIndex(x => x.a < tick - 0.5 && x.z > tick + 0.5); if (k < 0) return true;
      const x = L[k]; if (x.bt.tup || x.bt.tn) return false;
      const head = cutBeat(x.bt, x.a, tick - x.a, false, false), tail = cutBeat(x.bt, tick, x.z - tick, true, tailRest); if (!head || !tail) return false;
      bb.splice(k, 1, ...head, ...tail); return true;
    }
    const samePos = (a, z) => a.m != null ? a.m === z.m : a.p != null ? a.p === z.p : a.s === z.s;
    // substituir: o que estiver em [T, T+len) sai e entra a batida copiada; sobra de nota cortada vira pausa
    function replaceSpan(tr, b, T, src, from) {
      const len = ATS.tk(src), bb = tr.bars[b]; splitAt(tr, b, T, false);
      if (!splitAt(tr, b, T + len, true)) {   // não deu para cortar (tercina atravessando): tira a batida e completa com pausa
        const L = tline(bb), k = L.findIndex(x => x.a < T + len - 0.5 && x.z > T + len + 0.5); if (k >= 0) { const x = L[k]; bb.splice(k, 1, ...restsFor(x.z - (T + len), T + len)); }
      }
      const L = tline(bb), i0 = L.findIndex(x => x.a >= T - 0.5), rm = L.filter(x => x.a >= T - 0.5 && x.z <= T + len + 0.5).length;
      const r = conv(from, tr, src.notes, bb), nb = Object.assign(fresh(src), { notes: r.notes });
      bb.splice(i0 < 0 ? bb.length : i0, rm, nb);
      const nx = bb[bb.indexOf(nb) + 1]; if (nx) nx.notes.forEach(n => { if (n.fx && n.fx.tie && !nb.notes.some(z => samePos(z, n))) delete n.fx.tie; });   // ligadura que vinha de nota apagada
      return { fail: r.fail };
    }
    // combinar: as notas copiadas entram junto com as que já estão; nota na mesma corda: tenta outra corda livre, senão substitui só ela
    function mergeSpan(tr, b, T, src, from) {
      if (!src.notes.length) return {};
      const len = ATS.tk(src), bb = tr.bars[b];
      const end = tline(bb).reduce((m, x) => Math.max(m, x.z), 0); if (end < T + len - 0.5) bb.push(...restsFor(T + len - end, end));
      const snapBar = JSON.stringify(bb);
      if (!splitAt(tr, b, T, false) || !splitAt(tr, b, T + len, false)) { tr.bars[b] = JSON.parse(snapBar); return { tup: true }; }
      const span = tline(tr.bars[b]).filter(x => x.a >= T - 0.5 && x.z <= T + len + 0.5).map(x => x.bt);
      if ((src.tup || src.tn) && !(span.length === 1 && Math.abs(ATS.tk(span[0]) - len) < 0.5 && (span[0].tup || 0) === (src.tup || 0) && (span[0].tn || 0) === (src.tn || 0))) { tr.bars[b] = JSON.parse(snapBar); return { tup: true }; }
      let fail = 0; const add = [];
      const busy = () => ({ notes: span.flatMap(x => x.notes).concat(add) });
      const dst = tr;
      src.notes.map(n => ({ n, m: from.kind === 'drum' ? null : pitchOf(from, n) })).sort((a, z) => (z.m || 0) - (a.m || 0)).forEach(({ n, m }) => {
        if (dst.kind === 'drum') { if (!span[0].notes.some(z => z.p === n.p) && !add.some(z => z.p === n.p)) add.push(fresh(n)); return; }
        if (!dst.tuning) { if (m < 21 || m > 108) { fail++; return; } if (!add.some(z => z.m === m)) { span.forEach(x => { x.notes = x.notes.filter(z => z.m !== m); }); add.push({ m, fx: JSON.parse(JSON.stringify(n.fx || {})) }); } return; }
        const pref = n.s != null && from.tuning && from.tuning.length === dst.tuning.length ? n.s : null;
        let pos = place(dst, m, pref, busy(), null, tr.bars[b]);
        if (!pos) { pos = place(dst, m, pref, { notes: add }, null, tr.bars[b]); if (pos) span.forEach(x => { x.notes = x.notes.filter(z => z.s !== pos.s); }); }   // nenhuma corda livre: substitui só a nota daquela corda
        if (!pos) { fail++; return; }
        const nn = Object.assign({ fx: JSON.parse(JSON.stringify(n.fx || {})) }, pos); add.push(nn);
      });
      span.forEach((x, k) => { const put = k === 0 ? add : add.map(tieCopy).filter(Boolean); x.notes = x.notes.concat(fresh(put)); });
      return { fail };
    }

    /* ---------- transpor ---------- */
    const PARENT = { 'Pentatônica menor': 'Menor (natural)', 'Pentatônica maior': 'Maior', 'Blues': 'Menor (natural)', 'Todas as notas': 'Maior' };
    const keyName = () => NAMES[S.root] + ' ' + ((PARENT[S.scale] || S.scale) === 'Maior' ? 'maior' : 'menor');
    function diaShift(m, steps) {
      const sc = SCALES[PARENT[S.scale] || S.scale], rel = ((m - S.root) % 12 + 12) % 12, base = m - rel;
      let idx = sc.length - 1; while (idx > 0 && sc[idx] > rel) idx--; const off = rel - sc[idx];
      const ni = idx + steps, oct = Math.floor(ni / 7), d = ((ni % 7) + 7) % 7;
      return base + oct * 12 + sc[d] + off;
    }
    function transpose(mode, amt, label) {
      const tr = T(), tg = targets(); if (!tg.length) return nope('Selecione as notas (ou ponha o cursor numa nota)');
      snap(); let fail = 0; const byBeat = new Map();
      tg.forEach(x => { if (!byBeat.has(x.bt)) byBeat.set(x.bt, { b: x.b, ns: [] }); byBeat.get(x.bt).ns.push(x.n); });
      for (const [bt, { b, ns }] of byBeat) {
        const mv = ns.map(n => ({ n, to: mode === 'dia' ? diaShift(pitchOf(tr, n), amt) : pitchOf(tr, n) + amt, old: { s: n.s, f: n.f, m: n.m } }));
        bt.notes = bt.notes.filter(n => !ns.includes(n));
        mv.sort((a, z) => amt > 0 ? z.to - a.to : a.to - z.to).forEach(x => {
          const pos = place(tr, x.to, x.n.s, bt, null, tr.bars[b]);
          delete x.n.s; delete x.n.f; delete x.n.m;
          if (pos) Object.assign(x.n, pos); else { fail++; for (const k in x.old) if (x.old[k] != null) x.n[k] = x.old[k]; }
          bt.notes.push(x.n);
        });
      }
      const n0 = tg[0].n; if (!selCount()) { if (n0.s != null) S.c.s = n0.s; S.c.step = stepOf(tr, pitchOf(tr, n0)); }
      preview(tr, n0); render(); toast('Transposto: ' + label + (fail ? ` — ${fail} nota(s) não couberam no braço` : ''));
    }
    function transposeSheet() {
      const n = targets().length, dia = S.trMode === 'dia';
      const up = dia ? [[1, '2ª'], [2, '3ª'], [3, '4ª'], [4, '5ª'], [5, '6ª'], [7, '8ª (oitava)']] : [[2, '1 tom'], [3, '3ª menor'], [4, '3ª maior'], [5, '4ª'], [7, '5ª'], [12, '8ª (oitava)']];
      const btn = (a, l, dir) => `<button data-tr="${dir * a}" data-trl="${l} ${dir > 0 ? 'acima' : 'abaixo'}">${dir > 0 ? '▲' : '▼'} ${l}</button>`;
      openBS(`<h3>Transpor ${n} nota${n > 1 ? 's' : ''}</h3>
        <div class="seg"><button data-trm="dia" class="${dia ? 'on' : ''}">No tom (${keyName()})</button><button data-trm="semi" class="${dia ? '' : 'on'}">Exato</button></div>
        <label>Para cima</label><div class="trg">${up.map(([a, l]) => btn(a, l, 1)).join('')}</div>
        <label>Para baixo</label><div class="trg">${up.map(([a, l]) => btn(a, l, -1)).join('')}</div>
        <label>Meio tom</label><div class="trg"><button data-trs="1">▲ ½ tom</button><button data-trs="-1">▼ ½ tom</button></div>
        <p class="hint">${dia ? '<b>No tom</b>: a terça vira maior ou menor sozinha para continuar dentro do tom. É assim que se faz a segunda guitarra "em terça".' : '<b>Exato</b>: todas as notas andam a mesma distância, mesmo saindo do tom.'} As notas trocam de corda sozinhas para caber no braço.</p>`);
    }

    /* ---------- editor de bend ---------- */
    const BPRE = [['Bend 1 tom', [0, 4]], ['Bend ½ tom', [0, 2]], ['Bend rápido e segura', [0, 4, 4], [0, 15, 60]], ['Bend e volta', [0, 4, 0]], ['Sobe, segura e volta', [0, 4, 4, 0], [0, 15, 40, 60]], ['Pré-bend e solta', [4, 4, 0], [0, 20, 60]], ['Pré-bend (já esticada)', [4, 4]], ['Bend, volta, bend', [0, 4, 0, 4]], ['Sobe 1, desce ½, sobe ¾', [0, 4, 2, 3]]];
    const tons = q => QT(q) + (q === 4 ? ' tom' : q > 4 ? ' tons' : q ? ' tom' : '');
    function bendDesc(d) {
      if (!d.length) return 'Escolha onde o bend começa';
      const p = [d[0] ? 'começa já esticada (' + tons(d[0]) + ')' : 'começa normal'];
      for (let k = 1; k < d.length; k++) { const x = d[k] - d[k - 1]; p.push(x > 0 ? 'sobe até ' + tons(d[k]) : x < 0 ? (d[k] ? 'desce até ' + tons(d[k]) : 'volta ao normal') : 'segura'); }
      return p.join(' → ');
    }
    function openBend() { if (!pitched()) return nope('A bateria não tem bend'); S.bdMode = 'bend'; S.bdEye = false; const tg = T().kind === 'keys' ? beatTargets().flatMap(bt => bt.notes.map(n => ({ n, bt }))) : targets(); if (!tg.length) return nope('Ponha o cursor numa nota ou selecione um trecho'); const n0 = (tg.find(x => bendOf(x.n)) || tg[0]).n; S.bd = (bendOf(n0) || [0, 4]).slice(); S.bdT = bendPosOf(S.bd, n0.fx && n0.fx.bendT); S.bdSel = null; S.bdBeat = (tg.find(x => bendOf(x.n)) || tg[0]).bt; bendSheet(); }
    const WPRE = [['Mergulho 1 tom', [0, -4]], ['Mergulho 2 tons', [0, -8]], ['Mergulho e volta', [0, -8, 0]], ['Cai e sobe (gargarejo)', [0, -4, 0, -4, 0]], ['Começa baixo e sobe', [-8, 0]], ['Puxa para cima ½', [0, 2]]];
    function whLabel(b) { const sg = v => (v < 0 ? '−' : '') + QT(Math.abs(v)); const p = []; if (b[0]) p.push('de ' + sg(b[0])); for (let k = 1; k < b.length; k++) { const d = b[k] - b[k - 1]; if (d) p.push((d > 0 ? '↑' : '↓') + sg(b[k])); } return p.join(' '); }
    // batidas que recebem a alavanca: as selecionadas, senão a do cursor
    function beatTargets() { const L = selList(), tr = T(); if (L.length) return L.map(([b, i]) => tr.bars[b][i]); return beat() ? [beat()] : []; }
    function openWh() { if (!stringed()) return nope('Alavanca é para guitarra e baixo'); const bt = beatTargets(); if (!bt.some(b => b.notes.length)) return nope('Ponha o cursor numa batida com notas'); S.bdMode = 'wh'; S.bd = ((bt.find(b => b.wh) || {}).wh || [0, -8]).slice(); bendSheet(); }
    const eqPos = n => Array.from({ length: n }, (_, k) => n > 1 ? Math.round(k / (n - 1) * 60) : 0);
    function bendPosOf(vals, T) { return Array.isArray(T) && T.length === vals.length ? T.slice() : eqPos(vals.length); }
    // geometria do gráfico do bend (grande): tempo da nota na horizontal, altura (tons) na vertical
    const BG = { W: 340, H: 226, X0: 30, X1: 326, Y0: 26, Y1: 190 };
    function bendRange() { return T().kind === 'keys' ? { lo: -4, hi: 4 } : { lo: 0, hi: 12 }; }   // escala fixa: o ponto fica embaixo do dedo enquanto arrasta
    const bx = p => BG.X0 + p / 60 * (BG.X1 - BG.X0);
    const byOf = R => v => BG.Y1 - (v - R.lo) / (R.hi - R.lo) * (BG.Y1 - BG.Y0);
    // grade de tempo do bend: N divisões da nota, cada uma = ¼ de tempo (no mínimo 4 divisões, para notas curtas)
    function bendGrid() { const bt = S.bdBeat, beats = bt ? ATS.tk(bt) / 960 : 1, N = Math.max(4, Math.min(64, Math.round(beats * 4))); return { beats, N, step: 60 / N }; }
    const FR = [[1 / 8, '⅛'], [1 / 4, '¼'], [3 / 8, '⅜'], [1 / 2, '½'], [5 / 8, '⅝'], [3 / 4, '¾'], [7 / 8, '⅞'], [1 / 3, '⅓'], [2 / 3, '⅔'], [1 / 6, '⅙'], [5 / 6, '⅚']];
    const fracTxt = f => { const m = FR.find(([v]) => Math.abs(v - f) < 0.02); return m ? m[1] : (Math.round(f * 100) / 100).toString().replace('.', ','); };
    // onde o ponto está, em linguagem de tempo: "tempo 2 + ¼", "começo da nota", "fim da nota"
    function posLabel(pos) {
      const G = bendGrid(), q = pos / 60 * G.beats;
      if (pos <= 0.001) return 'começo da nota'; if (pos >= 59.999) return 'fim da nota';
      if (G.beats < 1) return fracTxt(pos / 60) + ' da nota';
      const w = Math.floor(q + 1e-6), f = q - w;
      return 'tempo ' + (w + 1) + (f > 0.01 ? ' + ' + fracTxt(f) : '');
    }
    const tonTxt = v => { const a = Math.abs(v), w = Math.floor(a / 4), f = ['', '¼', '½', '¾'][a % 4]; return (v < 0 ? '−' : '') + (w ? w + f : f || '0'); };
    function bendGraph() {
      const d = S.bd, P = S.bdT, R = bendRange(), by = byOf(R), keys = T().kind === 'keys';
      let g = '';
      // linhas de altura (a cada ½ tom) com o valor em tons
      for (let v = R.lo; v <= R.hi; v += 2) g += `<line x1="${BG.X0}" x2="${BG.X1}" y1="${by(v)}" y2="${by(v)}" stroke="${v ? '#e6dff0' : '#8e82a3'}" stroke-width="${v ? 1 : 1.4}"/><text x="${BG.X0 - 5}" y="${by(v) + 3.5}" font-size="10" text-anchor="end" fill="#6b5a86">${tonTxt(v)}</text>`;
      // eixo do tempo: linha forte em cada tempo (com o nome embaixo) e risquinhos de ¼, ½ e ¾ de tempo
      const G = bendGrid(), W = BG.X1 - BG.X0, dx = W / G.N;
      for (let j = 0; j <= G.N; j++) {
        const x = BG.X0 + j * dx, q = j / G.N * G.beats, whole = G.beats >= 1 && Math.abs(q - Math.round(q)) < 1e-6;
        g += `<line x1="${x}" x2="${x}" y1="${BG.Y0 - 6}" y2="${BG.Y1}" stroke="${whole ? '#d9cfe6' : '#f3eff8'}" stroke-width="${whole ? 1.2 : 1}" ${whole || j === 0 || j === G.N ? '' : 'stroke-dasharray="2 3"'}/>`;
        g += `<line x1="${x}" x2="${x}" y1="${BG.Y1}" y2="${BG.Y1 + (whole || j === 0 || j === G.N ? 7 : 4)}" stroke="#8e82a3" stroke-width="${whole ? 1.4 : 1}"/>`;
        if (!whole && j > 0 && j < G.N && dx >= 11) g += `<text x="${x}" y="${BG.Y1 + 13}" font-size="7.5" text-anchor="middle" fill="#a99bbd">${fracTxt(G.beats < 1 ? j / G.N : q - Math.floor(q))}</text>`;
      }
      if (G.beats >= 1) for (let t = 0; t < Math.floor(G.beats + 1e-6); t++) { const xa = BG.X0 + t / G.beats * W, xb = Math.min(BG.X1, BG.X0 + (t + 1) / G.beats * W); g += `<text x="${(xa + xb) / 2}" y="${BG.H - 3}" font-size="9.5" font-weight="700" text-anchor="middle" fill="#6b5a86">tempo ${t + 1}</text>`; }
      else g += `<text x="${(BG.X0 + BG.X1) / 2}" y="${BG.H - 3}" font-size="9.5" font-weight="700" text-anchor="middle" fill="#6b5a86">nota curta (${fracTxt(G.beats)} de tempo): riscos = ¼ da nota</text>`;
      // ponto escolhido: guia até o eixo e a posição escrita
      if (S.bdSel != null && S.bdSel < d.length) { const x = bx(P[S.bdSel]), lab = posLabel(P[S.bdSel]), w = lab.length * 5.6 + 10, lx = Math.max(BG.X0 + w / 2, Math.min(BG.X1 - w / 2, x));
        g += `<line x1="${x}" x2="${x}" y1="${by(d[S.bdSel])}" y2="${BG.Y1}" stroke="#FF9901" stroke-width="1.6" stroke-dasharray="4 3"/><rect x="${lx - w / 2}" y="${BG.Y0 - 21}" width="${w}" height="15" rx="7" fill="#FF9901"/><text x="${lx}" y="${BG.Y0 - 10}" font-size="10" font-weight="800" text-anchor="middle" fill="#fff">${lab}</text>`; }
      if (d.length) {
        // curva: sobe/desce em "S", como a corda sendo esticada
        let path = `M${bx(P[0])} ${by(d[0])}`;
        for (let k = 1; k < d.length; k++) { const xa = bx(P[k - 1]), xb = bx(P[k]), ya = by(d[k - 1]), yb = by(d[k]), cx = (xa + xb) / 2; path += d[k] === d[k - 1] ? ` L${xb} ${yb}` : ` C${cx} ${ya} ${cx} ${yb} ${xb} ${yb}`; }
        if (P[d.length - 1] < 60) path += ` L${bx(60)} ${by(d[d.length - 1])}`;
        g += `<path d="${path}" fill="none" stroke="#642A90" stroke-width="3.2" stroke-linecap="round"/>`;
        // setas e números
        if (d[0]) g += `<text x="${bx(P[0]) + 4}" y="${by(d[0]) - 10}" font-size="11" font-weight="800" fill="#b0399a">pré ${tonTxt(d[0])}</text>`;
        for (let k = 1; k < d.length; k++) { const dv = d[k] - d[k - 1]; if (!dv) continue; const x = bx(P[k]), y = by(d[k]);
          g += `<text x="${x}" y="${y + (dv > 0 ? -14 : 22)}" font-size="12" font-weight="800" text-anchor="middle" fill="${dv > 0 ? '#642A90' : '#b0399a'}">${dv > 0 ? '↑' : '↓'} ${tonTxt(d[k])}</text>`; }
        d.forEach((v, k) => { const on = S.bdSel === k; g += `<circle class="bpt" data-k="${k}" cx="${bx(P[k])}" cy="${by(v)}" r="${on ? 10 : 8}" fill="${on ? '#FF9901' : '#fff'}" stroke="${on ? '#b86a00' : '#642A90'}" stroke-width="2.6"/>`; });
      }
      if (keys) g += `<text x="${BG.X1}" y="14" font-size="9" text-anchor="end" fill="#8e82a3">roda: para cima e para baixo</text>`;
      return g;
    }
    function bendPtInfo() {
      const k = S.bdSel; if (k == null || k >= S.bd.length) return 'Arraste um ponto: para cima/baixo muda a altura, para os lados muda o tempo. Toque num lugar vazio para criar um ponto.';
      return `<b>Ponto ${k + 1}</b>: ${S.bd[k] ? tonTxt(S.bd[k]) + (Math.abs(S.bd[k]) > 4 ? ' tons' : ' tom') : 'normal (sem esticar)'}&nbsp; ·&nbsp; <b>${posLabel(S.bdT[k])}</b>`;
    }
    // cabe numa nota do Guitar Pro? (começo, um trecho parado no meio e fim)
    const gpFits = d => d.length <= 3 || (d.length === 4 && d[1] === d[2]);
    function gpNote() { return gpFits(S.bd) ? '<span class="ok">✓ Cabe do jeito que está no Guitar Pro (.gp)</span>' : '<span class="warn">⚠ No Guitar Pro (.gp) esta curva é adaptada ao exportar (o app mostra a lista). Aqui e no .tbs ela fica completa.</span>'; }
    /* desenho do bend na tablatura, no mesmo estilo da tela de tocar:
       curva que sai da casa e sobe até a seta, com "full" (1 tom), "½", "1½"…; soltar = curva que desce com a seta para baixo;
       pré-bend = seta reta para cima; trecho parado = linha reta. A altura acompanha o tamanho do bend. */
    const BND = { top: 6, h: 3 };
    const bendTxt = v => { if (v === 4) return 'full'; const t = Math.floor(v / 4), q = v % 4; return ((t ? String(t) : '') + ['', '¼', '½', '¾'][q]) || '0'; };
    function bendSvg(b, T, x, yN, w, xN, top) {
      const ink = '#1d1729', yv = v => top - BND.top - v * BND.h, x0 = x + w / 2 + 1, span = Math.max(16, xN - x0), px = t => x0 + t / 60 * span, yZ = yN - 7;
      const arrow = (ax, ay, up) => `<path d="M${ax - 3} ${ay + (up ? 5 : -5)}L${ax} ${ay}L${ax + 3} ${ay + (up ? 5 : -5)}Z" fill="${ink}"/>`;
      const lab = (lx, ly, v) => `<text class="bendlab" x="${lx}" y="${ly}" font-size="8.5" text-anchor="middle" fill="${ink}">${bendTxt(v)}</text>`;
      let s = '', ax, ay;
      if (b[0] > 0) { s += `<line x1="${x}" y1="${yZ}" x2="${x}" y2="${yv(b[0]) + 4}" stroke="${ink}" stroke-width="1.1"/>` + arrow(x, yv(b[0]), true) + lab(x, yv(b[0]) - 3, b[0]); ax = x; ay = yv(b[0]); }
      else { ax = Math.max(x0, px(T[0] || 0)); ay = yN; }
      for (let k = 1; k < b.length; k++) {
        const bx = Math.max(ax + 3, px(T[k])), v = b[k], pv = b[k - 1];
        if (v === pv) { if (v > 0) s += `<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${ay}" stroke="${ink}" stroke-width="1.1"/>`; ax = bx; continue; }
        const up = v > pv, by = v > 0 ? yv(v) : yZ;
        s += `<path d="M${ax} ${ay}C${bx} ${ay} ${bx} ${ay} ${bx} ${by + (up ? 5 : -5)}" fill="none" stroke="${ink}" stroke-width="1.1"/>` + arrow(bx, by, up);
        if (v > 0) s += up ? lab(bx, by - 3, v) : lab(bx + 8, by - 2, v);
        ax = bx; ay = by;
      }
      return `<g class="bendsvg">${s}</g>`;
    }
    // prévia (olho): como o bend vai ficar desenhado na tablatura
    function bendPreview() {
      const tr = T(), tg = targets(), n = tg[0] && tg[0].n; if (!n || !tr.tuning) return '';
      const N = tr.tuning.length, sg = 13, top = 141 - 14 - (N - 1) * sg, x = 34, txt = String(n.f), w = txt.length * 6 + 4, yN = top + n.s * sg;
      let g = `<g transform="scale(1.6)"><text x="106" y="11" font-size="7.5" text-anchor="middle" fill="#8e82a3">prévia na tablatura</text>`;
      for (let k = 0; k < N; k++) g += `<line x1="8" x2="204" y1="${top + k * sg}" y2="${top + k * sg}" stroke="#8e82a3" stroke-width=".8"/>`;
      g += `<line x1="8" x2="8" y1="${top}" y2="${top + (N - 1) * sg}" stroke="#8e82a3"/><line x1="204" x2="204" y1="${top}" y2="${top + (N - 1) * sg}" stroke="#8e82a3"/>`;
      g += `<rect x="${x - w / 2}" y="${yN - 6}" width="${w}" height="12" fill="#fff"/><text x="${x}" y="${yN + 4}" font-size="11" font-weight="700" text-anchor="middle" fill="#1d1729">${esc(txt)}</text>`;
      const d = S.bd.length > 1 ? S.bd : [S.bd[0], S.bd[0]], P = S.bd.length > 1 ? S.bdT : [0, 60];
      g += bendSvg(d, P, x, yN, w, 196, top) + '</g>';
      return g;
    }
    function bendSheet() {
      if (S.bdMode === 'wh') return bendSheetWh();
      const keys = T().kind === 'keys', n = keys ? beatTargets().length : targets().length;
      if (!S.bdT || S.bdT.length !== S.bd.length) S.bdT = eqPos(S.bd.length);
      openBS(`<h3>${keys ? 'Pitch bend (roda)' : 'Bend'}${n > 1 ? ' em ' + n + (keys ? ' batidas' : ' notas') : ''}${keys ? '' : `<button class="beye${S.bdEye ? ' on' : ''}" data-beye="1" aria-label="Prévia na tablatura" title="Ver como fica na tablatura"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/></svg></button>`}</h3>
        <div class="presets">${BPRE.map(([l], i) => `<button data-bp="${i}">${l}</button>`).join('')}</div>
        <div class="bgwrap"><svg class="bgraph big${S.bdEye && !keys ? ' eyeoff' : ''}" id="bgraph" viewBox="0 0 ${BG.W} ${BG.H}">${bendGraph()}</svg><svg class="bprev" id="bprev" viewBox="0 0 ${BG.W} ${BG.H}" ${S.bdEye && !keys ? '' : 'hidden'}>${S.bdEye && !keys ? bendPreview() : ''}</svg></div>
        <div class="bdesc" id="bdesc">${bendPtInfo()}</div>
        <div class="bgp" id="bgpnote">${gpNote()}</div>
        <div class="bctl ${S.bdSel == null ? 'off' : ''}">${[['up', '▲ ¼ tom'], ['down', '▼ ¼ tom'], ['left', '◀ ¼ tempo'], ['right', '¼ tempo ▶'], ['del', 'Apagar ponto']].map(([k, l]) => `<button data-bpt="${k}" ${S.bdSel == null ? 'disabled' : ''}>${l}</button>`).join('')}</div>
        <div class="row3"><button data-bplay="1">▶ Ouvir</button><button data-bnone="1">Sem bend</button><button data-bapply="1" style="background:var(--pri);border-color:var(--pri);color:#fff;font-weight:600">Aplicar</button></div>
        <p class="hint">${keys ? 'No teclado o bend é a <b>roda de pitch</b>: ela entorta <b>todas as notas da batida</b> juntas (para cima ou para baixo, até 1 tom).' : '½ = meio tom (uma casa) · 1 = um tom (duas casas). Para começar já esticada (pré-bend), suba o 1º ponto. Embaixo, cada linha forte é um tempo e os risquinhos são ¼, ½ e ¾ de tempo: o ponto encaixa neles. Pode pôr quantos pontos quiser, cada um na sua altura.'} Ao soltar um ponto, o som toca para você conferir de ouvido.</p>`);
      wireBendGraph();
    }
    function redrawBend() { const g = $('bgraph'); if (g) g.innerHTML = bendGraph(); const pv = $('bprev'); if (pv && S.bdEye) pv.innerHTML = bendPreview(); const i = $('bdesc'); if (i) i.innerHTML = bendPtInfo(); const gn = $('bgpnote'); if (gn) gn.innerHTML = gpNote(); const c = ROOT.querySelector('.bctl'); if (c) { c.classList.toggle('off', S.bdSel == null); c.querySelectorAll('button').forEach(b => { b.disabled = S.bdSel == null; }); } }
    function bendPlay() {
      const tr = T(), keys = tr.kind === 'keys', bd = S.bd.length > 1 ? S.bd : [S.bd[0], S.bd[0]], bT = S.bd.length > 1 ? S.bdT : [0, 60];
      if (keys) { const bt = beatTargets().find(b => b.notes.length); if (!bt) return; atHear(tr, [{ d: bt.d, dot: bt.dot, notes: bt.notes.map(n => Object.assign(JSON.parse(JSON.stringify(n)), { fx: Object.assign({}, n.fx, { bend: bd.slice(), bendT: bT.slice(), tie: 0 }) })) }]); return; }
      const tg = targets(); if (!tg.length) return; const bt = S.bdBeat || tg[0].bt;
      atHear(tr, [{ d: bt.d, dot: bt.dot, notes: [Object.assign(JSON.parse(JSON.stringify(tg[0].n)), { fx: Object.assign({}, tg[0].n.fx, { bend: bd.slice(), bendT: bT.slice(), tie: 0 }) })] }]);
    }
    // cada ponto é independente (no .gp, o que não couber é adaptado na exportação)
    function setVal(k, v) { S.bd[k] = v; }
    function wireBendGraph() {
      const svg = $('bgraph'); if (!svg) return;
      let drag = null;
      const toSvg = e => { try { const q = svg.createSVGPoint(); q.x = e.clientX; q.y = e.clientY; const r = q.matrixTransform(svg.getScreenCTM().inverse()); return { x: r.x, y: r.y }; } catch (er) { const r = svg.getBoundingClientRect(), k = BG.W / r.width; return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k }; } };
      const R = () => bendRange();
      const valAt = y => { const r = R(); return Math.max(r.lo, Math.min(r.hi, Math.round(r.lo + (BG.Y1 - y) / (BG.Y1 - BG.Y0) * (r.hi - r.lo)))); };
      const snapPos = pos => { const st = bendGrid().step; return Math.max(0, Math.min(60, Math.round(Math.round(pos / st) * st * 1000) / 1000)); };
      const posAt = x => snapPos((x - BG.X0) / (BG.X1 - BG.X0) * 60);
      svg.addEventListener('pointerdown', e => {
        e.preventDefault(); const p = toSvg(e), by = byOf(R());
        let best = -1, bd = 1e9; S.bd.forEach((v, k) => { const dd = Math.hypot(bx(S.bdT[k]) - p.x, by(v) - p.y); if (dd < bd) { bd = dd; best = k; } });
        if (best >= 0 && bd < 24) { S.bdSel = best; drag = { k: best, moved: false }; }
        else {   // ponto novo onde tocou
          const pos = posAt(p.x), v = valAt(p.y);
          if (S.bdT.some(t => Math.abs(t - pos) < 0.001)) return;
          if (S.bd.length >= bendGrid().N + 1) { toast('Já tem um ponto em cada risquinho desta nota'); return; }
          let at = S.bdT.findIndex(t => t > pos); if (at < 0) at = S.bd.length;
          S.bd.splice(at, 0, v); S.bdT.splice(at, 0, pos); S.bdSel = at; drag = { k: at, moved: true };
        }
        try { svg.setPointerCapture(e.pointerId); } catch (er) { /* ok */ }
        redrawBend();
      });
      svg.addEventListener('pointermove', e => {
        if (!drag) return; const p = toSvg(e), k = drag.k;
        const v = valAt(p.y); let pos = posAt(p.x);
        const st = bendGrid().step, lo = k > 0 ? S.bdT[k - 1] + st : 0, hi = k < S.bd.length - 1 ? S.bdT[k + 1] - st : 60; pos = Math.round(Math.max(lo, Math.min(hi, pos)) * 1000) / 1000;
        if (v !== S.bd[k] || pos !== S.bdT[k]) { setVal(k, v); S.bdT[k] = pos; drag.moved = true; redrawBend(); }
      });
      const up = () => { if (!drag) return; const mv = drag.moved; drag = null; if (mv) bendPlay(); };
      svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
    }
    $('bs').addEventListener('click', e => {
      const b = e.target.closest('[data-bpt]'); if (!b || S.bdMode !== 'bend') return;
      const k = S.bdSel; if (k == null) return; const r = bendRange();
      if (b.dataset.bpt === 'up') setVal(k, Math.min(r.hi, S.bd[k] + 1));
      else if (b.dataset.bpt === 'down') setVal(k, Math.max(r.lo, S.bd[k] - 1));
      else if (b.dataset.bpt === 'left' || b.dataset.bpt === 'right') { const st = bendGrid().step, r3 = x => Math.round(x * 1000) / 1000;
        S.bdT[k] = b.dataset.bpt === 'left' ? r3(Math.max(k > 0 ? S.bdT[k - 1] + st : 0, S.bdT[k] - st)) : r3(Math.min(k < S.bd.length - 1 ? S.bdT[k + 1] - st : 60, S.bdT[k] + st)); }
      else if (b.dataset.bpt === 'del') { if (S.bd.length <= 1) return toast('O bend precisa de pelo menos um ponto'); S.bd.splice(k, 1); S.bdT.splice(k, 1); S.bdSel = null; return redrawBend(); }
      redrawBend(); if (b.dataset.bpt === 'up' || b.dataset.bpt === 'down') bendPlay();
    });
    function bendSheetWh() {
      const wh = S.bdMode === 'wh', d = S.bd, n = wh ? beatTargets().length : targets().length, top = Math.max(wh ? 2 : 8, ...d, 0), bot = Math.min(0, ...d, wh ? -8 : 0), Wg = 330, Hg = 132, px = k => 34 + (d.length > 1 ? k / (d.length - 1) : 0.5) * (Wg - 50), py = v => Hg - 14 - (v - bot) / (top - bot) * (Hg - 30);
      const sg = v => (v < 0 ? '−' : '') + QT(Math.abs(v));
      let g = ''; for (let v = Math.ceil(bot / 2) * 2; v <= top; v += 2) g += `<line x1="30" x2="${Wg - 8}" y1="${py(v)}" y2="${py(v)}" stroke="${v ? '#ddd3ea' : '#8e82a3'}"/><text x="4" y="${py(v) + 3}" font-size="9" fill="#6b5a86">${sg(v)}</text>`;
      if (d.length) { g += `<polyline points="${d.map((v, k) => px(k) + ',' + py(v)).join(' ')}" fill="none" stroke="#642A90" stroke-width="2.5"/>`; d.forEach((v, k) => { g += `<circle cx="${px(k)}" cy="${py(v)}" r="4.5" fill="#FF9901"/><text x="${px(k)}" y="${py(v) - 8}" font-size="10" font-weight="700" text-anchor="middle" fill="#1d1729">${sg(v)}</text>`; }); }
      g += `<text x="${Wg - 8}" y="${Hg - 2}" font-size="8.5" text-anchor="end" fill="#8e82a3">duração da ${wh ? 'batida' : 'nota'} →</text>`;
      const VALS = wh ? [-12, -10, -8, -6, -4, -3, -2, -1, 0, 1, 2, 4] : [0, 1, 2, 3, 4, 5, 6, 8, 10, 12];
      if (wh) {
        openBS(`<h3>Alavanca${n > 1 ? ' em ' + n + ' batidas' : ''}</h3>
        <div class="presets">${WPRE.map(([l], i) => `<button data-bp="${i}">${l}</button>`).join('')}</div>
        <svg class="bgraph" id="bgraph" viewBox="0 0 ${Wg} ${Hg}">${g}</svg>
        <div class="bdesc" id="bdesc">${d.length ? whLabel(d) || 'parada' : 'Escolha onde começa'}</div>
        <label>${d.length ? 'Próximo passo vai até (tons; − = afrouxa):' : 'Começa em (tons):'}</label>
        <div class="vals">${VALS.map(v => `<button data-bv="${v}">${sg(v)}</button>`).join('')}</div>
        <div class="row3"><button data-bh="1">Segurar</button><button data-bu="1">↶ Tirar passo</button><button data-br="1">Recomeçar</button></div>
        <div class="row3"><button data-bplay="1">▶ Ouvir</button><button data-bnone="1">Sem alavanca</button><button data-bapply="1" style="background:var(--pri);border-color:var(--pri);color:#fff;font-weight:600">Aplicar</button></div>
        <p class="hint">A alavanca mexe em <b>todas as notas da batida</b> ao mesmo tempo. Para baixo (−) afrouxa as cordas e o som desce; para cima estica.</p>`);
        return;
      }
      openBS(`<h3>Bend${n > 1 ? ' em ' + n + ' notas' : ''}</h3>
        <div class="presets">${BPRE.map(([l], i) => `<button data-bp="${i}">${l}</button>`).join('')}</div>
        <svg class="bgraph" id="bgraph" viewBox="0 0 ${Wg} ${Hg}">${g}</svg>
        <div class="bdesc" id="bdesc">${bendDesc(d)}</div>
        <label>${d.length ? 'Próximo passo vai até (em tons):' : 'Começa em (em tons):'}</label>
        <div class="vals">${VALS.map(v => `<button data-bv="${v}">${QT(v)}</button>`).join('')}</div>
        <div class="row3"><button data-bh="1">Segurar</button><button data-bu="1">↶ Tirar passo</button><button data-br="1">Recomeçar</button></div>
        <div class="row3"><button data-bplay="1">▶ Ouvir</button><button data-bnone="1">Sem bend</button><button data-bapply="1" style="background:var(--pri);border-color:var(--pri);color:#fff;font-weight:600">Aplicar</button></div>
        <p class="hint">½ = meio tom (uma casa) · 1 = um tom (duas casas). O bend se espalha pela duração da nota. Para ele continuar pelas notas seguintes, marque essas notas como <b>Ligada</b> e dê o bend delas também.</p>`);
    }
    /* ---------- tipos de slide ---------- */
    function slideSheet() {
      if (!stringed()) return nope('Slide é para instrumento de corda'); const tg = targets(); if (!tg.length) return nope('Ponha o cursor numa nota ou selecione um trecho');
      const cur = slideOf((tg.find(x => slideOf(x.n)) || {}).n);
      openBS(`<h3>Slide${tg.length > 1 ? ' em ' + tg.length + ' notas' : ''}</h3><div class="ht">` + Object.entries(SLD).map(([k, [g, l]]) => `<button data-sl="${k}" class="${k === cur ? 'on' : ''}"><b>${g} &nbsp;${l}</b><small>${{ shift: 'Desliza até a próxima nota e toca ela de novo.', legato: 'Desliza até a próxima nota sem tocar de novo.', outDown: 'No fim da nota, o dedo escorrega para baixo do braço.', outUp: 'No fim da nota, o dedo escorrega para cima do braço.', inBelow: 'A nota começa escorregando de uma casa mais baixa.', inAbove: 'A nota começa escorregando de uma casa mais alta.' }[k]}</small></button>`).join('') + '</div><button class="danger" data-sl="">Tirar slide</button>');
    }
    $('bs').addEventListener('click', e => { const b = e.target.closest('[data-sl]'); if (!b) return; const tg = targets(), v = b.dataset.sl; snap(); tg.forEach(x => { x.n.fx = x.n.fx || {}; if (v) x.n.fx.slide = v; else delete x.n.fx.slide; }); closeBS(); render(); if (v) { preview(T(), tg[0].n); toast(SLD[v][1]); } else toast('Slide retirado'); });

    /* ---------- harmônicos ---------- */
    const HDESC = { N: 'Encosta o dedo em cima do traste sem apertar (casas 12, 7, 5…). Som de sino.', A: 'Aperta a casa e encosta outro dedo algumas casas acima.', P: 'A palheta e o dedão raspam a corda juntos — o "grito" da guitarra.', T: 'Bate com o dedo algumas casas acima da nota.', S: 'Meio a meio: a nota normal com um pouco de harmônico por cima.' };
    function harmSheet() {
      if (!stringed()) return nope('Harmônico é para instrumento de corda'); const tg = targets(); if (!tg.length) return nope('Ponha o cursor numa nota ou selecione um trecho');
      const cur = (tg.find(x => x.n.fx && x.n.fx.harm) || {}).n, ct = cur ? cur.fx.harm.t : '';
      openBS(`<h3>Harmônico${tg.length > 1 ? ' em ' + tg.length + ' notas' : ''}</h3><div class="ht">` +
        Object.keys(HDESC).map(t => `<button data-ht="${t}" class="${t === ct ? 'on' : ''}"><b>${{ N: 'Natural', A: 'Artificial', P: 'Pinch (de palheta)', T: 'Tapped (batido)', S: 'Semi' }[t]} · ${HABBR[t]}</b><small>${HDESC[t]}</small></button>`).join('') +
        `</div><label>Artificial e tapped: quantas casas acima</label><div class="seg">${[12, 7, 5].map(o => `<button data-hoff="${o}" class="${S.hOff === o ? 'on' : ''}">+${o} casas</button>`).join('')}</div>
        <label class="chk"><input type="checkbox" id="hRing" ${S.hRing ? 'checked' : ''}> Deixar soar (o harmônico continua por cima das próximas notas)</label>
        <button class="danger" data-ht="">Tirar harmônico</button>`);
    }

    /* ---------- quais teclados servem para a trilha atual ---------- */
    function kbOk(k) { const kind = T().kind; if (kind === 'drum') return k === 'drums' || k === 'rhythm'; if (k === 'drums') return false; if (k === 'frets') return kind === 'gtr' || kind === 'bass'; return true; }
    function kbWhy(k) { const kind = T().kind, nm = { frets: 'Casas', piano: 'Piano', drums: 'Bateria', chords: 'Acordes', fx: 'Efeitos' }[k]; return kind === 'drum' ? nm + ' não serve para a bateria' : k === 'drums' ? 'Bateria só na trilha de bateria' : nm + ' não serve para ' + T().name + ' (não tem casas)'; }

    /* ---------- vozes ---------- */
    const VC = ['#1d1729', '#d1344f', '#2e8b57', '#0164C9'], VN = ['Voz 1', 'Voz 2', 'Voz 3', 'Voz 4'];
    const AV = () => S.c.v || 0;
    let VDIR = null;
    const hasNotes = a => !!a && a.some(bb => bb && bb.some(bt => bt.notes.length));
    const vOn = t => !!t.vx && t.vx.some((a, k) => k !== AV() && hasNotes(a));
    // compassos da voz k (vivos); cria a voz vazia se ainda não existe
    function vBars(t, k) {
      if (k === AV()) return t.bars;
      if (!t.vx) t.vx = [null, null, null, null];
      if (!t.vx[k]) t.vx[k] = t.bars.map(() => k === 0 ? [] : []);
      return t.vx[k];
    }
    function cleanVx(t) {
      if (!t.vx || AV() !== 0) return;
      for (let k = 1; k <= 3; k++) if (t.vx[k] && !hasNotes(t.vx[k])) t.vx[k] = null;
      if (t.vx.every(a => !a)) delete t.vx;
    }
    function setVoice(k, quiet) {
      const v = AV(); if (k === v) return;
      if (S.play) stopPlay();
      const L0 = tline(T().bars[S.c.b] || []), tk0 = L0[S.c.i] ? L0[S.c.i].a : 0;
      S.tracks.forEach(t => {
        if (!t.vx) { if (!k) return; t.vx = [null, null, null, null]; }
        const cur = t.bars, nb = t.vx[k];
        t.vx[v] = cur; t.vx[k] = null;
        t.bars = cur.map((_, b) => nb && nb[b] && nb[b].length ? nb[b] : restsFor(capOf(b)));
      });
      S.c.v = k;
      S.tracks.forEach(cleanVx);
      const L1 = tline(T().bars[S.c.b] || []), j = L1.findIndex(x => x.a <= tk0 + 0.5 && x.z > tk0 + 0.5);
      S.c.i = j < 0 ? 0 : j; S.sel = null; if (S.padMode === 'sel') S.padMode = 'notes';
      syncCursorFromBeat(); render();
      if (!quiet) toast('Editando a ' + VN[k] + (k ? ' — as outras vozes aparecem coloridas, só para ver' : ''));
    }
    // posição das batidas quando há outras vozes: todos os começos (de todas as vozes) dividem o compasso
    function voiceCtx(bb) {
      for (const t of S.tracks) {
        if (!t.vx) continue; const b = t.bars.indexOf(bb); if (b < 0) continue;
        const o = []; for (let k = 0; k < 4; k++) { if (k === AV()) continue; const vb = t.vx[k] && t.vx[k][b]; if (vb && vb.some(bt => bt.notes.length)) o.push({ k, bb: vb }); }
        return o.length ? { t, b, o } : null;
      }
      return null;
    }
    function vOnsets(bb, ctx) {
      const s = new Set(); tline(bb).forEach(x => s.add(Math.round(x.a)));
      ctx.o.forEach(q => tline(q.bb).forEach(x => { if (x.bt.notes.length && !x.bt.notes.every(n => n.fx && n.fx.tie)) s.add(Math.round(x.a)); }));
      return [...s].sort((a, z) => a - z);
    }
    function nOnsets(bb) { const c = voiceCtx(bb); return c ? vOnsets(bb, c).length : bb.length; }
    function mergedXs(bb, bw, ctx) {
      const on = vOnsets(bb, ctx), end = Math.max(capOf(ctx.b), ...[bb].concat(ctx.o.map(q => q.bb)).map(a => tline(a).reduce((m, x) => Math.max(m, x.z), 0)));
      const ws = on.map((a, k) => Math.max(0, ((on[k + 1] != null ? on[k + 1] : end) - a)) / 3840 + 0.06), tot = ws.reduce((a, b) => a + b, 0), inner = bw - 30; let acc = 0;
      const X = new Map(); on.forEach((a, k) => { X.set(a, 14 + (acc + ws[k] / 2) / tot * inner); acc += ws[k]; });
      return { X, on, end, xs: tline(bb).map(x => X.get(Math.round(x.a))) };
    }
    const _beatXs = beatXs;
    beatXs = function (bb, bw) { const c = voiceCtx(bb); return c ? mergedXs(bb, bw, c).xs : _beatXs(bb, bw); };
    // as outras vozes: coloridas, sem toque (para ver o encaixe)
    function ghostBar(tr, g, L) {
      const bb = tr.bars[g.b], ctx = voiceCtx(bb);
      VDIR = vOn(tr) ? AV() % 2 === 0 : null;
      if (!ctx) return '';
      const MX = mergedXs(bb, g.w, ctx), X = t => g.x0 + (MX.X.has(Math.round(t)) ? MX.X.get(Math.round(t)) : g.w - 8);
      const endX = t => { const nx = MX.on.find(k => k >= Math.round(t) - 0.5); return nx != null && Math.round(t) < MX.end - 0.5 ? g.x0 + MX.X.get(nx) - 8 : g.x0 + g.w - 6; };
      let h = '';
      ctx.o.forEach(q => {
        const col = VC[q.k], up = q.k % 2 === 0;
        h += `<g class="ghost gv${q.k + 1}" opacity="${q.k === 0 ? 0.5 : 0.92}">`;
        tline(q.bb).forEach(x => {
          const bt = x.bt; if (!bt.notes.length) return;
          const xx = X(x.a), xe = endX(x.z);
          if (L.showScore && tr.kind === 'drum') {
            bt.notes.forEach(n => { const y = L.scoreBot - (DRUMPOS[n.p] || 4) * HS; h += `<ellipse class="vhead" cx="${xx}" cy="${y}" rx="4.1" ry="3.1" fill="${col}" transform="rotate(-20 ${xx} ${y})"/>`; });
          } else if (L.showScore) {
            const ref = REF[tr.clef]; let minY = 1e9, maxY = -1e9;
            bt.notes.forEach(n => {
              const m = pitchOf(tr, n), st = stepOf(tr, m), y = L.scoreBot - (st - ref) * HS; minY = Math.min(minY, y); maxY = Math.max(maxY, y);
              h += ledgers(xx, st, ref, L.scoreBot);
              h += `<ellipse class="vhead" cx="${xx}" cy="${y}" rx="4.6" ry="3.4" fill="${bt.d <= 2 ? 'none' : col}" stroke="${col}" stroke-width="1.4" transform="rotate(-20 ${xx} ${y})"/>`;
              if (accOf(m)) h += `<text x="${xx - 13}" y="${y + 4}" font-size="11" fill="${col}">♯</text>`;
              if (bt.dot) h += `<circle cx="${xx + 8}" cy="${y}" r="1.4" fill="${col}"/>`;
              if (n.fx && n.fx.tie) h += `<path class="vtie" d="M${xx - 22} ${y + (up ? -6 : 6)} q 9 ${up ? -6 : 6} 17 0" fill="none" stroke="${col}" stroke-width="1.2"/>`;
            });
            if (bt.d >= 2) { const sx = up ? xx + 4.2 : xx - 4.2, y0 = up ? maxY : minY, y1 = up ? minY - 24 : maxY + 24; h += `<line class="vstem" x1="${sx}" y1="${y0}" x2="${sx}" y2="${y1}" stroke="${col}"/>` + flags(sx, y1, bt.d, up ? 1 : -1).replace(/#1d1729/g, col); }
          }
          if (L.showTab) bt.notes.forEach(n => {
            if (n.s == null) return; const y = L.tabTop + n.s * L.sgap, tie = n.fx && n.fx.tie;
            const xs0 = tie ? xx - 14 : xx + 7; if (xe - xs0 > 3) h += `<line class="vsus" x1="${xs0}" x2="${xe}" y1="${y}" y2="${y}" stroke="${col}" stroke-width="2.4" stroke-linecap="round" opacity=".55"/>`;
            if (!tie) { const txt = n.fx && n.fx.dead ? 'x' : String(n.f), w = txt.length * 6 + 4; h += `<rect x="${xx - w / 2}" y="${y - 6}" width="${w}" height="12" rx="3" fill="#f7f4fb" stroke="${col}" stroke-width="1"/><text class="vnum" x="${xx}" y="${y + 4}" font-size="11" font-weight="700" text-anchor="middle" fill="${col}">${esc(txt)}</text>`; }
          });
        });
        h += '</g>';
      });
      return h;
    }
    /* ---------- segurar nota (bordão): a nota vai para a voz 2 com a duração certa; a voz 2 completa com pausas ---------- */
    function chainEnd(L2, k, n) { let e = L2[k].z; for (let q = k + 1; q < L2.length; q++) { if (Math.abs(L2[q].a - e) > 0.5) break; if (L2[q].bt.notes.some(o => o.fx && o.fx.tie && samePos(o, n))) e = L2[q].z; else break; } return e; }
    function holdView() {
      const tr = T(); if (AV() !== 0 || tr.kind === 'drum' || S.play || S.padMode !== 'notes') return null;
      const b = S.c.b, i = S.c.i, bb = tr.bars[b]; if (!bb || !bb[i]) return null;
      const L1 = tline(bb), a = L1[i].a, z = L1[i].z;
      const v2 = (tr.vx && tr.vx[1] && tr.vx[1][b]) || [], L2 = tline(v2), k2 = L2.findIndex(x => Math.abs(x.a - a) < 0.5);
      const held = k2 < 0 ? [] : L2[k2].bt.notes.filter(n => !(n.fx && n.fx.tie)).map(n => ({ n, where: 'v2', end: chainEnd(L2, k2, n) }));
      const free = bb[i].notes.filter(n => !(n.fx && n.fx.tie)).map(n => ({ n, where: 'v1', end: z }));
      const atCur = n => S.focus === 'tab' && n.s != null ? n.s === S.c.s : stepOf(tr, pitchOf(tr, n)) === S.c.step;
      return { tr, b, i, a, z, L1, held, free, atCur };
    }
    function holdTargets(hv) {
      if (S.holdAll) return hv.free.concat(hv.held);
      const h = hv.held.find(t => hv.atCur(t.n)); if (h) return [h];
      const f = hv.free.find(t => hv.atCur(t.n)); return f ? [f] : [];
    }
    function tidyV(bb) {
      const out = []; let run = null;
      tline(bb).forEach(x => { const r = !x.bt.notes.length && !x.bt.tup && !x.bt.tn && !x.bt.chord && !x.bt.wh;
        if (r) { if (!run) run = { a: x.a, len: 0 }; run.len += x.z - x.a; } else { if (run) { out.push(...restsFor(run.len, run.a)); run = null; } out.push(x.bt); } });
      if (run) out.push(...restsFor(run.len, run.a));
      bb.splice(0, bb.length, ...out);
    }
    function removeChain(bb, a, n) {
      const L = tline(bb), k = L.findIndex(x => Math.abs(x.a - a) < 0.5); if (k < 0) return;
      L[k].bt.notes = L[k].bt.notes.filter(o => !(samePos(o, n) && !(o.fx && o.fx.tie))); let e = L[k].z;
      for (let q = k + 1; q < L.length; q++) { if (Math.abs(L[q].a - e) > 0.5) break; const bt = L[q].bt, before = bt.notes.length; bt.notes = bt.notes.filter(o => !(o.fx && o.fx.tie && samePos(o, n))); if (bt.notes.length === before) break; e = L[q].z; }
    }
    function placeV2(P, b, a, e, notes) {
      if (!splitAt(P, b, a, false) || !splitAt(P, b, e, false)) return false;
      const ch = exactChunks(e - a, a); if (!ch) return false;
      const bb = P.bars[b]; let span = tline(bb).filter(x => x.a >= a - 0.5 && x.z <= e + 0.5);
      if (!span.length || span.some(x => x.bt.tup || x.bt.tn)) return false;
      if (!span.some(x => x.bt.notes.length)) {
        bb.splice(bb.indexOf(span[0].bt), span.length, ...ch.map((d, k) => ({ d, dot: false, notes: k ? notes.map(tieCopy).filter(Boolean) : JSON.parse(JSON.stringify(notes)) })));
        return true;
      }
      let t = a; for (const d of ch) { t += 3840 / d; if (t < e - 0.5 && !splitAt(P, b, t, false)) return false; }
      span = tline(bb).filter(x => x.a >= a - 0.5 && x.z <= e + 0.5);
      span.forEach((x, k) => { const put = k ? notes.map(tieCopy).filter(Boolean) : notes;
        put.forEach(nn => { x.bt.notes = x.bt.notes.filter(o => !(samePos(o, nn) || (o.s != null && nn.s != null && o.s === nn.s))); x.bt.notes.push(JSON.parse(JSON.stringify(nn))); }); });
      return true;
    }
    function applyHold(hv, tg, ne) {
      const tr = hv.tr, b = hv.b, i = hv.i, a = hv.a, z = hv.z;
      const save = JSON.stringify([tr.bars[b], tr.vx && tr.vx[1] ? tr.vx[1][b] : null]), hadVx = !!tr.vx, had1 = !!(tr.vx && tr.vx[1]);
      snap();
      const bb1 = tr.bars[b], v2 = vBars(tr, 1);
      if (!v2[b] || !v2[b].length) v2[b] = restsFor(capOf(b));
      const notes = tg.map(t => { const n = JSON.parse(JSON.stringify(t.n)); if (n.fx) delete n.fx.tie; return n; });
      tg.forEach(t => { if (t.where === 'v1') bb1[i].notes = bb1[i].notes.filter(n => n !== t.n); else removeChain(v2[b], a, t.n); });
      if (ne > z + 0.5) tline(bb1).forEach(x => { if (x.a >= z - 0.5 && x.a < ne - 0.5) x.bt.notes = x.bt.notes.filter(n => !(n.fx && n.fx.tie && notes.some(m => samePos(m, n)))); });
      let ok = true;
      if (ne <= z + 0.5) notes.forEach(n => { if (!bb1[i].notes.some(o => samePos(o, n))) bb1[i].notes.push(n); });
      else ok = placeV2({ bars: v2 }, b, a, ne, notes);
      if (!ok) {
        const r = JSON.parse(save); tr.bars[b] = r[0];
        if (!hadVx) delete tr.vx; else if (!had1) tr.vx[1] = null; else tr.vx[1][b] = r[1];
        S.hist.pop(); return false;
      }
      tidyV(v2[b]); if (!v2[b].some(bt => bt.notes.length)) v2[b] = [];
      cleanVx(tr);
      return true;
    }
    // duração em "tempos" do compasso (em 6/8, 9/8, 12/8 o tempo é a semínima pontuada)
    function tempoTxt(t, b) { const m = BM()[b] || [-1, 4, 4], u = m[2] === 8 && m[1] % 3 === 0 && m[1] > 3 ? 1440 : 3840 / m[2], x = t / u, q = Math.round(x * 4) / 4;
      if (Math.abs(x - q) > 0.01) { const e = Math.round(t / 480); return e + (e > 1 ? ' colcheias' : ' colcheia'); }
      const w = Math.floor(q), f = q - w, fr = { 0.25: '¼', 0.5: '½', 0.75: '¾' }[f] || '';
      return (w ? w + (fr ? ' e ' + fr : '') : fr || '0') + (q > 1 ? ' tempos' : ' tempo'); }
    function holdAct(act) {
      const hv = holdView(); if (!hv) return;
      if (act === 'all' || act === 'one') { S.holdAll = act === 'all';
        if (S.holdAll && hv.held.length) { const ne = Math.max(...hv.held.map(t => t.end)); if (hv.free.length || hv.held.some(t => t.end !== ne)) { if (!applyHold(hv, hv.free.concat(hv.held), ne)) return nope('Não deu: tem tercina/quiáltera nesse trecho'); } }
        render(); return toast(S.holdAll ? 'Segurar vale para todas as notas da batida' : 'Segurar vale só para a nota do cursor'); }
      const tg = holdTargets(hv); if (!tg.length) return nope('Ponha o cursor numa nota');
      const cur = Math.max(...tg.map(t => t.end));
      let ne;
      if (act === 'plus') { const k = hv.L1.find(x => x.a >= cur - 0.5); if (!k) return nope('Já vai até o fim do compasso'); ne = k.z; }
      else if (act === 'minus') { const ks = hv.L1.filter(x => x.z < cur - 0.5 && x.z >= hv.z - 0.5); ne = ks.length ? ks[ks.length - 1].z : hv.z; }
      else ne = hv.z;
      if (ne <= hv.z + 0.5 && tg.every(t => t.where === 'v1')) return;
      if (!applyHold(hv, tg, ne)) return nope('Não deu: tem tercina/quiáltera nesse trecho da voz 2');
      syncCursorFromBeat(); render();
      toast(ne > hv.z + 0.5 ? 'Segurando ' + tempoTxt(ne - hv.a, hv.b) + (tg.length > 1 ? ` (${tg.length} notas)` : '') + ' — fica na voz 2' : 'Nota solta: voltou para a voz 1');
    }
    // bolinha no canto da nota do cursor (toque = segurar); nota segurada: ＋ e −
    function holdMarks(tr, L) {
      const bar0 = $('holdBar'), was = bar0.hidden, h = holdMarks0(tr, L);
      if (bar0.hidden !== was) requestAnimationFrame(() => render());   // a barra mudou a altura da folha: desenha de novo no tamanho certo
      return h;
    }
    function holdMarks0(tr, L) {
      const hv = holdView(); $('holdBar').hidden = true; if (!hv) return '';
      const g = G.bars.find(q => q.b === hv.b); if (!g || g.xs[hv.i] == null) return '';
      const x = g.x0 + g.xs[hv.i], ref = REF[tr.clef];
      const yOf = n => S.focus === 'tab' && L.showTab && n.s != null ? L.tabTop + n.s * L.sgap : L.showScore ? L.scoreBot - (stepOf(tr, pitchOf(tr, n)) - ref) * HS : null;
      const tg = holdTargets(hv); if (!tg.length) return '';
      let h = '';
      tg.forEach(t => {
        const y = yOf(t.n); if (y == null) return;
        if (t.where === 'v1') { G.hh.push({ x: x + 10, y: y - 8, a: 'plus' }); h += `<g class="hdot"><circle cx="${x + 10}" cy="${y - 8}" r="6" fill="transparent"/><circle cx="${x + 10}" cy="${y - 8}" r="2.6" fill="#FF9901" stroke="#fff" stroke-width=".8"/></g>`; }
        else {
          G.hh.push({ x: x + 11, y: y - 10, a: 'plus' }, { x: x + 11, y: y + 10, a: 'minus' });
          h += `<g class="hplus"><circle cx="${x + 11}" cy="${y - 10}" r="6" fill="${VC[1]}"/><path d="M${x + 8} ${y - 10}h6M${x + 11} ${y - 13}v6" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></g>`;
          h += `<g class="hminus"><circle cx="${x + 11}" cy="${y + 10}" r="6" fill="#fff" stroke="${VC[1]}" stroke-width="1.3"/><path d="M${x + 8} ${y + 10}h6" stroke="${VC[1]}" stroke-width="1.6" stroke-linecap="round"/></g>`;
        }
      });
      if (hv.held.length || S.holdAll) {
        const bar = $('holdBar'), mx = hv.held.length ? Math.max(...hv.held.map(t => t.end)) : hv.z;
        bar.hidden = false;
        $('holdLen').textContent = hv.held.length ? tempoTxt(mx - hv.a, hv.b) : '—';
        bar.querySelectorAll('[data-hm]').forEach(b => b.classList.toggle('on', (b.dataset.hm === 'all') === !!S.holdAll));
        $('holdOff').disabled = !hv.held.length;
      }
      return h;
    }
    function vChipUpd() {
      const c = $('vChip'), k = AV(); if (!c) return;
      const any = S.tracks.some(t => t.vx && t.vx.some((a, j) => j !== k && hasNotes(a)));
      c.textContent = 'V' + (k + 1); c.style.borderColor = VC[k] === '#1d1729' ? '' : VC[k]; c.style.color = k ? VC[k] : ''; c.classList.toggle('has', any || k > 0);
    }
    /* ---------- cartão: o que está no cursor ---------- */
    const DRN = Object.fromEntries(DRUMS);
    function renderCard() {
      const tr = T(), bt = beat(), tags = [];
      let head = '', main = '';
      if (S.padMode === 'nav') {
        head = 'Compasso e trilha'; main = `${tr.name} · compasso ${S.c.b + 1} de ${tr.bars.length}`;
        tags.push(`<i>trilha ${S.c.t + 1} de ${S.tracks.length}</i>`, `<i>${esc(progName(tr.prog))}</i>`);
      } else if (tr.kind === 'drum') {
        head = 'Batida do cursor · bateria'; main = bt.notes.length ? bt.notes.map(n => DRN[n.p]).join(' + ') : 'Pausa (nada toca)';
        tags.push(`<i>${durName(bt)}</i>`, `<i>batida ${S.c.i + 1} do comp. ${S.c.b + 1}</i>`);
      } else {
        const n = noteAtCursor(); head = 'Nota do cursor';
        if (n) {
          const m = pitchOf(tr, n), c = cls(m), fx = n.fx || {};
          main = nameOf(m) + (n.s != null ? ` · corda ${n.s + 1}, casa ${n.f}` : '');
          tags.push(`<i>${durName(bt)}</i>`, `<i class="${c}">${c === 'root' ? 'tônica' : c === 'in' ? 'na escala' : 'fora da escala'}</i>`);
          const fl = [bendOf(n) ? 'bend ' + bendLabel(bendOf(n)) : '', fx.vib ? (fx.vib > 1 ? 'vibrato largo' : 'vibrato') : '', fx.ring ? 'soar' : '', fx.harm ? HABBR[fx.harm.t] : '', fx.tie ? 'ligada' : '', fx.slide ? 'slide' : '', fx.hp ? 'H/P' : '', fx.pm ? 'PM' : '', fx.dead ? 'abafada' : ''].filter(Boolean);
          fl.forEach(f => tags.push(`<i class="fx">${f}</i>`));
        } else {
          main = bt.notes.length ? (stringed() ? `Corda ${S.c.s + 1} vazia aqui` : 'Linha vazia aqui') : 'Pausa';
          tags.push(`<i>${durName(bt)}</i>`); if (bt.notes.length) tags.push(`<i>${bt.notes.length} nota${bt.notes.length > 1 ? 's' : ''} na batida</i>`);
        }
        if (bt.chord) tags.splice(1, 0, `<i>acorde ${bt.chord}</i>`);
      }
      $('cardHead').textContent = head; $('cardMain').textContent = main; $('cardTags').innerHTML = tags.join('');
      $('addHere').hidden = S.padMode === 'nav'; vChipUpd();
      const is = S.padMode !== 'sel' ? barIssue(tr, S.c.b) : null, cw = $('cardWarn'); cw.hidden = !is;
      if (is) cw.innerHTML = `<span style="color:${issueCol(is)}">Compasso ${S.c.b + 1}: ${issueTxt(is)}</span><button data-fix="1">${is.kind === 'short' ? 'Completar com pausas' : is.kind === 'over' ? 'Levar a sobra para o próximo' : 'Completar a tercina'}</button>`;
    }
    $('cardWarn').addEventListener('click', e => { if (e.target.closest('[data-fix]')) fixBar(); });
    /* tons da música: o 1º é o principal (a música sempre abre nele); dá para pôr outros (músicas com mais de um tom).
       Ficam guardados na música (.tbs). O ● marca qual tom está colorindo as teclas agora. */
    function songKeys() { return S.song.keys && S.song.keys.length ? S.song.keys : [{ root: S.root, scale: S.scale }]; }
    function setKeys(ks) { S.song = Object.assign({}, S.song, { keys: ks.map(k => ({ root: k.root, scale: k.scale })) }); }
    function useKey(i) { const k = songKeys()[i]; if (!k) return; S.keyAct = i; S.root = k.root; S.scale = SCALES[k.scale] ? k.scale : 'Todas as notas'; render(); }
    function keySheet() {
      const ks = songKeys(), opR = r => NAMES.map((n, i) => `<option value="${i}" ${i === r ? 'selected' : ''}>${n} (${CIF[i]})</option>`).join(''), opS = sc => Object.keys(SCALES).map(n => `<option ${n === sc ? 'selected' : ''}>${n}</option>`).join('');
      openBS(`<h3>Tom e escala</h3><p class="hint" style="margin-top:0">Os tons desta música. O <b>primeiro é o principal</b>: a música sempre abre nele. Toque no <b>●</b> para colorir as teclas com outro tom. As teclas: <b style="color:#ffd9a0">laranja</b> = tônica, <b style="color:#d9c6f5">roxo</b> = escala, apagado = fora.</p>
        <div class="klist">${ks.map((k, i) => `<div class="krow${i === S.keyAct ? ' act' : ''}"><button class="kuse" data-kuse="${i}" aria-label="Usar este tom agora">${i === S.keyAct ? '●' : '○'}</button>
          <div class="kf"><label>${i === 0 ? 'Tom principal' : (i + 1) + 'º tom'}</label><select data-kroot="${i}">${opR(k.root)}</select></div>
          <div class="kf"><label>Escala</label><select data-kscale="${i}">${opS(k.scale)}</select></div>
          ${i ? `<button class="kdel" data-kdel="${i}" aria-label="Tirar este tom">✕</button>` : '<span class="kdel0"></span>'}</div>`).join('')}</div>
        <button class="kadd" data-kadd="1">＋ Adicionar outro tom</button><button class="ok" id="keyOk">Pronto</button>`);
      $('keyOk').onclick = closeBS;
    }
    function helpSheet() {
      const L = [['✎', '<b>Notas</b>: a cruz anda pelas notas; o botão do meio liga o <b>mover</b> (laranja)'], ['⇅', '<b>Compasso e trilha</b>: ◀▶ troca de compasso, ▲▼ troca de trilha, meio edita a trilha'], ['⬚', '<b>Selecionar</b> um trecho para copiar, colar, apagar, transpor ou dar efeito em tudo'],
        ['▶', '<b>Ouvir</b> a partir do cursor. <b>Segure</b> para escolher entre só esta trilha e todas'], ['↶ ↷', '<b>Desfazer / refazer</b> — o número mostra quantos passos dá para voltar'], ['⌫', '<b>Apagar</b> a nota do cursor (sem nota: esvazia a batida)'], ['♪+', '<b>Nova batida</b> logo depois da do cursor, com a mesma duração; o cursor já vai para ela'],
        ['♯', '<b>Tom e escala</b> que colorem as teclas e guiam o mover e o transpor'], ['☰', 'Toque no <b>nome da trilha</b> (em cima) para ver todas, ir até elas e mudar a ordem'], ['✋', '<b>Segure qualquer botão</b> por meio segundo para ver o que ele faz'], ['👆', '<b>Arraste na pauta</b>: ◀▶ compasso, ▲▼ trilha. Toque para levar o cursor']];
      openBS(`<h3>O que cada ícone faz</h3><div class="helpl">${L.map(([i, t]) => `<span>${i}</span><div>${t}</div>`).join('')}</div>
        <label>Quando você apertar ▶ (ouvir), tocar:</label><div class="seg" id="hearSeg"><button data-v="one" class="${S.hear === 'one' ? 'on' : ''}">Só esta trilha</button><button data-v="all" class="${S.hear === 'all' ? 'on' : ''}">Todas as trilhas</button></div><p class="hint" style="margin-top:6px">"Só esta trilha" toca só o instrumento que você está editando (bom para conferir as notas). "Todas as trilhas" toca a banda inteira. Com "todas", aparece a etiqueta <b>todas</b> no botão ▶.</p>
        <button class="ok" id="helpOk">Entendi</button>`);
      $('helpOk').onclick = closeBS;
    }

    /* folhas: trilhas, nova trilha, ficha da música */
    const bs = $('bs'), bg = $('sheetbg');
    const openBS = html => { bs.innerHTML = html; bg.classList.add('show'); bs.scrollTop = 0; };
    const closeBS = () => bg.classList.remove('show');
    bg.addEventListener('click', e => { if (e.target === bg) closeBS(); });
    const swatches = cur => '<div class="sw">' + COLORS.map(c => `<button style="background:${c}" data-c="${c}" class="${c === cur ? 'on' : ''}"></button>`).join('') + '</div>';
    function tracksSheet() { closeBS(); openTP(true); }

    /* ---------- lista de trilhas (abre ao tocar no nome da trilha) ---------- */
    const occ = bb => bb.some(bt => bt.notes.length);
    function openTP(on) {
      if (S.play && on) stopPlay();
      const ph = $('phone'), top = $('tlLine').getBoundingClientRect().bottom - ph.getBoundingClientRect().top - ph.clientTop + 4; $('tPanel').style.top = top + 'px'; $('tpBack').style.top = top + 'px';
      $('tPanel').hidden = !on; $('tpBack').hidden = !on; $('tlLine').classList.toggle('open', on); $('tlLine').querySelector('.tl-arrow').textContent = on ? '▼' : '▶';
      if (on) { renderTP(); const c = $('tPanel').querySelector('.tp-cell.c'); const body = $('tPanel').querySelector('.tp-body'); if (c && body) body.scrollLeft = Math.max(0, c.offsetLeft - 168 - 60); }
      else S.tpOrg = false;
    }
    function renderTP() {
      const p = $('tPanel'), nb = Math.max(...S.tracks.map(t => t.bars.length)), curB = S.play ? S.play.b : S.c.b, body0 = p.querySelector('.tp-body'), sl = body0 ? body0.scrollLeft : 0, st = body0 ? body0.scrollTop : 0;
      let h = `<div class="tp-head"><span>Toque no nome ou num compasso para ir até ele</span>${STAGE >= 2 ? `<button id="tpOrg" class="${S.tpOrg ? 'on' : ''}">↕ Reorganizar</button>` : ''}<button id="tpClose">Fechar</button></div><div class="tp-body"><div class="tp-ruler"><div class="tp-corner">${S.tracks.length} trilhas</div>`;
      for (let b = 0; b < nb; b++) h += `<div class="tp-num ${b === curB ? 'c' : ''}">${b + 1}</div>`;
      h += '</div>';
      S.tracks.forEach((t, i) => {
        h += `<div class="tp-row ${i === S.c.t ? 'cur' : ''}" data-row="${i}" style="--tc:${t.color}"><div class="tp-name">${STAGE >= 2 ? `<span class="tp-h" data-drag="${i}">≡</span>` : ''}<span class="dot" style="background:${t.color}"></span><span class="tn" data-tgo="${i}">${esc(t.name)}</span>` +
          (S.tpOrg ? `<button class="mb" data-mv="${i}:-1" ${i ? '' : 'disabled'}>▲</button><button class="mb" data-mv="${i}:1" ${i < S.tracks.length - 1 ? '' : 'disabled'}>▼</button>` : `<button class="mb" data-tedit="${i}">✎</button>`) + '</div>';
        for (let b = 0; b < nb; b++) { const bb = t.bars[b], f = bb && occ(bb); h += `<div class="tp-cell ${b === curB ? 'c' : ''}" data-cell="${i}:${b}"><i class="${f ? 'f' : ''} ${i === S.c.t && b === curB ? 'here' : ''}" style="${f ? 'background:' + t.color : ''}"></i></div>`; }
        h += '</div>';
      });
      h += '</div>' + (STAGE >= 2 ? '<div class="tp-foot"><button id="tpNew">＋ Nova trilha</button></div>' : '');
      p.innerHTML = h; const body = p.querySelector('.tp-body'); body.scrollLeft = sl; body.scrollTop = st;
    }
    function moveTrack(from, to) {
      if (to < 0 || to >= S.tracks.length || to === from) return false;
      snap(); const cur = S.tracks[S.c.t], tr = S.tracks.splice(from, 1)[0]; S.tracks.splice(to, 0, tr);
      S.c.t = S.tracks.indexOf(cur); if (S.sel) S.sel.t = S.c.t; return true;
    }
    $('tlLine').onclick = () => openTP($('tPanel').hidden);
    /* compassos numerados na linha da trilha: arrastar para os lados e tocar para ir */
    let stripKey = '', stripTouched = 0, stripCur = -1, stripDown = false;
    function renderStrip(curB) {
      const tr = T(), el = $('tlStrip'), bad = tr.bars.map((bb, b) => { const is = barIssue(tr, b); return is ? (is.kind === 'short' ? 's' : 'o') : ''; }), key = S.c.t + '|' + tr.color + '|' + tr.bars.map(bb => occ(bb) ? 1 : 0).join('') + '|' + bad.join(',') + '|' + (S.loop.on ? S.loop.a + '-' + S.loop.b : '');
      if (key !== stripKey) { stripKey = key; el.innerHTML = tr.bars.map((bb, b) => `<b data-sb="${b}" class="${occ(bb) ? 'f' : ''}${bad[b] ? ' bad' + bad[b] : ''}${inLoop(b) ? ' lp' : ''}" style="${occ(bb) ? 'background:' + tr.color : ''}">${b + 1}</b>`).join(''); }
      const old = el.querySelector('b.c'); if (old) old.classList.remove('c');
      const c = el.children[curB]; if (!c) return; c.classList.add('c');
      const moved = curB !== stripCur; stripCur = curB;
      if (!stripDown && (moved || Date.now() - stripTouched > 2500)) { const er = el.getBoundingClientRect(), cr = c.getBoundingClientRect(), want = el.scrollLeft + (cr.left - er.left) - er.width / 2 + cr.width / 2; if (Math.abs(el.scrollLeft - want) > 4) el.scrollLeft = want; }
    }
    { const el = $('tlStrip'); let md = null;
      el.addEventListener('touchstart', () => { stripDown = true; stripTouched = Date.now(); }, { passive: true });
      ['touchend', 'touchcancel'].forEach(t => el.addEventListener(t, () => { stripDown = false; stripTouched = Date.now(); }, { passive: true }));
      el.addEventListener('wheel', () => { stripTouched = Date.now(); }, { passive: true });
      el.addEventListener('pointerdown', e => { stripTouched = Date.now(); if (e.pointerType === 'mouse') md = { x: e.clientX, sl: el.scrollLeft, moved: false }; });
      on(window, 'pointermove', e => { if (!md) return; const dx = e.clientX - md.x; if (Math.abs(dx) > 4) md.moved = true; el.scrollLeft = md.sl - dx; stripTouched = Date.now(); });
      on(window, 'pointerup', () => { if (md) { el.dataset.dragged = md.moved ? '1' : ''; md = null; } });
      el.addEventListener('click', e => {
        if (el.dataset.dragged) { el.dataset.dragged = ''; return; }
        const b = e.target.closest('[data-sb]'); if (!b) return; if (S.play) stopPlay(); if (+b.dataset.sb === S.c.b) return barMenu();
        S.c.b = +b.dataset.sb; S.c.i = 0; S.move = false; syncCursorFromBeat(); stripCur = S.c.b; stripTouched = Date.now(); render(); toast('Compasso ' + (S.c.b + 1));
      });
    }
    $('tpBack').onclick = () => openTP(false);
    $('tPanel').addEventListener('click', e => {
      const b = e.target.closest('#tpOrg,#tpClose,#tpNew,[data-tgo],[data-cell],[data-mv],[data-tedit]'); if (!b) return; const d = b.dataset;
      if (b.id === 'tpOrg') { S.tpOrg = !S.tpOrg; return renderTP(); }
      if (b.id === 'tpClose') return openTP(false);
      if (b.id === 'tpNew') { openTP(false); return newTrackGroups(); }
      if (d.tedit != null) { openTP(false); return editTrack(+d.tedit); }
      if (d.mv) { const [i, dir] = d.mv.split(':').map(Number); if (moveTrack(i, i + dir)) { render(); toast(S.tracks[i + dir].name + (dir < 0 ? ' subiu' : ' desceu')); } return; }
      if (d.tgo != null) { const t = +d.tgo; goTrack(t); openTP(false); render(); return toast(T().name); }
      if (d.cell) { const [t, bb] = d.cell.split(':').map(Number); if (!S.tracks[t].bars[bb]) return; goTrack(t); S.c.b = bb; S.c.i = 0; syncCursorFromBeat(); openTP(false); render(); toast(T().name + ' · compasso ' + (bb + 1)); }
    });
    // arrastar pelo ≡ para mudar a ordem
    let drg = null;
    $('tPanel').addEventListener('pointerdown', e => {
      const h = e.target.closest('[data-drag]'); if (!h) return; e.preventDefault();
      const row = h.closest('.tp-row'); drg = { i: +h.dataset.drag, y0: e.clientY, row, rh: row.offsetHeight, id: e.pointerId }; row.classList.add('drag');
      try { h.setPointerCapture(e.pointerId); } catch (er) { /* ok */ }
    });
    $('tPanel').addEventListener('pointermove', e => {
      if (!drg) return; const dy = e.clientY - drg.y0, n = S.tracks.length, to = Math.max(0, Math.min(n - 1, drg.i + Math.round(dy / drg.rh)));
      drg.row.style.transform = `translateY(${dy}px)`;
      $('tPanel').querySelectorAll('.tp-row').forEach(r => { const k = +r.dataset.row; if (k === drg.i) return; let sh = 0; if (to > drg.i && k > drg.i && k <= to) sh = -drg.rh; if (to < drg.i && k < drg.i && k >= to) sh = drg.rh; r.style.transform = sh ? `translateY(${sh}px)` : ''; });
      drg.to = to;
    });
    const endDrag = () => { if (!drg) return; const d = drg; drg = null; if (d.to != null && d.to !== d.i && moveTrack(d.i, d.to)) { render(); toast(S.tracks[d.to].name + ' agora é a ' + (d.to + 1) + 'ª trilha'); } else renderTP(); };
    $('tPanel').addEventListener('pointerup', endDrag); $('tPanel').addEventListener('pointercancel', endDrag);
    function editTrack(i) {
      const t = S.tracks[i]; S.editing = i;
      openBS(`<h3><button class="back" data-back="tracks">‹</button>Trilha</h3><label>Nome</label><input id="fName" maxlength="40" value="${esc(t.name)}"><label>Cor</label>${swatches(t.color)}
        <label>Instrumento</label><div class="li"><div class="t"><b>${esc(progName(t.prog))}</b><small>trocar o timbre: no app, com a mesma lista em grupos da nova trilha</small></div></div>
        ${t.tuning && STAGE >= 2 ? tuningEditor(t) : ''}${t.tuning && STAGE < 2 ? `<label>Afinação</label><div class="li"><div class="t"><b>${t.tuning.map(m => CIF[m % 12]).reverse().join(' ')}</b><small>trocar a afinação: na próxima etapa do editor</small></div></div>` : ''}
        <button class="ok" data-save="${i}">Pronto</button>${STAGE >= 2 ? `<button class="danger" data-del="${i}">Remover esta trilha</button>` : ''}`);
    }
    function tuningEditor(t) {
      const list = TUNINGS[t.kind === 'bass' ? 'bass' : 'gtr'], cur = list.findIndex(x => x[1].join() === t.tuning.join());
      const opts = m0 => { let o = ''; for (let m = 18; m <= 72; m++) o += `<option value="${m}" ${m === m0 ? 'selected' : ''}>${pname(m)}</option>`; return o; };
      return `<label>Afinação</label><select id="fTunPre"><option value="-1">${cur < 0 ? 'Personalizada' : 'Personalizada…'}</option>${list.map((x, k) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${x[0]}</option>`).join('')}</select>
        <div class="tunrow" id="fTun" style="display:grid;grid-template-columns:repeat(${t.tuning.length},1fr);gap:4px;margin-top:6px">${t.tuning.map((m, s) => `<div style="text-align:center;font-size:10.5px;color:var(--mute)">corda ${s + 1}<select data-ts="${s}" style="padding:6px 2px;font-size:13px;text-align:center">${opts(m)}</select></div>`).join('')}</div>
        <div class="seg" id="fTunKeep" style="margin-top:8px"><button data-v="sound" class="on">Manter o som (casas mudam)</button><button data-v="frets">Manter as casas</button></div>
        <p class="hint">"Manter o som" refaz as casas para a música soar igual. "Manter as casas" deixa os números da tablatura e o som muda.</p>`;
    }
    bs.addEventListener('change', e => {
      if (e.target.id === 'fTunPre' && +e.target.value >= 0) { const t = S.tracks[S.editing], tun = TUNINGS[t.kind === 'bass' ? 'bass' : 'gtr'][+e.target.value][1]; const box = $('fTun'); box.style.gridTemplateColumns = `repeat(${tun.length},1fr)`;
        box.innerHTML = tun.map((m, s) => { let o = ''; for (let q = 18; q <= 72; q++) o += `<option value="${q}" ${q === m ? 'selected' : ''}>${pname(q)}</option>`; return `<div style="text-align:center;font-size:10.5px;color:var(--mute)">corda ${s + 1}<select data-ts="${s}" style="padding:6px 2px;font-size:13px;text-align:center">${o}</select></div>`; }).join(''); }
      if (e.target.dataset && e.target.dataset.ts != null) $('fTunPre').value = '-1';
    });
    bs.addEventListener('click', e => { const b = e.target.closest('#fTunKeep [data-v]'); if (!b) return; bs.querySelectorAll('#fTunKeep button').forEach(x => x.classList.toggle('on', x === b)); });
    // troca a afinação; "sound" refaz as casas para soar igual, "frets" mantém os números
    function retune(t, tun, keep) {
      const old = t.tuning; if (old.join() === tun.join()) return 0;
      if (keep === 'frets' && old.length === tun.length) { t.tuning = tun.slice(); if (t._tmode !== 'sound') t._tmode = 'frets'; return 0; }
      t._tmode = 'sound';
      let fail = 0; const keepT = Object.assign({}, t, { tuning: old });
      t.tuning = tun.slice();
      [t.bars].concat((t.vx || []).filter(Boolean)).flat().forEach(bb => (bb || []).forEach(bt => {
        const ns = bt.notes.map(n => ({ n, m: pitchOf(keepT, n) })).sort((a, z) => z.m - a.m); bt.notes = [];
        ns.forEach(({ n, m }) => { const pos = place(t, m, n.s < tun.length ? n.s : null, bt, null, bb); if (!pos) { fail++; return; } delete n.s; delete n.f; Object.assign(n, pos); bt.notes.push(n); });
      }));
      return fail;
    }
    function newTrackGroups() {
      openBS('<h3><button class="back" data-back="tracks">‹</button>Nova trilha · grupo</h3><div class="groups">' + GM.map((g, i) => `<button data-group="${i}">${g[0]}<small>${g[1].slice(0, 2).join(', ')}${g[1].length > 2 ? '…' : ''}</small></button>`).join('') + '</div>');
    }
    function newTrackTimbres(gi) {
      const g = GM[gi];
      openBS(`<h3><button class="back" data-back="groups">‹</button>${g[0]} · timbre</h3><div class="list">` + g[1].map((n, j) => `<div class="li"><div class="t"><b>${n}</b></div><button class="mini" data-hear="${gi * 8 + j}">▶ ouvir</button><button class="mini" data-pick="${gi * 8 + j}">Escolher</button></div>`).join('') + '</div>');
    }
    function newTrackName(prog) {
      const kind = kindOf(prog), used = new Set(S.tracks.map(t => t.color)), col = COLORS.find(c => !used.has(c)) || COLORS[0];
      const strings = kind === 'gtr' || kind === 'bass' ? `<label>Afinação</label><select id="fStr">${TUNINGS[kind].map((x, k) => `<option value="${k}">${x[0]}</option>`).join('')}</select><p class="hint" style="margin-top:4px">Dá para mudar corda por corda depois, no ✎ da trilha.</p>` : '';
      openBS(`<h3><button class="back" data-back="groups">‹</button>Nova trilha</h3><div class="li"><div class="t"><b>${esc(progName(prog))}</b><small>${kind === 'drum' ? 'bateria (teclado de peças)' : kind === 'keys' ? 'partitura (teclado de piano)' : 'tablatura + partitura (teclado de casas)'}</small></div></div>
        <label>Nome</label><input id="fName" maxlength="40" value="${esc(progName(prog))}">${strings}<label>Cor</label>${swatches(col)}<button class="ok" data-create="${prog}">Criar trilha</button>`);
    }
    function songSheet() {
      const s = S.song, f = (k, l, ta) => `<label>${l}</label>${ta ? `<textarea id="s_${k}">${esc(s[k] || '')}</textarea>` : `<input id="s_${k}" value="${esc(s[k] || '')}">`}`;
      openBS('<h3>Ficha da música</h3>' + f('title', 'Título') + f('subtitle', 'Subtítulo') + '<div class="two"><div>' + f('artist', 'Artista') + '</div><div>' + f('album', 'Álbum') + '</div></div>' +
        '<div class="two"><div>' + f('words', 'Letra (autor)') + '</div><div>' + f('music', 'Música (autor)') + '</div></div>' + '<div class="two"><div>' + f('copyright', 'Direitos (©)') + '</div><div>' + f('tab', 'Transcrito por') + '</div></div>' +
        f('instructions', 'Instruções', 1) + f('notice', 'Observações', 1) + `<div class="two"><div><label>Andamento (bpm)</label><input id="s_tempo" type="number" min="30" max="300" value="${s.tempo}"></div><div><label>Tom</label><input disabled value="${NAMES[S.root]} · ${S.scale}"></div></div><button class="ok" data-song="1">Pronto</button>
        <button class="ok" id="saveBtn" style="background:#2c2140;border:1px solid var(--pri2)">💾 Salvar no app agora</button><p class="hint">Salva uma cópia nova dentro do app; o arquivo original não muda. Ao tocar em <b>✓ Concluir</b>, as mudanças também passam para a tela principal.</p>`);
      $('saveBtn').onclick = () => { closeBS(); saveNow(); };
    }
    bs.addEventListener('click', e => {
      const sw = e.target.closest('.sw [data-c]'); if (sw) { bs.querySelectorAll('.sw button').forEach(x => x.classList.toggle('on', x === sw)); return; }
      const b = e.target.closest('[data-go],[data-edit],[data-new],[data-back],[data-group],[data-hear],[data-pick],[data-create],[data-save],[data-del],[data-song],[data-confirm]'); if (!b) return;
      const d = b.dataset;
      if (d.go != null) { goTrack(+d.go); closeBS(); render(); }
      else if (d.edit != null) editTrack(+d.edit);
      else if (d.new) newTrackGroups();
      else if (d.back === 'tracks') tracksSheet();
      else if (d.back === 'groups') newTrackGroups();
      else if (d.group != null) { if (+d.group === 16) newTrackName('drums'); else newTrackTimbres(+d.group); }
      else if (d.hear != null && atHear({ kind: 'keys', prog: +d.hear }, [0, 4, 7, 12].map(iv => ({ d: 8, notes: [{ m: (kindOf(+d.hear) === 'bass' ? 40 : 57) + iv }] })).concat([{ d: 2, notes: [] }]))) { /* tocou com o som do app */ }
      else if (d.hear != null) { const p = +d.hear, k = kindOf(p), c = actx(); [0, 4, 7, 12].forEach((iv, i) => tone((k === 'bass' ? 40 : 57) + iv, c.currentTime + i * 0.18, 0.5, k, p)); }
      else if (d.pick != null) newTrackName(+d.pick);
      else if (d.create != null) {
        const prog = d.create === 'drums' ? 'drums' : +d.create, kind = kindOf(prog), on = bs.querySelector('.sw .on'), str = $('fStr') ? $('fStr').value : null;
        snap();
        const t = { name: $('fName').value.trim() || progName(prog), color: on ? on.dataset.c : COLORS[0], prog, kind, bars: S.tracks[0].bars.map((_, b) => restsFor(capOf(b))) };
        if (kind === 'gtr' || kind === 'bass') { t.tuning = TUNINGS[kind][+str || 0][1].slice(); t.clef = kind === 'bass' ? 'bass' : 'treble'; t.shift = 12; }
        else if (kind === 'keys') { t.clef = [42, 43, 57, 58, 70].includes(prog) ? 'bass' : 'treble'; t.shift = 0; }
        S.tracks.push(t); goTrack(S.tracks.length - 1); S.c.b = 0; S.c.i = 0; closeBS(); render(); toast('Trilha "' + t.name + '" criada');
      }
      else if (d.save != null) {
        const t = S.tracks[+d.save], on = bs.querySelector('.sw .on'); snap(); t.name = $('fName').value.trim() || t.name; if (on) t.color = on.dataset.c;
        let msg = '';
        if (t.tuning && $('fTun')) { const tun = [...bs.querySelectorAll('#fTun [data-ts]')].map(x => +x.value), keep = (bs.querySelector('#fTunKeep .on') || {}).dataset; const before = t.tuning.join(); const fail = retune(t, tun, keep ? keep.v : 'sound'); if (before !== t.tuning.join()) msg = 'Afinação: ' + t.tuning.map(m => CIF[m % 12]).reverse().join(' ') + (fail ? ` — ${fail} nota(s) não couberam` : ''); S.c.s = Math.min(S.c.s, t.tuning.length - 1); }
        closeBS(); render(); if (msg) toast(msg);
      }
      else if (d.del != null) {
        if (S.tracks.length === 1) return toast('A música precisa de pelo menos uma trilha');
        openBS(`<h3>Remover a trilha "${esc(S.tracks[+d.del].name)}"?</h3><p style="color:var(--mute);margin:0 0 6px">As notas dela saem da música. Dá para voltar com <b>Desfazer</b>.</p><button class="danger" data-confirm="${d.del}">Remover</button><button class="ok" data-back="tracks">Cancelar</button>`);
      }
      else if (d.confirm != null) { snap(); const i = +d.confirm; S.tracks.splice(i, 1); goTrack(Math.min(S.c.t > i ? S.c.t - 1 : S.c.t, S.tracks.length - 1)); closeBS(); render(); toast('Trilha removida — Desfazer traz de volta'); }
      else if (d.song) { snap(); for (const k of Object.keys(S.song)) { const el = $('s_' + k); if (el) S.song[k] = k === 'tempo' ? Math.max(30, Math.min(300, +el.value || 100)) : el.value.trim(); } closeBS(); render(); }
    });

    bs.addEventListener('click', e => {
      const b = e.target.closest('[data-beye],[data-bp],[data-bv],[data-bh],[data-bu],[data-br],[data-bplay],[data-bnone],[data-bapply],[data-ht],[data-hoff],[data-trm],[data-tr],[data-trs]'); if (!b) return;
      const d = b.dataset, tr = T();
      if (d.bp != null) { const PR = (S.bdMode === 'wh' ? WPRE : BPRE)[+d.bp]; S.bd = PR[1].slice(); S.bdT = PR[2] ? PR[2].slice() : eqPos(S.bd.length); S.bdSel = null; if (S.bdMode !== 'wh') { bendSheet(); return bendPlay(); } return bendSheet(); }
      if (d.bv != null) { if (S.bd.length >= 8) return toast('Máximo de 8 pontos'); S.bd.push(+d.bv); return bendSheet(); }
      if (d.bh) { if (!S.bd.length) return; S.bd.push(S.bd[S.bd.length - 1]); return bendSheet(); }
      if (d.bu) { S.bd.pop(); return bendSheet(); }
      if (d.br) { S.bd = []; return bendSheet(); }
      if (d.bplay && S.bdMode === 'wh') { const bt = beatTargets().find(b => b.notes.length); if (!bt || !S.bd.length) return; const bd = S.bd.length > 1 ? S.bd : [S.bd[0], S.bd[0]];
        if (atHear(tr, [{ d: 2, notes: JSON.parse(JSON.stringify(bt.notes)), wh: bd.slice() }])) return; bt.notes.forEach(nn => voice(Object.assign(mk(tr, nn, 0, 1.4), { curve: bd.map((v, k) => [k / (bd.length - 1) * 1.4, v / 2]) }), actx().currentTime)); return; }
      if ((d.bnone || d.bapply) && S.bdMode === 'wh') {
        if (d.bapply && !S.bd.length) return toast('Escolha pelo menos um ponto');
        snap(); const bd = S.bd.length > 1 ? S.bd.slice() : [S.bd[0], S.bd[0]];
        beatTargets().forEach(bt => { if (d.bapply) bt.wh = bd.slice(); else delete bt.wh; });
        closeBS(); render(); toast(d.bapply ? 'Alavanca: ' + whLabel(bd) : 'Alavanca retirada'); return;
      }
      if (d.beye) { S.bdEye = !S.bdEye; b.classList.toggle('on', S.bdEye); const pv = $('bprev'), g = $('bgraph'); if (pv) { pv.toggleAttribute('hidden', !S.bdEye); pv.innerHTML = S.bdEye ? bendPreview() : ''; } if (g) g.classList.toggle('eyeoff', S.bdEye); return; }
      if (d.bplay && S.bdMode === 'bend') return bendPlay();
      if (d.bplay) { const tg = targets(); if (!tg.length || !S.bd.length) return; const bd = S.bd.length > 1 ? S.bd : [S.bd[0], S.bd[0]];
        if (atHear(tr, [{ d: 2, notes: [Object.assign(JSON.parse(JSON.stringify(tg[0].n)), { fx: Object.assign({}, tg[0].n.fx, { bend: bd.slice(), tie: 0 }) })] }])) return; voice(Object.assign(mk(tr, tg[0].n, 0, 1.4), { curve: bd.map((v, k) => [k / (bd.length - 1) * 1.4, v / 2]) }), actx().currentTime); return; }
      if (d.bnone || d.bapply) {
        // teclado: a roda entorta todas as notas da batida
        const tg = T().kind === 'keys' ? beatTargets().flatMap(bt => bt.notes.map(n => ({ n, bt }))) : targets(); if (!tg.length) return closeBS();
        if (d.bapply && !S.bd.length) return toast('Escolha pelo menos um ponto');
        snap(); const bd = S.bd.length > 1 ? S.bd.slice() : [S.bd[0], S.bd[0]], bT = S.bd.length > 1 ? S.bdT.slice() : [0, 60], eq = JSON.stringify(bT) === JSON.stringify(eqPos(bd.length));
        tg.forEach(x => { x.n.fx = x.n.fx || {}; if (d.bapply) { x.n.fx.bend = bd.slice(); if (eq) delete x.n.fx.bendT; else x.n.fx.bendT = bT.slice(); } else { delete x.n.fx.bend; delete x.n.fx.bendT; } });
        closeBS(); render(); if (d.bapply) { preview(tr, tg[0].n); toast('Bend: ' + bendLabel(bd)); } return;
      }
      if (d.hoff) { S.hOff = +d.hoff; bs.querySelectorAll('[data-hoff]').forEach(x => x.classList.toggle('on', x === b)); return; }
      if (d.ht != null) {
        const tg = targets(), ring = $('hRing') && $('hRing').checked; S.hRing = !!ring; let bad = 0; snap();
        tg.forEach(x => { const fx = x.n.fx = x.n.fx || {}; if (!d.ht) { delete fx.harm; return; } if (d.ht === 'N' && HARM_N[x.n.f] == null) { bad++; return; } fx.harm = d.ht === 'A' || d.ht === 'T' ? { t: d.ht, o: S.hOff } : { t: d.ht }; if (ring) fx.ring = 1; });
        closeBS(); render(); const ok1 = tg.find(x => x.n.fx.harm); if (ok1) preview(tr, ok1.n);
        toast(!d.ht ? 'Harmônico retirado' : bad ? `${bad} nota(s) fora das casas de harmônico natural (3, 4, 5, 7, 9, 12, 16, 19, 24)` : 'Harmônico ' + HABBR[d.ht]); return;
      }
      if (d.trm) { S.trMode = d.trm; return transposeSheet(); }
      if (d.tr != null) { closeBS(); return transpose(S.trMode, +d.tr, d.trl); }
      if (d.trs != null) { closeBS(); return transpose('semi', +d.trs, '½ tom ' + (+d.trs > 0 ? 'acima' : 'abaixo')); }
    });
    $('pad').addEventListener('click', e => {
      const b = e.target.closest('[data-d]'); if (!b) return; if (S.play) stopPlay();
      const d = b.dataset.d;
      if (S.padMode === 'nav') return d === 'mid' ? editTrack(S.c.t) : nav(d);
      if (S.padMode === 'sel') return selPad(d);
      if (d === 'mid') { if (!S.move && !noteAtCursor()) return nope('Ponha o cursor numa nota para mover'); S.move = !S.move; return render(); }
      noteNav(d);
    });
    $('padMode').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; S.padMode = b.dataset.v; S.move = false; if (S.padMode === 'sel') selFix(); render(); });
    $('selMode').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; S.selMode = b.dataset.v; if (S.sel) { S.sel.anchor = null; S.sel.done = true; } render(); });
    ROOT.querySelectorAll('.undoB').forEach(b => { b.onclick = undo; }); ROOT.querySelectorAll('.redoB').forEach(b => { b.onclick = redo; });
    $('copyBtn').onclick = () => copySel(false); $('cutBtn').onclick = () => copySel(true);
    $('pasteBtn').onclick = () => paste('replace'); $('paste2Btn').onclick = () => paste('replace'); $('pasteMixBtn').onclick = () => paste('mix'); $('pasteMix2Btn').onclick = () => paste('mix');
    $('selDelBtn').onclick = () => { const L = selList(); if (!L.length) return; snap(); L.forEach(([b, i]) => { const bt = T().bars[b][i]; bt.notes = []; delete bt.chord; }); render(); toast('Trecho apagado'); };
    $('selClrBtn').onclick = () => { selClear(); render(); };
    $('trBtn').onclick = () => { if (!targets().length) return nope('Selecione um trecho com notas'); transposeSheet(); };
    $('view').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b || !stringed()) return; S.view = b.dataset.v; S.focus = S.view === 'score' ? 'score' : 'tab'; render(); });
    $('playBtn').addEventListener('contextmenu', e => e.preventDefault());
    $('keyChip').onclick = keySheet; $('infoBtn').onclick = helpSheet;
    $('vChip').onclick = () => setVoice((AV() + 1) % 4);
    $('holdBar').addEventListener('click', e => { const b = e.target.closest('[data-ha],[data-hm]'); if (!b) return; holdAct(b.dataset.ha || b.dataset.hm); });
    /* ---------- segurar meio segundo em qualquer botão = explicação; toque normal = funciona ---------- */
    function tipFor(el) {
      const d = el.dataset, id = el.id, pm = S.padMode;
      const T_ = (icon, title, text, extra) => ({ icon, title, text, extra });
      if (el.closest('#padMode')) return { notes: T_('✎', 'Modo Notas', 'A cruz anda de nota em nota (◀▶) e de corda ou linha em linha (▲▼). O botão do meio liga o <b>mover</b>: a nota do cursor passa a andar junto com as setas.'), nav: T_('⇅', 'Modo Compasso e trilha', 'A cruz troca de compasso (◀▶) e de instrumento (▲▼). O botão do meio abre a edição da trilha (nome, cor, afinação).'), sel: T_('⬚', 'Modo Selecionar', 'Toque no começo e no fim de um trecho (ou em batidas soltas, no modo Salteado). Depois dá para copiar, colar, apagar, transpor ou dar um efeito em tudo de uma vez.') }[d.v];
      if (id === 'playBtn') return T_(S.play ? '■' : '▶', S.play ? 'Tocando' : 'Ouvir', (S.play ? 'Toque para parar: o cursor fica na nota onde a música parou, pronto para editar.' : 'Toca a partir da nota do cursor, com o marcador amarelo andando. Ao parar, o cursor fica onde a música parou.') + '<br>Escolha o que tocar (muda na hora, mesmo tocando):', 'hear');
      if (id === 'undoBtn') return T_('↶', 'Desfazer', `Volta a última mudança. O número mostra quantos passos dá para voltar (agora: <b>${S.hist.length}</b>), até o começo da edição.`, 'undo');
      if (id === 'redoBtn') return T_('↷', 'Refazer', `Refaz o que você desfez (agora: <b>${S.redo.length}</b>). Se você fizer uma mudança nova, o refazer é zerado.`, 'redo');
      if (id === 'delBtn') return T_('⌫', 'Apagar', 'Apaga a nota do cursor. Se não tiver nota na corda do cursor, esvazia a batida inteira (vira pausa).');
      if (id === 'vChip') return T_('V', 'Vozes (como no Guitar Pro)', `Agora: <b>${VN[AV()]}</b>. Cada pauta tem até 4 vozes, cada uma com o seu ritmo e pausas — ex.: o baixo (bordão) segurando enquanto a melodia anda. Toque para trocar: V1 → V2 → V3 → V4. A voz que você edita fica normal; as outras aparecem coloridas (<b style="color:#d1344f">V2</b>, <b style="color:#2e8b57">V3</b>, <b style="color:#0164C9">V4</b>). Hastes: V1/V3 para cima, V2/V4 para baixo. Atalho: na voz 1, toque na bolinha laranja ao lado da nota para segurá-la (vai para a voz 2 sozinha).`);
      if (id === 'keyChip') return T_('♯', 'Tom e escala', `Agora: <b>${NAMES[S.root]} · ${S.scale}</b>${(S.song.keys || []).length > 1 ? ' (' + (S.keyAct === 0 ? 'tom principal' : (S.keyAct + 1) + 'º tom') + ' de ' + S.song.keys.length + ')' : ''}. Colore as teclas (laranja = tônica, roxo = escala, apagado = fora) e guia o mover e o transpor "no tom".`);
      if (id === 'nbBtn') return T_('♪+', 'Nova batida', 'Cria a batida seguinte, logo depois da do cursor, com a mesma duração, e leva o cursor para ela — é só tocar a casa (ou a tecla) em seguida. As pausas do fim do compasso se ajustam sozinhas.');
      if (id === 'infoBtn') return T_('i', 'Ajuda', 'Mostra a lista de todos os ícones. Dica: segure qualquer botão para ver só a explicação dele.');
      if (el.closest('#pad')) {
        if (d.d === 'mid') return pm === 'nav' ? T_('⇅', 'Meio: editar a trilha', 'Abre nome, cor, instrumento e afinação da trilha atual.') : pm === 'sel' ? T_('⬚', 'Meio: marcar', 'Marca ou desmarca a batida do cursor na seleção.') : T_('✥', 'Meio: mover', 'Liga/desliga o mover (fica laranja). Ligado, ▲▼ muda a nota de corda (tab) ou de altura (partitura) e ◀▶ troca a nota de batida.');
        const dir = { up: '▲', down: '▼', left: '◀', right: '▶' }[d.d];
        const txt = pm === 'nav' ? { up: 'Trilha anterior (instrumento de cima).', down: 'Próxima trilha (instrumento de baixo).', left: 'Compasso anterior.', right: 'Próximo compasso.' } : pm === 'sel' ? { up: 'Sobe uma corda/linha.', down: 'Desce uma corda/linha.', left: S.selMode === 'range' ? 'Volta uma batida e ajusta o trecho.' : 'Volta uma batida.', right: S.selMode === 'range' ? 'Avança uma batida e aumenta o trecho.' : 'Avança uma batida.' } : S.move ? { up: 'Sobe a nota (outra corda na tab; mais aguda na partitura).', down: 'Desce a nota.', left: 'Leva a nota para a batida anterior.', right: 'Leva a nota para a próxima batida.' } : { up: 'Cursor uma corda/linha acima.', down: 'Cursor uma corda/linha abaixo.', left: 'Nota anterior.', right: 'Próxima nota (no fim, cria um compasso novo).' };
        return T_(dir, 'Seta ' + dir, txt[d.d]);
      }
      if (el.closest('#tabs') && !kbOk(d.k)) { const t0 = tipFor.base(d.k); return T_(t0.icon, t0.title + ' — indisponível aqui', kbWhy(d.k) + '. ' + t0.text); }
      if (el.closest('#tabs')) return { frets: T_('#', 'Casas', 'Teclado de casas 0 a 24 da corda do cursor. Toque numa casa para pôr a nota; toque de novo na mesma casa para tirar; outra casa troca a nota daquela corda. Para montar um acorde, mude de corda (▲▼) e toque as casas.'), piano: T_('𝄚', 'Piano', 'Teclado de piano em duas oitavas (◀▶ troca a oitava). Cada tecla soma uma nota na batida (acorde); tocar de novo uma nota que já está lá tira. Serve também para guitarra e baixo: a nota vai para uma corda livre.'), drums: T_('◎', 'Bateria', 'As 17 peças da bateria. Em verde, as que tocam na batida; toque para ligar/desligar.'), chords: T_('♬', 'Acordes', 'Escolha a nota e o tipo (maior, menor, com 7…). O acorde entra na batida e o nome aparece em cima da pauta.'), rhythm: T_('♩', 'Ritmo', 'Duração da batida (semibreve até fusa), ponto, tercina, pausa e nova batida.'), fx: T_('〰', 'Efeitos', 'Bend, vibrato, deixar soar, harmônico, slide, tapping, palm mute, alavanca e outros, na nota do cursor ou no trecho selecionado.') }[d.k];
      if (el.closest('#view')) return { tab: T_('Tab', 'Só tablatura', 'Mostra só os números das casas.'), both: T_('⇵', 'Tablatura e partitura', 'Mostra as duas juntas; toque em uma delas para editar ali.'), score: T_('𝄞', 'Só partitura', 'Mostra só as notas na pauta.') }[d.v];
      if (id === 'songBtn') return T_('♫', 'Ficha da música', 'Título, artista, álbum, autores, transcrição, andamento e outros dados, como no Guitar Pro.');
      if (id === 'tlLine') return T_('☰', 'Trilhas', 'Abre a lista de todos os instrumentos com os compassos cheios e vazios. Dá para ir até eles, editar, criar e mudar a ordem.');
      if (id === 'barBtn') return T_('▦', 'Compasso', 'Abre o menu do compasso onde está o cursor: adicionar compassos à esquerda ou à direita (escolha quantos), copiar, colar, limpar e excluir. Também abre tocando no número do compasso atual, lá em cima. Para pôr um compasso no fim, toque no <b>＋</b> roxo à direita do último compasso.');
      if (id === 'addHere') return T_('＋', 'Pôr nota', 'Põe uma nota onde está o cursor (casa 0 na tab, ou a nota da linha na partitura). Na tablatura, é só tocar outra casa para trocar.');
      if (id === 'pasteBtn' || id === 'paste2Btn') return T_('⧉', 'Colar (substituir)', 'Cola a partir do cursor ocupando o mesmo tempo do que foi copiado: o que estiver nesse espaço (pausas ou notas) é trocado; se não couber, continua no compasso seguinte. Funciona em outra trilha também. O colado já fica selecionado.');
      if (id === 'pasteMixBtn' || id === 'pasteMix2Btn') return T_('⧉+', 'Colar combinando', 'Cola sem apagar o que já está: as notas copiadas entram junto (ex.: baixo + solo no violão). Corda ocupada: vai para outra corda livre com a mesma nota; se não houver, troca só a nota daquela corda. Ritmos diferentes viram notas ligadas (soa igual).');
      if (id === 'copyBtn') return T_('⧉', 'Copiar', 'Guarda o trecho selecionado para colar em outro lugar ou em outra trilha.');
      if (id === 'cutBtn') return T_('✂', 'Recortar', 'Copia o trecho e deixa ele vazio (pausas).');
      if (id === 'selDelBtn') return T_('⌫', 'Apagar trecho', 'Esvazia todas as batidas selecionadas.');
      if (id === 'trBtn') return T_('⇅', 'Transpor', 'Sobe ou desce o trecho: ½ tom, terça, quinta, oitava… "No tom" faz a terça certa da escala (segunda guitarra).');
      if (id === 'selClrBtn') return T_('✕', 'Limpar seleção', 'Desmarca tudo.');
      if (el.closest('#selMode')) return d.v === 'range' ? T_('↔', 'Trecho', 'Toque no começo e no fim: tudo entre os dois fica selecionado.') : T_('⁘', 'Salteado', 'Cada toque marca ou desmarca uma batida, uma por uma.');
      const FX = { fxo_bend: ['↗', 'Bend', 'Estica a corda para a nota subir. Monte em passos: sobe 1 tom, desce ½, sobe ¾…'], fxv: ['~', 'Vibrato', 'Cada toque troca: leve → largo → sem vibrato.'], fx_ring: ['┅', 'Deixar soar', 'A nota continua soando por cima das próximas, até a mesma corda ser tocada de novo.'], fxo_harm: ['◇', 'Harmônico', 'Natural, artificial, pinch, tapped ou semi. Som de sino ou o "grito" da guitarra.'], fx_tie: ['⌒', 'Ligada', 'A nota não é tocada de novo: só continua a anterior (e o bend pode emendar).'], fxo_slide: ['/', 'Slide', 'Deslizar o dedo: até a próxima nota, saindo ou entrando de cima/de baixo.'], fx_tap: ['T', 'Tapping', 'Nota tocada batendo o dedo da mão direita no braço.'], fx_hp: ['H/P', 'Hammer / Pull', 'Liga com a próxima nota sem palhetar: martelando (sobe) ou puxando (desce).'], fx_pm: ['PM', 'Palm mute', 'Abafa com a lateral da mão: som curto e "pesado".'], fx_dead: ['x', 'Abafada', 'Nota morta: só o som da palhetada, sem altura.'], fxo_wh: ['⤵', 'Alavanca', 'Mexe em todas as notas da batida: afrouxa (som desce) ou estica.'] };
      const fk = d.fxo ? 'fxo_' + d.fxo : d.fxv ? 'fxv' : d.fx ? 'fx_' + d.fx : null;
      if (fk && FX[fk]) return T_(...FX[fk]);
      if (d.act === 'tup') return T_('³', 'Tercina', 'Três notas no tempo de duas (o "ta-ca-ta"). Aparece um colchete com 3 em cima.');
      if (d.act === 'dot') return T_('•', 'Ponto', 'A nota dura metade a mais (ex.: semínima pontuada = 1 tempo e meio).');
      if (d.act === 'rest') return T_('𝄽', 'Pausa', 'Esvazia a batida: silêncio com a mesma duração.');
      if (d.act === 'addbeat') return T_('＋', 'Nova batida', 'Cria uma batida logo depois do cursor, com a mesma duração.');
      if (d.act === 'delbeat') return T_('－', 'Apagar batida', 'Tira a batida do cursor (ou as selecionadas) do compasso. As batidas seguintes andam para a esquerda e o fim do compasso é completado com pausa.');
      if (el.closest('#holdBar')) return T_('＋', 'Segurar nota (bordão)', 'Como no violão quando o dedo fica no baixo enquanto a melodia anda. <b>＋</b> segura a nota até a próxima batida; <b>−</b> encurta; <b>Soltar</b> devolve a nota para onde estava. <b>Esta nota</b> = só a do cursor; <b>Todas da batida</b> = todas as notas que começam ali seguram juntas. Por baixo, o app põe a nota na <b>voz 2</b> com a duração certa e completa com pausas — o Guitar Pro lê igualzinho.');
      return null;
    }
    tipFor.base = k => ({ frets: { icon: '#', title: 'Casas', text: 'Aparece em guitarra e baixo.' }, piano: { icon: '𝄚', title: 'Piano', text: 'Aparece nos instrumentos com notas.' }, drums: { icon: '◎', title: 'Bateria', text: 'Aparece na trilha de bateria.' }, chords: { icon: '♬', title: 'Acordes', text: 'Aparece nos instrumentos com notas.' }, rhythm: { icon: '♩', title: 'Ritmo', text: '' }, fx: { icon: '〰', title: 'Efeitos', text: 'Aparece nos instrumentos com notas.' } }[k]);
    const tipBg = $('tipBg'); let tipT = 0, tipP = null, tipHolding = false, tipSwallow = 0;
    function showTip(t) {
      try { const sel = window.getSelection(); if (sel) sel.removeAllRanges(); } catch (e) { /* ok */ }
      $('tip').innerHTML = `<div class="ti"><div class="ico">${t.icon}</div><h4>${t.title}</h4></div><p>${t.text}</p>` +
        (t.extra === 'hear' && ((S.play ? S.play.b : S.c.b) > 0 || (S.play ? S.play.i : S.c.i) > 0) ? `<button class="ok" id="tipStart" style="background:#3a2160;border-color:var(--pri2);margin:8px 0 2px">⏮ Voltar ao início da música</button>` : '') +
        (t.extra === 'hear' ? loopHtml() : '') +
        (t.extra === 'hear' ? `<div class="seg" id="tipHear"><button data-v="one" class="${S.hear === 'one' ? 'on' : ''}">Só esta trilha</button><button data-v="all" class="${S.hear === 'all' ? 'on' : ''}">Todas as trilhas</button></div>` : '') +
        (t.extra === 'undo' && S.hist.length > 1 ? `<button class="ok tipall" id="tipUndoAll">↶ Desfazer tudo <small>(${S.hist.length} passos, volta ao início desta edição)</small></button>` : '') +
          (t.extra === 'redo' && S.redo.length > 1 ? `<button class="ok tipall" id="tipRedoAll">↷ Refazer tudo <small>(${S.redo.length} passos)</small></button>` : '') +
          '<button class="ok" id="tipOk">Entendi</button>';
      tipBg.classList.add('show'); if (navigator.vibrate) navigator.vibrate(15);
    }
    const closeTip = () => { tipBg.classList.remove('show'); try { const sel = window.getSelection(); if (sel) sel.removeAllRanges(); } catch (e) { /* ok */ } };
    tipBg.addEventListener('click', e => {
      const h = e.target.closest('#tipHear [data-v]');
      if (h) { tipBg.querySelectorAll('#tipHear button').forEach(x => x.classList.toggle('on', x === h)); setHear(h.dataset.v); return; }
      if (e.target.closest('#tipLoop')) return loopToggle();
      if (e.target.id === 'tipStart') { closeTip(); return fromStart(); }
      { const ua = e.target.closest('#tipUndoAll,#tipRedoAll'); if (ua) { closeTip(); return ua.id === 'tipUndoAll' ? undoAll() : redoAll(); } }
      if (e.target.id === 'tipOk' || e.target === tipBg) closeTip();
    });
    tipBg.addEventListener('change', e => {
      if (e.target.id !== 'lpA' && e.target.id !== 'lpB') return;
      const v = +e.target.value; if (e.target.id === 'lpA') { S.loop.a = v; if (S.loop.b < v) S.loop.b = v; } else { S.loop.b = v; if (S.loop.a > v) S.loop.a = v; }
      $('lpA').value = S.loop.a; $('lpB').value = S.loop.b; toast('Loop: compassos ' + (S.loop.a + 1) + ' a ' + (S.loop.b + 1)); loopChanged();
    });
    const TIPSEL = 'button, #tlLine';
    on(document, 'pointerdown', e => {
      const el = e.target.closest(TIPSEL); if (!el || el.closest('#tip,.bs,#tPanel,#tlStrip')) return;
      clearTimeout(tipT); tipP = { x: e.clientX, y: e.clientY };
      tipT = setTimeout(() => { const t = tipFor(el); if (!t) return; tipHolding = true; showTip(t); }, 500);
    }, true);
    on(document, 'pointermove', e => { if (tipP && Math.hypot(e.clientX - tipP.x, e.clientY - tipP.y) > 10) clearTimeout(tipT); }, true);
    ['pointerup', 'pointercancel'].forEach(t => on(document, t, () => { clearTimeout(tipT); tipP = null; if (tipHolding) { tipHolding = false; tipSwallow = Date.now() + 400; } }, true));
    on(document, 'click', e => { if (Date.now() < tipSwallow) { e.stopPropagation(); e.preventDefault(); tipSwallow = 0; } }, true);   // o clique que vem ao soltar o dedo não aciona nada
    on(document, 'contextmenu', e => { if (e.target.closest(TIPSEL)) e.preventDefault(); });
    $('tabs').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; if (!kbOk(b.dataset.k)) return toast(kbWhy(b.dataset.k)); S.kb = b.dataset.k; render(); });
    $('playBtn').onclick = play; $('delBtn').onclick = del;
    $('songBtn').onclick = () => { if (S.play) stopPlay(); songSheet(); };
    $('addHere').onclick = () => { if (!pitched()) return nope('Na bateria, use o teclado Bateria'); if (S.focus === 'tab' && stringed()) { const n = beat().notes.find(n => n.s === S.c.s); return setFret(n ? n.f : 0); } putPitch(midiOfStep(T(), S.c.step)); };
    bs.addEventListener('change', e => {
      const d = e.target.dataset; if (d.kroot == null && d.kscale == null) return;
      const i = +(d.kroot != null ? d.kroot : d.kscale), ks = songKeys().map(k => Object.assign({}, k));
      if (d.kroot != null) ks[i].root = +e.target.value; else ks[i].scale = e.target.value;
      setKeys(ks); if (i === S.keyAct) useKey(i); else render();
    });
    bs.addEventListener('click', e => {
      const b = e.target.closest('[data-kuse],[data-kdel],[data-kadd]'); if (!b) return; const d = b.dataset, ks = songKeys().map(k => Object.assign({}, k));
      if (d.kuse != null) { useKey(+d.kuse); toast('Teclas no tom: ' + NAMES[S.root] + ' · ' + S.scale); return keySheet(); }
      if (d.kadd) { const a = ks[S.keyAct] || ks[0]; ks.push({ root: a.root, scale: a.scale }); setKeys(ks); return keySheet(); }
      if (d.kdel != null) { const i = +d.kdel; ks.splice(i, 1); setKeys(ks); if (S.keyAct === i) useKey(0); else if (S.keyAct > i) S.keyAct--; render(); return keySheet(); }
    });
    bs.addEventListener('change', e => {
      if (e.target.id === 'root') { S.root = +e.target.value; render(); }
      if (e.target.id === 'scale') { S.scale = e.target.value; render(); }
    });
    bs.addEventListener('click', e => { const b = e.target.closest('#hearSeg [data-v]'); if (!b) return; setHear(b.dataset.v); bs.querySelectorAll('#hearSeg button').forEach(x => x.classList.toggle('on', x === b)); render(); });
    on(document, 'keydown', e => {
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const map = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); return redo(); }
      if ((e.ctrlKey || e.metaKey) && /^[cxv]$/i.test(e.key)) { e.preventDefault(); const k = e.key.toLowerCase(); return k === 'v' ? paste() : copySel(k === 'x'); }
      if (map[e.key]) { e.preventDefault(); e.shiftKey ? nav(map[e.key]) : noteNav(map[e.key]); }
      else if (/^[0-9]$/.test(e.key)) setFret(+e.key);
      else if (e.key === ' ') { e.preventDefault(); play(); }
      else if (e.key === 'Enter') { if (!S.move && !noteAtCursor()) return nope(); S.move = !S.move; render(); }
    });
    on(window, 'resize', render);
    { let done = false; for (let b = 0; b < T().bars.length && !done; b++) T().bars[b].forEach((bt, i) => { if (done || !bt.notes.length) return; S.c.b = b; S.c.i = i; if (T().kind !== 'drum') { if (bt.notes[0].s != null) S.c.s = bt.notes[0].s; S.c.step = stepOf(T(), pitchOf(T(), bt.notes[0])); } done = true; }); if (T().tuning) S.c.s = Math.min(S.c.s, T().tuning.length - 1); }
    render();
    // ---------- concluir / salvar / rascunho ----------
    function changed() { return S.hist.length > 0 || isDirty(S, IMP); }
    function result() { return writeBack(opts.at, opts.baseJson, IMP, S, opts.settings); }
    const sigNow = () => { try { return JSON.stringify([canon(S), S.song]); } catch (e) { return String(Math.random()); } };
    const editDirty = () => isDirty(S, IMP) && sigNow() !== S.savedSig;   // depois de "Salvar" dentro da edição, só conta o que mudou de lá para cá
    function finish(force) {
      if (S.play) stopPlay();
      if (force === true) return finishAs(S.finMode || 'save', S.finName, true);
      if (bg.classList.contains('show') && $('bs').querySelector('[data-fin]')) return closeBS();   // "voltar" com a pergunta aberta: fecha a pergunta
      const dirty = editDirty() || !!(opts.extraDirty && opts.extraDirty());
      if (!dirty) { close(); if (opts.onDone) opts.onDone(null, 'none'); return; }
      if (window.__autoSave) return finishAs('save');   // só testes automáticos antigos
      finSheet();
    }
    function finishAs(mode, name, forced) {
      if (S.play) stopPlay();
      if ((mode === 'save' || mode === 'saveNew') && !forced && newIssues().length) { S.finMode = mode; S.finName = name; return issuesSheet(); }
      let sc = null;
      if (mode !== 'discard' && isDirty(S, IMP)) { try { sc = result(); } catch (e) { console.error(e); toast('Não consegui aplicar: ' + (e.message || e)); return; } }
      close(); if (opts.onDone) opts.onDone(sc, mode, name);
    }
    function finSheet(step) {
      const n = S.hist.length, ext = !!(opts.extraDirty && opts.extraDirty());
      const what = n ? `<b>${n} ${n === 1 ? 'mudança' : 'mudanças'}</b> nesta edição` + (ext ? ' (e a edição guardada que você retomou)' : '') : 'a edição guardada que você retomou';
      if (step === 'discard') return openBS(`<h3>Descartar as alterações?</h3><p class="hint" style="margin-top:0">Você vai perder ${what}. A música volta a ser a última versão salva. <b>Isso não dá para desfazer.</b></p><div class="row3"><button data-fin="back">Voltar</button><button data-fin="discardok" class="fdanger">Descartar</button></div>`);
      if (step === 'new') return openBS(`<h3>Salvar como nova música</h3><p class="hint" style="margin-top:0">A versão salva de antes continua igual. Esta vira <b>outra música</b> (em Minhas edições), para você comparar ou mostrar as duas.</p><label class="finl">Nome da nova versão<input id="finName" maxlength="80" autocomplete="off" value="${esc(opts.newName ? opts.newName() : 'Nova versão')}"></label><div class="row3"><button data-fin="back">Voltar</button><button data-fin="saveNewOk" class="fpri">Salvar como nova</button></div>`);
      openBS(`<h3>Sair da edição</h3><p class="hint" style="margin-top:0">Você tem ${what}. O que fazer com elas?</p><div class="fins">` +
        `<button data-fin="save" class="fin fpri"><b>✓ Salvar</b><small>Substitui a versão salva desta música</small></button>` +
        `<button data-fin="new" class="fin"><b>⧉ Salvar como nova</b><small>Vira outra música; a de antes continua igual</small></button>` +
        `<button data-fin="later" class="fin"><b>↻ Continuar mais tarde</b><small>Não salva agora: a edição fica guardada e você continua quando quiser</small></button>` +
        `<button data-fin="discard" class="fin"><b>✕ Descartar alterações</b><small>Volta para a última versão salva</small></button>` +
        `</div><div class="row3"><button data-fin="cancel" style="flex:1;width:100%;grid-column:1/-1">Continuar editando</button></div>`);
    }
    $('bs').addEventListener('click', e => {
      const b = e.target.closest('[data-fin]'); if (!b) return; const f = b.dataset.fin;
      if (f === 'cancel') return closeBS();
      if (f === 'back') return finSheet();
      if (f === 'discard' || f === 'new') { finSheet(f); if (f === 'new') setTimeout(() => { const i = $('finName'); if (i) { i.focus(); i.select(); } }, 60); return; }
      if (f === 'saveNewOk') { const nm = ($('finName').value || '').trim(); if (!nm) return toast('Dê um nome para a nova versão'); closeBS(); return finishAs('saveNew', nm); }
      if (f === 'discardok') { closeBS(); return finishAs('discard'); }
      closeBS(); finishAs(f);
    });
    async function saveNow() {
      if (S.play) stopPlay();
      let sc; try { sc = result(); } catch (e) { console.error(e); toast('Não consegui preparar para salvar: ' + (e.message || e)); return; }
      if (opts.onSave) { const ok = await opts.onSave(sc); if (ok !== false) S.savedSig = sigNow(); }
    }
    $('doneBtn').onclick = () => finish();
    let draftT = 0; const draftLater = () => { clearTimeout(draftT); draftT = setTimeout(() => { if (opts.onDraft && isDirty(S, IMP)) { try { opts.onDraft(result()); } catch (e) { console.warn('rascunho', e); } } }, 8000); };
    on(document, 'visibilitychange', () => { if (document.hidden && opts.onDraft && isDirty(S, IMP)) { try { opts.onDraft(result()); } catch (e) { /* segue */ } } });
    const _snap = snap; snap = function () { _snap(); draftLater(); };
    function close() { clearTimeout(draftT); if (S.play) stopPlay(); AT.posFn = null; AT.onFinish = null; AC.abort(); WRAP.remove(); OPEN.cur = null; }
    const handle = { S: () => S, G: () => ({ G, W }), api: { play, stopPlay, undo, redo, undoAll, redoAll, finishAs, buildEvents, AT, atLoad, ATS, render, finish, saveNow, result, changed: () => isDirty(S, IMP), close } };
    OPEN.cur = handle;
    return handle;

  }
  root.TabEditor = { open, importScore, writeBack, isDirty, fresh, current: () => OPEN.cur, eng: () => ENG };
})(window);
