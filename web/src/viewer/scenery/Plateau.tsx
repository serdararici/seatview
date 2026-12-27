"use client";

// Detail on the paved plateau behind the top row: slab joints on the paving
// and street lamps along the road. Layout from the engine (terrain data).

import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { outerBackRadius } from "@/engine/layout/amphitheaterLayout";
import { roadLamps, terrainHeightAt } from "@/engine/layout/scenery";
import type { Vec2, VenueConfig } from "@/engine/types";
import { colors, type LightMode, scenePalettes } from "@/theme";
import { flatShape } from "../geometry";
import { pavingJointsTexture } from "./textures";

/** Size of one paving slab, in meters. */
const SLAB = 1.5;
/** Street lamp pole height, in meters. */
const POLE = 5;

export default function Plateau({ venue, mode }: { venue: VenueConfig; mode: LightMode }) {
  const t = venue.scenery?.terrain;
  const palette = scenePalettes[mode];

  const res = useMemo(() => {
    if (!t) return null;
    // Flat ring sector over the plateau (the terrain is level there).
    const r0 = outerBackRadius(venue);
    const r1 = t.plateauRadius;
    const steps = 96;
    const outline: Vec2[] = [];
    for (let i = 0; i <= steps; i++) {
      const a = -t.hillHalfAngle + (2 * t.hillHalfAngle * i) / steps;
      outline.push([r1 * Math.sin(a), r1 * Math.cos(a)]);
    }
    for (let i = steps; i >= 0; i--) {
      const a = -t.hillHalfAngle + (2 * t.hillHalfAngle * i) / steps;
      outline.push([r0 * Math.sin(a), r0 * Math.cos(a)]);
    }
    const y = terrainHeightAt(venue, 0, (r0 + r1) / 2) - 0.01;
    const joints = flatShape(outline, null, y);
    const tex = pavingJointsTexture();
    tex.repeat.set(1 / SLAB, 1 / SLAB); // shape UVs are meters

    const lamps = roadLamps(venue);
    const poleGeo = new THREE.CylinderGeometry(0.07, 0.1, POLE, 6);
    poleGeo.translate(0, POLE / 2, 0);
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: colors.column, roughness: 0.6 }), lamps.length);
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 10, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), lamps.length);
    return { joints, tex, lamps, poles, heads };
  }, [venue, t]);

  useLayoutEffect(() => {
    if (!res) return;
    const o = new THREE.Object3D();
    res.lamps.forEach(([x, y, z], i) => {
      o.position.set(x, y - 0.01, z);
      o.updateMatrix();
      res.poles.setMatrixAt(i, o.matrix);
      o.position.set(x, y + POLE + 0.1, z);
      o.updateMatrix();
      res.heads.setMatrixAt(i, o.matrix);
    });
    (res.heads.material as THREE.MeshBasicMaterial).color.set(mode === "evening" ? palette.lamp : "#dcd8cf");
    for (const m of [res.poles, res.heads]) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }, [res, mode, palette]);

  useLayoutEffect(
    () => () => {
      if (!res) return;
      res.joints.dispose();
      res.tex.dispose();
      for (const m of [res.poles, res.heads]) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    },
    [res],
  );

  if (!res) return null;
  return (
    <group>
      {/* Joints only: a transparent decal over the paving (polygonOffset: no z-fighting). */}
      <mesh geometry={res.joints} renderOrder={1}>
        <meshBasicMaterial
          color={colors.pavingJoint}
          alphaMap={res.tex}
          transparent
          opacity={0.45}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>
      <primitive object={res.poles} castShadow />
      <primitive object={res.heads} />
    </group>
  );
}
