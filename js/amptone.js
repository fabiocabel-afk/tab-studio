/* Tab Studio — amplificador das guitarras e baixo em destaque.
 * O tocador mistura todos os instrumentos antes de sair, então não dá para pôr um amplificador "no cabo" de uma
 * trilha só. Em vez disso o app monta, no próprio aparelho, um pequeno banco de sons extra que é carregado por cima
 * do banco escolhido (Leve ou Realista) e substitui só estes instrumentos:
 *  - Guitarras com amplificador: a guitarra limpa (gravações do GeneralUser GS) passa por pedal + amplificador
 *    (2 estágios de válvula, com sobreamostragem para não chiar) + caixa 4x12 e vira o "Overdrive" (programa 29,
 *    crunch) e a "Distorção" (programa 30, alto ganho). Regulagem: ganho, grave, médio e agudo.
 *  - Baixo em destaque: o baixo ganha harmônicos (a parte que alto-falante pequeno toca; o ouvido completa o grave),
 *    ataque mais claro e notas mais niveladas. Regulagem: quanto ele se destaca.
 * A matéria-prima vem de soundfont/amp-src.bin (PCM das gravações originais + a estrutura dos instrumentos).
 * Tudo é refeito em cerca de 1 s quando a regulagem muda. */
(function (root) {
  'use strict';
  const OS = 4;                                          // sobreamostragem na distorção

  /* ---------- filtros (biquad, fórmulas do "Audio EQ Cookbook") ---------- */
  function coef(kind, f, sr, q, db) {
    q = q || 0.707; db = db || 0;
    const A = Math.pow(10, db / 40), w = 2 * Math.PI * Math.min(f, sr * 0.49) / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q);
    let b0, b1, b2, a0, a1, a2;
    if (kind === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (kind === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (kind === 'peak') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
    else {
      const sq = 2 * Math.sqrt(A) * al;
      if (kind === 'lowshelf') { b0 = A * ((A + 1) - (A - 1) * c + sq); b1 = 2 * A * ((A - 1) - (A + 1) * c); b2 = A * ((A + 1) - (A - 1) * c - sq); a0 = (A + 1) + (A - 1) * c + sq; a1 = -2 * ((A - 1) + (A + 1) * c); a2 = (A + 1) + (A - 1) * c - sq; }
      else { b0 = A * ((A + 1) + (A - 1) * c + sq); b1 = -2 * A * ((A - 1) + (A + 1) * c); b2 = A * ((A + 1) + (A - 1) * c - sq); a0 = (A + 1) - (A - 1) * c + sq; a1 = 2 * ((A - 1) - (A + 1) * c); a2 = (A + 1) - (A - 1) * c - sq; }
    }
    return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  }
  function filt(x, sr, stages) {
    for (const st of stages) {
      if ((st[0] === 'peak' || st[0].endsWith('shelf')) && !st[3]) continue;   // 0 dB: nada a fazer
      const [b0, b1, b2, a1, a2] = coef(st[0], st[1], sr, st[2], st[3]);
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; }
    }
    return x;
  }
  /* ---------- sobreamostragem 4x (FIR janelado) ---------- */
  const TAPS = (() => {
    const N = 96, h = new Float64Array(N), fc = 0.5 / OS * 0.92; let s = 0;
    for (let i = 0; i < N; i++) { const t = i - (N - 1) / 2, sinc = t === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * t) / (Math.PI * t), w = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (N - 1)); h[i] = sinc * w; s += h[i]; }
    for (let i = 0; i < N; i++) h[i] /= s;
    return h;
  })();
  function up(x) {
    const N = TAPS.length, d = (N - 1) / 2 | 0, y = new Float64Array(x.length * OS);
    for (let n = 0; n < y.length; n++) {
      let acc = 0; const m = n + d;
      // só as amostras não-nulas da sequência "com zeros" contribuem
      for (let k = m % OS; k < N; k += OS) { const j = (m - k) / OS; if (j >= 0 && j < x.length) acc += TAPS[k] * x[j]; }
      y[n] = acc * OS;
    }
    return y;
  }
  function down(y) {
    const N = TAPS.length, d = (N - 1) / 2 | 0, x = new Float64Array(Math.floor(y.length / OS));
    for (let n = 0; n < x.length; n++) { let acc = 0; const m = n * OS + d; for (let k = 0; k < N; k++) { const j = m - k; if (j >= 0 && j < y.length) acc += TAPS[k] * y[j]; } x[n] = acc; }
    return x;
  }
  // válvula: o lado positivo satura mais macio que o negativo (harmônicos pares, som "quente")
  function clip(y, k) { for (let i = 0; i < y.length; i++) { const v = y[i] * k; y[i] = v >= 0 ? Math.tanh(v) : Math.tanh(v * 1.25) / 1.12; } return y; }

  /* ---------- guitarra: pedal + amp + caixa ---------- */
  const AMPS = {
    od: { pre: [['hp', 180, 0.7], ['peak', 750, 0.8, 6]], g1: 9, g2: 2.2, tone: [['peak', 120, 0.9, 1.5], ['peak', 800, 0.8, 2], ['highshelf', 3000, 0.7, 1]] },
    ds: { pre: [['hp', 140, 0.7], ['peak', 900, 0.7, 7], ['lp', 6000, 0.7]], g1: 40, g2: 4.5, tone: [['peak', 90, 0.9, 3], ['peak', 500, 0.8, -4.5], ['peak', 1800, 1.0, 2], ['highshelf', 3500, 0.7, 2]] }
  };
  function cab(x, sr) {
    return filt(x, sr, [['hp', 75, 0.8], ['peak', 110, 1.2, 3.5], ['peak', 400, 1.0, -3], ['peak', 1600, 1.4, 1.5], ['peak', 2600, 2.0, 3.0], ['lp', 5200, 0.9], ['lp', 6200, 0.7], ['peak', 8000, 2, -8]]);
  }
  function amp(x, sr, kind, o) {
    const P = AMPS[kind], g = Math.pow(2, ((o.gain == null ? 50 : o.gain) - 50) / 25);  // ganho: 0 = 1/4, 50 = normal, 100 = 4x
    let y = up(x); const srs = sr * OS;
    filt(y, srs, P.pre); clip(y, P.g1 * g);
    filt(y, srs, [['hp', 60, 0.7], ['lp', 9000, 0.7]]);
    clip(y, P.g2 * Math.sqrt(g));
    y = down(y);
    filt(y, sr, P.tone);
    filt(y, sr, [['lowshelf', 120, 0.7, +o.low || 0], ['peak', 750, 0.8, +o.mid || 0], ['highshelf', 2800, 0.7, +o.high || 0]]);
    return cab(y, sr);
  }

  /* ---------- baixo em destaque ---------- */
  function compress(x, sr, thr, ratio, att, rel) {
    const aa = Math.exp(-1 / (att * sr)), ar = Math.exp(-1 / (rel * sr)); let e = 0;
    for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); e = v > e ? aa * e + (1 - aa) * v : ar * e + (1 - ar) * v; if (e > thr) x[i] *= Math.pow(e / thr, 1 / ratio - 1); }
    return x;
  }
  function bass(x, sr, o) {
    const d = (o.boost == null ? 60 : o.boost) / 60;                  // 60 = regulagem padrão
    filt(x, sr, [['hp', 32, 0.7]]);
    const low = filt(Float64Array.from(x), sr, [['lp', 220, 0.7], ['lp', 220, 0.7]]);
    let y = up(low);
    for (let i = 0; i < y.length; i++) y[i] = Math.tanh(y[i] * 6) - 0.6 * Math.tanh(y[i] * 2);   // só harmônicos
    y = down(y);
    filt(y, sr, [['hp', 180, 0.7], ['hp', 180, 0.7], ['lp', 1800, 0.7], ['peak', 700, 1.0, 2]]);
    let pk = 1e-9; for (let i = 0; i < x.length; i++) pk = Math.max(pk, Math.abs(x[i]));
    const mix = 0.55 * d * pk;
    for (let i = 0; i < x.length; i++) x[i] += (y[i] || 0) * mix;
    filt(x, sr, [['peak', 900, 1.1, 4.5 * d], ['peak', 2500, 1.4, 3 * d], ['lowshelf', 90, 0.7, -2 * Math.min(1, d)]]);
    return compress(x, sr, 0.25, 1 + 2.5 * Math.min(1.4, d), 0.004, 0.12);
  }

  /* ---------- loop sem estalo: estende o loop, processa e usa uma repetição já "assentada" ---------- */
  function looped(data, h, fn) {
    const ls = h.ls, le = h.le, L = le - ls;
    if (!(ls >= 0 && le <= data.length && L >= 8)) { const y = fn(Float64Array.from(data)); return { y, ls: 0, le: y.length - 1 }; }
    const reps = Math.max(6, Math.ceil(h.rate * 0.25 / L) + 3);        // pelo menos ~250 ms de loop para os filtros assentarem
    const ext = new Float64Array(le + L * reps);
    ext.set(data.subarray(0, le));
    for (let r = 0; r < reps; r++) ext.set(data.subarray(ls, le), le + r * L);
    const y = fn(ext), k = reps - 2, a = le + (k - 1) * L, b = le + k * L;
    return { y: y.subarray(0, Math.min(y.length, b + 64)), ls: a, le: b };
  }
  // volume parecido entre gravações e entre regulagens (o ganho não "aumenta o volume", só a saturação)
  function level(y, sr, target) {
    const n = Math.min(y.length, Math.round(sr * 0.6)); let e = 0, pk = 1e-9;
    for (let i = 0; i < n; i++) e += y[i] * y[i];
    for (let i = 0; i < y.length; i++) pk = Math.max(pk, Math.abs(y[i]));
    const g = Math.min(target / (Math.sqrt(e / Math.max(1, n)) + 1e-9), 0.97 / pk);
    for (let i = 0; i < y.length; i++) y[i] *= g;
    return y;
  }

  /* ---------- leitura do banco-fonte ---------- */
  function readSrc(u8) {
    const tag = String.fromCharCode.apply(null, u8.subarray(0, 6));
    if (tag !== 'TSAMP1') throw new Error('arquivo do amplificador inválido');
    const n = new DataView(u8.buffer, u8.byteOffset + 6, 4).getUint32(0, true);
    const meta = JSON.parse(new TextDecoder().decode(u8.subarray(10, 10 + n)));
    const base = u8.byteOffset + 10 + n;
    const pcm = base % 2 === 0 ? new Int16Array(u8.buffer, base, (u8.byteLength - 10 - n) >> 1) : new Int16Array(u8.slice(10 + n).buffer);
    meta.pcm = pcm;
    return meta;
  }

  /* ---------- gravação do banco extra (SF2) ---------- */
  function writeSf2(name, presets, insts, samples) {
    const chunks = [];
    const str = (s, n) => { const b = new Uint8Array(n); for (let i = 0; i < Math.min(s.length, n - 1); i++) b[i] = s.charCodeAt(i) & 0x7f; return b; };
    let smplLen = 0; for (const s of samples) smplLen += (s.pcm.length + 46) * 2;
    const smpl = new Uint8Array(smplLen), sv = new DataView(smpl.buffer); let so = 0;
    const shdr = new Uint8Array((samples.length + 1) * 46), shv = new DataView(shdr.buffer);
    samples.forEach((s, i) => {
      const st = so / 2;
      for (let k = 0; k < s.pcm.length; k++) sv.setInt16(so + k * 2, s.pcm[k], true);
      so += (s.pcm.length + 46) * 2;
      const o = i * 46; shdr.set(str(s.name, 20), o);
      shv.setUint32(o + 20, st, true); shv.setUint32(o + 24, st + s.pcm.length, true); shv.setUint32(o + 28, st + s.ls, true); shv.setUint32(o + 32, st + s.le, true);
      shv.setUint32(o + 36, s.rate, true); shdr[o + 40] = s.key; shv.setInt8(o + 41, s.corr); shv.setUint16(o + 42, 0, true); shv.setUint16(o + 44, 1, true);
    });
    shdr.set(str('EOS', 20), samples.length * 46);
    function zones(list) {      // list: [zones]; zone = [gens, mods]
      let nb = 1, ng = 1, nm = 1; for (const zl of list) for (const z of zl) { nb++; ng += z[0].length; nm += z[1].length; }
      const bag = new DataView(new ArrayBuffer(nb * 4)), gen = new DataView(new ArrayBuffer(ng * 4)), mod = new DataView(new ArrayBuffer(nm * 10)), starts = [];
      let b = 0, g = 0, m = 0;
      for (const zl of list) {
        starts.push(b);
        for (const z of zl) {
          bag.setUint16(b * 4, g, true); bag.setUint16(b * 4 + 2, m, true); b++;
          for (const [op, amt] of z[0]) { gen.setUint16(g * 4, op, true); gen.setUint16(g * 4 + 2, amt & 0xffff, true); g++; }
          for (const mm of z[1]) { mod.setUint16(m * 10, mm[0], true); mod.setUint16(m * 10 + 2, mm[1], true); mod.setInt16(m * 10 + 4, mm[2], true); mod.setUint16(m * 10 + 6, mm[3], true); mod.setUint16(m * 10 + 8, mm[4], true); m++; }
        }
      }
      bag.setUint16(b * 4, g, true); bag.setUint16(b * 4 + 2, m, true);
      return { starts, n: b, bag: new Uint8Array(bag.buffer), gen: new Uint8Array(gen.buffer), mod: new Uint8Array(mod.buffer) };
    }
    const I = zones(insts.map(x => x.zones)), P = zones(presets.map(x => x.zones));
    const inst = new Uint8Array((insts.length + 1) * 22), iv = new DataView(inst.buffer);
    insts.forEach((x, i) => { inst.set(str(x.name, 20), i * 22); iv.setUint16(i * 22 + 20, I.starts[i], true); });
    inst.set(str('EOI', 20), insts.length * 22); iv.setUint16(insts.length * 22 + 20, I.n, true);
    const phdr = new Uint8Array((presets.length + 1) * 38), pv = new DataView(phdr.buffer);
    presets.forEach((x, i) => { const o = i * 38; phdr.set(str(x.name, 20), o); pv.setUint16(o + 20, x.prog, true); pv.setUint16(o + 22, 0, true); pv.setUint16(o + 24, P.starts[i], true); });
    phdr.set(str('EOP', 20), presets.length * 38); pv.setUint16(presets.length * 38 + 24, P.n, true);
    const ck = (id, data) => { const h = new Uint8Array(8); h.set(str(id, 5).subarray(0, 4)); new DataView(h.buffer).setUint32(4, data.length, true); return [h, data, data.length & 1 ? new Uint8Array(1) : new Uint8Array(0)]; };
    const cat = parts => { let n = 0; parts.forEach(p => { n += p.length; }); const o = new Uint8Array(n); let k = 0; parts.forEach(p => { o.set(p, k); k += p.length; }); return o; };
    const list = (type, parts) => cat(ck('LIST', cat([str(type, 5).subarray(0, 4)].concat(parts))));
    const ifil = new Uint8Array([2, 0, 1, 0]);
    const nm = str(name, name.length + 2 + (name.length & 1));
    const info = list('INFO', [].concat(ck('ifil', ifil), ck('isng', str('EMU8000', 8)), ck('INAM', nm)));
    const sdta = list('sdta', ck('smpl', smpl));
    const pdta = list('pdta', [].concat(ck('phdr', phdr), ck('pbag', P.bag), ck('pmod', P.mod), ck('pgen', P.gen), ck('inst', inst), ck('ibag', I.bag), ck('imod', I.mod), ck('igen', I.gen), ck('shdr', shdr)));
    const body = cat([str('sfbk', 5).subarray(0, 4), info, sdta, pdta]);
    const head = new Uint8Array(8); head.set(str('RIFF', 5).subarray(0, 4)); new DataView(head.buffer).setUint32(4, body.length, true);
    return cat([head, body]);
  }

  /* ---------- montagem ---------- */
  const GTR_TARGET = 0.22, BASS_TARGET = 0.2;
  /** opts: { gtr, bass, gain, low, mid, high, boost, attG } → Uint8Array (SF2) ou null se nada ligado */
  function build(srcBytes, opts) {
    opts = opts || {};
    if (!opts.gtr && !opts.bass) return null;
    const src = readSrc(srcBytes);
    const outS = [], outI = [], outP = [];
    const cacheS = new Map(), cacheI = new Map();
    const pcmOf = s => { const d = new Float64Array(s.len); for (let i = 0; i < s.len; i++) d[i] = src.pcm[s.off + i] / 32768; return d; };
    function sample(idx, tag, fn, target) {
      const key = idx + tag; if (cacheS.has(key)) return cacheS.get(key);
      const s = src.samples[idx], r = looped(pcmOf(s), s, x => fn(x, s.rate));
      level(r.y, s.rate, target);
      const pcm = new Int16Array(r.y.length); for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(r.y[i] * 32767)));
      outS.push({ name: (s.name.slice(0, 14) + '-' + tag).slice(0, 19), rate: s.rate, key: s.key, corr: s.corr, ls: r.ls, le: r.le, pcm });
      cacheS.set(key, outS.length - 1); return outS.length - 1;
    }
    function inst(ii, tag, fn, target) {
      const key = ii + tag; if (cacheI.has(key)) return cacheI.get(key);
      const I = src.insts[ii];
      outI.push({ name: (I.name.slice(0, 14) + '-' + tag).slice(0, 19), zones: I.zones.map(([g, m]) => [g.map(([o, a]) => [o, o === 53 ? sample(a, tag, fn, target) : a]), m]) });
      cacheI.set(key, outI.length - 1); return outI.length - 1;
    }
    function preset(srcProg, prog, name, tag, fn, target, att) {
      const P = src.presets.find(p => p.prog === srcProg); if (!P) return;
      const zones = P.zones.map(([g, m]) => {
        const g2 = g.filter(([o]) => o !== 48).map(([o, a]) => [o, o === 41 ? inst(a, tag, fn, target) : a]);
        // atenuação da zona (casa o volume com o banco escolhido); vai antes do gerador de instrumento (regra do SF2)
        const old = g.find(([o]) => o === 48), tot = (att || 0) + (old ? old[1] : 0);
        if (g2.some(([o]) => o === 41) && tot > 0) { const at = g2.findIndex(([o]) => o === 41); g2.splice(at, 0, [48, Math.max(0, Math.min(1440, Math.round(tot)))]); }
        return [g2, m];
      });
      outP.push({ name, prog, zones });
    }
    if (opts.gtr) {
      preset(27, 29, 'Overdrive (amp)', 'od', (x, sr) => amp(x, sr, 'od', opts), GTR_TARGET, opts.attG || 0);
      preset(27, 30, 'Distorcao (amp)', 'ds', (x, sr) => amp(x, sr, 'ds', opts), GTR_TARGET, opts.attG || 0);
    }
    if (opts.bass) for (let p = 32; p <= 37; p++) preset(p, p, 'Baixo ' + p + ' +', 'bb', (x, sr) => bass(x, sr, opts), BASS_TARGET, 0);
    return writeSf2('TabStudio amp', outP, outI, outS);
  }
  root.TabAmp = { build, _amp: amp, _bass: bass };
})(typeof window !== 'undefined' ? window : globalThis);
