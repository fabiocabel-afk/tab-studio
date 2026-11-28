/* Tab Studio — teclado 2D (canvas).
 * Modos: faixa tocada (só as teclas que vêm a seguir), duas mãos (janela de ~10 teclas
 * brancas para cada mão), teclado inteiro e cascata (as notas descem até as teclas).
 * Referência: só os Dós (C3, C4…). */
import { LOW, HIGH, WHITE_COUNT, isBlack, noteName, whiteIndex, whiteToMidi, clampPitch, HandTracker, HAND_COLORS } from './pianokeys.js';

const HAND_SPAN = 10;      // teclas brancas que uma mão alcança com conforto (≈ uma décima)
const RANGE_MIN = 15;      // mínimo de teclas brancas no modo faixa

/* cascata: cores dos selos do teclado (Dó vermelho, Ré laranja, Mi amarelo, Fá verde, Sol azul escuro,
 * Lá azul claro, Si roxo). Teclas pretas não têm selo: usam a cor da branca de baixo, listrada. */
export const NOTE_COLORS = ['#E53935', '#F57C00', '#FDD835', '#43A047', '#1565C0', '#64B5F6', '#8E24AA'];
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'], SOLFA = ['Dó', 'Ré', 'Mi', 'Fá', 'Sol', 'Lá', 'Si'];
const NAT_PC = [0, 2, 4, 5, 7, 9, 11];
const ONE_COLOR = '#9b5fd0';   // "uma cor só": roxo da identidade, clareado para o fundo escuro
const LIGHT_TEXT = new Set(['#FDD835', '#64B5F6']);
export const CASCADE_DEFAULTS = { colors: 'seal', seals: true, names: true, legend: false, fall: 3 };
function natOf(m) { const pc = ((m % 12) + 12) % 12; let i = NAT_PC.indexOf(pc); const sharp = i < 0; if (sharp) i = NAT_PC.indexOf(pc - 1); return { i, sharp }; }
function shade(hex, k) { const n = parseInt(hex.slice(1), 16); const f = c => Math.round(c * (1 - k)); return 'rgb(' + f(n >> 16) + ',' + f((n >> 8) & 255) + ',' + f(n & 255) + ')'; }

export class Keyboard2D {
  constructor(canvas, opts) {
    this.canvas = canvas; this.opts = opts || {};
    this.g = canvas.getContext('2d');
    this.view = 'range';
    this.keys = new Map();
    this.hands = new HandTracker();
    this.win = { range: { s: whiteIndex(48), c: 22, gs: whiteIndex(48), gc: 22 }, L: { s: whiteIndex(43), gs: whiteIndex(43) }, R: { s: whiteIndex(60), gs: whiteIndex(60) } };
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
    // duas mãos
    const gap = 14, half = (W - 12 - gap) / 2, L = this.win.L, R = this.win.R;
    this._mini(6, [[L.s, HAND_SPAN, HAND_COLORS.L], [R.s, HAND_SPAN, HAND_COLORS.R]]);
    this._region(6, top + 14, half, kh - 14, L.s, HAND_SPAN, 'Mão esquerda');
    this._region(6 + half + gap, top + 14, half, kh - 14, R.s, HAND_SPAN, 'Mão direita');
    g.fillStyle = '#3a3546'; g.fillRect(6 + half + gap / 2 - 1, top + 6, 2, kh - 6);
  }
  _rr(x, y, w, h, r) { const g = this.g; g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); else g.rect(x, y, w, h); }
  _noteColor(m) { const { i } = natOf(m); return this.copts.colors === 'one' ? ONE_COLOR : NOTE_COLORS[i]; }
  /** barra da nota, luminosa: halo da cor em volta, corpo de pontas retas e um filete claro no meio
   *  (natural = cor cheia; sustenido = listras largas da cor com a mesma cor bem escura). Sem contorno. */
  _bar(x, y, w, h, col, sharp, glow = true) {
    const g = this.g;
    if (glow) {
      g.fillStyle = col;
      g.globalAlpha = 0.13; g.fillRect(x - 5, y - 3, w + 10, h + 6);
      g.globalAlpha = 0.24; g.fillRect(x - 2.5, y - 1.5, w + 5, h + 3);
      g.globalAlpha = 1;
    }
    g.fillStyle = sharp ? shade(col, 0.62) : col; g.fillRect(x, y, w, h);
    if (sharp) {
      g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
      g.fillStyle = col; const st = Math.max(4, Math.min(7, w * 0.35));
      for (let k = -w - st * 2; k < h + w; k += st * 2) { g.beginPath(); g.moveTo(x, y + k); g.lineTo(x + w, y + k - w); g.lineTo(x + w, y + k - w + st); g.lineTo(x, y + k + st); g.closePath(); g.fill(); }
      g.restore();
    }
    if (glow && w >= 5) {
      // sustenido: só o filete fino, para as listras continuarem bem marcadas
      if (!sharp) { g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(x + w * 0.28, y, w * 0.44, h); }
      g.fillStyle = sharp ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.3)'; g.fillRect(x + w * 0.44, y, Math.max(1, w * 0.12), h);
    }
  }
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
      // brancas primeiro, pretas por cima
      drawList.sort((a, b) => (isBlack(a.pitch) ? 1 : 0) - (isBlack(b.pitch) ? 1 : 0));
      g.save(); g.beginPath(); g.rect(0, 0, W, KY); g.clip();
      for (const n of drawList) {
        const k = keyGeo(n.pitch), { sharp } = natOf(n.pitch), col = this._noteColor(n.pitch);
        const pad = k.black ? 1 : Math.max(1.5, ww * 0.08);
        // notas muito curtas continuam visíveis: altura mínima de 3px e folga entre repetidas proporcional
        const full = (n.e - n.s) * ppt, gap = Math.min(2, full * 0.25);
        const yb = KY - (n.s - cur) * ppt, yt = Math.min(yb - 3, KY - (n.e - cur) * ppt + gap);
        const top = Math.max(-8, yt), bot = Math.min(KY, yb);
        if (bot - top < 1) continue;
        this._bar(k.x + pad, top, k.w - pad * 2, bot - top, col, sharp);
        if (o.names && bot - top > 15 && k.w - pad * 2 > 11) {
          const { i } = natOf(n.pitch), txt = LETTERS[i] + (sharp ? '♯' : '');
          const fs = Math.max(9, Math.min(13, (k.w - pad * 2) * 0.55));
          g.font = 'bold ' + fs + 'px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'bottom';
          g.fillStyle = !sharp && LIGHT_TEXT.has(col) ? '#1b1820' : '#ffffff';
          if (sharp) { g.fillStyle = 'rgba(0,0,0,.55)'; const tw = g.measureText(txt).width + 6; this._rr(k.x + k.w / 2 - tw / 2, bot - fs - 6, tw, fs + 4, 4); g.fill(); g.fillStyle = '#fff'; }
          g.fillText(txt, k.x + k.w / 2, bot - 4);
        }
      }
      g.restore();
    }
    // linha onde as notas encostam
    g.fillStyle = 'rgba(255,255,255,.28)'; g.fillRect(0, KY - 2, W, 2);
    // teclas brancas: topo reto (uma linha só), pontas de baixo arredondadas; acesas = iluminadas pela cor
    const keyPath = (x, y, w, h, r) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, [0, 0, r, r]); else g.rect(x, y, w, h); };
    const lab = Math.max(9, Math.min(12, ww * 0.42));
    const sealR = Math.max(2.5, Math.min(6, ww * 0.2));
    const seals = o.seals && o.colors !== 'one';
    for (let wi = wlo; wi < wlo + wc; wi++) {
      const m = whiteToMidi(wi), k = keyGeo(m), A = active.get(m);
      const col = this._noteColor(m);
      keyPath(k.x + 0.5, KY, k.w - 1, kh, 4); g.fillStyle = '#f4f1ea'; g.fill();
      if (A) {
        const gr = g.createLinearGradient(0, KY, 0, KY + kh);
        gr.addColorStop(0, col); gr.addColorStop(0.55, col); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.save(); keyPath(k.x + 0.5, KY, k.w - 1, kh, 4); g.clip();
        g.globalAlpha = 0.78; g.fillStyle = gr; g.fillRect(k.x, KY, k.w, kh);
        g.globalAlpha = 0.42; g.fillStyle = '#ffffff'; g.fillRect(k.x + k.w * 0.32, KY, k.w * 0.36, kh * 0.7);   // miolo claro: luz por dentro
        g.restore(); g.globalAlpha = 1;
      }
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(k.x + k.w - 1, KY, 1, kh);
      // selo na ponta da tecla; o nome da oitava (C2, C3…) fica acima dele
      const sealY = KY + kh - sealR - 5;
      if (seals) {
        g.beginPath(); g.arc(k.x + k.w / 2, sealY, sealR, 0, Math.PI * 2); g.fillStyle = NOTE_COLORS[natOf(m).i]; g.fill();
        g.lineWidth = 1; g.strokeStyle = 'rgba(0,0,0,.25)'; g.stroke();
      }
      if (m % 12 === 0) {
        g.fillStyle = '#8a8494'; g.font = 'bold ' + lab + 'px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
        g.fillText(noteName(m), k.x + k.w / 2, seals ? sealY - sealR - 4 : KY + kh - 5);
      }
    }
    // teclas pretas: topo reto; acesas = iluminadas (cor por dentro, mais forte em cima)
    for (let wi = wlo; wi < wlo + wc - 1; wi++) {
      const m = whiteToMidi(wi) + 1; if (!isBlack(m)) continue;
      const k = keyGeo(m), A = active.get(m), bh = kh * 0.62;
      keyPath(k.x, KY, k.w, bh, 3); g.fillStyle = '#1d1b22'; g.fill();
      if (A) {
        const col = this._noteColor(m), gr = g.createLinearGradient(0, KY, 0, KY + bh);
        gr.addColorStop(0, col); gr.addColorStop(1, shade(col, 0.55));
        g.save(); keyPath(k.x, KY, k.w, bh, 3); g.clip();
        g.globalAlpha = 0.9; g.fillStyle = gr; g.fillRect(k.x, KY, k.w, bh);
        g.globalAlpha = 0.45; g.fillStyle = '#ffffff'; g.fillRect(k.x + k.w * 0.3, KY, k.w * 0.4, bh * 0.7);
        g.restore(); g.globalAlpha = 1;
      } else { g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(k.x + 2, KY, k.w - 4, 4); }
    }
    // luz saindo da tecla acesa (por cima da linha de contato)
    for (const [m] of active) {
      const k = keyGeo(m), col = this._noteColor(m);
      g.save(); g.shadowColor = col; g.shadowBlur = 16; g.fillStyle = col; g.globalAlpha = 0.75;
      g.fillRect(k.x + 1, KY - 3, k.w - 2, 3); g.restore();
      const gr = g.createLinearGradient(0, KY - 26, 0, KY);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, col);
      g.globalAlpha = 0.35; g.fillStyle = gr; g.fillRect(k.x - k.w * 0.2, KY - 26, k.w * 1.4, 26); g.globalAlpha = 1;
    }
    if (o.legend && o.colors !== 'one') {
      const fs = 12, lh = 18, items = NOTE_COLORS.map((c, i) => [c, LETTERS[i] + ' · ' + SOLFA[i], false]).concat([[NOTE_COLORS[0], '♯ listrado', true]]);
      g.font = fs + 'px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
      if (lh * 8 + 8 <= KY - 12) {
        // em coluna, no canto
        const bw = 104, bx = W - bw - 8, by = 8;
        this._rr(bx, by, bw, lh * 8 + 8, 10); g.fillStyle = 'rgba(16,14,22,.88)'; g.fill(); g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 1; g.stroke();
        items.forEach(([c, t, sh], i) => { const y = by + 8 + i * lh + lh / 2; this._bar(bx + 10, y - 6, 12, 12, c, sh, false); g.fillStyle = '#ece8f4'; g.fillText(t, bx + 30, y); });
      } else {
        // painel baixo: em linha(s) no alto, sem cobrir o teclado
        const iw = items.map(([, t]) => 22 + g.measureText(t).width + 12), maxW = W - 16;
        const rows = []; let row = [], w = 0;
        items.forEach((it, i) => { if (w + iw[i] > maxW && row.length) { rows.push([row, w]); row = []; w = 0; } row.push([it, iw[i]]); w += iw[i]; });
        rows.push([row, w]);
        const bh = rows.length * lh + 8, by = 6;
        const bw = Math.max(...rows.map(r => r[1])) + 12, bx = W - bw - 8;
        this._rr(bx, by, bw, bh, 9); g.fillStyle = 'rgba(16,14,22,.9)'; g.fill(); g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 1; g.stroke();
        rows.forEach(([r], ri) => { let x = bx + 8; const y = by + 4 + ri * lh + lh / 2; for (const [[c, t, sh], wi] of r) { this._bar(x, y - 6, 12, 12, c, sh, false); g.fillStyle = '#ece8f4'; g.fillText(t, x + 17, y); x += wi; } });
      }
    }
    if (!tl) { g.fillStyle = '#a9a3b8'; g.font = '13px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Preparando as notas…', W / 2, KY / 2); }
    this._casAnim = this.clk.playing || Math.abs(this.shown - target) >= 2 || (!tl && !!this.tlFn);
  }
  _loop(now) {
    if (!this.visible) return;
    const dt = Math.min(100, now - this._last); this._last = now;
    const k = 1 - Math.exp(-dt / 160);
    let moving = false;
    const ease = (o, a, b) => { if (Math.abs(o[b] - o[a]) > 0.002) { o[a] += (o[b] - o[a]) * k; moving = true; } else o[a] = o[b]; };
    ease(this.win.range, 's', 'gs'); ease(this.win.range, 'c', 'gc'); ease(this.win.L, 's', 'gs'); ease(this.win.R, 's', 'gs');
    let anim = this.view === 'cascade' && this._casAnim; for (const kk of this.keys.values()) if (kk.active || (kk.release && now - kk.release < 260)) { anim = true; break; }
    if (this.dirty || moving || anim) { this._draw(now); this.dirty = false; }
    requestAnimationFrame(this._loop);
  }
}
export { LOW, HIGH };
