// Shared Three.js geometry builders for venue parts (meters, same axes as
// src/engine/types.ts). Pure geometry: no React.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { SectorPrism } from "@/engine/layout/amphitheaterLayout";
import type { Vec2 } from "@/engine/types";

/** Arc segments per radian for curved edges. */
const SEGMENTS_PER_RADIAN = 24;

/**
 * Ring slice between radii r0..r1 and angles a0..a1 (angle from +z toward +x),
 * extruded from y = bottom to y = top. Top-face UVs are world x/z in meters,
 * so tiling textures keep a constant scale.
 */
export function sectorPrism({ r0, r1, a0, a1, bottom, top }: SectorPrism): THREE.BufferGeometry {
  const steps = Math.max(1, Math.ceil((a1 - a0) * SEGMENTS_PER_RADIAN));
  const shape = new THREE.Shape();
  // The shape is drawn in its own XY plane with (X, Y) = (world x, world z).
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    const p: [number, number] = [r1 * Math.sin(a), r1 * Math.cos(a)];
    if (i === 0) shape.moveTo(...p);
    else shape.lineTo(...p);
  }
  for (let i = steps; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / steps;
    shape.lineTo(r0 * Math.sin(a), r0 * Math.cos(a));
  }
  const height = top - bottom;
  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  // Rotating +90° about X maps shape (X, Y, Z) to world (X, -Z, Y): the shape's
  // Y becomes world z (as intended) and the extrusion (0..height along Z) points
  // down to -height. Shift it up so the prism spans y = bottom..top.
  geo.rotateX(Math.PI / 2);
  geo.translate(0, top, 0);
  return geo;
}

/** Merges many prisms into one geometry (one draw call), or null if empty. */
export function mergePrisms(prisms: SectorPrism[]): THREE.BufferGeometry | null {
  if (prisms.length === 0) return null;
  const parts = prisms.map(sectorPrism);
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Shape points in its XY plane: (X, Y) = (x, -z), so that rotateX(-90°) maps Y to world z. */
function toShapePoints(outline: Vec2[]): THREE.Vector2[] {
  return outline.map(([x, z]) => new THREE.Vector2(x, -z));
}

/** Horizontal polygon at height y with an optional hole, facing up. */
export function flatShape(outline: Vec2[], hole: Vec2[] | null, y: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(toShapePoints(outline));
  if (hole) shape.holes.push(new THREE.Path(toShapePoints(hole)));
  const geo = new THREE.ShapeGeometry(shape, 8);
  // rotateX(-90°) maps (X, Y, 0) to (X, 0, -Y) = (x, 0, z) and the +Z face
  // normal to +y, so the surface faces up.
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y, 0);
  return geo;
}

/** Closed circle outline [x, z] of a given radius. */
export function circleOutline(radius: number, segments = 128): Vec2[] {
  return Array.from({ length: segments }, (_, i) => {
    const a = (i / segments) * Math.PI * 2;
    return [radius * Math.sin(a), radius * Math.cos(a)] as Vec2;
  });
}
