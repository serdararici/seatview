"use client";

// Stone colonnade behind the last row: square piers (instanced), a flat roof
// slab, warm lamps under the roof with a soft halo, and their light on the
// back wall. Layout from the engine (colonnade()).

import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { colonnade } from "@/engine/layout/scenery";
import type { VenueConfig } from "@/engine/types";
import { colors, type LightMode, scenePalettes } from "@/theme";
import { mergePrisms, sectorPrism } from "../geometry";
import { applySurface, boxUvMeters, useSurface } from "../surfaces";
import { glowTexture, pavingJointsTexture, wallWashTexture } from "./textures";

/** Parapet on the roof edges: width and height, in meters. */
const PARAPET = [0.3, 0.5] as const;
/** Number of real point lights along the colonnade in the evening (the rest are emissive only). */
const LAMP_LIGHTS = 3;

export default function Colonnade({ venue, mode, textures, glow }: { venue: VenueConfig; mode: LightMode; textures: boolean; glow: boolean }) {
  const c = useMemo(() => colonnade(venue), [venue]);
  const pierSize = venue.scenery?.colonnade.pierSize ?? 0.7;
  const palette = scenePalettes[mode];

  const parts = useMemo(() => {
    if (!c) return null;
    const pierGeo = boxUvMeters(new THREE.BoxGeometry(pierSize, c.roofBottom - c.base, pierSize));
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
    // Lamp light on the inside of the back wall: one scallop per lamp.
    const washGeo = washStrip(c.r1 - 0.37, c.a0, c.a1, c.base, c.roofBottom, c.lamps.length);
    const wash = wallWashTexture();
    // Halo around each lamp.
    const halos = new THREE.BufferGeometry();
    halos.setAttribute("position", new THREE.Float32BufferAttribute(c.lamps.flat(), 3));
    const glow = glowTexture();
    return { piers, lamps, roof, back, parapet, joints, washGeo, wash, halos, glow };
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
      parts.washGeo.dispose();
      parts.wash.dispose();
      parts.halos.dispose();
      parts.glow.dispose();
    },
    [parts],
  );

  // Real concrete on the piers and walls once it is loaded.
  const maps = useSurface("concrete", 2.9, textures);
  useLayoutEffect(() => {
    if (parts) applySurface(parts.piers.material as THREE.MeshStandardMaterial, maps);
  }, [parts, maps]);
  const k = maps ? "maps" : "plain";

  if (!c || !parts) return null;
  // A few real lights spread along the arc (cheap), the other lamps only glow.
  const lightAt = Array.from({ length: LAMP_LIGHTS }, (_, i) => c.lamps[Math.round(((i + 0.5) / LAMP_LIGHTS) * (c.lamps.length - 1))]);

  return (
    <group>
      <primitive object={parts.piers} castShadow receiveShadow />
      <mesh geometry={parts.roof} castShadow receiveShadow>
        {/* Slab joints darken the roof slightly along each 1.5 m slab edge. */}
        <meshStandardMaterial key={k} color={colors.colonnade} roughness={0.85} {...maps} />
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
        <meshStandardMaterial key={k} color={colors.colonnade} roughness={0.85} {...maps} />
      </mesh>
      <mesh geometry={parts.back} receiveShadow>
        <meshStandardMaterial key={k} color={colors.colonnade} roughness={0.9} {...maps} />
      </mesh>
      <primitive object={parts.lamps} />
      {mode === "evening" && glow && (
        <>
          <mesh geometry={parts.washGeo}>
            <meshBasicMaterial color={palette.lampWash} map={parts.wash} side={THREE.DoubleSide} />
          </mesh>
          <points geometry={parts.halos} renderOrder={4}>
            <pointsMaterial map={parts.glow} color={palette.lamp} size={5.5} transparent opacity={0.55} depthWrite={false} blending={THREE.AdditiveBlending} fog={false} />
          </points>
        </>
      )}
      {mode === "evening" &&
        lightAt.map((l, i) => (
          <pointLight key={i} position={[l[0], l[1] - 0.3, l[2]]} color={palette.lamp} intensity={260} distance={40} decay={2} />
        ))}
    </group>
  );
}

/** Curved wall strip facing the arc center; u runs once per lamp, v from the top (0) to the floor (1), flipped for the texture. */
function washStrip(r: number, a0: number, a1: number, bottom: number, top: number, lamps: number): THREE.BufferGeometry {
  const steps = 96;
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    for (const [y, v] of [[bottom, 0], [top, 1]]) {
      pos.push(r * Math.sin(a), y, r * Math.cos(a));
      uv.push((i / steps) * lamps, v);
    }
    if (i < steps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}
