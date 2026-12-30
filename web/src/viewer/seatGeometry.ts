// Three.js geometry of the plastic shell seat (shape: engine/seatShell.ts) and
// its contact shadow.

import * as THREE from "three";
import { BACK_LEAN, seatShellTriangles } from "@/engine/seatShell";

const X_AXIS = new THREE.Vector3(1, 0, 0);

/**
 * Seat in the seat's local frame; `detail` = arc segments of the back. The
 * boxes are flat shaded, the curved back smooth (its triangles come last).
 */
export function shellSeatGeometry(detail: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(seatShellTriangles(detail).flat(2), 3));
  g.computeVertexNormals();
  const p = g.getAttribute("position");
  const n = g.getAttribute("normal");
  const v = new THREE.Vector3();
  for (let i = p.count - detail * 6; i < p.count; i++) {
    // Toward the axis of the back's cylinder (0.13 m in front of the seat center at pan height, leaning back).
    const lean = (p.getY(i) - 0.47) * Math.tan(BACK_LEAN);
    v.set(-p.getX(i), 0, 0.13 + lean - p.getZ(i)).normalize().applyAxisAngle(X_AXIS, BACK_LEAN);
    // Same side as the flat normal, so front and back faces stay as they were.
    if (v.x * n.getX(i) + v.y * n.getY(i) + v.z * n.getZ(i) < 0) v.negate();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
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
