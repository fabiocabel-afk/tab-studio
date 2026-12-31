/* Tab Studio — visão "Espectador (foco)": alguém sentado perto que vai virando a cabeça para onde a
   música vai. Olha meio segundo à frente, enquadra a região das próximas notas (mais uma margem dos
   dois lados, para dar noção de onde está no instrumento), abre quando as notas se espalham e fecha
   quando ficam juntas. Movimento contínuo e suave, sem cortes. Mexer com o dedo pausa 8 s. */
import * as THREE from 'three';

export const LEAD_MS = 500;          // antecedência
const BEFORE_MS = 150, AFTER_MS = 450, HOLD_MS = 1500, TAU_MS = 520, MANUAL_MS = 8000;
const WHOLE_GAP_MS = 3500, TAU_WHOLE_MS = 750;   // silêncio a partir de ~3,5 s: afasta e mostra o instrumento inteiro

export class FocusCam {
  constructor(inst) {
    this.i = inst; this.on = false; this.evFn = null; this.ev = null;
    this.clk = { tick: 0, t: performance.now(), playing: false, tpms: 0.8 };
    this.manualUntil = 0; this.goal = null; this.last = 0; this.key = '';
    inst.controls.addEventListener('start', () => { if (this.on) this.manualUntil = performance.now() + MANUAL_MS; });
  }
  enable(on) {
    if (this.on === !!on) return;
    this.on = !!on; this.goal = null; this.manualUntil = 0; this.key = ''; this._snap = true;
    if (on) { this._keepPolar = this.i.controls.maxPolarAngle; this.i.controls.maxPolarAngle = Math.PI * 0.97; }
    else if (this._keepPolar != null) this.i.controls.maxPolarAngle = this._keepPolar;
  }
  /** fn() → [{ s, e, fret, string, pitch, drum, wh }] em ticks, na ordem do tempo (montada só quando precisa) */
  setEvents(fn) { this.evFn = fn; this.ev = null; this.key = ''; }
  setClock(tick, playing, tpms) {
    const now = performance.now();
    if (playing && this.clk.playing) {
      const pred = this.clk.tick + (now - this.clk.t) * this.clk.tpms;
      if (Math.abs(pred - tick) < 240 * (tpms || 1)) tick = pred + (tick - pred) * 0.35;
    }
    this.clk = { tick, t: now, playing: !!playing, tpms: tpms > 0 ? tpms : this.clk.tpms };
  }
  events() {
    if (this.ev || !this.evFn) return this.ev;
    try { this.ev = this.evFn() || null; } catch (e) { this.ev = null; }
    return this.ev;
  }
  nowTick(now) { const c = this.clk; return c.playing ? c.tick + Math.min(600, now - c.t) * c.tpms : c.tick; }
  /** notas que importam agora: as que começam entre "agora" e meio segundo (+ um pouco) à frente,
   *  mais as que ainda soam e começaram há pouco. Também diz onde estão a próxima nota e o fim da anterior. */
  scan(now) {
    const E = this.events(), r = { w: [], next: null, prevEnd: -Infinity, first: null, t: 0 };
    if (!E || !E.length) return r;
    const tp = this.clk.tpms, t = r.t = this.nowTick(now); r.first = E[0].s;
    const a = t - BEFORE_MS * tp, b = t + (LEAD_MS + AFTER_MS) * tp, held = t - HOLD_MS * tp;
    let lo = 0, hi = E.length; while (lo < hi) { const m = (lo + hi) >> 1; if (E[m].s < held) lo = m + 1; else hi = m; }
    for (let q = Math.max(0, lo - 64); q < lo; q++) r.prevEnd = Math.max(r.prevEnd, E[q].e);
    let k = lo;
    for (; k < E.length && E[k].s <= b; k++) { const n = E[k]; if (n.s >= a || n.e > t) r.w.push(n); else r.prevEnd = Math.max(r.prevEnd, n.e); }
    while (k < E.length && E[k].s < t) { r.prevEnd = Math.max(r.prevEnd, E[k].e); k++; }
    if (k < E.length) { const s0 = E[k].s; r.next = []; for (; k < E.length && E[k].s <= s0 + 600 * tp; k++) r.next.push(E[k]); }
    return r;
  }
  window(now) { const r = this.scan(now); return r.w.length ? r.w : (r.next || []); }
  /** o que mostrar agora:
   *  - notas perto → foco nelas;
   *  - antes de a música começar, ou tocando num silêncio longo (ou no fim) → o instrumento inteiro;
   *  - silêncio curto → segura o foco; ~1,5 s antes das próximas notas já vira para elas;
   *  - pausado no meio da música → nunca abre: fica no foco (para conferir a posição, tirar print) */
  decide(now) {
    const r = this.scan(now), tp = this.clk.tpms, t = r.t;
    if (r.first == null) return { kind: 'whole' };
    if (!this.clk.playing && t < 240) return { kind: 'whole' };      // parado no começo da música (o "parar" volta para perto do 0): o instrumento inteiro
    if (r.w.length) return { kind: 'focus', w: r.w };
    const before = t < r.first - 1 && r.prevEnd === -Infinity;     // ainda não tocou nada
    if (!this.clk.playing) {
      if (this.goal && this.goalKind === 'focus') return { kind: 'hold' };
      return r.next ? { kind: 'focus', w: r.next } : { kind: 'hold' };
    }
    const toNext = r.next ? r.next[0].s - t : Infinity;
    if (toNext <= (LEAD_MS + 1000) * tp) return { kind: 'focus', w: r.next };
    const gap = toNext === Infinity ? Infinity : r.next[0].s - (before ? -Infinity : r.prevEnd);
    if (before || gap >= WHOLE_GAP_MS * tp) return { kind: 'whole' };
    return { kind: 'hold' };
  }
  /** a cada quadro: devolve true enquanto a câmera anda */
  step(now) {
    if (!this.on) return false;
    const dt = Math.min(120, now - (this.last || now)); this.last = now;
    if (now < this.manualUntil) return false;
    const d = this.decide(now);
    if (d.kind === 'focus') {
      const key = d.w.map(n => n.s + ':' + (n.fret ?? n.pitch ?? n.drum)).join(',');
      if (key !== this.key || !this.goal || this.goalKind !== 'focus') { const p = this.i.focusPose(d.w); if (p) { this.goal = p; this.key = key; this.goalKind = 'focus'; } }
    } else if (d.kind === 'whole') {
      if (this.goalKind !== 'whole' || !this.goal) { const p = this.i.wholePose(); if (p) { this.goal = p; this.key = ''; this.goalKind = 'whole'; } }
    } else if (!this.goal) { const p = this.i.wholePose(); if (p) { this.goal = p; this.goalKind = 'whole'; } }
    if (!this.goal) return false;
    const cam = this.i.camera, c = this.i.controls;
    const k = this._snap ? 1 : 1 - Math.exp(-dt / (this.goalKind === 'whole' ? TAU_WHOLE_MS : TAU_MS)); this._snap = false;
    const dp = cam.position.distanceTo(this.goal.pos), dtg = c.target.distanceTo(this.goal.target);
    if (dp < 0.002 && dtg < 0.002) return this.clk.playing;
    cam.position.lerp(this.goal.pos, k); c.target.lerp(this.goal.target, k); cam.lookAt(c.target);
    this.i.dirty = true;
    return true;
  }
  /** reposiciona já (troca de visão, tamanho da tela) */
  snap() { this.goal = null; this.goalKind = null; this.key = ''; this._snap = true; }
}
