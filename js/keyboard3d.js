/* Tab Studio — teclado 3D (three.js): tecla afunda e acende, com a cor da mão. */
import * as THREE from 'three';
import { Stage3D } from './stage3d.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { careGL } from './glcare.js';
import { ShowCam, distFor } from './showcam.js';
import { HoloFall } from './holofall.js';
import { FocusCam } from './focuscam.js';
import { LOW, HIGH, WHITE_COUNT, isBlack, noteName, whiteIndex, clampPitch, HandTracker, HAND_COLORS } from './pianokeys.js';

const KW = 2.35, KL = 14, BL = 9;
const keyX = m => (whiteIndex(m) - WHITE_COUNT / 2 + (isBlack(m) ? 1 : 0.5)) * KW;

function label(text, color, size) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d'); g.font = 'bold 40px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (color === '#ffffff') { g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.45)'; g.strokeText(text, 64, 34); }
  g.fillStyle = color; g.fillText(text, 64, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  s.scale.set(size * 2, size, 1); return s;
}

export class Keyboard3D {
  constructor(canvas, opts) {
    this.canvas = canvas; this.opts = opts || {};
    this.visible = true; this.dirty = true; this.view = 'player'; this.follow = true; this.focusX = keyX(60);
    this.hands = new HandTracker();
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, matchMedia('(pointer: coarse)').matches ? 1.25 : 1.5)); r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.25;
    const sc = this.scene = new THREE.Scene(); this.stage = new Stage3D(sc, { light: (opts || {}).light });
    careGL(this, 0.55);   // reflexos para os metais (e refeitos se a placa de vídeo for liberada)
    this.camera = new THREE.PerspectiveCamera(32, 2, 0.5, 800);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true; this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.addEventListener('change', () => { this.dirty = true; });
    this.controls.addEventListener('start', () => { this.follow = false; });
    this.show = new ShowCam(this);   // "Câmera de show"
    this.focus = new FocusCam(this); // "Espectador (foco)"
    sc.add(new THREE.HemisphereLight('#d8d2ff', '#1a1210', 1.0));
    const dl = new THREE.DirectionalLight('#ffffff', 1.5); dl.position.set(-20, 50, 40); sc.add(dl);
    this._build();
    this.holo = new HoloFall(sc, keyX, KL, KW);   // visão "Cascata": notas descendo como holograma
    this.copts = this.holo.opts;
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas.parentElement || canvas);
    this.resize(); this.setView('player');
    this._loop = this._loop.bind(this); requestAnimationFrame(this._loop);
  }
  _build() {
    this.keys = new Map();
    const whiteMat = () => new THREE.MeshStandardMaterial({ color: '#f3efe6', roughness: 0.38 });
    const blackMat = () => new THREE.MeshStandardMaterial({ color: '#141317', roughness: 0.28, metalness: 0.1 });
    const wGeo = new THREE.BoxGeometry(KW - 0.12, 1.4, KL); wGeo.translate(0, 0, KL / 2);
    const bGeo = new THREE.BoxGeometry(KW * 0.58, 1.1, BL); bGeo.translate(0, 0, BL / 2);
    for (let m = LOW; m <= HIGH; m++) {
      const black = isBlack(m);
      const pivot = new THREE.Group();
      pivot.position.set(keyX(m), black ? 1.05 : 0, -KL / 2);
      const mesh = new THREE.Mesh(black ? bGeo : wGeo, black ? blackMat() : whiteMat());
      pivot.add(mesh); this.scene.add(pivot);
      this.keys.set(m, { m, black, pivot, mat: mesh.material, active: false, static: false, release: 0, hand: null, t0: 0 });
      if (m % 12 === 0) { const l = label(noteName(m), '#8a8494', 1.1); l.position.set(keyX(m), 0.3, KL / 2 + 1.6); this.scene.add(l); }
    }
    const span = WHITE_COUNT * KW + 6;
    const caseMat = new THREE.MeshStandardMaterial({ color: '#17151c', roughness: 0.3 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(span, 2.2, KL + 6), caseMat); base.position.set(0, -1.9, 0.6); this.scene.add(base);
    const back = new THREE.Mesh(new THREE.BoxGeometry(span, 4.5, 4), caseMat); back.position.set(0, 0.6, -KL / 2 - 2.2); this.scene.add(back);
    const felt = new THREE.Mesh(new THREE.BoxGeometry(span - 4, 0.3, 0.6), new THREE.MeshStandardMaterial({ color: '#6a0f17', roughness: 0.9 })); felt.position.set(0, 0.85, -KL / 2 - 0.1); this.scene.add(felt);
    [-1, 1].forEach(sg => { const cheek = new THREE.Mesh(new THREE.BoxGeometry(2.4, 4.0, KL + 6), caseMat); cheek.position.set(sg * (span / 2 - 1.2), 0.2, 0.6); this.scene.add(cheek); });
    // painel na cor da trilha (em cima da base, atrás das teclas): identifica qual teclado está tocando quando a música tem vários.
    // A caixa continua preta; o painel fica no meio, com bordas pretas dos lados.
    const pw = span * 0.74, pd = 2.5, r = 0.9, sh = new THREE.Shape();
    sh.moveTo(-pw / 2 + r, -pd / 2); sh.lineTo(pw / 2 - r, -pd / 2); sh.quadraticCurveTo(pw / 2, -pd / 2, pw / 2, -pd / 2 + r);
    sh.lineTo(pw / 2, pd / 2 - r); sh.quadraticCurveTo(pw / 2, pd / 2, pw / 2 - r, pd / 2); sh.lineTo(-pw / 2 + r, pd / 2);
    sh.quadraticCurveTo(-pw / 2, pd / 2, -pw / 2, pd / 2 - r); sh.lineTo(-pw / 2, -pd / 2 + r); sh.quadraticCurveTo(-pw / 2, -pd / 2, -pw / 2 + r, -pd / 2);
    const pg = new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.06, bevelSegments: 2, curveSegments: 10 });
    pg.rotateX(Math.PI / 2); pg.translate(0, 2.85 + 0.1, 0);
    this.panelMat = new THREE.MeshPhysicalMaterial({ color: '#642A90', roughness: 0.32, metalness: 0.15, clearcoat: 0.8, clearcoatRoughness: 0.12, emissive: '#642A90', emissiveIntensity: 0.18 });
    const panel = new THREE.Mesh(pg, this.panelMat); panel.name = 'trackPanel'; panel.position.z = -KL / 2 - 2.2; this.scene.add(panel);
  }
  /** cor da trilha no painel do teclado (sem trilha: roxo da marca) */
  setBodyColor(hex) {
    const c = hex || '#642A90';
    this.panelMat.color.set(c); this.panelMat.emissive.set(c);
    this.dirty = true;
  }
  setView(v) {
    this.holo.setVisible(v === 'cascade');
    // holograma pede sala escura: na cascata o fundo do palco dá lugar a um degradê quase preto
    if (v === 'cascade') { if (!this._darkBg) { const c = document.createElement('canvas'); c.width = 2; c.height = 256; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#05040a'); gr.addColorStop(0.7, '#0d0a1a'); gr.addColorStop(1, '#1a1330'); g.fillStyle = gr; g.fillRect(0, 0, 2, 256); this._darkBg = new THREE.CanvasTexture(c); this._darkBg.colorSpace = THREE.SRGBColorSpace; } this.scene.background = this._darkBg; }
    else if (this.stage.tex) this.scene.background = this.stage.tex;
    this.focus.enable(v === 'focus');
    if (v === 'focus') { this.show.enable(false); this.view = 'focus'; this.follow = false; this.focus.snap(); this.dirty = true; return; }
    if (v === 'cascade') { this.show.enable(false); this.view = 'cascade'; this._cascadeCam(); return; }
    if (v === 'show') { this.view = 'show'; this.follow = false; this.show.enable(true); this.show.cur = null; this.show._apply(this.show.want || { name: 'wide', focus: 60 }); return; }
    this.show.enable(false);
    this.view = ['player', 'top', 'full'].includes(v) ? v : 'player';
    const dirs = { player: new THREE.Vector3(0, 0.86, 0.5), top: new THREE.Vector3(0, 1, 0.06), full: new THREE.Vector3(0, 0.7, 0.72) };
    const dir = dirs[this.view].clone().normalize();
    const full = this.view === 'full'; this.follow = !full;
    const aspect = this.camera.aspect || 2;
    const wantW = full ? WHITE_COUNT * KW + 10 : (aspect < 1.3 ? 26 : 54);
    const vfov = THREE.MathUtils.degToRad(this.camera.fov), hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    const d = Math.max((wantW / 2) / Math.tan(hfov / 2), (KL + 8) / 2 / Math.tan(vfov / 2));
    this.offset = dir.multiplyScalar(d);
    const tx = full ? 0 : this.focusX;
    const target = new THREE.Vector3(tx, 0, 0);
    this.camera.position.copy(target).add(this.offset); this.controls.target.copy(target); this.camera.lookAt(target); this.controls.update();
    this.dirty = true;
  }
  /* cascata: câmera mais baixa, de frente, olhando para cima; a altura da cascata enche a tela */
  _cascadeCam() {
    const tl = this.holo.timeline(); this._camTl = tl;
    const x0 = tl ? tl.x0 : keyX(48), x1 = tl ? tl.x1 : keyX(84), rw = x1 - x0 + 6;
    const aspect = this.camera.aspect || 2, narrow = aspect < 1.3;
    const wantW = Math.min(rw, narrow ? 34 : 80);
    this.follow = rw > wantW + 0.5;
    const cx = this.follow ? Math.max(x0 + wantW / 2 - 3, Math.min(x1 - wantW / 2 + 3, this.focusX)) : (x0 + x1) / 2;
    const vfov = THREE.MathUtils.degToRad(this.camera.fov), hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    // a cascata é a estrela: pelo menos ~34 de altura, mesmo que o teclado fique menor na tela
    const d = Math.max((wantW / 2) / Math.tan(hfov / 2), (34 + KL * 0.35) / (2 * Math.tan(vfov / 2))) + KL * 0.5, visH = 2 * d * Math.tan(vfov / 2);
    const CH = Math.max(30, Math.min(110, visH * 0.72)); this.holo.setHeight(CH);
    const dir = new THREE.Vector3(0, 0.36, 1).normalize();
    const target = new THREE.Vector3(cx, CH * 0.42, 0);
    this.offset = dir.clone().multiplyScalar(d);
    this.camera.position.copy(target).add(this.offset); this.controls.target.copy(target); this.camera.lookAt(target); this.controls.update();
    this.focusX = cx; this.dirty = true;
  }
  optionsFor(view) {
    if (view !== 'cascade') return [];
    return [
      { key: 'fall', label: 'Quanto da música aparece', type: 'seg', hint: 'Segundos de música acima das teclas (mais segundos = prévia maior, notas mais juntinhas)', choices: [[3, '3 s'], [4, '4 s'], [6, '6 s'], [8, '8 s'], [12, '12 s']] },
      { key: 'colors', label: 'Cores', type: 'seg', choices: [['seal', 'Selos do teclado'], ['one', 'Uma cor só']] }
    ];
  }
  setOptions(o) { this.holo.setOptions(o); this.copts = this.holo.opts; this.dirty = true; }
  setTimeline(fn) { this.holo.setTimeline(fn); this.dirty = true; }
  invalidateTimeline() { this.holo.invalidateTimeline(); this.dirty = true; }
  setClock(tick, playing, tpms) { this.holo.setClock(tick, playing, tpms); this.focus.setClock(tick, playing, tpms); this.dirty = true; }
  setFocusEvents(fn) { this.focus.setEvents(fn); }
  /** "Espectador (foco)": perto, de frente e um pouco de cima, enquadrando as teclas das próximas notas;
   *  mãos afastadas → abre; juntas → fecha (sempre com uma margem de teclas vazias dos dois lados) */
  wholePose() {
    const t = new THREE.Vector3(0, 0, 0);
    return { target: t, pos: t.clone().addScaledVector(new THREE.Vector3(0.06, 0.74, 0.68).normalize(), distFor(this.camera, WHITE_COUNT * KW + 8, KL + 6)) };
  }
  focusPose(w) {
    const ps = w.filter(n => n.pitch != null).map(n => clampPitch(n.pitch));
    let x0, x1;
    if (ps.length) { x0 = keyX(Math.min(...ps)) - KW * 0.6; x1 = keyX(Math.max(...ps)) + KW * 0.6; }
    else { if (this.focus.goal) return null; x0 = keyX(55); x1 = keyX(72); }
    const span = x1 - x0, margin = Math.max(KW * 1.2, span * 0.15);
    let a = x0 - margin, b = x1 + margin;
    const minW = KW * 7.5; if (b - a < minW) { const c = (a + b) / 2; a = c - minW / 2; b = c + minW / 2; }
    const t = new THREE.Vector3((a + b) / 2, 0, 1.5);
    return { target: t, pos: t.clone().addScaledVector(new THREE.Vector3(0.1, 0.8, 0.62).normalize(), distFor(this.camera, b - a, KL * 0.62)) };
  }
  setCamera(v) { this.setView(v); }
  showShot(shot, playing) { this.show.request(shot, playing); }
  shotPose(s) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z), cam = this.camera;
    const fx = keyX(clampPitch(Math.round(s.focus != null ? s.focus : 60)));
    const at = (t, dir, w, extra) => Object.assign({ target: t, pos: t.clone().addScaledVector(dir.normalize(), distFor(cam, w, KL + 6)) }, extra || {});
    switch (s.name) {
      case 'wide': return at(V(0, 0, 0), V(0, 0.7, 0.72), WHITE_COUNT * KW + 8, { yaw: 0.08, dolly: 0.1 });
      case 'player': return at(V(fx, 0, 0), V(0, 0.86, 0.5), 50, { yaw: 0.1, dolly: 0.1 });
      case 'left': return at(V(fx, 0, 0), V(-0.4, 0.72, 0.6), 26, { yaw: 0.12, dolly: 0.12 });
      case 'right': return at(V(fx, 0, 0), V(0.4, 0.72, 0.6), 26, { yaw: 0.12, dolly: 0.12 });
      case 'top': return at(V(fx, 0, 0), V(0, 1, 0.06), 40, { yaw: 0.1, dolly: 0.1 });
      case 'side': { const t = V(fx, 0, 0), sg = fx < 0 ? -1 : 1; return { target: t, pos: V(fx + sg * 34, 7, 16), yaw: 0.06, dolly: 0.12, lift: 0.3 }; }
      default: return at(V(fx, 0, 0), V(0, 0.86, 0.5), 50);
    }
  }
  setTrack() { this.hands.reset(); this.stopAll(); for (const k of this.keys.values()) k.static = false; this.dirty = true; }
  setInstrument() { }
  setFlip() { }
  setVisible(v) { this.visible = v; if (v) { this.dirty = true; requestAnimationFrame(this._loop); } }
  resize() {
    const w = this.canvas.clientWidth || 300, h = this.canvas.clientHeight || 150;
    if (w === this._w && h === this._h) return; this._w = w; this._h = h;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); if (this.view === 'show') { this.show.cur = null; this.show._apply(this.show.want || { name: 'wide', focus: 60 }); } else this.setView(this.view);
  }
  dispose() { this.visible = false; this.ro.disconnect(); this.controls.dispose(); this.renderer.dispose(); }

  _prep(notes) { const l = (notes || []).filter(n => n.pitch != null && !n.dead).map(n => ({ pitch: clampPitch(n.pitch), hand: n.hand || null, tie: n.tie })); this.hands.assign(l); return l; }
  play(notes, durMs, upcoming, preview) {
    this.setPreview(preview);
    const now = performance.now(), hit = new Set();
    for (const n of this._prep(notes)) {
      const k = this.keys.get(n.pitch); if (!k) continue;
      if (!(n.tie && k.active)) k.t0 = now;
      k.active = true; k.static = false; k.release = 0; k.hand = n.hand; hit.add(n.pitch);
    }
    for (const k of this.keys.values()) if (k.active && !hit.has(k.m)) { k.active = false; k.release = now; }
    this.dirty = true;
  }
  stopAll() { const now = performance.now(); for (const k of this.keys.values()) if (k.active) { k.active = false; k.release = now; } this.setPreview([]); this.dirty = true; }
  showStatic(notes) {
    for (const k of this.keys.values()) { k.static = false; k.active = false; k.release = 0; }
    const t = new HandTracker(); t.c = Object.assign({}, this.hands.c);
    const l = (notes || []).filter(n => n.pitch != null).map(n => ({ pitch: clampPitch(n.pitch), hand: n.hand || null })); t.assign(l);
    for (const n of l) { const k = this.keys.get(n.pitch); if (k) { k.static = true; k.hand = n.hand; } }
    this.dirty = true;
  }
  /* esfera do dedo (cor forte da mão) com a nota em branco, presa na tecla */
  _finger(k, lv, now) {
    if (!k.finger) {
      const r = k.black ? 0.78 : 1.08;
      const mat = new THREE.MeshBasicMaterial({ color: '#ffffff' });   // cor chapada e forte, sem esmaecer com a luz
      const sph = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), mat);
      sph.position.set(0, k.black ? 0.55 + r * 0.7 : 0.7 + r * 0.7, k.black ? BL - 2.4 : KL - 3.2);
      const tag = label(noteName(k.m), '#ffffff', r * 1.25);
      tag.material.depthTest = false; tag.renderOrder = 10; tag.position.copy(sph.position); tag.position.y += r * 0.15;
      k.pivot.add(sph); k.pivot.add(tag);
      k.finger = { sph, tag, mat };
    }
    const on = lv > 0.05;
    k.finger.sph.visible = on; k.finger.tag.visible = on;
    if (!on) return;
    const col = HAND_COLORS[k.hand || 'X'];
    k.finger.mat.color.set(col);
    const grow = k.static ? 1 : Math.min(1, 0.6 + 0.4 * (now - k.t0) / 130);
    const sc = grow * (k.active || k.static ? 1 : Math.max(0.3, lv / 0.6));
    k.finger.sph.scale.setScalar(sc); k.finger.tag.scale.set(sc * (k.black ? 1.55 : 2.1), sc * (k.black ? 0.78 : 1.06), 1);
  }
  /* prévia: anel vazado menor, na cor da mão, nas teclas que ainda vão tocar */
  setPreview(list) {
    const t = new HandTracker(); t.c = Object.assign({}, this.hands.c);
    const l = (list || []).filter(n => n.pitch != null && !n.dead).map(n => ({ pitch: clampPitch(n.pitch), hand: n.hand || null })); t.assign(l);
    const want = new Map(); for (const n of l) if (!want.has(n.pitch)) want.set(n.pitch, n.hand);
    for (const k of this.keys.values()) {
      const h = want.get(k.m);
      if (h === undefined && !k.ring) continue;
      if (!k.ring) {
        const r = k.black ? 0.5 : 0.7;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.12, 8, 28), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
        ring.rotation.x = Math.PI / 2;
        ring.position.set(0, k.black ? 0.6 : 0.75, k.black ? BL - 2.4 : KL - 3.2);
        k.pivot.add(ring); k.ring = ring;
      }
      k.ring.visible = h !== undefined;
      if (h !== undefined) k.ring.material.color.set(HAND_COLORS[h || 'X']);
    }
    this.dirty = true;
  }
  _update(now) {
    let anim = false, sum = 0, cnt = 0;
    for (const k of this.keys.values()) {
      let lv = 0;
      if (k.static) lv = 0.8;
      else if (k.active) { lv = 0.6 + 0.4 * Math.exp(-(now - k.t0) / 400); anim = true; }
      else if (k.release) { const d = now - k.release; lv = d < 220 ? 0.6 * (1 - d / 220) : 0; if (d < 240) anim = true; else k.release = 0; }
      if (lv > 0 || k.lv > 0) {
        k.pivot.rotation.x = 0.075 * Math.min(1, lv * 1.4);
        // a tecla inteira ganha a cor da mão (branca e preta), não só afunda
        const col = new THREE.Color(HAND_COLORS[k.hand || 'X']);
        const base = new THREE.Color(k.black ? '#141317' : '#f3efe6');
        k.mat.color.copy(base).lerp(col, lv > 0 ? Math.min(0.55, 0.25 + lv * 0.4) : 0);
        k.mat.emissive = col; k.mat.emissiveIntensity = lv * (k.black ? 0.6 : 0.25);
        if (k.ring) k.ring.visible = k.ring.visible && lv <= 0.05;
        this._finger(k, lv, now);
        k.lv = lv;
      }
      if (lv > 0) { sum += keyX(k.m); cnt++; }
    }
    if (this.follow && cnt) {
      const goal = sum / cnt, cur = this.controls.target.x, nx = cur + (goal - cur) * 0.05;
      if (Math.abs(nx - cur) > 0.01) { const dx = nx - cur; this.controls.target.x += dx; this.camera.position.x += dx; this.focusX = this.controls.target.x; this.dirty = true; }
    }
    return anim;
  }
  /** aparelho lento: reduz a resolução do 3D para não atrasar a música */
  _adapt(now) {
    if (this._lastR) {
      const dt = now - this._lastR;
      if (dt < 400) { this._acc = (this._acc || 0) + dt; this._n = (this._n || 0) + 1; }
      if (this._n >= 45) {
        const avg = this._acc / this._n; this._acc = 0; this._n = 0;
        const pr = this.renderer.getPixelRatio();
        if (avg > 52 && pr > 0.6) { this.renderer.setPixelRatio(Math.max(0.6, pr * 0.75)); this.renderer.setSize(this._w || this.canvas.clientWidth, this._h || this.canvas.clientHeight, false); }
      }
    }
    this._lastR = now;
  }
  _loop(now) {
    if (!this.visible) return;
    let anim = this._update(now) | this.stage.step(now) | this.show.step(now) | this.focus.step(now);
    if (this.view === 'cascade') {
      if (this.holo.timeline() !== this._camTl) this._cascadeCam();   // a música (ou a trilha) chegou depois da câmera
      if (this.holo.update(now)) anim = true;
    }
    this.controls.update();
    if (this.dirty || (anim && now - (this._lf || 0) >= 31)) { this.renderer.render(this.scene, this.camera); this.dirty = false; this._lf = now; this._adapt(now); }
    requestAnimationFrame(this._loop);
  }
}
