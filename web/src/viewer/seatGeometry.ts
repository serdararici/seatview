// Low-poly plastic shell seat, built from primitives in meters. Local axes:
// +z = the direction the seat faces (toward the stage), y = up, origin = the
// floor point under the seat center (Seat.position).

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Overall seat footprint for hit testing: width, height, depth (meters). */
export const SEAT_HIT_SIZE: [number, number, number] = [0.44, 0.85, 0.42];

/**
 * Shell seat: a thin seat pan, a curved back (a slice of a cylinder around the
 * sitter, tilted back a little) and a central support.
 * `detail` = arc segments of the back (4 on weak devices, 8 normally).
 */
export function shellSeatGeometry(detail: number): THREE.BufferGeometry {
  // Seat pan, slightly dished by tilting it back 4°.
  const pan = new THREE.BoxGeometry(0.44, 0.045, 0.4);
  pan.rotateX(-0.07);
  pan.translate(0, 0.44, 0.03);

  // Curved back: cylinder slice centered behind the sitter (theta = PI is -z).
  const arc = 1.35; // radians of the slice
  const radius = 0.33;
  const back = new THREE.CylinderGeometry(radius, radius * 0.94, 0.4, detail, 1, true, Math.PI - arc / 2, arc);
  // Cylinder axis at z = +0.13 puts the middle of the back at z = -0.20.
  back.translate(0, 0.2, 0.13);
  back.rotateX(-0.16); // lean back
  back.translate(0, 0.47, 0);

  // Lip joining pan and back, and the support under the pan.
  const lip = new THREE.BoxGeometry(0.4, 0.06, 0.05);
  lip.translate(0, 0.47, -0.17);
  const support = new THREE.BoxGeometry(0.07, 0.42, 0.07);
  support.translate(0, 0.21, -0.04);

  const parts = [pan, back, lip, support].map((g) => g.toNonIndexed());
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  [pan, back, lip, support].forEach((g) => g.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Soft round shadow texture (white center fading to transparent) for contact shadows. */
export function contactShadowTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.55, "rgba(255,255,255,0.55)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}
