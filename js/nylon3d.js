/* Tab Studio — violão de nylon 3D (6 cordas).
 * Modelo "Acoustic guitar Yamaha" (Blend Swap #25412, licença CC0, um C45), convertido para o sistema do app
 * (x: pestana 0 → rastilho 100, y: para cima com o topo da escala em 0, z: graves em +z), sem a marca,
 * sem as peças internas e sem os trastes (o app desenha os dele). Das cordas do modelo ficam só os trechos
 * da cabeça (enroladas nos roletes) e do cavalete (o nó); o meio é das cordas do app, que vibram e acendem. */
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/GLTFLoader.js';

const NYLON_URL = new URL('../models/nylon.glb', import.meta.url).href;
export const NYLON_FRETS = 19;

function makeMaterials(src) {
  const P = o => new THREE.MeshPhysicalMaterial(o), S = o => new THREE.MeshStandardMaterial(o);
  const map = n => src[n] && src[n].map, nmap = n => src[n] && src[n].normalMap;
  const M = {
    // tampo de abeto envernizado: brilho de verniz por cima da madeira clara
    Top: P({ map: map('Top'), roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.2, envMapIntensity: 0.7 }),
    // fundo e laterais: madeira escura com verniz (a opção "cor da trilha" tinge as duas juntas)
    Finish: P({ map: map('Finish'), roughness: 0.3, clearcoat: 0.85, clearcoatRoughness: 0.08, envMapIntensity: 0.8 }),
    Side: P({ map: map('Side'), roughness: 0.3, clearcoat: 0.85, clearcoatRoughness: 0.08, envMapIntensity: 0.8 }),
    Binding: P({ color: '#1c140e', roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.06 }),
    Inside: S({ color: '#5e3f26', roughness: 0.92 }),
    RosBlack: S({ color: '#0f0d0b', roughness: 0.4 }),
    RosRed: S({ color: '#9c2318', roughness: 0.4 }),
    RosGreen: S({ color: '#40591a', roughness: 0.4 }),
    Neck: P({ map: map('Neck'), roughness: 0.38, clearcoat: 0.45, clearcoatRoughness: 0.2 }),
    Head: P({ map: map('Head'), roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.08 }),
    Board: S({ map: map('Board'), roughness: 0.74, envMapIntensity: 0.4 }),
    BoardSide: S({ map: map('BoardSide'), roughness: 0.6 }),
    BoardEnd: S({ map: map('BoardEnd'), roughness: 0.6 }),
    Bridge: S({ map: map('Bridge'), roughness: 0.55 }),
    Bone: P({ color: '#f1ece0', roughness: 0.3, clearcoat: 0.4 }),
    Tie: P({ color: '#dcc391', roughness: 0.35, clearcoat: 0.4 }),
    // ferragens das tarraxas: placa cromada gravada, engrenagem de latão, botões perolados
    Chrome: S({ color: '#f2f4f8', metalness: 1, roughness: 0.12, envMapIntensity: 1.6 }),
    Plate: S({ color: '#eef0f4', metalness: 1, roughness: 0.16, envMapIntensity: 1.6, normalMap: nmap('Plate'), normalScale: new THREE.Vector2(0.9, 0.9) }),
    Gear: S({ color: '#c79250', metalness: 1, roughness: 0.28, envMapIntensity: 1.3 }),
    GearScrew: S({ color: '#202024', metalness: 0.9, roughness: 0.3 }),
    Peg: P({ color: '#f4eee6', roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05, iridescence: 0.35, iridescenceIOR: 1.5 }),
    Roller: S({ color: '#ebe2cc', roughness: 0.4 }),
    Nylon: P({ color: '#f0eadc', roughness: 0.3, clearcoat: 0.6 }),
    Wound: S({ color: '#d9dbe2', metalness: 1, roughness: 0.3 })
  };
  M.Side.color = M.Finish.color;           // mesma cor (objeto compartilhado): o tingimento pega fundo e laterais
  for (const k in M) M[k].name = k;
  return M;
}

let PROMISE = null;
export function loadNylon() {
  if (!PROMISE) {
    const loader = new GLTFLoader();
    // versão do link de visualização: o modelo vem num .js (baixado só quando um violão aparece)
    const embedded = window.TABSTUDIO_NY_SRC && !window.TABSTUDIO_NY_B64
      ? new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = window.TABSTUDIO_NY_SRC; sc.onload = res; sc.onerror = () => rej(new Error('não foi possível baixar o violão 3D')); document.head.appendChild(sc); })
      : Promise.resolve();
    PROMISE = embedded.then(() => window.TABSTUDIO_NY_B64
      ? loader.parseAsync(Uint8Array.from(atob(window.TABSTUDIO_NY_B64), c => c.charCodeAt(0)).buffer, '')
      : loader.loadAsync(NYLON_URL)).then(gltf => {
      const scene = gltf.scene;
      let ex = scene.userData.tabstudio;
      if (!ex && gltf.parser && gltf.parser.json.scenes) ex = (gltf.parser.json.scenes[0].extras || {}).tabstudio;
      scene.userData.ex = typeof ex === 'string' ? JSON.parse(ex) : ex;
      const src = {};
      scene.traverse(o => { if (o.isMesh && o.material && o.material.name) src[o.material.name] = o.material; });
      Object.values(src).forEach(m => { if (m.map) m.map.anisotropy = 8; });
      const M = makeMaterials(src);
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

/** coloca o violão na cena (canhoto: espelhado em z) */
export function buildNylon(fb, g, model) {
  const root = model.clone();
  root.traverse(o => { if (o.isMesh) o.userData.shared = true; });
  root.scale.z = fb.flip ? -1 : 1;
  root.userData.noMerge = true;
  root.name = 'nylonRoot';
  root.userData.stats = { frets: NYLON_FRETS, flip: !!fb.flip };
  g.add(root);
  return root;
}

/* geometria das cordas e da escala tirada do próprio modelo */
export function nylonString(ex, i, x) {          // i = 0 é a mais aguda
  const s = ex.strings[i], k = x / s.x1;
  return { z: s.z0 + (s.z1 - s.z0) * k, y: s.y0 + (s.y1 - s.y0) * k };
}
export function nylonHalfWidth(ex, x) {
  const b = ex.board, xc = Math.max(0, Math.min(b.xEnd, x));
  return b.hw0 + (b.hw1 - b.hw0) * xc / b.x1;
}
/** tom de madeira tingida com a cor da trilha (multiplica a textura do fundo e das laterais) */
export function nylonTint(hex) {
  const c = new THREE.Color(hex), hsl = {}; c.getHSL(hsl, THREE.SRGBColorSpace);
  return new THREE.Color().setHSL(hsl.h, Math.min(0.75, hsl.s), hsl.s < 0.08 ? 0.5 : 0.62, THREE.SRGBColorSpace);
}
