/* Tab Studio — visão "Espectador (foco)": alguém sentado perto que vai virando a cabeça para onde a
   música vai. Olha meio segundo à frente, enquadra a região das próximas notas (mais uma margem dos
   dois lados, para dar noção de onde está no instrumento), abre quando as notas se espalham e fecha
   quando ficam juntas. Movimento contínuo e suave, sem cortes. Mexer com o dedo pausa 8 s. */
import * as THREE from 'three';

export const LEAD_MS = 500;          // antecedência
const BEFORE_MS = 150, AFTER_MS = 450, HOLD_MS = 1500, TAU_MS = 520, MANUAL_MS = 8000;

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
   *  mais as que ainda soam e começaram há pouco */
  window(now) {
    const E = this.events(); if (!E || !E.length) return [];
    const tp = this.clk.tpms, t = this.nowTick(now);
    const a = t - BEFORE_MS * tp, b = t + (LEAD_MS + AFTER_MS) * tp, held = t - HOLD_MS * tp;
    let lo = 0, hi = E.length; while (lo < hi) { const m = (lo + hi) >> 1; if (E[m].s < held) lo = m + 1; else hi = m; }
    const out = [];
    let k = lo;
    for (; k < E.length && E[k].s <= b; k++) { const n = E[k]; if (n.s >= a || n.e > t) out.push(n); }
    // silêncio agora: já vira para onde vêm as próximas notas (até 8 s à frente), como quem espera o músico
    if (!out.length) {
      while (k < E.length && E[k].s < t) k++;
      if (k < E.length && E[k].s - t < 8000 * tp) { const s0 = E[k].s; for (; k < E.length && E[k].s <= s0 + 600 * tp; k++) out.push(E[k]); }
    }
    return out;
  }
  /** a cada quadro: devolve true enquanto a câmera anda */
  step(now) {
    if (!this.on) return false;
    const dt = Math.min(120, now - (this.last || now)); this.last = now;
    if (now < this.manualUntil) return false;
    const w = this.window(now);
    if (w.length) {
      const key = w.map(n => n.s + ':' + (n.fret ?? n.pitch ?? n.drum)).join(',');
      if (key !== this.key || !this.goal) { const p = this.i.focusPose(w); if (p) { this.goal = p; this.key = key; } }
    } else if (!this.goal) { const p = this.i.focusPose([]); if (p) this.goal = p; }
    if (!this.goal) return false;
    const cam = this.i.camera, c = this.i.controls;
    const k = this._snap ? 1 : 1 - Math.exp(-dt / TAU_MS); this._snap = false;
    const dp = cam.position.distanceTo(this.goal.pos), dtg = c.target.distanceTo(this.goal.target);
    if (dp < 0.002 && dtg < 0.002) return this.clk.playing;
    cam.position.lerp(this.goal.pos, k); c.target.lerp(this.goal.target, k); cam.lookAt(c.target);
    this.i.dirty = true;
    return true;
  }
  /** reposiciona já (troca de visão, tamanho da tela) */
  snap() { this.goal = null; this.key = ''; this._snap = true; }
}
