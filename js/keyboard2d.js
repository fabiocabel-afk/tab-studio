/* Tab Studio — teclado 2D (canvas).
 * Modos: faixa tocada (só as teclas que vêm a seguir), duas mãos (janela de ~10 teclas
 * brancas para cada mão; quando as mãos se aproximam, uma janela só de 20), teclado inteiro e cascata (as notas descem até as teclas).
 * Referência: só os Dós (C3, C4…). */
import { LOW, HIGH, WHITE_COUNT, isBlack, noteName, whiteIndex, whiteToMidi, clampPitch, HandTracker, HAND_COLORS } from './pianokeys.js';

const HAND_SPAN = 10;      // teclas brancas que uma mão alcança com conforto (≈ uma décima)
const RANGE_MIN = 15;      // mínimo de teclas brancas no modo faixa

/* cascata: cores dos selos do teclado (Dó vermelho, Ré laranja, Mi amarelo, Fá verde, Sol azul escuro,
 * Lá azul claro, Si roxo). Teclas pretas não têm selo: usam a cor da branca de baixo, listrada. */
export const NOTE_COLORS = ['#E53935', '#F57C00', '#FDD835', '#43A047', '#1565C0', '#64B5F6', '#8E24AA'];
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'], SOLFA = ['Dó', 'Ré', 'Mi', 'Fá', 'Sol', 'Lá', 'Si'];
const NAT_PC = [0, 2, 4, 5, 7, 9, 11];
const ONE_COLOR = '#a868e0';   // "uma cor só": roxo da identidade, clareado para o fundo escuro
/* cascata: as mesmas cores dos selos, mais vivas para saltar no fundo preto */
export const VIVID = ['#FF4141', '#FF8C1A', '#FFE135', '#3DDC5A', '#2E6CFF', '#5CC8FF', '#B556F2'];
function hex3(h) { return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); }
function toHex(c) { return '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
/* sustenido: mistura das duas brancas vizinhas, num tom mais escuro (cor lisa: não "anda" como listra) */
export function sharpMix(a, b) { const A = hex3(a), B = hex3(b); return toHex(A.map((v, i) => (v + B[i]) / 2 * 0.72)); }
const LABEL_DIM = '#8f889d';   // nome ainda caindo: mais apagado; fica branco quando encosta no teclado
/* tecla branca acesa: a mesma cor, mais fraca (o branco da tecla clareia a cor) */
export function keyTint(hex) { const A = hex3(hex), B = hex3('#f4f1ea'); return toHex(A.map((v, i) => v * 0.62 + B[i] * 0.38)); }
function lightBg(hex) { const [r, g, b] = hex3(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.55; }
export const CASCADE_DEFAULTS = { colors: 'seal', seals: true, names: true, legend: false, fall: 3 };
function natOf(m) { const pc = ((m % 12) + 12) % 12; let i = NAT_PC.indexOf(pc); const sharp = i < 0; if (sharp) i = NAT_PC.indexOf(pc - 1); return { i, sharp }; }
function shade(hex, k) { return toHex(hex3(hex).map(c => c * (1 - k))); }

export class Keyboard2D {
  constructor(canvas, opts) {
    this.canvas = canvas; this.opts = opts || {};
    this.g = canvas.getContext('2d');
    this.view = 'range';
    this.keys = new Map();
    this.hands = new HandTracker();
    this.win = { range: { s: whiteIndex(48), c: 22, gs: whiteIndex(48), gc: 22 }, L: { s: whiteIndex(43), gs: whiteIndex(43) }, R: { s: whiteIndex(60), gs: whiteIndex(60) }, M: { s: whiteIndex(43), gs: whiteIndex(43) } };
    this.merged = false; this.mergeK = 0;   // duas mãos: janelas unidas quando as mãos se aproximam
    this.visible = true; this.dirty = true;
    this.copts = Object.assign({}, CASCADE_DEFAULTS);
    this.clk = { tick: 0, t: performance.now(), playing: false, tpms: 0.8 }; this.shown = 0;
    this.tlFn = null; this.tl = null;
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas.parentElement || canvas);
    this.resize();
    this._loop = this._loop.bind(this); this._last = performance.now();
    requestAnimationFrame(this._loop);
  }
  setView(v) { this.view = ['range', 'hands', 'full', 'cascade'].includes(v) ? v : 'range'; this.dirty = true; }
  /** ajustes próprios de uma visão (o botão de engrenagem só aparece quando a visão tem algum) */
  optionsFor(view) {
    if (view !== 'cascade') return [];
    return [
      { key: 'fall', label: 'Velocidade da queda', type: 'seg', hint: 'Quantos segundos de música aparecem acima das teclas (mais segundos = notas mais juntinhas)', choices: [[2, '2 s'], [3, '3 s'], [4, '4 s'], [6, '6 s']] },
      { key: 'colors', label: 'Cores', type: 'seg', choices: [['seal', 'Selos do teclado'], ['one', 'Uma cor só']] },
      { key: 'seals', label: 'Selos nas teclas', type: 'check', hint: 'Bolinha colorida em cada tecla branca, como os selos do seu teclado' },
      { key: 'names', label: 'Nome dentro da nota', type: 'check' },
      { key: 'legend', label: 'Legenda das cores', type: 'check' }
    ];
  }
  setOptions(o) { Object.assign(this.copts, CASCADE_DEFAULTS, o || {}); this.dirty = true; }
  /** cascata: fn() devolve { notes:[{pitch,s,e}], bars:[{tick,n}] } em ticks do player (já com repetições) */
  setTimeline(fn) { this.tlFn = fn; this.tl = null; this.dirty = true; }
  invalidateTimeline() { this.tl = null; this.dirty = true; }
  /** relógio do player: tick atual, tocando ou não, ticks por milissegundo (tempo × velocidade) */
  setClock(tick, playing, tpms) {
    const now = performance.now();
    if (playing && this.clk.playing) {
      // corrige devagar para não dar tranco (o player avisa a posição em saltos)
      const pred = this.clk.tick + (now - this.clk.t) * this.clk.tpms;
      if (Math.abs(pred - tick) < 240 * (tpms || 1)) tick = pred + (tick - pred) * 0.35;
    }
    this.clk = { tick, t: now, playing: !!playing, tpms: tpms > 0 ? tpms : this.clk.tpms };
    if (!playing && Math.abs(this.shown - tick) > 4000) this.shown = tick;
    this.dirty = true;
  }
  _nowTick(now) {
    const c = this.clk;
    return c.playing ? c.tick + Math.min(600, now - c.t) * c.tpms : c.tick;
  }
  _timeline() {
    if (this.tl || !this.tlFn) return this.tl;
    let r = null; try { r = this.tlFn(); } catch (e) { r = null; }
    if (!r) return null;
    const notes = r.notes.filter(n => n.pitch != null).map(n => ({ pitch: clampPitch(n.pitch), s: n.s, e: Math.max(n.e, n.s + 30) })).sort((a, b) => a.s - b.s);
    let lo = 60, hi = 72, maxD = 0;
    if (notes.length) { lo = Math.min(...notes.map(n => n.pitch)); hi = Math.max(...notes.map(n => n.pitch)); }
    for (const n of notes) maxD = Math.max(maxD, n.e - n.s);
    // teclado da cascata: oitavas inteiras de Dó a Dó cobrindo a música (mínimo de duas oitavas)
    let wlo = whiteIndex(Math.max(LOW, lo - ((lo % 12) + 12) % 12)), whi = whiteIndex(Math.min(HIGH, hi + (12 - ((hi % 12) + 12) % 12) % 12));
    if (whi - wlo + 1 < RANGE_MIN) { const add = RANGE_MIN - (whi - wlo + 1); wlo = Math.max(0, wlo - Math.floor(add / 2)); whi = Math.min(WHITE_COUNT - 1, wlo + RANGE_MIN - 1); }
    this.tl = { notes, bars: r.bars || [], wlo, wc: whi - wlo + 1, maxD };
    return this.tl;
  }
  setCamera(v) { this.setView(v); }
  setTrack() { this.hands.reset(); this.keys.clear(); this.dirty = true; }
  setInstrument() { /* teclado não depende de afinação */ }
  setFlip() { }
  setVisible(v) { this.visible = v; if (v) { this.dirty = true; this._last = performance.now(); requestAnimationFrame(this._loop); } }
  resize() {
    const c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = c.clientWidth || 300; this.H = c.clientHeight || 150;
    c.width = Math.round(this.W * dpr); c.height = Math.round(this.H * dpr);
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0); this.dirty = true;
  }
  dispose() { this.visible = false; this.ro.disconnect(); }

  _prep(notes, learn) {
    const list = (notes || []).filter(n => n.pitch != null && !n.dead).map(n => ({ pitch: clampPitch(n.pitch), hand: n.hand || null, tie: n.tie }));
    if (learn) this.hands.assign(list);
    else { const t = new HandTracker(); t.c = Object.assign({}, this.hands.c); t.assign(list); }
    return list;
  }
  /** notas que ainda vão tocar (anel vazado, menor) */
  setPreview(list) {
    this.preview = new Map();
    for (const n of this._prep(list || [], false)) if (!this.preview.has(n.pitch)) this.preview.set(n.pitch, n.hand);
    this.dirty = true;
  }
  play(notes, durMs, upcoming, preview) {
    const now = performance.now();
    const cur = this._prep(notes, true), up = this._prep(upcoming, false);
    this.setPreview(preview);
    const hit = new Set();
    for (const n of cur) {
      const k = this.keys.get(n.pitch) || {};
      const same = n.tie && k.active;
      Object.assign(k, { active: true, static: false, release: 0, hand: n.hand, dur: Math.max(60, durMs), t0: same ? k.t0 : now });
      this.keys.set(n.pitch, k); hit.add(n.pitch);
    }
    for (const [p, k] of this.keys) if (k.active && !hit.has(p)) { k.active = false; k.release = now; }
    this._plan(cur, up);
    this.dirty = true;
  }
  stopAll() { const now = performance.now(); for (const k of this.keys.values()) if (k.active) { k.active = false; k.release = now; } this.preview = new Map(); this.dirty = true; }
  showStatic(notes) {
    this.keys.clear();
    const cur = this._prep(notes, false);
    for (const n of cur) this.keys.set(n.pitch, { static: true, hand: n.hand, active: false });
    if (cur.length) this._plan(cur, []);
    this.dirty = true;
  }
  /* janelas: só andam quando a nota não cabe, já olhando as próximas */
  _plan(cur, up) {
    // faixa tocada
    const all = cur.concat(up);
    if (all.length) {
      const R = this.win.range;
      const inR = n => { const w = whiteIndex(n.pitch); return w >= R.gs && w < R.gs + R.gc; };
      if (!cur.every(inR) || !up.slice(0, 8).every(inR)) {
        let lo = Math.min(...all.map(n => whiteIndex(n.pitch))) - 2, hi = Math.max(...all.map(n => whiteIndex(n.pitch))) + 2;
        if (hi - lo + 1 < RANGE_MIN) { const mid = (lo + hi) / 2; lo = Math.round(mid - RANGE_MIN / 2); hi = lo + RANGE_MIN - 1; }
        lo = Math.max(0, lo); hi = Math.min(WHITE_COUNT - 1, hi);
        R.gs = lo; R.gc = hi - lo + 1;
      }
    }
    // duas mãos
    for (const h of ['L', 'R']) {
      const W = this.win[h];
      const c = cur.filter(n => n.hand === h).map(n => whiteIndex(n.pitch));
      const u = up.filter(n => n.hand === h).map(n => whiteIndex(n.pitch));
      if (!c.length && !u.length) continue;
      const inside = w => w >= W.gs && w < W.gs + HAND_SPAN;
      if (c.every(inside) && u.slice(0, 6).every(inside)) continue;
      let set = c.length ? c : [u[0]];
      let lo = Math.min(...set), hi = Math.max(...set);
      for (const w of u) { const l2 = Math.min(lo, w), h2 = Math.max(hi, w); if (h2 - l2 < HAND_SPAN) { lo = l2; hi = h2; } else break; }
      let s = lo - Math.max(0, Math.floor((HAND_SPAN - (hi - lo + 1)) / 2));
      if (hi >= s + HAND_SPAN) s = hi - HAND_SPAN + 1;
      W.gs = Math.max(0, Math.min(WHITE_COUNT - HAND_SPAN, s));
    }
    // mãos perto (janelas se tocando ou se cruzando): viram uma janela só, com as mesmas 20 teclas;
    // só separam de novo com folga de 3 teclas (sem ficar unindo e separando a cada nota)
    const L = this.win.L, R = this.win.R, M = this.win.M, gap = R.gs - (L.gs + HAND_SPAN);
    const was = this.merged;
    if (!was && gap < 1) this.merged = true; else if (was && gap >= 3) this.merged = false;
    if (this.merged) {
      const lo = Math.min(L.gs, R.gs), hi = Math.max(L.gs, R.gs) + HAND_SPAN;
      const ms = Math.max(0, Math.min(WHITE_COUNT - 2 * HAND_SPAN, Math.round((lo + hi) / 2 - HAND_SPAN)));
      M.gs = ms; if (!was) M.s = ms;
    }
  }

  _level(k, now) {
    if (k.static) return 0.8;
    if (k.active) { const since = now - k.t0; return 0.6 + 0.4 * Math.exp(-since / 400); }
    if (k.release) { const d = now - k.release; return d < 220 ? 0.6 * (1 - d / 220) : 0; }
    return 0;
  }
  /* esfera do dedo: cor forte da mão, nota em branco; cresce ao apertar */
  _finger(cx, cy, r, color, name, k, now) {
    const g = this.g;
    const grow = k && k.t0 && !k.static ? Math.min(1, 0.62 + 0.38 * (now - k.t0) / 130) : 1;
    const rr = r * grow;
    g.save(); g.shadowColor = color; g.shadowBlur = 14;
    const gr = g.createRadialGradient(cx - rr * 0.35, cy - rr * 0.4, rr * 0.1, cx, cy, rr);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.18, color); gr.addColorStop(1, color);
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, rr, 0, Math.PI * 2); g.fill(); g.restore();
    g.fillStyle = '#ffffff'; g.font = 'bold ' + Math.max(8, Math.round(rr * (name.length > 2 ? 0.62 : 0.78))) + 'px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, cx, cy + 1);
  }
  _ring(cx, cy, r, color) {
    const g = this.g; g.strokeStyle = color; g.lineWidth = Math.max(2, r * 0.18);
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  }
  _region(x, y, w, h, ws, wc, label) {
    const g = this.g, now = this._now;
    const ww = w / wc;
    const fingers = [], rings = [];
    const pv = this.preview || new Map();
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    const first = Math.max(0, Math.floor(ws)), last = Math.min(WHITE_COUNT - 1, Math.ceil(ws + wc));
    const rW = Math.max(7, Math.min(ww * 0.42, 22));
    // teclas brancas
    for (let wi = first; wi <= last; wi++) {
      const m = whiteToMidi(wi); const kx = x + (wi - ws) * ww;
      const k = this.keys.get(m); const lv = k ? this._level(k, now) : 0;
      g.fillStyle = '#f4f1ea'; g.fillRect(kx + 0.5, y, ww - 1, h);
      if (lv > 0) {
        const col = HAND_COLORS[k.hand || 'X'];
        g.globalAlpha = Math.min(0.45, lv * 0.5); g.fillStyle = col; g.fillRect(kx + 0.5, y, ww - 1, h); g.globalAlpha = 1;
        fingers.push([kx + ww / 2, y + h * 0.74, rW, col, noteName(m), k]);
      } else if (pv.has(m)) rings.push([kx + ww / 2, y + h * 0.74, rW * 0.62, HAND_COLORS[pv.get(m) || 'X']]);
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(kx + ww - 1, y, 1, h);
      if (m % 12 === 0 && lv <= 0) { const fs = Math.max(9, Math.min(13, ww * 0.42)); g.fillStyle = '#8a8494'; g.font = 'bold ' + fs + 'px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(noteName(m), kx + ww / 2, y + h - 6); }
    }
    // teclas pretas
    const bw = ww * 0.6, bh = h * 0.62;
    const rB = Math.max(6, Math.min(bw * 0.5, 18));
    for (let wi = first - 1; wi <= last; wi++) {
      if (wi < 0) continue;
      const m = whiteToMidi(wi) + 1; if (m > HIGH || !isBlack(m)) continue;
      const bx = x + (wi + 1 - ws) * ww - bw / 2;
      const k = this.keys.get(m); const lv = k ? this._level(k, now) : 0;
      const gr = g.createLinearGradient(0, y, 0, y + bh); gr.addColorStop(0, '#2a2730'); gr.addColorStop(1, '#0b0a0d');
      g.fillStyle = gr; g.fillRect(bx, y, bw, bh);
      if (lv > 0) {
        const col = HAND_COLORS[k.hand || 'X'];
        g.globalAlpha = Math.min(0.55, lv * 0.6); g.fillStyle = col; g.fillRect(bx + 1, y, bw - 2, bh - 2); g.globalAlpha = 1;
        fingers.push([bx + bw / 2, y + bh * 0.72, rB, col, noteName(m), k]);
      } else if (pv.has(m)) rings.push([bx + bw / 2, y + bh * 0.72, rB * 0.62, HAND_COLORS[pv.get(m) || 'X']]);
    }
    for (const rg of rings) this._ring(...rg);
    for (const f of fingers) this._finger(f[0], f[1], f[2], f[3], f[4], f[5], now);
    g.restore();
    g.strokeStyle = '#3a3546'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    if (label) { g.fillStyle = '#a9a3b8'; g.font = '11px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(label, x + 2, y - 8); }
  }
  _mini(y, wins) {
    const g = this.g, x0 = 10, x1 = this.W - 10, w = x1 - x0, ww = w / WHITE_COUNT;
    g.fillStyle = '#2a2634'; g.fillRect(x0, y, w, 6);
    for (const [s, c, col] of wins) { g.fillStyle = col; g.globalAlpha = 0.55; g.fillRect(x0 + s * ww, y - 2, Math.max(3, c * ww), 10); g.globalAlpha = 1; }
    for (const [p, k] of this.keys) { const lv = this._level(k, this._now); if (lv <= 0) continue; g.fillStyle = HAND_COLORS[k.hand || 'X']; g.beginPath(); g.arc(x0 + (whiteIndex(p) + (isBlack(p) ? 1 : 0.5)) * ww, y + 3, 2.5, 0, Math.PI * 2); g.fill(); }
    // Dós de referência no minimapa
    g.fillStyle = '#5a5470'; for (let m = 24; m <= HIGH; m += 12) g.fillRect(x0 + whiteIndex(m) * ww, y + 1, 1, 4);
  }
  _draw(now) {
    this._now = now;
    const g = this.g, W = this.W, H = this.H; if (!W || !H) return;
    g.clearRect(0, 0, W, H); g.fillStyle = '#0d0c12'; g.fillRect(0, 0, W, H);
    if (this.view === 'cascade') { this._cascade(now); return; }
    const top = 20, kh = H - top - 6;
    if (this.view === 'full') { this._mini(6, [[0, WHITE_COUNT, '#f2a33a']]); this._region(6, top, W - 12, kh, 0, WHITE_COUNT); return; }
    if (this.view === 'range') { const R = this.win.range; this._mini(6, [[R.s, R.c, '#f2a33a']]); this._region(6, top, W - 12, kh, R.s, R.c); return; }
    // duas mãos: separadas (uma janela para cada) ou unidas (uma janela de 20 teclas); a troca desliza
    const L = this.win.L, R = this.win.R, M = this.win.M, k = this.mergeK;
    if (k > 0.985) {
      this._mini(6, [[M.s, 2 * HAND_SPAN, '#c9b8e8']]);
      this._region(6, top + 14, W - 12, kh - 14, M.s, 2 * HAND_SPAN, 'Duas mãos');
      return;
    }
    const gap = 14 * (1 - k), half = (W - 12 - gap) / 2;
    const wsL = L.s + (M.s - L.s) * k, wsR = R.s + (M.s + HAND_SPAN - R.s) * k;
    this._mini(6, [[wsL, HAND_SPAN, HAND_COLORS.L], [wsR, HAND_SPAN, HAND_COLORS.R]]);
    this._region(6, top + 14, half, kh - 14, wsL, HAND_SPAN, k < 0.5 ? 'Mão esquerda' : 'Duas mãos');
    this._region(6 + half + gap, top + 14, half, kh - 14, wsR, HAND_SPAN, k < 0.5 ? 'Mão direita' : '');
    if (k < 0.9) { g.globalAlpha = 1 - k; g.fillStyle = '#3a3546'; g.fillRect(6 + half + gap / 2 - 1, top + 6, 2, kh - 6); g.globalAlpha = 1; }
  }
  _rr(x, y, w, h, r) { const g = this.g; g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); else g.rect(x, y, w, h); }
  _noteColor(m) {
    const { i, sharp } = natOf(m);
    if (this.copts.colors === 'one') return sharp ? shade(ONE_COLOR, 0.32) : ONE_COLOR;
    return sharp ? sharpMix(VIVID[i], VIVID[(i + 1) % 7]) : VIVID[i];
  }
  /** barra da nota: retângulo de cor lisa, pontas retas, sem contorno nem brilho (notas juntas ficam bem separadas) */
  _bar(x, y, w, h, col) { const g = this.g; g.fillStyle = col; g.fillRect(x, y, w, h); }
  _cascade(now) {
    const g = this.g, W = this.W, H = this.H, o = this.copts;
    const tl = this._timeline();
    // posição mostrada: tocando segue o relógio; parado desliza até o ponto (passo a passo fica suave)
    const target = this._nowTick(now);
    if (this.clk.playing) this.shown = target;
    else { const d = target - this.shown; this.shown = Math.abs(d) < 2 ? target : this.shown + d * 0.25; }
    const cur = this.shown;
    const wlo = tl ? tl.wlo : whiteIndex(48), wc = tl ? tl.wc : 22;
    const x0 = 4, ww = (W - 8) / wc;
    const kh = Math.max(56, Math.min(150, Math.round(H * 0.3), Math.round(ww * 5.2)));
    const KY = H - kh - 2;
    const keyGeo = m => {
      const wi = whiteIndex(m);
      if (!isBlack(m)) return { x: x0 + (wi - wlo) * ww, w: ww, black: false };
      const bw = ww * 0.62; return { x: x0 + (wi + 1 - wlo) * ww - bw / 2, w: bw, black: true };
    };
    // trilho das notas
    g.fillStyle = '#121019'; g.fillRect(0, 0, W, KY);
    for (let wi = wlo; wi < wlo + wc; wi++) { const m = whiteToMidi(wi); if (m % 12 === 0) { g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(x0 + (wi - wlo) * ww, 0, 1, KY); } }
    const ppt = KY / Math.max(200, o.fall * 1000 * this.clk.tpms);   // pixels por tick
    const span = KY / ppt;
    if (tl) {
      g.font = '10px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'bottom';
      for (const b of tl.bars) { if (b.tick < cur - 1 || b.tick > cur + span) continue; const y = KY - (b.tick - cur) * ppt; g.fillStyle = 'rgba(255,255,255,.09)'; g.fillRect(0, y, W, 1); g.fillStyle = 'rgba(255,255,255,.32)'; g.fillText(String(b.n), 6, y - 2); }
    }
    const active = new Map();
    if (tl && tl.notes.length) {
      const N = tl.notes; let lo = 0, hi = N.length;
      const from = cur - tl.maxD; while (lo < hi) { const mid = (lo + hi) >> 1; if (N[mid].s < from) lo = mid + 1; else hi = mid; }
      const drawList = [];
      for (let i = lo; i < N.length && N[i].s <= cur + span; i++) {
        const n = N[i]; if (n.e <= cur) continue;
        if (n.s <= cur + 1) active.set(n.pitch, n);
        drawList.push(n);
      }
      const fs = Math.max(9, Math.min(13, ww * 0.5));
      const labels = [];
      const lowTop = new Map();   // por coluna: topo da barra de baixo (a anterior), para o nome não encavalar
      // por tempo (as de baixo primeiro), para saber o espaço livre embaixo de cada barra
      g.save(); g.beginPath(); g.rect(0, 0, W, KY); g.clip();
      for (const pass of [0, 1]) {   // brancas primeiro, pretas por cima
        for (const n of drawList) {
          if ((isBlack(n.pitch) ? 1 : 0) !== pass) continue;
          const k = keyGeo(n.pitch), { i, sharp } = natOf(n.pitch), col = this._noteColor(n.pitch);
          const pad = k.black ? 1 : Math.max(1.5, ww * 0.08);
          // notas muito curtas continuam visíveis: altura mínima de 3px e folga entre repetidas proporcional
          const full = (n.e - n.s) * ppt, gap = Math.min(2, full * 0.25);
          const yb = KY - (n.s - cur) * ppt, yt = Math.min(yb - 3, KY - (n.e - cur) * ppt + gap);
          const top = Math.max(-8, yt), bot = Math.min(KY, yb);
          const below = lowTop.get(n.pitch); lowTop.set(n.pitch, top);
          if (bot - top < 1) continue;
          this._bar(k.x + pad, top, k.w - pad * 2, bot - top, col);
          if (!o.names || ww < 11) continue;
          // nome embaixo da barra (a barra empurra); ao chegar no teclado, fica parado em cima da tecla até a nota acabar
          const lh = fs + 3, sticky = KY - lh - 1;
          let ly = bot + 2;
          if (ly > sticky) ly = sticky;
          if (below != null && ly + lh > below - 1 && ly !== sticky) continue;   // sem espaço até a nota de baixo
          if (ly + lh < 0) continue;
          const over = top < ly + lh && bot > ly;   // o nome está dentro da cor da barra
          labels.push({ x: k.x + k.w / 2, y: ly, txt: LETTERS[i] + (sharp ? '♯' : ''), c: ly === sticky ? (over && lightBg(col) ? '#141218' : '#ffffff') : LABEL_DIM });
        }
      }
      g.font = 'bold ' + fs + 'px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'top';
      for (const L of labels) { g.fillStyle = L.c; g.fillText(L.txt, L.x, L.y + 1); }
      this._lastLabels = labels;
      g.restore();
    }
    // tecla afundando: cada tecla tocada desce um pouco (animação curta, solta e volta)
    const P = this._press || (this._press = new Map());
    const dtp = Math.min(60, now - (this._pressAt || now)); this._pressAt = now;
    const kp = 1 - Math.exp(-dtp / 32);
    for (const m of active.keys()) if (!P.has(m)) P.set(m, 0);
    let pressing = false;
    for (const [m, v] of P) { const goal = active.has(m) ? 1 : 0, nv = Math.abs(goal - v) < 0.02 ? goal : v + (goal - v) * kp; if (nv !== goal) pressing = true; if (nv === 0 && !goal) P.delete(m); else P.set(m, nv); }
    this._pressing = pressing;
    // linha onde as notas encostam
    g.fillStyle = 'rgba(255,255,255,.28)'; g.fillRect(0, KY - 2, W, 2);
    // teclas: topo reto, pontas de baixo arredondadas; tocada = cor da nota até a ponta, afundando um pouco
    const keyPath = (x, y, w, h, r) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, [0, 0, r, r]); else g.rect(x, y, w, h); };
    const lab = Math.max(9, Math.min(12, ww * 0.42));
    const sealR = Math.max(2.5, Math.min(6, ww * 0.2));
    const seals = o.seals && o.colors !== 'one';
    const DIP = Math.max(2, Math.min(5, kh * 0.04));
    g.fillStyle = '#0b0a10'; g.fillRect(0, KY, W, kh + 2);   // fundo do teclado (aparece quando a tecla afunda)
    for (let wi = wlo; wi < wlo + wc; wi++) {
      const m = whiteToMidi(wi), k = keyGeo(m), A = active.get(m), v = P.get(m) || 0, dy = v * DIP;
      const col = keyTint(this._noteColor(m));
      keyPath(k.x + 0.5, KY + dy, k.w - 1, kh - dy, 4); g.fillStyle = A ? col : '#f4f1ea'; g.fill();
      if (v > 0) {   // sombra no alto da tecla afundada
        const gr = g.createLinearGradient(0, KY + dy, 0, KY + dy + 10); gr.addColorStop(0, 'rgba(0,0,0,' + (0.35 * v) + ')'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(k.x + 0.5, KY + dy, k.w - 1, 10);
      }
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(k.x + k.w - 1, KY + dy, 1, kh - dy);
      // selo na ponta da tecla (cresce no toque); o nome da oitava (C2, C3…) fica acima dele
      const sealY = KY + kh - sealR - 5, r = sealR * (1 + 0.45 * v);
      if (seals) {
        g.beginPath(); g.arc(k.x + k.w / 2, sealY, r, 0, Math.PI * 2); g.fillStyle = NOTE_COLORS[natOf(m).i]; g.fill();
        g.lineWidth = A ? 1.6 : 1; g.strokeStyle = A ? '#ffffff' : 'rgba(0,0,0,.25)'; g.stroke();
      }
      if (m % 12 === 0) {
        g.fillStyle = A ? (lightBg(col) ? '#141218' : '#ffffff') : '#8a8494'; g.font = 'bold ' + lab + 'px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
        g.fillText(noteName(m), k.x + k.w / 2, seals ? sealY - sealR * 1.45 - 3 : KY + kh - 5);
      }
    }
    // teclas pretas
    for (let wi = wlo; wi < wlo + wc - 1; wi++) {
      const m = whiteToMidi(wi) + 1; if (!isBlack(m)) continue;
      const k = keyGeo(m), A = active.get(m), bh = kh * 0.62, v = P.get(m) || 0, dy = v * DIP * 0.8;
      keyPath(k.x, KY + dy, k.w, bh - dy, 3); g.fillStyle = A ? this._noteColor(m) : '#1d1b22'; g.fill();
      if (v > 0) { const gr = g.createLinearGradient(0, KY + dy, 0, KY + dy + 8); gr.addColorStop(0, 'rgba(0,0,0,' + (0.4 * v) + ')'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(k.x, KY + dy, k.w, 8); }
      else if (!A) { g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(k.x + 2, KY, k.w - 4, 4); }
    }
    if (o.legend && o.colors !== 'one') {
      const fs = 12, lh = 18, items = VIVID.map((c, i) => [c, LETTERS[i] + ' · ' + SOLFA[i]]).concat([[sharpMix(VIVID[0], VIVID[1]), '♯ entre as duas']]);
      g.font = fs + 'px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
      if (lh * 8 + 8 <= KY - 12) {
        // em coluna, no canto
        const bw = 104, bx = W - bw - 8, by = 8;
        this._rr(bx, by, bw, lh * 8 + 8, 10); g.fillStyle = 'rgba(16,14,22,.88)'; g.fill(); g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 1; g.stroke();
        items.forEach(([c, t], i) => { const y = by + 8 + i * lh + lh / 2; this._bar(bx + 10, y - 6, 12, 12, c); g.fillStyle = '#ece8f4'; g.fillText(t, bx + 30, y); });
      } else {
        // painel baixo: em linha(s) no alto, sem cobrir o teclado
        const iw = items.map(([, t]) => 22 + g.measureText(t).width + 12), maxW = W - 16;
        const rows = []; let row = [], w = 0;
        items.forEach((it, i) => { if (w + iw[i] > maxW && row.length) { rows.push([row, w]); row = []; w = 0; } row.push([it, iw[i]]); w += iw[i]; });
        rows.push([row, w]);
        const bh = rows.length * lh + 8, by = 6;
        const bw = Math.max(...rows.map(r => r[1])) + 12, bx = W - bw - 8;
        this._rr(bx, by, bw, bh, 9); g.fillStyle = 'rgba(16,14,22,.9)'; g.fill(); g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 1; g.stroke();
        rows.forEach(([r], ri) => { let x = bx + 8; const y = by + 4 + ri * lh + lh / 2; for (const [[c, t], wi] of r) { this._bar(x, y - 6, 12, 12, c); g.fillStyle = '#ece8f4'; g.fillText(t, x + 17, y); x += wi; } });
      }
    }
    if (!tl) { g.fillStyle = '#a9a3b8'; g.font = '13px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Preparando as notas…', W / 2, KY / 2); }
    this._casAnim = this.clk.playing || this._pressing || Math.abs(this.shown - target) >= 2 || (!tl && !!this.tlFn);
  }
  _loop(now) {
    if (!this.visible) return;
    const dt = Math.min(100, now - this._last); this._last = now;
    const k = 1 - Math.exp(-dt / 160);
    let moving = false;
    const ease = (o, a, b) => { if (Math.abs(o[b] - o[a]) > 0.002) { o[a] += (o[b] - o[a]) * k; moving = true; } else o[a] = o[b]; };
    ease(this.win.range, 's', 'gs'); ease(this.win.range, 'c', 'gc'); ease(this.win.L, 's', 'gs'); ease(this.win.R, 's', 'gs'); ease(this.win.M, 's', 'gs');
    this.mergeT = this.merged ? 1 : 0; ease(this, 'mergeK', 'mergeT');
    let anim = this.view === 'cascade' && this._casAnim; for (const kk of this.keys.values()) if (kk.active || (kk.release && now - kk.release < 260)) { anim = true; break; }
    if (this.dirty || moving || anim) { this._draw(now); this.dirty = false; }
    requestAnimationFrame(this._loop);
  }
}
export { LOW, HIGH };
