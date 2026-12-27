/* Tab Studio — cascata 3D do teclado: as notas descem de cima, como fachos de holograma,
 * e caem na ponta de trás de cada tecla (encostado no teclado). Mesmo relógio e mesma linha do
 * tempo da cascata 2D (setTimeline/setClock), com muito mais música visível acima das teclas. */
import * as THREE from 'three';
import { VIVID, sharpMix } from './keyboard2d.js';
import { clampPitch, isBlack } from './pianokeys.js';

export const HOLO_DEFAULTS = { fall: 6, colors: 'seal' };
const NAT_PC = [0, 2, 4, 5, 7, 9, 11], ONE = '#b07cff';
function noteColor(m, mode) {
  const pc = ((m % 12) + 12) % 12; let i = NAT_PC.indexOf(pc); const sharp = i < 0; if (sharp) i = NAT_PC.indexOf(pc - 1);
  if (mode === 'one') return sharp ? '#7f55c4' : ONE;
  return sharp ? sharpMix(VIVID[i], VIVID[(i + 1) % 7]) : VIVID[i];
}
const MAXN = 600, MAXB = 40;

export class HoloFall {
  /** keyX(m): x da tecla · KL: comprimento da tecla branca · scene: onde desenhar */
  constructor(scene, keyX, KL, KW) {
    this.keyX = keyX; this.KL = KL; this.KW = KW;
    this.z = -KL / 2 + 0.9;                       // ponta de trás da tecla, encostada no teclado
    this.CH = 36; this.opts = Object.assign({}, HOLO_DEFAULTS);
    this.clk = { tick: 0, t: performance.now(), playing: false, tpms: 0.8 }; this.shown = 0;
    this.tlFn = null; this.tl = null;
    const g = this.group = new THREE.Group(); g.visible = false; scene.add(g);
    const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
    // texturas do holograma: miolo mais forte embaixo e apagando para cima; facho com bordas suaves
    const tex = (w, h, paint) => { const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
    const coreTex = tex(4, 64, (g, w, h) => { const gr = g.createLinearGradient(0, h, 0, 0); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.25, '#d0d0d0'); gr.addColorStop(1, '#5a5a5a'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(0,0,0,.18)'; for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1); });   // linhas finas, jeito de holograma
    const glowTex = tex(64, 4, (g, w) => { const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#000000'); gr.addColorStop(0.3, '#6a6a6a'); gr.addColorStop(0.5, '#ffffff'); gr.addColorStop(0.7, '#6a6a6a'); gr.addColorStop(1, '#000000'); g.fillStyle = gr; g.fillRect(0, 0, w, 4); });
    const add = (geo, n, op, order, map) => {
      const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#ffffff', map: map || null, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false }), n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.frustumCulled = false; m.renderOrder = order;
      m.setColorAt(0, new THREE.Color()); g.add(m); return m;
    };
    this.glow = add(box, MAXN, 0.5, 20, glowTex);         // facho largo, bem fraco
    this.core = add(box, MAXN, 0.8, 21, coreTex);         // miolo da nota
    this.head = add(box, MAXN, 1.0, 22);          // borda de baixo, mais forte (a "ponta" que encosta na tecla)
    this.bars = add(box, MAXB, 0.5, 19);          // linhas de compasso, bem apagadas
    // guias de cada Dó e a linha de chegada
    this.guides = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#3a3150', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.guides.frustumCulled = false; g.add(this.guides);
    this.land = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#5b3fd0', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.land.rotation.x = -Math.PI / 2; g.add(this.land);
    this._m = new THREE.Matrix4(); this._c = new THREE.Color(); this._p = new THREE.Vector3(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3();
  }
  setVisible(v) { this.group.visible = v; }
  setOptions(o) { Object.assign(this.opts, HOLO_DEFAULTS, o || {}); }
  setTimeline(fn) { this.tlFn = fn; this.tl = null; }
  invalidateTimeline() { this.tl = null; }
  setClock(tick, playing, tpms) {
    const now = performance.now();
    if (playing && this.clk.playing) {
      const pred = this.clk.tick + (now - this.clk.t) * this.clk.tpms;
      if (Math.abs(pred - tick) < 240 * (tpms || 1)) tick = pred + (tick - pred) * 0.35;
    }
    this.clk = { tick, t: now, playing: !!playing, tpms: tpms > 0 ? tpms : this.clk.tpms };
    if (!playing && Math.abs(this.shown - tick) > 4000) this.shown = tick;
  }
  _nowTick(now) { const c = this.clk; return c.playing ? c.tick + Math.min(600, now - c.t) * c.tpms : c.tick; }
  timeline() {
    if (this.tl || !this.tlFn) return this.tl;
    let r = null; try { r = this.tlFn(); } catch (e) { r = null; }
    if (!r) return null;
    const notes = r.notes.filter(n => n.pitch != null).map(n => ({ pitch: clampPitch(n.pitch), s: n.s, e: Math.max(n.e, n.s + 30) })).sort((a, b) => a.s - b.s);
    let lo = 60, hi = 72, maxD = 0;
    if (notes.length) { lo = Math.min(...notes.map(n => n.pitch)); hi = Math.max(...notes.map(n => n.pitch)); }
    for (const n of notes) maxD = Math.max(maxD, n.e - n.s);
    this.tl = { notes, bars: r.bars || [], lo, hi, maxD, x0: this.keyX(lo) - this.KW, x1: this.keyX(hi) + this.KW };
    this._frame();
    return this.tl;
  }
  /** altura da cascata (definida pela câmera) e moldura: guias dos Dós e a faixa de chegada */
  setHeight(h) { this.CH = h; this._frame(); }
  _frame() {
    const tl = this.tl; const x0 = tl ? tl.x0 - 2 : -60, x1 = tl ? tl.x1 + 2 : 60;
    const pts = [];
    if (tl) for (let m = Math.ceil((tl.lo - 1) / 12) * 12; m <= tl.hi + 1; m += 12) { const x = this.keyX(m) - this.KW / 2; pts.push(x, 1, this.z - 0.6, x, 1 + this.CH, this.z - 0.6); }
    this.guides.geometry.dispose(); const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); this.guides.geometry = gg;
    this.land.scale.set(x1 - x0, 0.5, 1); this.land.position.set((x0 + x1) / 2, 1.75, this.z);
    this._bx = [x0, x1];
  }
  _put(mesh, i, x, y, z, w, h, d, col, k) {
    this._p.set(x, y, z); this._s.set(w, Math.max(0.02, h), d); this._m.compose(this._p, this._q, this._s);
    mesh.setMatrixAt(i, this._m); this._c.set(col).multiplyScalar(k); mesh.setColorAt(i, this._c);
  }
  /** desenha a posição atual; devolve true enquanto houver movimento */
  update(now) {
    if (!this.group.visible) return false;
    const tl = this.timeline();
    const target = this._nowTick(now);
    let moving = this.clk.playing;
    if (this.clk.playing) this.shown = target;
    else { const d = target - this.shown; if (Math.abs(d) < 2) this.shown = target; else { this.shown += d * 0.25; moving = true; } }
    const cur = this.shown, CH = this.CH, z = this.z;
    const upt = CH / Math.max(200, this.opts.fall * 1000 * this.clk.tpms);   // unidades por tick
    const span = CH / upt;
    let n = 0, nb = 0;
    if (tl) {
      const N = tl.notes; let lo = 0, hi = N.length;
      const from = cur - tl.maxD; while (lo < hi) { const mid = (lo + hi) >> 1; if (N[mid].s < from) lo = mid + 1; else hi = mid; }
      for (let i = lo; i < N.length && N[i].s <= cur + span * 1.04 && n < MAXN; i++) {
        const t = N[i]; if (t.e <= cur) continue;
        const black = isBlack(t.pitch), land = black ? 1.75 : 1.0;
        const yb = land + Math.max(0, (t.s - cur) * upt), yt = Math.min(land + CH * 1.04, land + (t.e - cur) * upt - Math.min(0.35, (t.e - t.s) * upt * 0.2));
        if (yt - yb < 0.05) continue;
        const rel = (yb - land) / CH, fade = rel < 0.6 ? 1 : Math.max(0, 1 - (rel - 0.6) / 0.44);
        const hit = t.s <= cur + 1;                  // tocando: o facho encosta na tecla e brilha mais
        const col = noteColor(t.pitch, this.opts.colors), w = this.KW * (black ? 0.46 : 0.7), x = this.keyX(t.pitch), zz = z + (black ? 0.4 : 0);
        this._put(this.glow, n, x, yb, zz, w * 2.1, yt - yb, 1.6, col, fade * (hit ? 0.9 : 0.5));
        this._put(this.core, n, x, yb, zz, w, yt - yb, 0.7, col, fade * (hit ? 1 : 0.7));
        this._put(this.head, n, x, yb, zz, w * 1.06, Math.min(0.32, yt - yb), 0.8, col, fade * (hit ? 1.2 : 0.9));
        n++;
      }
      for (const b of tl.bars) {
        if (b.tick < cur || b.tick > cur + span || nb >= MAXB) continue;
        const y = 1 + (b.tick - cur) * upt, rel = (y - 1) / CH, fade = rel < 0.6 ? 1 : Math.max(0, 1 - (rel - 0.6) / 0.4);
        this._put(this.bars, nb++, (this._bx[0] + this._bx[1]) / 2, y, z - 0.6, this._bx[1] - this._bx[0], 0.07, 0.05, '#6c5a99', fade * 0.8);
      }
    }
    for (const [m, c] of [[this.glow, n], [this.core, n], [this.head, n], [this.bars, nb]]) { m.count = c; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    this.lastCount = n;
    return moving;
  }
}
