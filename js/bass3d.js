/* Tab Studio — contrabaixo 3D (4, 5 ou 6 cordas).
 * Modelo "Electric Bass Guitar" (Blend Swap #4537, licença CC0), convertido para o sistema do app
 * (x: pestana 0 → ponte 100, y: para cima com o topo da escala em 0, z: graves em +z).
 * Do modelo vêm o corpo, o braço com a cabeça, a pestana, a tampa do tensor, os captadores, os knobs e
 * os botões de correia, além de moldes (uma tarraxa de cada lado; da ponte: moldura, carrinho, divisória
 * e pontas). O app monta com o número certo de cordas: braço e cabeça mais largos, tarraxas 2+2, 3+2 ou 3+3,
 * um carrinho por corda, polos nos captadores e as cordas indo da pestana até enrolar nas tarraxas. */
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/GLTFLoader.js';

const BASS_URL = new URL('../models/bass.glb', import.meta.url).href;
export const BASS_FINISH = '#0d0d10';       // acabamento original: preto brilhante (como o Yamaha da referência)
export const BASS_FRETS = 24;
const HEAD_SLOPE = 0.122;                    // cabeça inclinada para trás (~7°)

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
/* veio de madeira ao longo do braço (u = comprimento) */
function grain(base, dark, light, lines) {
  return canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < lines; i++) {
      const y = rnd() * h, a = 0.08 + rnd() * 0.22;
      g.strokeStyle = (rnd() < 0.7 ? dark : light).replace('A', a.toFixed(3));
      g.lineWidth = 0.6 + rnd() * 2.4;
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x * 0.006 + i) * 3 + (rnd() - 0.5) * 1.5);
      g.stroke();
    }
  });
}
function makeMaterials() {
  const P = (o) => new THREE.MeshPhysicalMaterial(o);
  const M = {
    // verniz grosso de fábrica: cor por baixo + camada transparente brilhante por cima
    Finish: P({ color: BASS_FINISH, roughness: 0.34, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.9 }),
    NeckWood: P({ map: grain('#b98352', 'rgba(92,52,22,A)', 'rgba(235,200,150,A)', 160), roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.25 }),
    Fretboard: new THREE.MeshStandardMaterial({ map: grain('#1d140f', 'rgba(6,3,2,A)', 'rgba(70,44,30,A)', 200), roughness: 0.78, envMapIntensity: 0.35 }),
    HeadFace: P({ color: '#0b0b0e', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }),
    // cromado: reflexo forte e bem liso (sem "rebarba" de rugosidade)
    Chrome: new THREE.MeshStandardMaterial({ color: '#f4f6fa', metalness: 1, roughness: 0.1, envMapIntensity: 1.7 }),
    Pickup: new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.55, metalness: 0.05 }),
    Plastic: P({ color: '#0e0e11', roughness: 0.25, clearcoat: 0.6 }),
    Nut: new THREE.MeshStandardMaterial({ color: '#e9e3d3', roughness: 0.35 }),
    Brass: new THREE.MeshStandardMaterial({ color: '#c99a45', metalness: 1, roughness: 0.25 }),
    Pearl: P({ color: '#f2efe8', roughness: 0.25, clearcoat: 0.8, iridescence: 0.6, iridescenceIOR: 1.6 }),
    String: new THREE.MeshStandardMaterial({ color: '#d4d6dc', metalness: 1, roughness: 0.3 })
  };
  for (const k in M) M[k].name = k;   // a opção "cor da trilha" procura o material pelo nome
  return M;
}

let PROMISE = null;
export function loadBass() {
  if (!PROMISE) {
    const loader = new GLTFLoader();
    // versão do link de visualização: o modelo vem num .js (baixado só quando um baixo aparece)
    const embedded = window.TABSTUDIO_BASS_SRC && !window.TABSTUDIO_BASS_B64
      ? new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = window.TABSTUDIO_BASS_SRC; sc.onload = res; sc.onerror = () => rej(new Error('não foi possível baixar o baixo 3D')); document.head.appendChild(sc); })
      : Promise.resolve();
    PROMISE = embedded.then(() => window.TABSTUDIO_BASS_B64
      ? loader.parseAsync(Uint8Array.from(atob(window.TABSTUDIO_BASS_B64), c => c.charCodeAt(0)).buffer, '')
      : loader.loadAsync(BASS_URL)).then(gltf => {
      const scene = gltf.scene, M = makeMaterials();
      let ex = scene.userData.tabstudio;
      if (!ex) scene.traverse(o => { if (!ex && o.userData && o.userData.tabstudio) ex = o.userData.tabstudio; });
      if (!ex && gltf.parser && gltf.parser.json.scenes) ex = (gltf.parser.json.scenes[0].extras || {}).tabstudio;
      scene.userData.ex = typeof ex === 'string' ? JSON.parse(ex) : ex;
      scene.traverse(o => {
        if (!o.isMesh) return;
        const name = o.material && o.material.name;
        if (M[name]) o.material = M[name];
        o.userData.shared = true;
      });
      scene.userData.mats = M;
      scene.updateMatrixWorld(true);
      return scene;
    });
    PROMISE.catch(() => { PROMISE = null; });
  }
  return PROMISE;
}

/* largura do braço do modelo (4 cordas), de ponta a ponta da escala, em x */
const NECK_W0 = 4.48, NECK_W24 = 7.06;
export function bassNeckWidth(x) { return NECK_W0 + (NECK_W24 - NECK_W0) * x / 75; }
/* braço mais largo com mais cordas (≈ 38 / 45 / 54 mm na pestana) */
export function bassWidthFactor(n) { return n <= 4 ? 1 : n === 5 ? 1.18 : 1.4; }

/** monta o baixo dentro do grupo g (coordenadas do mundo do braço). fb = Fretboard3D */
export function buildBass(fb, g, model) {
  const N = fb.N, ex = model.userData.ex, M = model.userData.mats;
  const sg = fb.flip ? -1 : 1;                  // canhoto: espelha em z
  const wf = bassWidthFactor(N);
  const hs = N >= 5 ? 1.26 : 1;                 // cabeça mais comprida para 3 tarraxas de um lado
  const L = 100, yS = fb.yBase;
  const zm = (s, x) => fb.stringZ(s, x) * sg;   // z da corda no espaço do modelo (sem espelho)
  const root = new THREE.Group(); root.scale.z = sg; root.userData.noMerge = true; g.add(root);
  const part = n => model.getObjectByName(n);
  // peça do modelo (um nó pode ter várias partes, uma por material); deform = cópia própria da geometria
  const meshesOf = o => o.isMesh ? [o] : o.children.filter(c => c.isMesh);
  const put = (src, o = {}) => {
    const grp = new THREE.Group();
    grp.position.copy(o.pos || src.position); if (o.scale) grp.scale.copy(o.scale);
    for (const m of meshesOf(src)) {
      const mm = new THREE.Mesh(o.deform ? o.deform(m.geometry, src.position) : m.geometry, m.material);
      if (m !== src) mm.position.copy(m.position);   // nó com uma parte só: a posição já está no grupo
      mm.userData.shared = !o.deform; grp.add(mm);
    }
    root.add(grp); return grp;
  };
  // corpo, knobs e botões de correia: como vieram
  ['body', 'knobs', 'straps'].forEach(n => put(part(n)));
  // braço, pestana e tensor: mais largos com mais cordas; a cabeça cresce para trás seguindo a inclinação
  const deform = (g0, o) => {
    const geo = g0.clone(), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i) + o.x, y = p.getY(i) + o.y, z = p.getZ(i) + o.z;
      z *= wf;
      if (x < 0 && hs !== 1) { const x2 = x * hs; y += (x2 - x) * HEAD_SLOPE; x = x2; }
      p.setXYZ(i, x - o.x, y - o.y, z - o.z);
    }
    geo.computeVertexNormals(); geo.computeBoundingSphere();
    return geo;
  };
  ['neck', 'nut', 'truss'].forEach(n => put(part(n), (wf === 1 && hs === 1) ? {} : { deform }));

  // ---------- captadores: capa mais larga + polos (dois por corda, como no Yamaha da referência)
  const spread = x => Math.abs(zm(1, x) - zm(N, x));
  [1, 2].forEach(k => {
    const shell = part('pickup' + k), info = ex['pickup' + k];
    const base = (fb.bassSpacing(shell.position.x, 4) * 3);
    const pf = (spread(shell.position.x) + 6.5) / (base + 6.5);
    put(shell, { scale: new THREE.Vector3(1, 1, pf) });
    for (let j = 1; j <= 2; j++) {
      const scr = part('pickup' + k + '_screw' + j); if (!scr) continue;
      put(scr, { pos: new THREE.Vector3(scr.position.x, scr.position.y, shell.position.z + (scr.position.z - shell.position.z) * pf) });
    }
    const top = info.top, pl = info.len;
    const pole = new THREE.CylinderGeometry(0.19, 0.21, 0.1, 18);
    for (let s = 1; s <= N; s++) {
      for (const dx of [-pl * 0.17, pl * 0.17]) {
        const m = new THREE.Mesh(pole, M.Chrome); m.position.set(shell.position.x + dx, top + 0.04, zm(s, shell.position.x)); m.userData.shared = s > 1 || dx > 0; root.add(m);
      }
    }
  });

  // ---------- tarraxas: 2+2, 3+2 (três do lado grave) ou 3+3
  const P = ex.posts, near = { bass: P['Nut'], treble: P['Nut.003'] }, far = { bass: P['Nut.001'], treble: P['Nut.002'] };
  const nb = Math.ceil(N / 2), nt = N - nb;
  const postsOf = (side, count) => {
    const a = near[side], b = far[side], out = [];
    for (let i = 0; i < count; i++) {
      const vx = (b[0] - a[0]) * (count > 2 ? 0.92 : 1);
      const x = a[0] * hs + i * vx;
      const dz = (b[2] - a[2]) * (Math.min(i, 1) + 0.25 * Math.max(0, i - 1));
      const y = a[1] + (x - a[0]) * HEAD_SLOPE;
      out.push(new THREE.Vector3(x, y, (a[2] + dz) * wf));
    }
    return out;
  };
  const posts = { bass: postsOf('bass', nb), treble: postsOf('treble', nt) };
  const postTop = { bass: ex.postTop['Nut'] - ex.posts['Nut'][1], treble: ex.postTop['Nut.003'] - ex.posts['Nut.003'][1] };
  ['bass', 'treble'].forEach(side => posts[side].forEach(p => put(part('tuner_' + side), { pos: p })));

  // cordas na cabeça: da pestana até o pino, com 3 voltas enroladas (de fora para dentro: mais perto → mais longe)
  const wind = [];
  for (let s = 1; s <= N; s++) {
    const onBass = s <= nb, side = onBass ? 'bass' : 'treble';
    const idx = onBass ? s - 1 : N - s;
    const p = posts[side][idx]; if (!p) continue;
    const r = fb.stringRadius(s);
    const top = p.y + postTop[side] - 0.32;
    const pr = 0.36 + r;                          // raio do pino + corda
    const zs = zm(s, 0), from = new THREE.Vector3(0, yS + 0.02, zs);
    // a corda chega pelo lado de dentro do pino (tangente)
    const inward = Math.sign(-p.z) || 1;
    const entry = new THREE.Vector3(p.x + 0.05, top, p.z + inward * pr);
    root.add(seg(from, entry, r, M.String));
    const pts = [];
    for (let k = 0; k <= 48; k++) {
      const ang = (k / 48) * Math.PI * 2 * 2.6;
      pts.push(new THREE.Vector3(p.x - Math.sin(ang) * pr, top - (k / 48) * 0.38, p.z + inward * Math.cos(ang) * pr));
    }
    root.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 96, r, 6, false), M.String));
  }

  // ---------- ponte: moldura e pontas acompanham a largura; um carrinho por corda (erguido até a corda)
  const lx = ex.laneX, lz = ex.laneZ, end = { L: part('bridge_endL'), R: part('bridge_endR') };
  const laneX = s => { const t = N > 1 ? (s - 1) / (N - 1) : 0; return lx[0] + (lx[3] - lx[0]) * t; };
  const mL = end.L.position.z - lz[0], mR = end.R.position.z - lz[3];
  const width4 = (end.L.position.z - end.R.position.z);
  const zB = s => zm(s, L);
  const widthN = (zB(1) + mL) - (zB(N) + mR);
  const frame = part('bridge_frame'), bf = widthN / width4;
  put(frame, { scale: new THREE.Vector3(1, 1, bf), pos: new THREE.Vector3(frame.position.x, frame.position.y, (zB(1) + mL + zB(N) + mR) / 2) });
  put(end.L, { pos: new THREE.Vector3(end.L.position.x, end.L.position.y, zB(1) + mL) });
  put(end.R, { pos: new THREE.Vector3(end.R.position.x, end.R.position.y, zB(N) + mR) });
  const lane = part('bridge_lane'), gap = part('bridge_gap');
  const grub = new THREE.CylinderGeometry(0.11, 0.11, 1, 14);
  for (let s = 1; s <= N; s++) {
    const r = fb.stringRadius(s);
    const lift = Math.max(0, (yS - r) - ex.saddleTop - 0.01);
    const x = laneX(s), z = zB(s);
    put(lane, { pos: new THREE.Vector3(x, lift, z) });
    // parafusos de altura aparecendo por baixo do carrinho erguido
    if (lift > 0.05) for (const dz of [-0.5, 0.5]) {
      const m = new THREE.Mesh(grub, M.Chrome); m.scale.y = lift + 0.1;
      m.position.set(x - 0.2, ex.frameTop + (lift + 0.1) / 2, z + dz); m.userData.shared = true; root.add(m);
    }
    if (s < N) put(gap, { pos: new THREE.Vector3((x + laneX(s + 1)) / 2, 0, (z + zB(s + 1)) / 2) });
    // corda atrás do carrinho até a trava traseira + "bolinha" de latão
    const a = new THREE.Vector3(x + 0.25, yS - 0.02, z), b = new THREE.Vector3(ex.anchor[0] - 0.4, ex.anchor[1] + 0.12, z);
    root.add(seg(a, b, r, M.String));
    const ball = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.9, r * 1.9, 0.3, 14), M.Brass); ball.rotation.z = Math.PI / 2;
    ball.position.set(ex.anchor[0] + 0.55, ex.anchor[1] + 0.12, z); root.add(ball);
  }

  // ---------- marcações: bolinhas de madrepérola (duplas na 12 e na 24) e pontinhos na lateral do braço
  const dot = new THREE.CircleGeometry(0.36, 28); dot.rotateX(-Math.PI / 2);
  const side = new THREE.CircleGeometry(0.13, 16);
  [3, 5, 7, 9, 12, 15, 17, 19, 21, 24].forEach(n => {
    const xm = (fb.fretXOf(n - 1) + fb.fretXOf(n)) / 2, hw = fb.halfWidth(xm);
    const zs = (n === 12 || n === 24) ? [hw * 0.45, -hw * 0.45] : [0];
    zs.forEach(z => { const m = new THREE.Mesh(dot, M.Pearl); m.position.set(xm, 0.012, z); m.userData.shared = true; root.add(m); });
    const dz = (n === 12 || n === 24) ? [-0.35, 0.35] : [0];
    dz.forEach(d => { const m = new THREE.Mesh(side, M.Pearl); m.position.set(xm + d, -0.22, (bassNeckWidth(xm) * wf) / 2 + 0.005); m.userData.shared = true; root.add(m); });
  });
  root.userData.stats = { tunersBass: posts.bass.length, tunersTreble: posts.treble.length, lanes: N, flip: sg < 0 };
  root.name = 'bassRoot';
  return root;
}
function seg(a, b, r, mat) {
  const len = a.distanceTo(b);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}
