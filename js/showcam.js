/* Tab Studio — "Câmera de show" dentro de cada visão 3D: aplica o plano pedido pelo diretor (js/director.js)
   com corte seco e, entre um corte e outro, um movimento lento (aproxima e gira um pouco), como câmera
   de mão. Se a pessoa mexe na câmera com o dedo, o diretor espera 10 s e depois volta. */
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const DRIFT_MS = 9000, MANUAL_MS = 10000;

export class ShowCam {
  constructor(inst) {
    this.i = inst; this.on = false; this.want = null; this.cur = null; this.pose = null;
    this.t0 = 0; this.manualUntil = 0; this.playing = false; this.n = 0;
    inst.controls.addEventListener('start', () => { if (this.on) this.manualUntil = performance.now() + MANUAL_MS; });
  }
  enable(on) {
    if (this.on === !!on) return;
    this.on = !!on; this.cur = null; this.pose = null; this.manualUntil = 0;
    if (on) { this._keepPolar = this.i.controls.maxPolarAngle; }
    else if (this._keepPolar != null) this.i.controls.maxPolarAngle = this._keepPolar;
  }
  /** plano do roteiro ({ name, focus }); playing = a música está tocando (o movimento lento só anda tocando) */
  request(shot, playing) {
    this.playing = !!playing;
    if (!this.on || !shot) return;
    this.want = shot;
    if (performance.now() < this.manualUntil) return;
    if (!this.cur || this.cur !== shot) this._apply(shot);
  }
  _apply(shot) {
    const p = this.i.shotPose(shot);
    if (!p) return;
    this.cur = shot; this.n++;
    this.pose = { pos: p.pos.clone(), target: p.target.clone(), yaw: (p.yaw != null ? p.yaw : 0.09) * (this.n % 2 ? 1 : -1), dolly: p.dolly != null ? p.dolly : 0.08, lift: p.lift || 0 };
    this.i.controls.maxPolarAngle = Math.PI * 0.97;     // planos de baixo para cima
    this.t0 = performance.now();
    this._place(0);
  }
  _place(k) {
    const P = this.pose, cam = this.i.camera, c = this.i.controls;
    const e = k * k * (3 - 2 * k);   // suave no começo e no fim
    const off = P.pos.clone().sub(P.target).applyAxisAngle(UP, P.yaw * e).multiplyScalar(1 - P.dolly * e);
    const tgt = P.target.clone(); tgt.y += P.lift * e;
    cam.position.copy(tgt).add(off); c.target.copy(tgt); cam.lookAt(tgt);
    this.i.dirty = true;
  }
  /** chamada a cada quadro: devolve true enquanto anda (para a visão redesenhar) */
  step(now) {
    if (!this.on || !this.pose) return false;
    if (now < this.manualUntil) return false;
    if (this.want && this.want !== this.cur) { this._apply(this.want); return true; }
    if (!this.playing) return false;
    const k = Math.min(1, (now - this.t0) / DRIFT_MS);
    this._place(k);
    return k < 1;
  }
}
/** distância para enquadrar "w" de largura (e "h" de altura) com a câmera atual */
export function distFor(camera, w, h) {
  const aspect = camera.aspect || 2, vfov = THREE.MathUtils.degToRad(camera.fov), hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
  return Math.max((w / 2) / Math.tan(hfov / 2), ((h || 0) / 2) / Math.tan(vfov / 2));
}
