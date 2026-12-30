// Shader compilation in the background. A program that is compiled on first
// use blocks the page; together they block it for seconds.

import type { EffectComposer } from "postprocessing";
import * as THREE from "three";

/**
 * Compiles every program that `what` needs when it is drawn as part of
 * `scene`. `buffered`: the scene is drawn into a buffer for post-processing,
 * which needs other programs than the screen. Never rejects: what fails here
 * is simply compiled on first use.
 */
export function compileQuietly(gl: THREE.WebGLRenderer, what: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene | null, buffered: boolean): Promise<void> {
  const target = buffered ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }) : null;
  const before = gl.getRenderTarget();
  let done: Promise<unknown>;
  try {
    gl.setRenderTarget(target);
    done = gl.compileAsync(what, camera, scene);
  } catch (e) {
    done = Promise.reject(e);
  } finally {
    gl.setRenderTarget(before);
  }
  return done.then(() => {}, () => {}).finally(() => target?.dispose());
}

/** The same for the full-screen passes of the post-processing, which are not part of the scene. */
export function compilePasses(gl: THREE.WebGLRenderer, composer: EffectComposer): Promise<void> {
  // Position and uv only, like the passes' own triangle: normals would make it another program.
  const plane = new THREE.PlaneGeometry(2, 2).deleteAttribute("normal");
  const passes = new THREE.Scene();
  const last = new THREE.Scene();
  for (const pass of composer.passes) {
    for (const m of materialsIn(pass)) {
      // Only the last pass draws to the screen; the others draw to linear buffers.
      passes.add(new THREE.Mesh(plane, m));
      if (pass.renderToScreen) last.add(new THREE.Mesh(plane, m));
    }
  }
  const camera = new THREE.Camera();
  return Promise.all([compileQuietly(gl, passes, camera, null, true), compileQuietly(gl, last, camera, null, false)]).then(() => plane.dispose());
}

/** Shader materials held anywhere inside a pass (the libraries keep them in private fields). */
function materialsIn(pass: object): Set<THREE.Material> {
  const found = new Set<THREE.Material>();
  const seen = new Set<object>();
  const visit = (x: unknown, depth: number) => {
    if (typeof x !== "object" || x === null || seen.has(x) || depth > 6) return;
    seen.add(x);
    const o = x as { isMaterial?: boolean; isShaderMaterial?: boolean; isScene?: boolean; isTexture?: boolean; isRenderTarget?: boolean; domElement?: unknown };
    if (o.isMaterial) {
      if (o.isShaderMaterial) found.add(x as THREE.ShaderMaterial);
      return;
    }
    // The scene itself is compiled separately; textures, buffers and the renderer hold no materials.
    if (o.isScene || o.isTexture || o.isRenderTarget || o.domElement || ArrayBuffer.isView(x)) return;
    const inner = x instanceof Map || x instanceof Set ? [...x.values()] : Object.values(x);
    for (const v of inner) visit(v, depth + 1);
  };
  visit(pass, 0);
  return found;
}
