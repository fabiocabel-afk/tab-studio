/* Tab Studio — alavanca (Floyd Rose) na superstrat 3D.
 * Estende o Fretboard3D do app sem mudar nada nele: a ponte gira no apoio da frente, a haste vai junto
 * e todas as cordas acompanham (afrouxam e balançam ao descer, esticam ao subir).
 * Os pontos usam o formato do Guitar Pro/alphaTab: { offset: 0..60, value: quartos de tom }. */
import * as THREE from 'three';
import { Fretboard3D } from './fretboard3d.js';
import { ssSpacing, ssMaterials } from './superstrat3d.js';

const RAD = Math.PI / 180, L = 100, SEG = 180, RING = 6;
const PIV = new THREE.Vector3(98.4, -0.35, 0);       // apoio da ponte (facas nos dois pinos)
const REST = -94 * RAD;                                // haste caída: pendurada para o chão, um pouco para trás
const SWING = 480;                                     // tempo do giro da haste até a posição de uso
const SOON = 650;                                      // alavancada tão perto que a haste já precisa sair
const STAY = 2500;                                     // outra alavancada logo depois: a haste nem desce
const BACK_MS = 130;                                   // volta das molas ao soltar

const ARMS = new Map();

/** semitons → inclinação da ponte. Descer levanta a traseira; subir a afunda no corpo */
export function bridgeAngle(semis) {
  return semis < 0 ? 12.5 * RAD * (1 - Math.exp(semis / 5)) : -6 * RAD * (1 - Math.exp(-semis / 3));
}

export class WhammyFretboard extends Fretboard3D {
  _buildSS() {
    super._buildSS();
    const floyd = this.pickPlane.getObjectByName('floyd');
    floyd.add(this.arm = this._arm());
    this._armTurn(this.armAng == null ? REST : this.armAng);
    this.floyd = floyd; this.floydY = floyd.position.y;
    this._pose(this.wNow || 0);
  }
  /* haste: montada uma vez por número de cordas */
  _arm() {
    if (!ARMS.has(this.N)) ARMS.set(this.N, this._makeArm());
    return ARMS.get(this.N).clone(true);
  }
  _makeArm() {
    const g = new THREE.Group(), M = ssMaterials(), n = this.N;
    g.name = 'arm';
    const z0 = -(ssSpacing(100, n) * (n - 1) / 2 + 2.0), v = (x, y, z) => new THREE.Vector3(x, y, z);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 1.1, 32), M.Metal); collar.position.set(102.4, 1.0, z0);
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.5, 6), M.Metal); nut.position.set(102.4, 1.75, z0);
    const curve = new THREE.CatmullRomCurve3([v(102.4, 0.9, z0), v(102.4, 2.3, z0), v(102.1, 3.3, z0 - 0.05), v(101.0, 4.0, z0 - 0.2), v(98, 4.5, z0 - 0.55), v(90, 5.1, z0 - 1.6), v(80.5, 5.2, z0 - 2.7)], false, 'centripetal');
    const rod = new THREE.Mesh(new THREE.TubeGeometry(curve, 90, 0.33, 14), M.Metal);
    const a = v(84.6, 5.2, z0 - 2.24), b = v(79.6, 5.2, z0 - 2.8), len = a.distanceTo(b);
    const tip = new THREE.Mesh(new THREE.CapsuleGeometry(0.56, len, 10, 24), M.Black);
    tip.position.copy(a).add(b).multiplyScalar(0.5);
    tip.quaternion.setFromUnitVectors(v(0, 1, 0), b.clone().sub(a).normalize());
    g.add(collar, nut, rod, tip);
    g.traverse(o => { if (o.isMesh) { o.userData.shared = true; } });
    // gira em volta do encaixe na ponte
    g.children.forEach(o => { o.position.x -= 102.4; o.position.z -= z0; });
    g.position.set(102.4, 0, z0);
    return g;
  }

  /* ---------- haste: caída ↔ na mão ---------- */
  _armTurn(a) { this.armAng = a; if (this.arm) this.arm.rotation.y = a; }
  /** leva a haste à posição de uso em ms. No app: chamar uma nota antes, com o tempo que falta para a alavancada.
   *  Devolve quanto falta para chegar (0 = já está lá) */
  armUp(ms = SWING) {
    const now = performance.now(), m = this._am;
    if (m && m.up && m.t0 + m.dur - now <= ms) return Math.max(0, m.t0 + m.dur - now);
    if (!m && this.armAng === 0) return 0;
    this._am = { up: true, from: this.armAng, t0: now, dur: Math.max(60, ms) }; this.dirty = true;
    return this._am.dur;
  }
  /** solta a haste: cai com o próprio peso, passa um pouco e balança até parar */
  armDown() {
    if (this.armAng === REST && !this._am || this._am && !this._am.up) return;
    this._am = { up: false, from: this.armAng, t0: performance.now() }; this.dirty = true;
  }
  get armReady() { return !this._am && this.armAng === 0; }
  _armStep(now) {
    const m = this._am; if (!m) return false;
    const t = Math.max(0, now - m.t0);
    if (m.up) {
      const k = Math.min(1, t / m.dur), e = k * k * (3 - 2 * k);
      this._armTurn(k >= 1 ? 0 : m.from * (1 - e)); if (k >= 1) this._am = null;
    } else {
      const s = t / 1000;
      if (s > 1.9) { this._armTurn(REST); this._am = null; }
      else this._armTurn(REST + (m.from - REST) * Math.exp(-2.7 * s) * Math.cos(5.4 * s));
    }
    return true;
  }

  /* ---------- a música manda ---------- */
  /** notes trazem wh (pontos da alavanca), whMs e whId; upcoming traz as próximas, com at = ms até soar */
  play(notes, durMs, upcoming, preview) {
    super.play(notes, durMs, upcoming, preview);
    if (this.kind !== 'superstrat') return;
    if (this.armAng == null) this.armAng = REST;
    const w = notes.find(n => n.wh);
    if (w) { if (!this.armReady) this.armUp(110); this.whammy(w.wh, Math.max(60, w.whMs || durMs), w.whId); return; }
    let first = Infinity, next = Infinity;
    for (const n of upcoming || []) { if (n.at < first) first = n.at; if (n.wh && n.at < next) next = n.at; }
    const up = this.armAng === 0 || (this._am && this._am.up);
    // sai uma nota antes; em notas muito rápidas, algumas antes, para o giro não ficar brusco
    if (next < Infinity && (next <= first + 5 || next <= SOON || (up && next <= STAY))) this.armUp(Math.min(SWING, Math.max(60, next * 0.85)));
    else this.armDown();
  }
  stopAll() { super.stopAll(); if (this._wp || this._hand != null) this._release(); }
  /** parado: haste na mão só se a nota mostrada usa a alavanca (ex.: música que já começa com ela) */
  showStatic(notes, cursorString) {
    super.showStatic(notes, cursorString);
    if (this.kind !== 'superstrat') return;
    if (this.armAng == null) this.armAng = REST;
    if ((notes || []).some(n => n.wh)) this.armUp(); else this.armDown();
  }

  /* ---------- comando ---------- */
  /** alavancada escrita na tablatura */
  whammy(points, durMs, id) {
    const now = performance.now(), w = this._wp;
    if (w && id != null && w.id === id && now - w.t0 < w.dur * 0.9) return;      // outra voz mudou no meio da mesma alavancada
    this._wp = { points, dur: durMs, t0: now, id }; this._hand = null; this._back = null; this.dirty = true;
  }
  /** alavanca na mão (semitons); null = soltou */
  hold(semis) {
    if (semis == null) { if (this._hand != null) this._release(); return; }
    this._wp = null; this._back = null; this._hand = semis; this.dirty = true;
  }
  _release() { this._back = { from: this.wNow || 0, t0: performance.now() }; this._hand = null; this._wp = null; }
  get semis() { return this.wNow || 0; }

  _semisAt(now) {
    if (this._hand != null) return this._hand;
    if (this._wp) {
      const p = (now - this._wp.t0) / this._wp.dur;
      if (now - this._wp.t0 < this._wp.dur + 60) return this._bendAt(this._wp.points, Math.max(0, Math.min(1, p))) / 2;   // folga para emendar na próxima
      this.wNow = this._bendAt(this._wp.points, 1) / 2; this._release();
    }
    if (this._back) {
      const t = now - this._back.t0;
      if (t < BACK_MS * 6) return this._back.from * Math.exp(-t / BACK_MS * 1.6) * Math.cos(t / BACK_MS * 1.9);   // molas: passa um pouco e assenta
      this._back = null;
    }
    return 0;
  }
  _pose(semis) {
    this.wNow = semis;
    if (!this.floyd) return;
    const a = this.wAng = bridgeAngle(semis), c = Math.cos(a), s = Math.sin(a), px = PIV.x, py = PIV.y + this.floydY;
    this.floyd.rotation.z = a;
    this.floyd.position.set(px - (px * c - PIV.y * s), py - (px * s + PIV.y * c), 0);
    // ponto onde a corda apoia no carrinho
    const dx = L - px, dy = this.yBase - py;
    this.endX = px + dx * c - dy * s; this.endY = py + dx * s + dy * c;
    this.slack = semis < 0 ? 1 - Math.exp(semis / 6) : 0;
  }
  _update(now) {
    if (!this.isSS()) { this._wp = this._back = this._hand = null; this.wNow = 0; return super._update(now); }
    const w = this._semisAt(now), moved = Math.abs(w - (this.wNow || 0)) > 1e-4;
    this._t = now;
    const swing = this._armStep(now);
    if (moved) this._pose(w);
    const anim = super._update(now), busy = Math.abs(w) > 1e-3 || moved || !!this._wp || !!this._back;
    // cordas paradas também mexem: a alavanca puxa todas ao mesmo tempo
    if (busy || this._wasBusy) for (let s = 1; s <= this.N; s++) { const st = this.strings[s]; if (st && !(st.lastLevel > 0)) this._shapeString(st, 0, 0, 0, 0); }
    this._wasBusy = busy;
    return anim || busy || swing;
  }
  _shapeString(st, fingerX, dz, vibAmp, phase) {
    if (!this.isSS() || !this.floyd) return super._shapeString(st, fingerX, dz, vibAmp, phase);
    const sl = this.slack || 0, y0 = this.yBase, ex = this.endX, ey = this.endY;
    const amp = vibAmp * (1 + 1.6 * sl), t = (this._t || 0) / 1000;
    const wob = sl * 0.34 * Math.sin(t * (30 - st.s * 1.5) + st.s * 1.7), sag = sl * 0.2;
    for (const g of [st.mesh.geometry, st.glow.geometry]) {
      const r = g.userData.r, p = g.attributes.position.array;
      for (let i = 0; i <= SEG; i++) {
        const u = i / SEG, x = u * ex, free = x > fingerX ? (x - fingerX) / (ex - fingerX) : 0;
        const bow = Math.sin(Math.PI * free);
        let side = 0, vy = 0;
        if (dz !== 0 && fingerX > 0) side = dz * (x <= fingerX ? x / fingerX : 1 - free);
        if (amp > 0) vy = amp * bow * Math.sin(phase * (1 - 0.45 * sl)) + amp * 0.35 * Math.sin(2 * Math.PI * free) * Math.sin(phase * 2.03);
        const cz = this.stringZ(st.s, u * L) + side + wob * bow;
        const cy = Math.max(0.2 + r * 0.5, y0 + (ey - y0) * u + vy - sag * bow);     // não atravessa os trastes
        for (let j = 0; j < RING; j++) { const a = j / RING * Math.PI * 2, k = (i * RING + j) * 3; p[k] = x; p[k + 1] = cy + Math.cos(a) * r; p[k + 2] = cz + Math.sin(a) * r; }
      }
      g.attributes.position.needsUpdate = true; g.computeBoundingSphere();
    }
  }
}
