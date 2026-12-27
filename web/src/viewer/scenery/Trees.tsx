"use client";

// Dense park trees as two instanced meshes (crowns and trunks). Positions come
// from treeInstances (venue JSON tree areas, deterministic). `share` thins the
// forest on weak devices.

import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { treeInstances } from "@/engine/layout/scenery";
import type { VenueConfig } from "@/engine/types";
import { type LightMode, scenePalettes } from "@/theme";

interface Props {
  venue: VenueConfig;
  mode: LightMode;
  /** Share of the trees to draw, 0..1. */
  share: number;
  castShadow: boolean;
}

export default function Trees({ venue, mode, share, castShadow }: Props) {
  const all = useMemo(() => treeInstances(venue), [venue]);
  const trees = useMemo(() => {
    const step = Math.max(1, Math.round(1 / Math.max(0.05, share)));
    return all.filter((_, i) => i % step === 0);
  }, [all, share]);
  const palette = scenePalettes[mode];

  const { crowns, trunks } = useMemo(() => {
    // Crown: an icosphere with its vertices pushed slightly in and out. Detail
    // 2 (320 triangles) with all trees, 1 (80 triangles) when the forest is
    // thinned for weaker devices.
    const crownGeo = new THREE.IcosahedronGeometry(1, share >= 1 ? 2 : 1);
    const p = crownGeo.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const k = 0.92 + 0.14 * fract(Math.sin(i * 91.7) * 4375.85);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    crownGeo.computeVertexNormals();
    const trunkGeo = new THREE.CylinderGeometry(0.6, 1, 1, 5);
    trunkGeo.translate(0, 0.5, 0);
    return {
      crowns: new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ roughness: 1 }), trees.length),
      trunks: new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ roughness: 1 }), trees.length),
    };
  }, [trees, share]);

  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    const base = new THREE.Color(palette.tree);
    const c = new THREE.Color();
    trees.forEach((t, i) => {
      const h = t.size;
      const crownR = h * 0.3 * t.size2;
      // Crown: an ellipsoid on the upper part of the tree.
      o.position.set(t.x, t.y + h * 0.62, t.z);
      o.rotation.set(0, t.rotation, 0);
      o.scale.set(crownR, h * 0.4, crownR);
      o.updateMatrix();
      crowns.setMatrixAt(i, o.matrix);
      crowns.setColorAt(i, c.copy(base).multiplyScalar(0.75 + 0.5 * t.tint));
      // Trunk: from the ground into the crown.
      o.position.set(t.x, t.y, t.z);
      o.scale.set(0.22 * t.size2 + 0.1, h * 0.5, 0.22 * t.size2 + 0.1);
      o.updateMatrix();
      trunks.setMatrixAt(i, o.matrix);
    });
    (trunks.material as THREE.MeshStandardMaterial).color.set(palette.treeTrunk);
    for (const m of [crowns, trunks]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }, [trees, crowns, trunks, palette]);

  useLayoutEffect(
    () => () => {
      for (const m of [crowns, trunks]) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    },
    [crowns, trunks],
  );

  return (
    <group>
      <primitive object={crowns} castShadow={castShadow} receiveShadow />
      <primitive object={trunks} />
    </group>
  );
}

function fract(x: number): number {
  return x - Math.floor(x);
}
