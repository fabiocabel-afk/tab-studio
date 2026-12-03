/* Tab Studio — amplificador das guitarras e baixo em destaque.
 * O tocador mistura todos os instrumentos antes de sair, então não dá para pôr um amplificador "no cabo" de uma
 * trilha só. Em vez disso o app monta, no próprio aparelho, um pequeno banco de sons extra que é carregado por cima
 * do banco escolhido (Leve ou Realista) e substitui só estes instrumentos. A matéria-prima são as próprias gravações
 * dos bancos (soundfont/amp-*.bin): com a régua no zero o som é o original, e cada régua só acrescenta.
 *  - Timbre das guitarras distorcidas (overdrive 29 e distorção 30): grave, médio e agudo (±12 dB) sobre as
 *    gravações do próprio banco. (A distorção "de verdade" precisa processar a trilha inteira — notas do acorde
 *    juntas —, então não é feita aqui.)
 *  - Baixo em destaque (32–37): harmônicos (a parte que alto-falante pequeno toca; o ouvido completa o grave),
 *    ataque mais claro, notas mais niveladas e o filtro do instrumento mais aberto, na medida da régua.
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

  /* ---------- guitarra: amplificador de 2 estágios por cima da gravação distorcida original + timbre ---------- */
  function gtrFx(x, sr, o) {
    const a = Math.max(0, Math.min(100, o.gain == null ? 0 : +o.gain)) / 100;
    if (a > 0) {
      let y = up(x); const srs = sr * OS;
      // pedal na frente: aperta o grave (som "seco", sem embolar) e empurra os médios para dentro da válvula
      filt(y, srs, [['hp', 90 + 160 * a, 0.7], ['peak', 800, 0.8, 9 * a]]);
      let pk = 1e-9; for (let i = 0; i < y.length; i++) pk = Math.max(pk, Math.abs(y[i]));
      clip(y, (1 + 30 * Math.pow(a, 1.3)) / pk);                        // 1º estágio: 50% já satura forte; 100% = muito pesado
      filt(y, srs, [['hp', 70, 0.7], ['lp', 9000, 0.7]]);
      clip(y, 1 + 3 * a);                                                // 2º estágio: comprime e segura a nota (sustain)
      y = down(y);
      // caixa do amp: tira o chiado da saturação, um "vale" nos médios-graves e a mordida em 2,5 kHz
      filt(y, sr, [['lp', 7200 - 2400 * a, 0.7], ['peak', 420, 0.9, -4 * a], ['peak', 2500, 1.0, 4 * a], ['peak', 120, 0.9, 3 * a]]);
      x = y;
    }
    // timbre (±12 dB), nas faixas em que a guitarra distorcida tem som: corpo (150 Hz), médio (750 Hz) e brilho (acima de 2,8 kHz)
    return filt(x, sr, [['peak', 150, 0.8, +o.low || 0], ['peak', 750, 0.8, +o.mid || 0], ['highshelf', 2800, 0.7, +o.high || 0]]);
  }

  /* ---------- baixo em destaque ---------- */
  function compress(x, sr, thr, ratio, att, rel) {
    const aa = Math.exp(-1 / (att * sr)), ar = Math.exp(-1 / (rel * sr)); let e = 0;
    for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); e = v > e ? aa * e + (1 - aa) * v : ar * e + (1 - ar) * v; if (e > thr) x[i] *= Math.pow(e / thr, 1 / ratio - 1); }
    return x;
  }
  function bass(x, sr, o) {
    const d = Math.max(0, Math.min(100, o.boost == null ? 0 : +o.boost)) / 100;   // 0 = original
    if (d <= 0) return x;
    filt(x, sr, [['hp', 32, 0.7]]);
    const low = filt(Float64Array.from(x), sr, [['lp', 220, 0.7], ['lp', 220, 0.7]]);
    let y = up(low);
    for (let i = 0; i < y.length; i++) y[i] = Math.tanh(y[i] * 6) - 0.6 * Math.tanh(y[i] * 2);   // só harmônicos
    y = down(y);
    filt(y, sr, [['hp', 180, 0.7], ['hp', 180, 0.7], ['lp', 1800, 0.7], ['peak', 700, 1.0, 2]]);
    let pk = 1e-9; for (let i = 0; i < x.length; i++) pk = Math.max(pk, Math.abs(x[i]));
    const mix = 0.55 * d * pk;
    for (let i = 0; i < x.length; i++) x[i] += (y[i] || 0) * mix;
    filt(x, sr, [['peak', 900, 1.1, 4.5 * d], ['peak', 2500, 1.4, 3 * d], ['lowshelf', 90, 0.7, -2 * d]]);
    return compress(x, sr, 0.25, 1 + 2.5 * d, 0.004, 0.12);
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
  // mesmo volume da gravação original (a régua muda o timbre, não o volume; o volume extra do baixo vem do mixer)
  function rmsHead(y, sr) { const n = Math.min(y.length, Math.round(sr * 0.6)); let e = 0; for (let i = 0; i < n; i++) e += y[i] * y[i]; return Math.sqrt(e / Math.max(1, n)); }
  function match(y, sr, ref) {
    let pk = 1e-9; for (let i = 0; i < y.length; i++) pk = Math.max(pk, Math.abs(y[i]));
    const g = Math.min(ref / (rmsHead(y, sr) + 1e-12), 0.99 / pk);
    for (let i = 0; i < y.length; i++) y[i] *= g;
    return y;
  }

  /* ---------- leitura do banco-fonte ---------- */
  function readSrc(u8) {
    const tag = String.fromCharCode.apply(null, u8.subarray(0, 6));
    if (tag !== 'TSAMP2') throw new Error('arquivo do amplificador inválido');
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
      shv.setUint32(o + 36, s.rate, true); shdr[o + 40] = s.key; shv.setInt8(o + 41, s.corr); shv.setUint16(o + 42, s.link >= 0 ? s.link : 0, true); shv.setUint16(o + 44, s.link >= 0 ? s.typ : 1, true);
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
  // régua no zero = original (nada a trocar)
  const gtrActive = o => !!o.gtr && (+o.gain > 0 || !!+o.low || !!+o.mid || !!+o.high);
  const bassActive = o => !!o.bass && +o.boost > 0;
  /** packs: { gtr: bytes (amp-gtr.bin), bass: bytes (amp-bass-<banco>.bin) } (só os necessários)
      opts: { gtr, bass, gain, low, mid, high, boost }; bank: 'lite' | 'real'
      → Uint8Array (SF2), ou null quando não há nada a trocar (o som é o do banco). */
  function build(packs, opts, bank) {
    opts = opts || {};
    const G = gtrActive(opts), B = bassActive(opts);
    if (!G && !B) return null;
    const outS = [], outI = [], outP = [];
    let src = null, mapS = null, mapI = null;
    const pcmOf = s => { const d = new Float64Array(s.len); for (let i = 0; i < s.len; i++) d[i] = src.pcm[s.off + i] / 32768; return d; };
    function sample(idx, tag, fn) {
      const key = idx + tag; if (mapS.has(key)) return mapS.get(key);
      const s = src.samples[idx], orig = pcmOf(s), ref = rmsHead(orig, s.rate);
      const r = looped(orig, s, x => fn(x, s.rate));
      match(r.y, s.rate, ref);
      const pcm = new Int16Array(r.y.length); for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(r.y[i] * 32767)));
      outS.push({ name: (s.name.slice(0, 14) + '-' + tag).slice(0, 19), rate: s.rate, key: s.key, corr: s.corr, ls: r.ls, le: r.le, pcm, typ: s.typ, srcLink: s.link, tag });
      mapS.set(key, outS.length - 1); return outS.length - 1;
    }
    function inst(ii, tag, fn, gen) {
      const key = ii + tag; if (mapI.has(key)) return mapI.get(key);
      const I = src.insts[ii];
      outI.push({ name: (I.name.slice(0, 14) + '-' + tag).slice(0, 19), zones: I.zones.map(([g, m]) => [g.map(([o, a]) => [o, o === 53 ? sample(a, tag, fn) : gen ? gen(o, a) : a]), m]) });
      mapI.set(key, outI.length - 1); return outI.length - 1;
    }
    function preset(P, tag, fn, gen) {
      outP.push({ name: P.name.slice(0, 16) + ' +', prog: P.prog, zones: P.zones.map(([g, m]) => [g.map(([o, a]) => [o, o === 41 ? inst(a, tag, fn, gen) : a]), m]) });
    }
    // cada pacote tem a sua numeração de amostras/instrumentos: processa um de cada vez
    function each(bytes, fn) {
      src = readSrc(bytes); mapS = new Map(); mapI = new Map(); const s0 = outS.length;
      for (const P of src.presets) fn(P);
      // par estéreo: aponta para a amostra processada do outro lado (do mesmo pacote)
      for (const s of outS.slice(s0)) { const j = s.srcLink >= 0 ? mapS.get(s.srcLink + s.tag) : undefined; s.link = j === undefined ? -1 : j; if (s.link < 0) s.typ = 1; }
    }
    if (G) { if (!packs.gtr) throw new Error('faltou o pacote das guitarras'); each(packs.gtr, P => { if (P.prog === 29 || P.prog === 30) preset(P, 'g', (x, sr) => gtrFx(x, sr, opts)); }); }
    if (B) {
      if (!packs.bass) throw new Error('faltou o pacote dos baixos');
      const d = Math.min(100, +opts.boost) / 100;
      // abre o filtro do instrumento (deixa passar os harmônicos), na medida da régua
      each(packs.bass, P => { if (P.prog >= 32 && P.prog <= 37) preset(P, 'b', (x, sr) => bass(x, sr, opts), (o, a) => o === 8 ? Math.min(13500, a + Math.round(2400 * d)) : a); });
    }
    return writeSf2('TabStudio amp', outP, outI, outS);
  }
  root.TabAmp = { build, gtrActive, bassActive, _gtr: gtrFx, _bass: bass };
})(typeof window !== 'undefined' ? window : globalThis);
