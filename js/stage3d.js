/* Tab Studio — cenário das visões 3D (guitarra, baixo, violão, teclado e bateria).
 * Fundo escuro ou claro (segue o tema do app) e as luzes de fundo enquanto a música toca:
 *  - por compasso: a cada compasso o fundo acende; apaga rapidinho na virada e acende de novo;
 *  - por nota: cada nota do instrumento dá um pulso um pouco mais forte.
 * Só o fundo muda — o instrumento fica igual. Parado, a luz se apaga. */
import * as THREE from 'three';

const LOOK = {
  // escuro: fundo quase preto, luz alaranjada
  dark: { base: '#0d0c12', glow: '#ff8a2e', inner: 0.42, outer: 0.08 },
  // claro: branco com um toque de roxo; a luz é o mesmo roxinho, mais forte
  light: { base: '#f6f2fb', glow: '#b48ce6', inner: 0.62, outer: 0.18 }
};
const BAR_LEVEL = 0.55;      // luz do compasso (fica acesa durante o compasso)
const NOTE_PEAK = 0.75;      // pulso da nota (um pouco mais forte)
const DIP_MS = 90, RISE_MS = 200, NOTE_MS = 320, OFF_MS = 450;

export class Stage3D {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.fx = { bar: true, note: true };
    this.light = !!opts.light;
    this.playing = false;
    this.barT0 = -1e9; this.noteT0 = -1e9; this.offT0 = -1e9;
    this.level = -1; this._lastBarLevel = 0;
    const c = this.canvas = document.createElement('canvas'); c.width = 64; c.height = 64;
    this.ctx = c.getContext('2d');
    this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace;
    scene.background = this.tex;
    this._draw(0, true);
  }
  setTheme(light) { if (this.light === !!light) return; this.light = !!light; this._draw(this.level < 0 ? 0 : this.level, true); }
  setFx(fx) { this.fx = Object.assign({}, this.fx, fx); }
  setPlaying(p) {
    p = !!p; if (p === this.playing) return;
    this.playing = p;
    if (!p) { this._lastBarLevel = this._barLevel(performance.now()); this.offT0 = performance.now(); }
  }
  /** compasso novo */
  bar(now = performance.now()) {
    if (!this.fx.bar || !this.playing) return;
    // luz ainda apagada (começo da música): só acende; acesa: apaga rapidinho e acende de novo
    this.barT0 = this._barLevel(now) < 0.05 ? now - DIP_MS : now;
  }
  /** nota nova do instrumento */
  note(now = performance.now()) { if (this.fx.note && this.playing) this.noteT0 = now; }

  _barLevel(now) {
    if (!this.fx.bar || this.barT0 < 0) return 0;
    const t = now - this.barT0;
    if (t < 0) return BAR_LEVEL;
    if (t < DIP_MS) return BAR_LEVEL * (1 - t / DIP_MS);   // apaga
    if (t < DIP_MS + RISE_MS) { const k = (t - DIP_MS) / RISE_MS; return BAR_LEVEL * k * k * (3 - 2 * k); }   // acende
    return BAR_LEVEL;
  }
  _level(now) {
    if (!this.playing) {                     // parou: apaga devagar
      const k = Math.min(1, (now - this.offT0) / OFF_MS);
      return (this._lastBarLevel || 0) * (1 - k);
    }
    let lv = this._barLevel(now);
    if (this.fx.note) {
      const t = now - this.noteT0;
      // a virada do compasso apaga a luz por um instante: a nota que cai junto só acende depois dela
      const after = this.fx.bar ? Math.min(1, Math.max(0, (now - this.barT0 - DIP_MS * 0.6) / 60)) : 1;
      if (t >= 0 && t < NOTE_MS) lv += (NOTE_PEAK - lv * 0.4) * Math.exp(-t / (NOTE_MS / 3.2)) * after;
    }
    return Math.min(1, lv);
  }
  /** avança a animação; devolve true enquanto o fundo estiver mudando */
  step(now) {
    const lv = this._level(now);
    if (Math.abs(lv - this.level) < 0.004) return lv > 0.004 && this.playing && (now - this.noteT0 < NOTE_MS || now - this.barT0 < DIP_MS + RISE_MS);
    this._draw(lv);
    return true;
  }
  _draw(lv, force) {
    if (!force && Math.abs(lv - this.level) < 0.004) return;
    this.level = lv;
    const L = LOOK[this.light ? 'light' : 'dark'], g = this.ctx, w = 64, h = 64;
    const base = new THREE.Color(L.base), glow = new THREE.Color(L.glow);
    const mix = k => '#' + base.clone().lerp(glow, k).getHexString();
    const gr = g.createRadialGradient(w / 2, h * 0.52, 0, w / 2, h * 0.52, w * 0.72);
    gr.addColorStop(0, mix(L.inner * lv)); gr.addColorStop(0.55, mix(L.inner * lv * 0.45)); gr.addColorStop(1, mix(L.outer * lv));
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    this.tex.needsUpdate = true;
    if (this.scene.fog) this.scene.fog.color.set(L.base);
  }
  get color() { return LOOK[this.light ? 'light' : 'dark'].base; }
}
