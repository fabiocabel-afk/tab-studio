/* Tab Studio — bateria em 3D (three.js).
 * Modelo: "Rack Drum Set" (Blend Swap #85792, licença CC0), só a geometria;
 * cores próprias do app (casco vermelho como a Les Paul, pratos de bronze, ferragens cromadas).
 * A peça tocada acende na cor de quem bate (mãos = laranja, pés = verde),
 * a pele recebe a "baqueta" e os pratos balançam. */
import * as THREE from 'three';
import { Stage3D } from './stage3d.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { careGL } from './glcare.js';
import { ShowCam, distFor } from './showcam.js';
import { FocusCam } from './focuscam.js';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { pieceOf, buildKit, velocityOf, LIMB_COLORS, BASE_NAMES, CYM_HIT } from './drumkit.js';
import { SHELL as LAC, cymbalCanvas, anisoCanvas, headCanvas, rugCanvas } from './drumlook.js';

const DR_URL = new URL('../models/drums.glb', import.meta.url).href;
// nome do material no modelo → [cor, metal, aspereza]
const DR_COLORS = {
  oil_finnish: [LAC.base, 0.1, 0.32], head_beat: ['#ebe5d6', 0, 0.75], head_snare: ['#f4f0e6', 0, 0.7], bd_head_beat: ['#ebe5d6', 0, 0.75],
  head_res: ['#d9d2c0', 0, 0.8], bd_reshead: [LAC.base, 0.1, 0.32],
  cymbal_01: ['#c9a04a', 1, 0.3], cymbal_01_brand: ['#c9a04a', 1, 0.3], cymbal_02: ['#c49a45', 1, 0.34], cymbal_03: ['#b8733a', 1, 0.32],
  chrome: ['#e2e4ea', 1, 0.12], thread: ['#c9ccd3', 1, 0.3], rough_chrome: ['#c9ccd3', 1, 0.35], alu: ['#c8ccd2', 1, 0.3],
  bras: ['#b5913a', 1, 0.3], ruthenium: ['#3c3d43', 1, 0.28], metal_dark: ['#2a2b30', 0.8, 0.4], metal: ['#9a9da5', 1, 0.3],
  brushed_finnish: ['#8d9098', 1, 0.42], finnish: ['#8d9098', 1, 0.42], bd_pedal_brand: ['#2c2c31', 0.7, 0.45],
  rubber: ['#151517', 0, 0.9], rubber_red: ['#8a1a1a', 0, 0.8], felt: ['#6b1a1a', 0, 1], plastic: ['#1c1c1e', 0.1, 0.5], leather: ['#141416', 0.05, 0.55]
};
let DR_PROMISE = null;
function loadDrums() {
  if (!DR_PROMISE) {
    const loader = new GLTFLoader();
    // no link de visualização o modelo vem embutido num .js (o servidor de lá não entrega .glb),
    // carregado só quando a bateria 3D é aberta
    const embedded = window.TABSTUDIO_DR_SRC && !window.TABSTUDIO_DR_B64
      ? new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = window.TABSTUDIO_DR_SRC; sc.onload = res; sc.onerror = () => rej(new Error('não foi possível baixar a bateria 3D')); document.head.appendChild(sc); })
      : Promise.resolve();
    const src = embedded.then(() => window.TABSTUDIO_DR_B64
      ? loader.parseAsync(Uint8Array.from(atob(window.TABSTUDIO_DR_B64), c => c.charCodeAt(0)).buffer, '')
      : loader.loadAsync(DR_URL));
    DR_PROMISE = src.then(g => g.scene);
    DR_PROMISE.catch(() => { DR_PROMISE = null; });
  }
  return DR_PROMISE;
}

/** deixa o modelo da bateria pronto antes de abrir o 3D */
export function preloadDrums() { return loadDrums().catch(() => null); }

// tambores do modelo, do mais agudo ao mais grave
const TOMS_3D = ['tt10', 'tt12', 'ft14', 'ft16'];
const TOM_NAMES = { tt10: 'Tom 1', tt12: 'Tom 2', ft14: 'Surdo', ft16: 'Surdo 2' };
const DRUMS_3D = new Set(['kick', 'snare', 'tt10', 'tt12', 'ft14', 'ft16']);   // tambores: casco + pele + ferragens vibram juntos
const CYM_IDS = ['hihat', 'crash1', 'crash2', 'ride', 'china', 'splash'];

export class Drums3D {
  constructor(canvas, opts) {
    this.canvas = canvas; this.opts = opts || {};
    this.visible = true; this.dirty = true; this.view = 'player';
    this.hits = new Map(); this.preview = new Map();
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, matchMedia('(pointer: coarse)').matches ? 1.25 : 1.5)); r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.2;
    const sc = this.scene = new THREE.Scene(); this.stage = new Stage3D(sc, { light: (opts || {}).light });
    careGL(this, 0.6);   // reflexos para os metais (e refeitos se a placa de vídeo for liberada)
    this.camera = new THREE.PerspectiveCamera(38, 2, 0.05, 50);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true; this.controls.maxPolarAngle = Math.PI * 0.495; this.controls.minDistance = 0.6; this.controls.maxDistance = 8;
    this.controls.addEventListener('change', () => { this.dirty = true; });
    this.show = new ShowCam(this);   // "Câmera de show"
    this.focus = new FocusCam(this); // "Espectador (foco)"
    sc.add(new THREE.HemisphereLight('#e2dcff', '#1a1210', 0.9));
    const dl = new THREE.DirectionalLight('#ffffff', 1.6); dl.position.set(1.5, 3.5, 2.5); sc.add(dl);
    const dl2 = new THREE.DirectionalLight('#ffe2c0', 0.6); dl2.position.set(-2, 2, -2); sc.add(dl2);
    // chão
    const rugTex = new THREE.CanvasTexture(rugCanvas(512)); rugTex.colorSpace = THREE.SRGBColorSpace;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.9, 64), new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.97 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -0.002; sc.add(floor);
    this.kitGroup = new THREE.Group(); sc.add(this.kitGroup);
    this.setKit([]);
    this.ready = loadDrums().then(model => { this._build(model); this.dirty = true; }).catch(e => { this.loadError = e; if (this.opts.onError) this.opts.onError(e); });
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas.parentElement || canvas);
    this.resize(); this.setView('player');
    this._loop = this._loop.bind(this); requestAnimationFrame(this._loop);
  }

  _mat(name) {
    const C = DR_COLORS[name] || ['#888888', 0.5, 0.5];
    // casco: laca com verniz por cima (o brilho "molhado" de bateria de verdade)
    if (name === 'oil_finnish' || name === 'bd_reshead') return new THREE.MeshPhysicalMaterial({ color: C[0], metalness: C[1], roughness: C[2], clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.8 });
    return new THREE.MeshStandardMaterial({ color: C[0], metalness: C[1], roughness: C[2], envMapIntensity: name === 'oil_finnish' || name === 'bd_reshead' ? 0.55 : 1 });
  }
  /** casco dos dois lados: laca por fora, madeira crua por dentro (no mesmo desenho, para não pesar) */
  _shellMat(m0) {
    if (!this._shell) {
      const m = this._shell = m0.clone(); m.side = THREE.DoubleSide;
      m.onBeforeCompile = sh => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.47, 0.30, 0.17);');
      };
      m.customProgramCacheKey = () => 'shell-inside';
    }
    return this._shell;
  }
  _build(model) {
    model = model.clone(true);
    model.updateMatrixWorld(true);
    const shared = new Map(); const getShared = n => { if (!shared.has(n)) shared.set(n, this._mat(n)); return shared.get(n); };
    this.parts = new Map();   // id → { meshes, mats, center, normal, base }
    const statics = [];
    model.traverse(o => {
      if (!o.isMesh) return;
      const tag = (o.parent && o.parent.name && !o.parent.isScene && o.parent.name !== 'Scene' ? o.parent.name : o.name).split('.')[0];
      const m = /^(HEAD|CYM|PEDAL|SHELL|HW|RES|RESHEAD)_(.+)$/.exec(tag);
      const matName = o.material && o.material.name;
      o.userData.tag = tag;
      const body = m && ['SHELL', 'HW', 'RES', 'RESHEAD'].includes(m[1]);
      if (m && (!body || DRUMS_3D.has(m[2]))) {
        const id = m[1] === 'PEDAL' ? 'pedal_' + m[2] : m[2];
        if (!this.parts.has(id)) this.parts.set(id, { meshes: [], lit: [], kind: m[1] === 'CYM' ? 'CYM' : m[1] === 'PEDAL' ? 'PEDAL' : 'HEAD' });
        const part = this.parts.get(id);
        if (body) { o.material = getShared(matName); part.meshes.push(o); }
        else {
          // peças que acendem: material próprio para poder brilhar sozinho
          o.material = this._mat(matName); o.material.emissive = new THREE.Color('#000000');
          part.meshes.push(o); part.lit.push(o);
        }
      } else { o.material = getShared(matName); statics.push(o); }
    });
    // junta as peças fixas por material (poucas chamadas de desenho = leve no celular)
    const byMat = new Map();
    for (const o of statics) {
      let geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
      for (const name of Object.keys(geo.attributes)) if (!['position', 'normal'].includes(name)) geo.deleteAttribute(name);
      if (geo.index) geo = geo.toNonIndexed();
      const k = o.material.uuid; if (!byMat.has(k)) byMat.set(k, { mat: o.material, geos: [] }); byMat.get(k).geos.push(geo);
    }
    for (const { mat, geos } of byMat.values()) { const g = mergeGeometries(geos, false); if (g) this.kitGroup.add(new THREE.Mesh(g, mat)); }
    // peças animadas: ficam num "pivô" no centro delas (os pratos giram em volta do próprio centro)
    for (const [id, p] of this.parts) {
      // centro e tamanho pela pele/prato (as ferragens não contam)
      const box = new THREE.Box3(); p.lit.forEach(o => box.expandByObject(o));
      const center = box.getCenter(new THREE.Vector3());
      const pivot = new THREE.Group(); pivot.position.copy(center); this.kitGroup.add(pivot);
      // normal da pele/prato: média das normais da malha
      const nrm = new THREE.Vector3();
      for (const o of p.meshes) {
        const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
        if (p.lit.includes(o)) { const tmp = geo.clone(); tmp.computeVertexNormals(); const na = tmp.attributes.normal; for (let i = 0; i < na.count; i += 3) nrm.add(new THREE.Vector3(na.getX(i), na.getY(i), na.getZ(i))); }
        o.geometry = geo; o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1);
        o.geometry.translate(-center.x, -center.y, -center.z);
        pivot.add(o);
        // tambor "oco": sem isto, olhando por dentro (ou pelo lado do baterista no bumbo) a pele e o casco
        // sumiam e dava para ver através. Peles: os dois lados; casco: madeira por dentro.
        const tg = o.userData.tag || '';
        if (/^(HEAD|RES|RESHEAD)_/.test(tg)) o.material.side = THREE.DoubleSide;
        else if (/^SHELL_/.test(tg)) { o.material = this._shellMat(o.material); o.userData.inner = true; }
      }
      if (nrm.lengthSq() < 1e-6 || Math.abs(nrm.normalize().y) < 0.2) nrm.set(0, 1, 0);
      if (nrm.y < 0) nrm.negate();
      // o bumbo fica de pé: a "frente" da pele é virada para o baterista (-z)
      if (id === 'kick') nrm.set(0, 0, -1);
      const size = box.getSize(new THREE.Vector3());
      p.pivot = pivot; p.center = center; p.normal = nrm; p.radius = Math.max(size.x, size.z, id === 'kick' ? size.y : 0) / 2;
      this._finish(id, p);
      p.mats = p.lit.map(o => o.material); p.base = p.mats.map(m => m.color.clone());
    }
    try { this._rigPedals(); } catch (e) { this.pedals = null; console.warn('pedal 3D sem animação', e); }
    // ponta da baqueta (uma por peça) e anel da prévia
    this.sticks = new Map(); this.rings = new Map();
    const sGeo = new THREE.SphereGeometry(1, 20, 14), rGeo = new THREE.TorusGeometry(1, 0.12, 8, 32);
    for (const [id, p] of this.parts) {
      if (id.startsWith('pedal_')) continue;
      const sm = new THREE.Mesh(sGeo, new THREE.MeshBasicMaterial({ color: LIMB_COLORS.hand, transparent: true }));
      sm.visible = false; this.scene.add(sm); this.sticks.set(id, sm);
      const rm = new THREE.Mesh(rGeo, new THREE.MeshBasicMaterial({ color: LIMB_COLORS.hand }));
      rm.visible = false; this.scene.add(rm); this.rings.set(id, rm);
      // onde a baqueta bate: perto do centro, um pouco para o lado do baterista
      const hit = p.center.clone();
      if (id === 'kick') hit.add(new THREE.Vector3(0, -p.radius * 0.25, -0.24));
      else if (id.startsWith('CYM') || CYM_IDS.includes(id)) hit.add(new THREE.Vector3(0, 0, -p.radius * 0.55)).add(p.normal.clone().multiplyScalar(0.02));
      else hit.add(new THREE.Vector3(0, 0, -p.radius * 0.25)).add(p.normal.clone().multiplyScalar(0.015));
      p.hitPoint = hit;
      const r = Math.max(0.018, Math.min(0.03, p.radius * 0.14));
      sm.scale.setScalar(r); sm.position.copy(hit);
      rm.scale.setScalar(r * 1.1); rm.position.copy(hit).add(p.normal.clone().multiplyScalar(0.01));
      rm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), p.normal);
    }
    this.built = true; this.dirty = true;
  }

  /* acabamento igual ao do 2D: textura do prato (torneado + martelado + nome) e da pele.
     As coordenadas da textura são uma projeção plana sobre a pele/prato,
     com o "pé" do texto virado para o baterista (no bumbo, para o chão). */
  _finish(id, p) {
    const cym = p.kind === 'CYM', head = p.kind === 'HEAD';
    if (!cym && !head) return;
    const n = p.normal.clone().normalize();
    const D = (id === 'kick' ? new THREE.Vector3(0, -1, 0) : new THREE.Vector3(0, 0, -1));
    D.addScaledVector(n, -n.dot(D)).normalize();
    const Rt = new THREE.Vector3().crossVectors(n, D).normalize();
    const R = Math.max(1e-4, p.radius);
    const label = TOM_NAMES[id] || BASE_NAMES[id] || '';
    let map, aniso = null;
    if (cym) {
      map = new THREE.CanvasTexture(cymbalCanvas(id, label, 512));
      aniso = new THREE.CanvasTexture(anisoCanvas(id, 256)); aniso.colorSpace = THREE.NoColorSpace;
    } else map = new THREE.CanvasTexture(headCanvas(id === 'snare' ? 'snare' : id === 'kick' ? 'kick' : 'tom', id === 'kick' ? '' : label, 512));
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
    const v = new THREE.Vector3();
    for (const o of p.lit) {
      const pos = o.geometry.attributes.position, uv = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        uv[i * 2] = 0.5 + v.dot(Rt) / (2 * R); uv[i * 2 + 1] = 0.5 - v.dot(D) / (2 * R);
      }
      o.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const old = o.material;
      o.material = cym
        ? new THREE.MeshPhysicalMaterial({ color: '#ffffff', map, metalness: 1, roughness: 0.3, anisotropy: 0.8, anisotropyMap: aniso, envMapIntensity: 1.15 })
        : new THREE.MeshStandardMaterial({ color: '#ffffff', map, metalness: 0, roughness: 0.78, side: THREE.DoubleSide });
      o.material.emissive = new THREE.Color('#000000');
      if (old && old.dispose) old.dispose();
    }
  }

  /* kit da música → peça do modelo 3D */
  /** qual pé toca o bumbo: batidas espaçadas = pé direito; batidas rápidas em sequência alternam
   *  direito/esquerdo, como um baterista com pedal duplo */
  _kickFoot(now, vel) {
    const F = this.feet || (this.feet = { last: null, lastT: -1e9 });
    const gap = now - F.lastT;
    const foot = gap < 190 && F.last === 'R' ? 'L' : 'R';
    const P = this.pedals && this.pedals[foot];
    const p0 = P ? this._pressAt(P, now) : 0;
    this.hits.set('foot' + foot, { t0: now, vel, p0 });
    F.last = foot; F.lastT = now;
  }
  /** pressão do pedal (0 = solto, 1 = batedor encostado na pele), com a volta da mola */
  _pressAt(P, now) {
    const h = this.hits.get('foot' + P.foot); if (!h) return 0;
    if (h.static) return 1;
    const t = now - h.t0; if (t < 0) return 0;
    const ATT = 22;
    if (t < ATT) { const k = t / ATT; return h.p0 + (1 - h.p0) * (1 - (1 - k) * (1 - k)); }
    const u = t - ATT; if (u > 700) return 0;
    // volta puxada pela mola: passa um pouquinho do ponto de descanso e assenta
    return Math.exp(-u / 95) * Math.cos(u * 0.012);
  }
  /** separa do modelo as peças móveis do pedal duplo: as duas plataformas (giram no calcanhar),
   *  as correntes (descem com a ponta da plataforma) e os dois batedores (giram no eixo, em arco) */
  _rigPedals() {
    const kick = this.parts.get('kick'), ped = this.parts.get('pedal_kick');
    if (!kick || !ped) return;
    const comps = [];   // { o, tris:[...], box }
    const V = new THREE.Vector3();
    const scan = (o, off) => {
      let g = o.geometry; if (g.index) { g = g.toNonIndexed(); o.geometry = g; }
      const P = g.attributes.position, n = P.count / 3, par = new Int32Array(n).map((_, i) => i);
      const f = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
      const seen = new Map();
      for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
        const i = t * 3 + k, kk = Math.round(P.getX(i) * 1e4) + ',' + Math.round(P.getY(i) * 1e4) + ',' + Math.round(P.getZ(i) * 1e4);
        if (seen.has(kk)) { const a = f(seen.get(kk)), c = f(t); if (a !== c) par[a] = c; } else seen.set(kk, t);
      }
      const by = new Map();
      for (let t = 0; t < n; t++) { const r = f(t); if (!by.has(r)) by.set(r, { o, off, tris: [], box: new THREE.Box3() }); const c = by.get(r); c.tris.push(t); for (let k = 0; k < 3; k++) c.box.expandByPoint(V.fromBufferAttribute(P, t * 3 + k).add(off)); }
      by.forEach(c => comps.push(c));
    };
    for (const o of kick.meshes) if (/^HW_/.test(o.userData.tag || '')) scan(o, kick.center);
    for (const o of ped.meshes) scan(o, ped.center);
    const inBox = (b, x0, x1, y0, y1, z0, z1) => b.min.x >= x0 && b.max.x <= x1 && b.min.y >= y0 && b.max.y <= y1 && b.min.z >= z0 && b.max.z <= z1;
    const size = b => b.getSize(new THREE.Vector3());
    const take = new Set();
    // batedores: cabeça de feltro + haste + cubo, numa coluna estreita acima do eixo
    const heads = comps.filter(c => c.o.userData.tag === 'HW_kick' && c.tris.length > 60 && size(c.box).y > 0.025 && size(c.box).y < 0.06 && c.box.min.y > 0.2 && c.box.max.y < 0.4 && c.box.max.z < -0.22);
    if (heads.length < 1 || heads.length > 2) return;
    const batterZ = kick.center.z;   // plano da pele de batida
    const beaters = heads.map(h => {
      const xb = (h.box.min.x + h.box.max.x) / 2;
      const parts = comps.filter(c => c.o.userData.tag === 'HW_kick' && inBox(c.box, xb - 0.03, xb + 0.03, 0.13, 0.34, -0.34, -0.23));
      const hub = parts.filter(c => c.box.max.y < 0.16).sort((a, b) => b.tris.length - a.tris.length)[0];
      const axle = hub ? hub.box.getCenter(new THREE.Vector3()) : new THREE.Vector3(xb, 0.147, -0.256);
      parts.forEach(c => take.add(c));
      return { xb, parts, axle, head: h };
    });
    // plataformas: inclinadas, compridas, do calcanhar (longe do bumbo) até a ponta
    const boards = comps.filter(c => c.o.userData.tag === 'PEDAL_kick' && c.box.min.z < -0.55 && c.box.max.y > 0.05);
    const chains = comps.filter(c => c.o.userData.tag === 'PEDAL_kick' && c.box.min.y > 0.08 && c.box.max.y < 0.142 && Math.max(...size(c.box).toArray()) < 0.08);
    if (!boards.length) return;
    // agrupa plataformas por lado (as do pedal principal ficam perto do bumbo, no meio)
    const sideOf = c => ((c.box.min.x + c.box.max.x) / 2 > 0.2 ? 'L' : 'R');
    const feet = { R: { foot: 'R', boards: [], chains: [] }, L: { foot: 'L', boards: [], chains: [] } };
    boards.forEach(c => { feet[sideOf(c)].boards.push(c); take.add(c); });
    chains.forEach(c => { feet[sideOf(c)].chains.push(c); take.add(c); });
    // batedor do pé direito: o do lado do pedal principal; o do esquerdo: o do lado do eixo cardã
    beaters.sort((a, b) => a.xb - b.xb);
    if (beaters.length === 2) { feet.R.beater = beaters[0]; feet.L.beater = beaters[1]; } else feet.R.beater = beaters[0];

    // monta cada peça em um pivô; os triângulos saem da malha original
    const build = (list, pivotPos, matFor) => {
      const grp = new THREE.Group(); grp.position.copy(pivotPos); this.kitGroup.add(grp);
      // um desenho por material (peças do mesmo material juntas)
      const byMat = new Map();
      for (const c of list) { const m = matFor(c); if (!byMat.has(m)) byMat.set(m, []); byMat.get(m).push(c); }
      for (const [mat, cs] of byMat) {
        const nt = cs.reduce((a, c) => a + c.tris.length, 0), pos = new Float32Array(nt * 9), nor = new Float32Array(nt * 9);
        let j = 0;
        for (const c of cs) {
          const P = c.o.geometry.attributes.position, N = c.o.geometry.attributes.normal;
          for (const t of c.tris) { for (let k = 0; k < 3; k++) { const i = t * 3 + k, w = j * 9 + k * 3; pos[w] = P.getX(i) + c.off.x - pivotPos.x; pos[w + 1] = P.getY(i) + c.off.y - pivotPos.y; pos[w + 2] = P.getZ(i) + c.off.z - pivotPos.z; if (N) { nor[w] = N.getX(i); nor[w + 1] = N.getY(i); nor[w + 2] = N.getZ(i); } } j++; }
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        if (cs.every(c => c.o.geometry.attributes.normal)) g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); else g.computeVertexNormals();
        grp.add(new THREE.Mesh(g, mat));
      }
      return grp;
    };
    const glowMats = { R: new Map(), L: new Map() };
    const own = (foot) => c => { const m0 = c.o.material, M = glowMats[foot]; if (!M.has(m0)) { const m = m0.clone(); m.emissive = new THREE.Color('#000000'); M.set(m0, m); } return M.get(m0); };
    this.pedals = {};
    for (const foot of ['R', 'L']) {
      const F = feet[foot]; if (!F.boards.length) continue;
      // calcanhar = ponto mais baixo e mais longe do bumbo; ponta = ponto mais alto
      const bx = new THREE.Box3(); F.boards.forEach(c => bx.union(c.box));
      let heel = null, toe = null;
      for (const c of F.boards) { const P = c.o.geometry.attributes.position; for (const t of c.tris) for (let k = 0; k < 3; k++) { V.fromBufferAttribute(P, t * 3 + k).add(c.off); if (V.y < 0.012 && (!heel || V.z < heel.z)) heel = V.clone(); if (!toe || V.y > toe.y) toe = V.clone(); } }
      if (!heel || !toe) continue;
      const dir = toe.clone().sub(heel); dir.y = 0; dir.normalize();
      const axis = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
      // sinal: girar deve abaixar a ponta
      const tl = toe.clone().sub(heel).applyAxisAngle(axis, 0.1); if (tl.y > toe.y - heel.y) axis.negate();
      const pitch = Math.atan2(toe.y - heel.y, Math.hypot(toe.x - heel.x, toe.z - heel.z));
      const board = build(F.boards, heel, own(foot));
      const chain = F.chains.length ? build(F.chains, new THREE.Vector3(), c => c.o.material) : null;
      const P = { foot, board, chain, axis, boardMax: pitch * 0.55, toeLen: toe.clone().sub(heel).length(), mats: [...glowMats[foot].values()] };
      if (F.beater) {
        const B = F.beater;
        P.beater = build(B.parts, B.axle, own(foot));
        P.mats = [...glowMats[foot].values()];
        // ângulo em que a cabeça encosta na pele
        const hp = B.head; const pts = []; const HP = hp.o.geometry.attributes.position;
        for (const t of hp.tris) for (let k = 0; k < 3; k++) pts.push(V.fromBufferAttribute(HP, t * 3 + k).add(hp.off).sub(B.axle).clone());
        let hitA = 0.35;
        for (let a = 0; a < 1.2; a += 0.004) { const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a); if (pts.some(p => p.clone().applyQuaternion(q).z + B.axle.z >= batterZ - 0.004)) { hitA = a; break; } }
        P.hitA = hitA;
      }
      P.base = P.mats.map(m => m.color.clone());
      this.pedals[foot] = P;
    }
    // tira da malha original os triângulos que agora são peças móveis
    const byMesh = new Map(); take.forEach(c => { if (!byMesh.has(c.o)) byMesh.set(c.o, new Set()); c.tris.forEach(t => byMesh.get(c.o).add(t)); });
    for (const [o, drop] of byMesh) {
      const g = o.geometry, n = g.attributes.position.count / 3, keep = [];
      for (let t = 0; t < n; t++) if (!drop.has(t)) keep.push(t);
      const ng = new THREE.BufferGeometry();
      for (const name of Object.keys(g.attributes)) {
        const A = g.attributes[name], sz = A.itemSize, arr = new A.array.constructor(keep.length * 3 * sz);
        keep.forEach((t, j) => { for (let k = 0; k < 3 * sz; k++) arr[j * 3 * sz + k] = A.array[t * 3 * sz + k]; });
        ng.setAttribute(name, new THREE.BufferAttribute(arr, sz));
      }
      o.geometry = ng; g.dispose();
    }
    // o pedal inteiro não acende mais: só a plataforma e o batedor do pé que tocou
    ped.mats = []; ped.base = [];
  }
  _animPedals(now) {
    if (!this.pedals) return false;
    let anim = false;
    for (const P of Object.values(this.pedals)) {
      const h = this.hits.get('foot' + P.foot);
      const p = this._pressAt(P, now);
      if (Math.abs(p) > 0.001 || P._mov) {
        P.board.quaternion.setFromAxisAngle(P.axis, Math.max(-0.15, p) * P.boardMax);
        if (P.chain) P.chain.position.y = -Math.max(-0.15, p) * Math.sin(P.boardMax) * P.toeLen * 0.9;
        if (P.beater) P.beater.rotation.x = p * P.hitA;
        P._mov = Math.abs(p) > 0.001; anim = anim || !(h && h.static);
      }
      // brilho verde do pé (plataforma + batedor)
      const lv = h ? (h.static ? 0.8 : h.vel * Math.exp(-Math.max(0, now - h.t0) / 240)) : 0;
      if (lv > 0.004 || P._lit) {
        const c = this._tmp2 || (this._tmp2 = new THREE.Color()); c.set(LIMB_COLORS.foot);
        P.mats.forEach((m, i) => { m.color.copy(P.base[i]).lerp(c, Math.min(0.9, lv * 1.2)); m.emissive.copy(c); m.emissiveIntensity = Math.min(0.9, lv * 0.9); });
        P._lit = lv > 0.004; anim = true;
      }
    }
    return anim;
  }
  setKit(midis) {
    this.kit = buildKit(midis);
    const toms = this.kit.pieces.filter(p => p.tom).map(p => p.id);       // já vem agudo → grave
    this.map3d = new Map();
    toms.forEach((id, i) => this.map3d.set(id, TOMS_3D[Math.min(TOMS_3D.length - 1, Math.round(i * (TOMS_3D.length - 1) / Math.max(1, toms.length - 1)))]));
    if (toms.length <= TOMS_3D.length) toms.forEach((id, i) => this.map3d.set(id, TOMS_3D[i]));
    this.hits.clear(); this.dirty = true;
  }
  setTrack(o) { if (o && o.drums) this.setKit(o.drums); }
  setInstrument() { }
  setFlip() { }
  _info(n) {
    if (n.drum == null) return null;
    const p = pieceOf(n.drum);
    let id = p.id;
    if (id.startsWith('tom')) id = this.map3d.get(id) || (this.kit.byId.has(id) ? 'tt12' : 'tt12');
    else if (id === 'cowbell' || id === 'tamb' || id === 'perc') id = null;   // sem peça no modelo (aparecem no 2D)
    if (!id) return null;
    return { id, v: p.v, limb: p.limb, vel: velocityOf(n) };
  }
  play(notes, durMs, upcoming, preview) {
    const now = performance.now();
    for (const n of notes || []) {
      if (n.tie) continue;
      const i = this._info(n); if (!i) continue;
      if (i.v === 'pedal') { this.hits.set('hihat:p', { t0: now, vel: i.vel, limb: 'foot', v: 'pedal' }); continue; }
      this.hits.set(i.id, { t0: now, vel: i.vel, limb: i.limb, v: i.v });
      if (i.id === 'kick') this._kickFoot(now, i.vel);
    }
    this.setPreview(preview);
    this.dirty = true;
  }
  setPreview(list) {
    this.preview = new Map();
    for (const n of list || []) { const i = this._info(n); if (i && i.v !== 'pedal' && !this.preview.has(i.id)) this.preview.set(i.id, i.limb); }
    this.dirty = true;
  }
  stopAll() { this.preview = new Map(); this.dirty = true; }
  showStatic(notes) {
    this.hits.clear(); this.feet = null;
    for (const n of notes || []) { const i = this._info(n); if (i) { this.hits.set(i.v === 'pedal' ? 'hihat:p' : i.id, { t0: 0, vel: i.vel, limb: i.limb, v: i.v, static: true }); if (i.id === 'kick') this.hits.set('footR', { t0: 0, vel: i.vel, static: true }); } }
    this.dirty = true;
  }
  level(key, now) {
    const h = this.hits.get(key); if (!h) return 0;
    if (h.static) return 0.8;
    const d = (now || performance.now()) - h.t0; if (d < 0) return 0;
    return h.vel * Math.exp(-d / (CYM_IDS.includes(key) ? 520 : 240));
  }

  setView(v) {
    this.focus.enable(v === 'focus');
    if (v === 'focus') { this.view = 'focus'; if (this.show) this.show.enable(false); this.focus.snap(); this.dirty = true; return; }
    if (v === 'show') { this.view = 'show'; this.show.enable(true); this.show.cur = null; this.show._apply(this.show.want || { name: 'kit' }); return; }
    if (this.show) this.show.enable(false);
    this.view = ['player', 'front', 'top'].includes(v) ? v : 'player';
    const aspect = this.camera.aspect || 2, narrow = aspect < 1.1;
    // distâncias pensadas para o kit inteiro caber (≈ 2,3 m de largura com o rack)
    const P = {
      player: { pos: [0, narrow ? 2.25 : 1.78, narrow ? -3.15 : -2.05], tgt: [0, 0.6, 0.3] },
      front: { pos: [narrow ? 0.45 : 0.65, 1.2, narrow ? 3.3 : 2.55], tgt: [0, 0.55, 0.2] },
      top: { pos: [0, narrow ? 4.2 : 3.4, narrow ? -1.3 : -1.05], tgt: [0, 0.3, 0.28] }
    }[this.view];
    this.camera.position.set(...P.pos); this.controls.target.set(...P.tgt); this.camera.lookAt(this.controls.target); this.controls.update();
    this.dirty = true;
  }
  setCamera(v) { this.setView(v); }
  showShot(shot, playing) { this.show.request(shot, playing); }
  setClock(tick, playing, tpms) { this.focus.setClock(tick, playing, tpms); }
  setFocusEvents(fn) { this.focus.setEvents(fn); }
  /** "Espectador (foco)": um pouco atrás e acima do baterista, virando para as peças das próximas
   *  notas (pés incluídos: bumbo e chimbal de pé); peças de pontas diferentes → abre */
  wholePose() {   // o kit inteiro, de trás do baterista (como a "Visão do baterista")
    const narrow = (this.camera.aspect || 2) < 1.1;
    return { target: new THREE.Vector3(0, 0.6, 0.3), pos: new THREE.Vector3(0, narrow ? 2.25 : 1.78, narrow ? -3.15 : -2.05) };
  }
  focusPose(w) {
    const box = new THREE.Box3(), v = new THREE.Vector3(); let n = 0;
    const add = id => { const p = this.parts && this.parts.get(id); if (!p || !p.pivot) return; p.pivot.getWorldPosition(v); box.expandByPoint(v); n++; };
    for (const e of w) {
      const i = e.drum != null ? this._info({ drum: e.drum }) : null; if (!i) continue;
      if (i.v === 'pedal') { add('hihat'); const p = this.parts && this.parts.get('hihat'); if (p && p.pivot) { p.pivot.getWorldPosition(v); v.y = 0.08; box.expandByPoint(v); } continue; }
      add(i.id); if (i.id === 'kick') add('pedal_kick');
    }
    if (!n) {
      if (this.focus.goal) return null;
      add('snare'); add('hihat'); if (!n) return { target: new THREE.Vector3(0, 0.6, 0.3), pos: new THREE.Vector3(0.3, 1.6, -0.9) };
    }
    box.expandByScalar(0.12);
    const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
    // de perto: só as peças que vão tocar (com uma margem), vistas por cima do ombro do baterista
    const W = Math.max(0.55, Math.hypot(sz.x, sz.z * 0.5)), H = Math.max(0.42, sz.y * 0.8 + 0.12);
    const d = Math.max(0.7, Math.min(2.8, distFor(this.camera, W, H)));
    return { target: c, pos: c.clone().addScaledVector(new THREE.Vector3(0.3, 1.0, -0.85).normalize(), d) };
  }
  /* centro (no mundo) das peças da música que combinam com o filtro */
  _partsAt(test) {
    const pts = [];
    for (const [id, p] of this.parts || []) if (p.pivot && test(id)) pts.push(p.pivot.getWorldPosition(new THREE.Vector3()));
    if (!pts.length) return null;
    return pts.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(1 / pts.length);
  }
  shotPose(s) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z), narrow = (this.camera.aspect || 2) < 1.1, k = narrow ? 1.35 : 1;
    const near = (t, off, extra) => Object.assign({ target: t, pos: t.clone().add(off.multiplyScalar(k)) }, extra || {});
    const P = {
      player: { pos: [0, narrow ? 2.25 : 1.78, narrow ? -3.15 : -2.05], tgt: [0, 0.6, 0.3] },
      front: { pos: [narrow ? 0.45 : 0.65, 1.2, narrow ? 3.3 : 2.55], tgt: [0, 0.55, 0.2] },
      top: { pos: [0, narrow ? 4.2 : 3.4, narrow ? -1.3 : -1.05], tgt: [0, 0.3, 0.28] }
    };
    const pre = (q, extra) => Object.assign({ pos: V(...P[q].pos), target: V(...P[q].tgt) }, extra || {});
    const snare = this._partsAt(id => id === 'snare' || id === 'hihat') || V(0, 0.65, 0.1);
    switch (s.name) {
      case 'kit': return pre('front', { yaw: 0.1, dolly: 0.1 });
      case 'player': return pre('player', { yaw: 0.08, dolly: 0.08 });
      case 'top': return pre('top', { yaw: 0.1, dolly: 0.08 });
      // caixa e tons: de cima, pelo lado do baterista (pela frente os pratos e as estantes tampam)
      case 'snare': return near(snare, V(-0.55, 0.85, -0.6), { yaw: 0.12, dolly: 0.1 });
      case 'toms': return near(this._partsAt(id => /^(tom|tt|ft)/.test(id)) || snare, V(0.2, 1.1, -0.6), { yaw: 0.12, dolly: 0.1 });
      case 'cymbals': return near(this._partsAt(id => /^(crash|ride|china|splash)/.test(id)) || V(0, 1.2, 0.2), V(0.3, -0.18, 1.15), { yaw: 0.1, dolly: 0.08 });
      case 'kick': return near(this._partsAt(id => id === 'kick') || V(0, 0.3, 0.3), V(0.75, 0.22, 0.95), { yaw: 0.08, dolly: 0.1 });
      default: return pre('front');
    }
  }
  setVisible(v) { this.visible = v; if (v) { this.dirty = true; requestAnimationFrame(this._loop); } }
  resize() {
    const c = this.canvas, w = c.clientWidth || 300, h = c.clientHeight || 150;
    this._w = w; this._h = h;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); if (this.view === 'show') { this.show.cur = null; this.show._apply(this.show.want || { name: 'kit' }); } else this.setView(this.view);
  }
  dispose() { this.visible = false; this.ro.disconnect(); this.controls.dispose(); this.renderer.dispose(); }

  _update(now) {
    if (!this.built) return false;
    let anim = this._animPedals(now);
    for (const [id, p] of this.parts) {
      const key = id;
      let lv = this.level(key, now);
      const h = this.hits.get(key);
      let col = h ? LIMB_COLORS[h.limb] : LIMB_COLORS.hand;
      if (p.kind === 'CYM' && col === LIMB_COLORS.hand) col = CYM_HIT;   // laranja some no bronze: roxo
      // chimbal de pé: o prato fecha e acende em verde
      if (id === 'hihat') { const lp = this.level('hihat:p', now); if (lp > lv) { lv = lp; col = LIMB_COLORS.foot; } }
      if (lv > 0.004 || p._lit) {
        // a pele/prato tinge com a cor de quem bate (pele branca só com brilho não mostrava a cor)
        const c = this._tmp || (this._tmp = new THREE.Color()); c.set(col);
        p.mats.forEach((m, i) => { m.color.copy(p.base[i]).lerp(c, Math.min(0.95, lv * 1.3)); m.emissive.copy(c); m.emissiveIntensity = Math.min(0.9, lv * 0.9); });
        p._lit = lv > 0.004; anim = true;
      }
      // pratos balançam; peles afundam um pouquinho
      if (p.kind === 'CYM') {
        let hh = h;
        if (id === 'hihat') { const hp = this.hits.get('hihat:p'); if (hp && !hp.static && (!hh || hp.t0 > hh.t0)) hh = hp; }
        const t = hh && !hh.static ? (now - hh.t0) / 1000 : 0;
        const a = (hh && !hh.static ? 0.55 + 0.45 * hh.vel : 0) * Math.exp(-t / 0.75);
        if (a > 0.002 || p._mov) {
          // a borda perto do baterista desce primeiro (como uma baquetada de verdade), depois balança
          p.pivot.rotation.x = -a * 0.3 * Math.sin(t * 16 + 0.4); p.pivot.rotation.z = a * 0.17 * Math.sin(t * 11 + 1);
          const hp = this.hits.get('hihat:p');
          p.pivot.position.y = p.center.y - (id === 'hihat' && hp && !hp.static ? 0.012 * Math.exp(-(now - hp.t0) / 120) : 0);
          p._mov = a > 0.002; anim = true;
        }
      } else if (p.kind === 'HEAD') {
        // tambor inteiro: encolhe/cresce rápido e dá um "pulinho" na direção da pele (exagerado de propósito)
        const t = h && !h.static ? now - h.t0 : 1e9;
        if (t < 500 || p._mov) {
          const e = t < 500 ? (0.55 + 0.45 * h.vel) * Math.exp(-t / 140) : 0, osc = Math.sin(t * 0.07);
          p.pivot.scale.setScalar(1 - 0.12 * e * osc);
          p.pivot.position.copy(p.center).addScaledVector(p.normal, (id === 'kick' ? 0.015 : 0.025) * e * Math.abs(osc));
          p._mov = e > 0.003; anim = true;
        }
      }
      // baqueta e prévia
      const st = this.sticks.get(id), rg = this.rings.get(id);
      if (st) {
        const show = lv > 0.05 || (h && h.static);
        st.visible = !!show;
        if (show) { st.material.color.set(col); st.material.opacity = Math.min(1, 0.4 + lv); const grow = h && h.t0 && !h.static ? Math.min(1, 0.6 + 0.4 * (now - h.t0) / 110) : 1; st.scale.setScalar(Math.max(0.018, Math.min(0.03, p.radius * 0.14)) * grow); }
      }
      if (rg) { const pv = this.preview.get(id); rg.visible = !!pv && lv < 0.3; if (pv) rg.material.color.set(p.kind === 'CYM' && pv === 'hand' ? CYM_HIT : LIMB_COLORS[pv]); }
    }
    return anim;
  }
  _adapt(now) {
    if (this._lastR) {
      const dt = now - this._lastR;
      if (dt < 400) { this._acc = (this._acc || 0) + dt; this._n = (this._n || 0) + 1; }
      if (this._n >= 45) {
        const avg = this._acc / this._n; this._acc = 0; this._n = 0;
        const pr = this.renderer.getPixelRatio();
        if (avg > 52 && pr > 0.6) { this.renderer.setPixelRatio(Math.max(0.6, pr * 0.75)); this.renderer.setSize(this._w, this._h, false); }
      }
    }
    this._lastR = now;
  }
  _loop(now) {
    if (!this.visible) return;
    const anim = this._update(now) | this.stage.step(now) | this.show.step(now) | this.focus.step(now);
    this.controls.update();
    if (this.dirty || (anim && now - (this._lf || 0) >= 31)) { this.renderer.render(this.scene, this.camera); this.dirty = false; this._lf = now; this._adapt(now); }
    requestAnimationFrame(this._loop);
  }
}
