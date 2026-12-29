// Three.js geometry of the plastic shell seat (shape: engine/seatShell.ts) and
// its contact shadow.

import * as THREE from "three";
import { seatShellTriangles } from "@/engine/seatShell";

/** Flat-shaded seat in the seat's local frame; `detail` = arc segments of the back. */
export function shellSeatGeometry(detail: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(seatShellTriangles(detail).flat(2), 3));
  g.computeVertexNormals();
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
