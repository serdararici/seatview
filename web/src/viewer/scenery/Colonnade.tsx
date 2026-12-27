"use client";

// Stone colonnade behind the last row: square piers (instanced), a flat roof
// slab and warm lamps under the roof. Layout from the engine (colonnade()).

import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { colonnade } from "@/engine/layout/scenery";
import type { VenueConfig } from "@/engine/types";
import { colors, type LightMode, scenePalettes } from "@/theme";
import { mergePrisms, sectorPrism } from "../geometry";
import { pavingJointsTexture } from "./textures";

/** Parapet on the roof edges: width and height, in meters. */
const PARAPET = [0.3, 0.5] as const;
/** Number of real point lights along the colonnade in the evening (the rest are emissive only). */
const LAMP_LIGHTS = 3;

export default function Colonnade({ venue, mode }: { venue: VenueConfig; mode: LightMode }) {
  const c = useMemo(() => colonnade(venue), [venue]);
  const pierSize = venue.scenery?.colonnade.pierSize ?? 0.7;
  const palette = scenePalettes[mode];

  const parts = useMemo(() => {
    if (!c) return null;
    const pierGeo = new THREE.BoxGeometry(pierSize, c.roofBottom - c.base, pierSize);
    pierGeo.translate(0, (c.roofBottom - c.base) / 2, 0);
    const piers = new THREE.InstancedMesh(pierGeo, new THREE.MeshStandardMaterial({ color: colors.colonnade, roughness: 0.85 }), c.piers.length);
    const lampGeo = new THREE.SphereGeometry(0.22, 10, 6);
    const lamps = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), c.lamps.length);
    const roof = sectorPrism({ r0: c.r0, r1: c.r1, a0: c.a0, a1: c.a1, bottom: c.roofBottom, top: c.roofTop, kind: "wall" });
    // Back wall closing the colonnade (the photos show a solid back with openings toward the bowl).
    const back = sectorPrism({ r0: c.r1 - 0.35, r1: c.r1, a0: c.a0, a1: c.a1, bottom: c.base - 0.01, top: c.roofBottom, kind: "wall" });
    // Parapet along both long edges of the flat roof (sits on the roof).
    const parapet = mergePrisms([
      { r0: c.r0, r1: c.r0 + PARAPET[0], a0: c.a0, a1: c.a1, bottom: c.roofTop, top: c.roofTop + PARAPET[1], kind: "wall" },
      { r0: c.r1 - PARAPET[0], r1: c.r1, a0: c.a0, a1: c.a1, bottom: c.roofTop, top: c.roofTop + PARAPET[1], kind: "wall" },
    ])!;
    const joints = pavingJointsTexture();
    joints.repeat.set(1 / 1.5, 1 / 1.5); // roof top UVs are meters: 1.5 m slabs
    return { piers, lamps, roof, back, parapet, joints };
  }, [c, pierSize]);

  useLayoutEffect(() => {
    if (!c || !parts) return;
    const o = new THREE.Object3D();
    c.piers.forEach((p, i) => {
      o.position.set(p.x, c.base - 0.01, p.z);
      o.rotation.set(0, p.angle, 0);
      o.updateMatrix();
      parts.piers.setMatrixAt(i, o.matrix);
    });
    o.rotation.set(0, 0, 0);
    c.lamps.forEach((l, i) => {
      o.position.set(...l);
      o.updateMatrix();
      parts.lamps.setMatrixAt(i, o.matrix);
    });
    // Lamps glow in the evening; by day they are plain frosted glass.
    (parts.lamps.material as THREE.MeshBasicMaterial).color.set(mode === "evening" ? palette.lamp : "#d9d4c8");
    for (const m of [parts.piers, parts.lamps]) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }, [c, parts, mode, palette]);

  useLayoutEffect(
    () => () => {
      if (!parts) return;
      for (const m of [parts.piers, parts.lamps]) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
      parts.roof.dispose();
      parts.back.dispose();
      parts.parapet.dispose();
      parts.joints.dispose();
    },
    [parts],
  );

  if (!c || !parts) return null;
  // A few real lights spread along the arc (cheap), the other lamps only glow.
  const lightAt = Array.from({ length: LAMP_LIGHTS }, (_, i) => c.lamps[Math.round(((i + 0.5) / LAMP_LIGHTS) * (c.lamps.length - 1))]);

  return (
    <group>
      <primitive object={parts.piers} castShadow receiveShadow />
      <mesh geometry={parts.roof} castShadow receiveShadow>
        {/* Slab joints darken the roof slightly along each 1.5 m slab edge. */}
        <meshStandardMaterial color={colors.colonnade} roughness={0.85} />
      </mesh>
      <mesh geometry={parts.roof} renderOrder={1}>
        <meshBasicMaterial
          color={colors.pavingJoint}
          alphaMap={parts.joints}
          transparent
          opacity={0.4}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>
      <mesh geometry={parts.parapet} castShadow receiveShadow>
        <meshStandardMaterial color={colors.colonnade} roughness={0.85} />
      </mesh>
      <mesh geometry={parts.back} receiveShadow>
        <meshStandardMaterial color={colors.colonnade} roughness={0.9} />
      </mesh>
      <primitive object={parts.lamps} />
      {mode === "evening" &&
        lightAt.map((l, i) => (
          <pointLight key={i} position={[l[0], l[1] - 0.3, l[2]]} color={palette.lamp} intensity={260} distance={40} decay={2} />
        ))}
    </group>
  );
}
