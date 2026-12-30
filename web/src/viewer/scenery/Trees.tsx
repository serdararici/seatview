"use client";

// Dense park trees: leafy crowns made of instanced leaf cards (small textured
// quads that share the lighting of a round crown) in a few shapes, and trunks.
// Positions come from treeInstances (venue JSON tree areas, deterministic).
// `share` thins the forest on weak devices.

import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { rng, treeInstances } from "@/engine/layout/scenery";
import type { VenueConfig } from "@/engine/types";
import { type LightMode, scenePalettes } from "@/theme";
import { leafTexture } from "./textures";

interface Props {
  venue: VenueConfig;
  mode: LightMode;
  /** Share of the trees to draw, 0..1. */
  share: number;
  /** Leaf cards per crown. */
  cards: number;
  castShadow: boolean;
}

/**
 * Crown shapes in a unit frame (width ±1, height 0..1 of the crown): clumps
 * as [x, y, z, radius], card size, and how much of the tree's height and
 * width the crown takes.
 */
interface CrownShape {
  clumps: [number, number, number, number][];
  card: number;
  /** Bottom of the crown and its height, as shares of the tree height. */
  from: number;
  height: number;
  /** Crown radius as a share of the tree height. */
  width: number;
}
const SHAPES: CrownShape[] = [
  // Broad plane tree or linden: several billows.
  {
    clumps: [[0, 0.62, 0, 0.62], [0.52, 0.42, 0.1, 0.44], [-0.46, 0.46, 0.26, 0.46], [0.06, 0.4, -0.54, 0.44], [-0.2, 0.3, 0.5, 0.4], [0.24, 0.84, 0.18, 0.36]],
    card: 0.68, from: 0.2, height: 0.78, width: 0.36,
  },
  // Tall oval.
  {
    clumps: [[0, 0.24, 0, 0.62], [0.16, 0.48, 0.1, 0.66], [-0.14, 0.68, -0.08, 0.55], [0.04, 0.88, 0, 0.36]],
    card: 0.84, from: 0.14, height: 0.86, width: 0.23,
  },
  // Stone pine: a wide, flat umbrella on a tall trunk.
  {
    clumps: [[0, 0.6, 0, 0.55], [0.6, 0.48, 0.12, 0.42], [-0.56, 0.5, 0.24, 0.44], [0.1, 0.46, -0.62, 0.42], [-0.16, 0.44, 0.62, 0.4], [0.5, 0.52, 0.5, 0.34], [-0.42, 0.5, -0.46, 0.38]],
    card: 0.62, from: 0.5, height: 0.42, width: 0.36,
  },
];

/** One crown: cards spread over the shells of the clumps, normals pointing out of the crown. */
function crownGeometry(shape: CrownShape, cards: number, seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const total = shape.clumps.reduce((a, c) => a + c[3] ** 2, 0);
  const quads: THREE.BufferGeometry[] = [];
  const o = new THREE.Object3D();
  const n = new THREE.Vector3();
  const p = new THREE.Vector3();
  // Fewer cards have to be larger to close the crown.
  const size = shape.card * Math.sqrt(90 / cards);
  const flat = shape.height / shape.width; // the crown is stretched later: keep cards square
  for (const [cx, cy, cz, cr] of shape.clumps) {
    const count = Math.max(2, Math.round((cards * cr * cr) / total));
    for (let i = 0; i < count; i++) {
      // Even spread over the sphere, pushed out a little unevenly.
      const y = 1 - (2 * (i + 0.5)) / count;
      const a = i * 2.39996 + r();
      const s = Math.sqrt(1 - y * y);
      n.set(Math.cos(a) * s, y, Math.sin(a) * s);
      const reach = cr * (0.62 + 0.34 * r());
      p.set(cx + n.x * reach, (cy * flat + n.y * reach) , cz + n.z * reach);
      const q = new THREE.PlaneGeometry(size * (0.8 + 0.5 * r()), size * (0.8 + 0.5 * r()));
      o.position.copy(p);
      // Roughly facing outward, tilted at random so no crown looks like a shell.
      o.lookAt(p.x + n.x + (r() - 0.5) * 1.3, p.y + n.y + (r() - 0.5) * 1.3, p.z + n.z + (r() - 0.5) * 1.3);
      o.rotateZ(r() * Math.PI * 2);
      o.updateMatrix();
      q.applyMatrix4(o.matrix);
      // Round shading, darker inside and below (light rarely gets there).
      const pos = q.getAttribute("position");
      const nor = q.getAttribute("normal");
      const col = new Float32Array(pos.count * 3);
      for (let k = 0; k < pos.count; k++) {
        const v = new THREE.Vector3(pos.getX(k) - cx * 0.55, pos.getY(k) - 0.42 * flat, pos.getZ(k) - cz * 0.55).normalize();
        nor.setXYZ(k, v.x, v.y, v.z);
        const out = Math.min(1, Math.hypot(pos.getX(k), pos.getY(k) - 0.5 * flat, pos.getZ(k)));
        const shade = Math.min(1.15, 0.34 + 0.4 * out + 0.42 * (pos.getY(k) / flat)) * (0.86 + 0.28 * r());
        col.set([shade, shade, shade], k * 3);
      }
      q.setAttribute("color", new THREE.BufferAttribute(col, 3));
      quads.push(q);
    }
  }
  const g = mergeGeometries(quads)!;
  quads.forEach((q) => q.dispose());
  return g;
}

export default function Trees({ venue, mode, share, cards, castShadow }: Props) {
  const all = useMemo(() => treeInstances(venue), [venue]);
  const trees = useMemo(() => {
    const step = Math.max(1, Math.round(1 / Math.max(0.05, share)));
    return all.filter((_, i) => i % step === 0);
  }, [all, share]);
  const palette = scenePalettes[mode];

  const { crowns, trunks, leaves } = useMemo(() => {
    const leaves = leafTexture();
    const material = new THREE.MeshStandardMaterial({ map: leaves, vertexColors: true, roughness: 0.85, alphaTest: 0.42, side: THREE.DoubleSide });
    material.alphaToCoverage = share >= 1; // soft leaf edges where the picture is multisampled
    // Both sides of a card use the crown's normal (three.js would flip it on the back).
    material.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0"));
    };
    // Which trees get which shape: more broad trees than pines and tall ones.
    const shapeOf = trees.map((t) => (t.tint < 0.62 ? 0 : t.tint < 0.88 ? 1 : 2));
    const crowns = SHAPES.map((shape, k) => ({
      shape,
      who: trees.map((_, i) => i).filter((i) => shapeOf[i] === k),
    }))
      .filter((c) => c.who.length > 0)
      .map((c, k) => ({ ...c, mesh: new THREE.InstancedMesh(crownGeometry(c.shape, cards, 40 + k), material, c.who.length) }));
    const trunkGeo = new THREE.CylinderGeometry(0.55, 1, 1, 5, 1, true);
    trunkGeo.translate(0, 0.5, 0);
    return { crowns, leaves, trunks: new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ roughness: 1 }), trees.length) };
  }, [trees, share, cards]);

  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    const base = new THREE.Color(palette.tree);
    const warm = new THREE.Color(palette.treeWarm);
    const c = new THREE.Color();
    for (const { mesh, who, shape } of crowns) {
      who.forEach((i, k) => {
        const t = trees[i];
        const w = t.size * shape.width * t.size2;
        o.position.set(t.x, t.y + t.size * shape.from, t.z);
        o.rotation.set(0, t.rotation, 0);
        o.scale.set(w, (t.size * shape.height) / (shape.height / shape.width), w * (0.88 + 0.24 * t.tint));
        o.updateMatrix();
        mesh.setMatrixAt(k, o.matrix);
        const mix = fract(t.tint * 7.7);
        mesh.setColorAt(k, c.copy(base).lerp(warm, mix * 0.7).multiplyScalar(0.7 + 0.6 * fract(t.tint * 13.1)));
      });
    }
    trees.forEach((t, i) => {
      o.position.set(t.x, t.y - 0.1, t.z);
      o.rotation.set(0, t.rotation, 0);
      const r = 0.014 * t.size + 0.05;
      o.scale.set(r, t.size * 0.58, r);
      o.updateMatrix();
      trunks.setMatrixAt(i, o.matrix);
    });
    (trunks.material as THREE.MeshStandardMaterial).color.set(palette.treeTrunk);
    for (const m of [...crowns.map((x) => x.mesh), trunks]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }, [trees, crowns, trunks, palette]);

  useLayoutEffect(
    () => () => {
      for (const { mesh } of crowns) mesh.geometry.dispose();
      (crowns[0]?.mesh.material as THREE.Material | undefined)?.dispose();
      trunks.geometry.dispose();
      (trunks.material as THREE.Material).dispose();
      leaves.dispose();
    },
    [crowns, trunks, leaves],
  );

  return (
    <group>
      {crowns.map(({ mesh }) => (
        // Leaves are see-through in part: the pick check leaves them out (noProbe), like the picker.
        <primitive key={mesh.uuid} object={mesh} castShadow={castShadow} userData={{ noProbe: true }} />
      ))}
      <primitive object={trunks} />
    </group>
  );
}

function fract(x: number): number {
  return x - Math.floor(x);
}
