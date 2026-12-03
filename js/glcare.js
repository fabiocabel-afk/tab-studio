/* Tab Studio — cuidados com a placa de vídeo das telas 3D.
 * Quando o app fica em segundo plano (outros programas abertos, celular bloqueado), o sistema pode
 * tomar de volta a memória da placa de vídeo. O navegador devolve depois, mas vazia: o three.js
 * reenvia sozinho as texturas comuns, só que o "ambiente de reflexos" (gerado uma vez, na abertura)
 * voltava em branco — e tudo que é metal (pratos, ferragens, trastes, tarraxas) ficava preto.
 * Aqui: o ambiente é refeito assim que a memória volta, e o app sabe se a tela ainda está sem placa. */
import * as THREE from 'three';
import { RoomEnvironment } from '../vendor/RoomEnvironment.js';

export function careGL(inst, intensity) {
  const r = inst.renderer, sc = inst.scene, c = r.domElement;
  const makeEnv = () => {
    try {
      const pm = new THREE.PMREMGenerator(r), old = sc.environment;
      sc.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; sc.environmentIntensity = intensity;
      pm.dispose(); if (old && old !== sc.environment) old.dispose();
    } catch (e) { /* sem reflexos */ }
  };
  makeEnv();
  inst.glLost = false; inst.glRestores = 0;
  c.addEventListener('webglcontextlost', () => { inst.glLost = true; });
  // o three.js recria o contexto antes (o ouvinte dele foi registrado primeiro); aqui refazemos o que ele não refaz
  c.addEventListener('webglcontextrestored', () => {
    inst.glLost = false; inst.glRestores++;
    makeEnv();
    sc.traverse(o => { const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; ms.forEach(m => { m.needsUpdate = true; }); });
    if (sc.background && sc.background.isTexture) sc.background.needsUpdate = true;
    inst.dirty = true;
    if (inst.visible) requestAnimationFrame(() => { inst.dirty = true; });
  });
}
