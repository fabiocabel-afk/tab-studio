/* Tab Studio — superstrat 3D (24 casas, ou até 27 quando a música pede; Floyd Rose, trava na pestana, tarraxas em linha) para 6, 7 e 8 cordas.
 * Geometria: modelo "ESP Superstrat" (BlenderKit, licença Royalty free — uso só dentro do app, repositório privado),
 * convertido para o sistema do app e sem a arte de marca. Materiais, botões, trastes e cordas são do app.
 * x: pestana 0 → rastilho 100 · y: para cima (topo da escala = 0) · z: atravessado, graves em +z. */
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/GLTFLoader.js';

const SS_URL = new URL('../models/superstrat.dat', import.meta.url).href;
/* o arquivo da guitarra fica embaralhado (licença: o modelo não pode ser extraído facilmente); o app desembaralha na hora */
function unscramble(buf) {
  const b = new Uint8Array(buf); let k = 0x5a17c3e9 >>> 0;
  for (let i = 0; i < b.length; i++) { k = (k * 1664525 + 1013904223) >>> 0; b[i] ^= k >>> 24; }
  return b.buffer;
}
export const SS_FRETS = 24, SS_FRETS_MAX = 27;      // 25 a 27 só quando a música pedir
export const SS_YBASE = 0.55;
const L = 100;
const fretX = n => L * (1 - Math.pow(2, -n / 12));

/* espaçamento: medido no modelo (6 cordas: 1,115 na pestana, 1,72 na ponte); nas de 7 e 8, um pouco mais justo */
export function ssSpacing(x, n) {
  const s0 = 1.115 - 0.015 * Math.max(0, n - 6), s1 = 1.72 - 0.035 * Math.max(0, n - 6);
  return s0 + (s1 - s0) * x / L;
}
export function ssHalfWidth(x, n) { return ssSpacing(Math.max(0, Math.min(x, 80.5)), n) * (n - 1) / 2 + 0.6; }
export function ssStringZ(s, x, n, flip) { const off = (s - (n + 1) / 2) * ssSpacing(x, n); return flip ? off : -off; }
export function ssStringRadius(s, n) {
  const g = [0.010, 0.013, 0.017, 0.026, 0.036, 0.046, 0.059, 0.074][n - s];
  return Math.max(0.045, g * 25.4 / 2 / 6.48 * 1.25);
}
const wf = (x, n) => ssHalfWidth(x, n) / ssHalfWidth(x, 6);        // quanto o braço alarga em x

/* ---------------- materiais ---------------- */
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function flakeNormal() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = 'rgb(128,128,255)'; g.fillRect(0, 0, 256, 256);
  const r = rng(7);
  for (let i = 0; i < 9000; i++) {
    const nx = (r() - 0.5) * 1.5, ny = (r() - 0.5) * 1.5, nz = Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny));
    g.fillStyle = `rgb(${(nx * 0.5 + 0.5) * 255 | 0},${(ny * 0.5 + 0.5) * 255 | 0},${nz * 255 | 0})`;
    const s = r() < 0.7 ? 1 : 2; g.fillRect(r() * 256 | 0, r() * 256 | 0, s, s);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
function grain(base, line, seed, streaks = 260) {
  const w = 1024, h = 128, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  const r = rng(seed);
  for (let i = 0; i < streaks; i++) {
    const y = r() * h, a = 0.04 + r() * 0.12, th = 0.5 + r() * 1.6;
    g.strokeStyle = line.replace('A', a.toFixed(3)); g.lineWidth = th; g.beginPath();
    g.moveTo(0, y); for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x / 90 + i) * 2.2 + (r() - 0.5) * 1.2); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
/** acabamentos das ferragens */
export const SS_HARDWARE = {
  chrome: { color: '#f4f6fa', roughness: 0.07, envMapIntensity: 1.9 },
  black: { color: '#2e2f35', roughness: 0.22, envMapIntensity: 1.6 },     // cromo negro
  gold: { color: '#e9c46c', roughness: 0.12, envMapIntensity: 1.7 }
};
let MATS = null;
export function ssMaterials() {
  if (MATS) return MATS;
  const P = o => new THREE.MeshPhysicalMaterial(o), S = o => new THREE.MeshStandardMaterial(o);
  const ebony = grain('#17110d', 'rgba(70,52,40,A)', 3); ebony.repeat.set(1 / 40, 1 / 7);
  const maple = grain('#dcb47c', 'rgba(150,100,50,A)', 11); maple.repeat.set(1 / 30, 1 / 5);
  MATS = {
    Finish: P({ color: '#7a2fc0', metalness: 0.2, roughness: 0.55, normalMap: flakeNormal(), normalScale: new THREE.Vector2(0.55, 0.55), clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.1 }),
    Maple: P({ map: maple, roughness: 0.48, clearcoat: 0.3, clearcoatRoughness: 0.3 }),
    Board: S({ map: ebony, roughness: 0.72, envMapIntensity: 0.5 }),
    Pearl: P({ color: '#f3efe8', roughness: 0.22, clearcoat: 1, iridescence: 0.6, iridescenceIOR: 1.6, sheen: 0.4, sheenColor: '#d8e8ff' }),
    Metal: S({ metalness: 1, ...SS_HARDWARE.chrome }),
    Black: P({ color: '#121215', roughness: 0.38, clearcoat: 0.35, clearcoatRoughness: 0.2 }),
    PickupTop: P({ color: '#0d0d10', roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    Fret: S({ color: '#e6e8ec', metalness: 1, roughness: 0.15, envMapIntensity: 1.5 }),
    String: S({ color: '#dfe1e6', metalness: 1, roughness: 0.25 }),
    KnobInsert: P({ color: '#0c0c0f', roughness: 0.2, clearcoat: 1 })
  };
  for (const k in MATS) MATS[k].name = 'SS_' + k;
  return MATS;
}
export function ssSetHardware(kind) { const h = SS_HARDWARE[kind] || SS_HARDWARE.chrome, M = ssMaterials().Metal; M.color.set(h.color); M.roughness = h.roughness; M.envMapIntensity = h.envMapIntensity; }
/** cor da pintura; gradiente = mais claro perto do braço, escurecendo até o fundo do corpo */
export function ssSetFinish(hex, gradient) { const M = ssMaterials().Finish; M.color.set(hex); M.vertexColors = !!gradient; M.needsUpdate = true; }

/* ---------------- carga ---------------- */
let PROMISE = null;
export function loadSuperstrat() {
  if (!PROMISE) {
    const loader = new GLTFLoader();
    const embedded = window.TABSTUDIO_SS_SRC && !window.TABSTUDIO_SS_B64
      ? new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = window.TABSTUDIO_SS_SRC; sc.onload = res; sc.onerror = () => rej(new Error('não foi possível baixar a guitarra 3D')); document.head.appendChild(sc); })
      : Promise.resolve();
    PROMISE = embedded.then(() => window.TABSTUDIO_SS_B64
      ? loader.parseAsync(unscramble(Uint8Array.from(atob(window.TABSTUDIO_SS_B64), c => c.charCodeAt(0)).buffer), '')
      : fetch(SS_URL).then(r => { if (!r.ok) throw new Error('guitarra 3D não encontrada'); return r.arrayBuffer(); }).then(b => loader.parseAsync(unscramble(b), ''))).then(gltf => {
      const scene = gltf.scene; let ex = scene.userData.tabstudio;
      if (!ex && gltf.parser && gltf.parser.json.scenes) ex = (gltf.parser.json.scenes[0].extras || {}).tabstudio;
      scene.userData.ex = typeof ex === 'string' ? JSON.parse(ex) : ex;
      const M = ssMaterials(), parts = {};
      scene.traverse(o => {
        if (o.isMesh) { const nm = o.material && o.material.name; o.material = M[nm] || M.Black; }
        if (o.name && o.parent === scene) parts[o.name] = o;
      });
      // UV planar (x,z) para a purpurina e o veio; cor por vértice para o degradê do corpo
      const planar = (obj, k) => obj.traverse(o => {
        if (!o.isMesh) return; const g = o.geometry = o.geometry.clone(), p = g.attributes.position, uv = new Float32Array(p.count * 2);
        for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) * k; uv[i * 2 + 1] = p.getZ(i) * k; }
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      });
      ['body', 'head', 'neck', 'board'].forEach(nm => parts[nm] && planar(parts[nm], nm === 'board' ? 1 : 0.16));
      const grad = o => o.traverse(m => {
        if (!m.isMesh) return; const p = m.geometry.attributes.position, col = new Float32Array(p.count * 3);
        for (let i = 0; i < p.count; i++) {
          const t = Math.min(1, Math.max(0, (p.getX(i) - 66) / 56)), c = 1.0 - 0.62 * Math.pow(t, 1.25);
          col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = c;
        }
        m.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
      });
      ['body', 'head', 'neck'].forEach(nm => parts[nm] && grad(parts[nm]));
      scene.userData.parts = parts;
      // altura do topo dos carrinhos (para a ponte encostar nas cordas)
      let top = -9;
      for (const k of Object.keys(parts).filter(k => /^lane\d$/.test(k))) parts[k].traverse(o => {
        if (!o.isMesh) return; o.updateMatrix(); const p = o.geometry.attributes.position, v = new THREE.Vector3();
        for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrix); if (Math.abs(v.x - 100) < 1.2) top = Math.max(top, v.y); }
      });
      scene.userData.saddleTop = top;
      return scene;
    });
    PROMISE.catch(() => { PROMISE = null; });
  }
  return PROMISE;
}

/* ---------------- peças feitas no app ---------------- */
function cyl(r, h, seg = 24, rTop = r) { return new THREE.CylinderGeometry(rTop, r, h, seg); }
function knob(M, r = 1.45) {
  const g = new THREE.Group(), k = r / 1.5;
  const prof = [[0, 1.9], [0.7, 1.85], [1.15, 1.68], [1.4, 1.42], [1.5, 1.15], [1.52, 0.15], [1.46, 0]].map(([a, b]) => new THREE.Vector2(a * k, b * k)).reverse();
  const lathe = new THREE.LatheGeometry(prof, 72); const p = lathe.attributes.position;
  for (let i = 0; i < p.count; i++) {          // serrilha só na saia
    const y = p.getY(i) / k; if (y > 1.12 || y < 0.12) continue;
    const x0 = p.getX(i), z0 = p.getZ(i), a = Math.atan2(z0, x0), f = Math.cos(a * 44) > 0 ? 1 : 0.965; p.setX(i, x0 * f); p.setZ(i, z0 * f);
  }
  lathe.computeVertexNormals();
  g.add(new THREE.Mesh(lathe, M.Metal));
  const ins = new THREE.Mesh(cyl(0.72 * k, 0.02, 48), M.KnobInsert); ins.position.y = 1.885 * k; g.add(ins);
  const ptr = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.55 * k), M.Metal); ptr.position.set(0, 1.9 * k, 0.3 * k); g.add(ptr);
  return g;
}

/** cópia da peça com os vértices deslocados por fn (em coordenadas do app) */
function deformed(obj, fn) {
  const c = obj.clone(true);
  c.traverse(o => {
    if (!o.isMesh) return;
    o.updateMatrix();
    const g = o.geometry.clone(), p = g.attributes.position, v = new THREE.Vector3();
    const mw = new THREE.Matrix4().copy(o.matrix), inv = mw.clone().invert();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(mw); fn(v); v.applyMatrix4(inv); p.setXYZ(i, v.x, v.y, v.z); }
    g.computeVertexNormals(); o.geometry = g;
  });
  return c;
}

/** corpo com a cavidade da ponte mais larga: só as bordas do buraco andam (d para cada lado), acompanhando a leve
 *  inclinação do tampo; contorno, brilho e degradê da guitarra continuam os mesmos */
const WIDE = new Map();
function widerCavity(body, d, n) {
  if (WIDE.has(n)) return WIDE.get(n).clone(true);
  const c = body.clone(true), SLOPE = 0.055;
  c.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone(), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (x < 85.5 || x > 110 || Math.abs(z) > 8 || y < -6.5) continue;
      const dz = Math.sign(z) * d * Math.min(1, Math.abs(z) / 3.8);
      p.setZ(i, z + dz); p.setY(i, y + dz * SLOPE);
      if (uv) uv.setY(i, uv.getY(i) + dz * 0.16);
    }
    o.geometry = g;
  });
  WIDE.set(n, c);
  return c.clone(true);
}

/**
 * Monta a guitarra. opts: { n: 6|7|8, flip, frets: true, strings: true, fretCount: 24 a 27 }
 * Devolve o grupo (y = 0 no topo da escala); userData.stats e userData.strings.
 */
export function buildSuperstrat(model, opts = {}) {
  const n = Math.max(6, Math.min(8, opts.n || 6)), M = ssMaterials(), ex = model.userData.ex, P = model.userData.parts;
  const nf = Math.max(SS_FRETS, Math.min(SS_FRETS_MAX, opts.fretCount || SS_FRETS));
  // mais de 24 casas: a ponta da escala avança e o captador do braço recua junto, com a mesma folga
  const x24 = fretX(SS_FRETS), END = 76.84, more = nf > SS_FRETS ? fretX(nf) + 1.35 - END : 0;
  const root = new THREE.Group(); root.name = 'superstratRoot';
  const add = o => { root.add(o); return o; };
  const sz = (s, x) => ssStringZ(s, x, n, false);

  // cavidade da ponte: a madeira abre o mesmo tanto que a Floyd alarga (7 e 8 cordas)
  const open = (ssSpacing(100, n) * (n - 1) - ssSpacing(100, 6) * 5) / 2;
  add(n === 6 ? P.body.clone() : widerCavity(P.body, open, n));
  // cabeça: mais tarraxas pedem cabeça mais comprida (estica ao longo da linha dos postos)
  const posts = ex.posts.map(p => new THREE.Vector3(...p));
  const p0 = posts[0], u = posts[5].clone().sub(p0), step = u.length() / 5; u.normalize();
  const t5 = 5 * step, grow = (n - 1) / 5, HX = ex.head.xmax + 0.1;      // daqui para trás é cabeça
  // primeiro estica ao longo da linha dos postos (no desenho original), depois alarga — a mesma conta vale para a cabeça e para os postos
  const headFn = v => {
    const t = v.clone().sub(p0).dot(u);
    if (t > 0) v.addScaledVector(u, (t <= t5 ? t * grow : t + t5 * (grow - 1)) - t);
    v.z *= wf(0, n);
  };
  // braço, escala, marcações e trava da pestana alargam com o número de cordas (a parte da cabeça segue a cabeça)
  const widen = v => { if (v.x < HX) headFn(v); else v.z *= wf(Math.max(0, Math.min(v.x, more ? 80.5 : 77)), n); };
  const longer = v => {
    if (v.x <= x24) return;
    const x = x24 + (v.x - x24) * (END + more - x24) / (END - x24);
    v.z *= (ssSpacing(x, 6) * 2.5 + 0.6) / (ssSpacing(v.x, 6) * 2.5 + 0.6); v.x = x;
  };
  const shape = v => { if (more) longer(v); if (n !== 6) widen(v); };
  for (const k of ['neck', 'board', 'nut']) if (P[k]) add(n === 6 && !more ? P[k].clone() : deformed(P[k], shape));
  // marcações tradicionais de madrepérola: bolinhas nas casas 3, 5, 7, 9, 15, 17, 19, 21 e duplas na 12 e na 24,
  // e os pontinhos na lateral da escala (lado dos graves, o que quem toca enxerga)
  const dot = new THREE.CircleGeometry(0.42, 40); dot.rotateX(-Math.PI / 2);
  const side = new THREE.CircleGeometry(0.12, 20);
  [3, 5, 7, 9, 12, 15, 17, 19, 21, 24, 27].filter(k => k <= nf).forEach(k => {
    const x = (fretX(k - 1) + fretX(k)) / 2, hw = ssHalfWidth(x, n);
    (k === 12 || k === 24 ? [-1, 1] : [0]).forEach(sg => {
      const m = new THREE.Mesh(dot, M.Pearl); m.position.set(x, 0.008, sg * hw * 0.45); add(m);
      const sd = new THREE.Mesh(side, M.Pearl); sd.position.set(x + sg * 0.35, -0.45, hw + 0.03); add(sd);
    });
  });
  // (a cabeça já vem no braço: a peça 'head' do modelo repete as mesmas faces e piscaria por trás — fica de fora)
  // postos: espalhados por igual na linha original e levados pela mesma deformação da cabeça → ficam sempre dentro dela
  const qs = []; for (let k = 0; k < n; k++) { const q = p0.clone().addScaledVector(u, k * step / grow); if (n !== 6) headFn(q); qs.push(q); }   // [0] = corda mais aguda
  qs.forEach(q => { const t = P.tuner.clone(); t.position.copy(q); add(t); });

  // captadores: mais largos
  [['pickup1', ex.pickups[0]], ['pickup2', ex.pickups[1]]].forEach(([k, pu]) => { const c = P[k].clone(); c.scale.z = wf(Math.min(pu.x, 77), n); if (k === 'pickup1') c.position.x += more; add(c); });

  // Floyd Rose: a base alarga e cada corda ganha o seu carrinho + afinador fino; tudo sobe até encostar nas cordas
  const floyd = new THREE.Group(); floyd.name = 'floyd'; add(floyd);
  const lift = SS_YBASE - 0.06 - model.userData.saddleTop;
  floyd.position.y = lift;
  const sp6 = ssSpacing(100, 6) * 5, spN = ssSpacing(100, n) * (n - 1), edge = 3.2;
  const base = P.floydBase.clone(); base.scale.z = (spN + 2 * edge) / (sp6 + 2 * edge); floyd.add(base);
  for (let j = 0; j < n; j++) {                 // j = 0 é a mais aguda (-z); as de 7 e 8 repetem o carrinho do mi grave
    const l = P['lane' + Math.min(j, 5)].clone(); l.position.z = sz(n - j, 100); floyd.add(l);
  }
  ex.knobs.forEach(([x, z]) => { const k = knob(M); k.position.set(x, ex.knobBase, z); add(k); });
  add(P.hardware.clone());

  if (opts.frets !== false) {
    for (let k = 1; k <= nf; k++) {
      const x = fretX(k), w = ssHalfWidth(x, n) * 2 - 0.05;
      const f = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, w, 14, 1), M.Fret); f.rotation.x = Math.PI / 2; f.position.set(x, 0, 0); add(f);
      for (const sg of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 8), M.Fret); e.scale.set(1, 0.95, 0.35); e.position.set(x, 0, sg * w / 2); add(e); }
    }
  }
  // cordas: pestana → rastilho (o app desenha as dele) e da trava até o posto, com voltas
  const strings = [];
  for (let s = 1; s <= n; s++) {
    const r = ssStringRadius(s, n);
    if (opts.strings !== false) {
      const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(-1.2, SS_YBASE, sz(s, 0)), new THREE.Vector3(100, SS_YBASE, sz(s, 100))), 1, r, 10), M.String);
      m.userData.s = s; add(m); strings.push(m);
    }
    const q = qs[n - s], rp = ex.postR * 0.62 + r, hTop = q.y + ex.postTop * 0.78, hBot = q.y + ex.postTop * 0.32;
    const from = new THREE.Vector3(-1.2, SS_YBASE, sz(s, 0));
    const a0 = Math.atan2(from.z - q.z, from.x - q.x) + Math.PI / 2;
    const pts = [from];
    const NP = 60, turns = 2.3;
    for (let i = 0; i <= NP; i++) { const a = a0 - turns * Math.PI * 2 * i / NP; pts.push(new THREE.Vector3(q.x + Math.cos(a) * rp, hTop - (hTop - hBot) * i / NP, q.z + Math.sin(a) * rp)); }
    add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 160, r, 8), M.String));
  }
  if (opts.flip) root.scale.z = -1;
  root.userData.stats = { n, frets: nf, tuners: n, saddles: n, flip: !!opts.flip, lift };
  root.userData.noMerge = true;
  root.traverse(o => { if (o.isMesh) o.userData.shared = true; });
  root.userData.strings = strings;
  return root;
}
