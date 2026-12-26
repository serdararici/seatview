"use client";

// Static venue geometry, built from the plain-number layout in
// src/engine/layout: ground, apron, orchestra pit, stage, terraces with aisle
// stairs, walkway with its low wall, and the technical booth.
// Layout only: plain theme colors, no textures, roof or trees yet.

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  apronOutline,
  boothBox,
  type GroundBox,
  pitOutline,
  type SectorPrism,
  stageBox,
  terraceSteps,
  walkwayParts,
} from "@/engine/layout/amphitheaterLayout";
import type { Vec2, VenueConfig } from "@/engine/types";
import { colors } from "@/theme";

/** Arc segments per radian for the curved terrace edges. */
const SEGMENTS_PER_RADIAN = 24;
/** Size of the ground square around the venue, in meters. */
const GROUND_SIZE = 600;
/** The ground sits this far below y = 0 so solid bottoms never z-fight with it. */
const GROUND_Y = -0.01;

export default function VenueModel({ venue }: { venue: VenueConfig }) {
  const geo = useMemo(() => buildVenueGeometry(venue), [venue]);

  // Free GPU buffers when the venue changes or the scene unmounts.
  useEffect(() => () => Object.values(geo).forEach((g) => g?.dispose()), [geo]);

  const stage = stageBox(venue);
  const booth = boothBox(venue);

  return (
    <group>
      <mesh geometry={geo.ground}>
        <meshStandardMaterial color={colors.ground} />
      </mesh>

      {geo.apron && (
        <mesh geometry={geo.apron}>
          {/* Flat on y = 0 just above the ground: polygonOffset keeps it from z-fighting. */}
          <meshStandardMaterial color={colors.apron} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
        </mesh>
      )}

      {geo.pit && (
        <mesh geometry={geo.pit}>
          {/* Walls are seen from inside and outside the pit, so render both sides. */}
          <meshStandardMaterial color={colors.pit} side={THREE.DoubleSide} />
        </mesh>
      )}

      <GroundBoxMesh box={stage} color={colors.stage} />
      {booth && <GroundBoxMesh box={booth} color={colors.booth} />}

      {geo.terrace && (
        <mesh geometry={geo.terrace}>
          <meshStandardMaterial color={colors.terrace} />
        </mesh>
      )}
      {geo.stairs && (
        <mesh geometry={geo.stairs}>
          <meshStandardMaterial color={colors.stairs} />
        </mesh>
      )}
      {geo.walkway && (
        <mesh geometry={geo.walkway}>
          <meshStandardMaterial color={colors.walkway} />
        </mesh>
      )}
      {geo.wall && (
        <mesh geometry={geo.wall}>
          <meshStandardMaterial color={colors.wall} />
        </mesh>
      )}
    </group>
  );
}

/** A box standing on the ground (y = 0 .. height). */
function GroundBoxMesh({ box, color }: { box: GroundBox; color: string }) {
  const w = box.maxX - box.minX;
  const d = box.maxZ - box.minZ;
  return (
    <mesh position={[(box.minX + box.maxX) / 2, box.height / 2, (box.minZ + box.maxZ) / 2]}>
      <boxGeometry args={[w, box.height, d]} />
      <meshStandardMaterial color={color} />
    </mesh>
  );
}

function buildVenueGeometry(venue: VenueConfig) {
  const prisms = [...terraceSteps(venue), ...walkwayParts(venue)];
  const byKind = (kind: SectorPrism["kind"]) => mergePrisms(prisms.filter((p) => p.kind === kind));

  const pit = pitOutline(venue);
  const apron = apronOutline(venue);
  const pitDepth = venue.structures.orchestraPit?.depth ?? 0;

  return {
    ground: flatShape(squareOutline(GROUND_SIZE), pit, GROUND_Y),
    apron: apron ? flatShape(apron, pit, 0) : null,
    pit: pit ? pitGeometry(pit, pitDepth) : null,
    terrace: byKind("terrace"),
    stairs: byKind("stairs"),
    walkway: byKind("walkway"),
    wall: byKind("wall"),
  };
}

function mergePrisms(prisms: SectorPrism[]): THREE.BufferGeometry | null {
  if (prisms.length === 0) return null;
  const parts = prisms.map(sectorPrism);
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Ring slice between radii r0..r1 and angles a0..a1 (angle from +z toward +x),
 * extruded from y = bottom to y = top.
 */
function sectorPrism({ r0, r1, a0, a1, bottom, top }: SectorPrism): THREE.BufferGeometry {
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

function squareOutline(size: number): Vec2[] {
  const h = size / 2;
  return [
    [-h, -h],
    [h, -h],
    [h, h],
    [-h, h],
  ];
}

/** Shape points in its XY plane: (X, Y) = (x, -z), so that rotateX(-90°) maps Y to world z. */
function toShapePoints(outline: Vec2[]): THREE.Vector2[] {
  return outline.map(([x, z]) => new THREE.Vector2(x, -z));
}

/** Horizontal polygon at height y with an optional hole, facing up. */
function flatShape(outline: Vec2[], hole: Vec2[] | null, y: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(toShapePoints(outline));
  if (hole) shape.holes.push(new THREE.Path(toShapePoints(hole)));
  const geo = new THREE.ShapeGeometry(shape, 8);
  // rotateX(-90°) maps (X, Y, 0) to (X, 0, -Y) = (x, 0, z) and the +Z face
  // normal to +y, so the surface faces up.
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y, 0);
  return geo;
}

/** Pit floor at -depth plus the walls around the outline from -depth up to 0. */
function pitGeometry(outline: Vec2[], depth: number): THREE.BufferGeometry {
  const floor = flatShape(outline, null, -depth);
  // Walls: one quad per outline edge, including the closing edge along the
  // stage front. Rendered double-sided, so winding does not matter.
  const pos: number[] = [];
  for (let i = 0; i < outline.length; i++) {
    const [x0, z0] = outline[i];
    const [x1, z1] = outline[(i + 1) % outline.length];
    pos.push(x0, -depth, z0, x1, -depth, z1, x1, 0, z1);
    pos.push(x0, -depth, z0, x1, 0, z1, x0, 0, z0);
  }
  const walls = new THREE.BufferGeometry();
  walls.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  walls.computeVertexNormals();
  // mergeGeometries needs matching attributes: give the walls dummy uvs and drop
  // nothing else (ShapeGeometry has position, normal, uv).
  walls.setAttribute("uv", new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  const merged = mergeGeometries([floor.toNonIndexed(), walls]);
  floor.dispose();
  walls.dispose();
  return merged;
}
