"use client";

// Terrain around the bowl: a polar height-field mesh from the back edge of the
// seating out to 2.6 km, following terrainHeightAt (plateau behind the top
// row, hillside falling away, flat ground elsewhere). Vertex colors mark
// paving, the road and grass. A skirt wall closes the gap where the hillside
// meets the flat ground inside the bowl. Far away it fades into the fog.

import { useEffect, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { outerBackRadius } from "@/engine/layout/amphitheaterLayout";
import { groundKindAt, terrainHeightAt } from "@/engine/layout/scenery";
import type { VenueConfig } from "@/engine/types";
import { colors, type LightMode, scenePalettes } from "@/theme";
import { useSurface } from "../surfaces";

/** Same 1 cm drop as the ground inside the bowl, so the two meet without a step. */
const GROUND_Y = -0.01;
const ANGLE_SEGMENTS = 256;
const FAR_RADIUS = 2600;

/** Ring radii: dense near the venue (plateau edge, road), sparse far away. */
function ringRadii(inner: number): number[] {
  const radii: number[] = [];
  for (let r = inner; r < 160; r += 1.5) radii.push(r);
  let r = 160;
  while (r < FAR_RADIUS) {
    radii.push(r);
    r *= 1.18;
  }
  radii.push(FAR_RADIUS);
  return radii;
}

export default function Terrain({ venue, mode, textures }: { venue: VenueConfig; mode: LightMode; textures: boolean }) {
  const { geometry, skirt, kinds } = useMemo(() => buildTerrain(venue), [venue]);
  const palette = scenePalettes[mode];
  const maps = useSurface("steps", 5.3, textures);

  // Recolor per light mode (cheap: one pass over the vertex colors).
  useLayoutEffect(() => {
    const col = geometry.getAttribute("color") as THREE.BufferAttribute;
    const c = { paving: new THREE.Color(palette.paving), road: new THREE.Color(palette.road), grass: new THREE.Color(palette.grass) };
    const tmp = new THREE.Color();
    kinds.forEach((k, i) => {
      // Small deterministic variation so large areas are not flat color.
      const v = 0.9 + 0.2 * fract(Math.sin(i * 78.233) * 43758.5453);
      tmp.copy(c[k.kind]).multiplyScalar(k.kind === "grass" ? v : 0.97 + 0.06 * v);
      col.setXYZ(i, tmp.r, tmp.g, tmp.b);
    });
    col.needsUpdate = true;
  }, [geometry, kinds, palette]);

  useEffect(
    () => () => {
      geometry.dispose();
      skirt.dispose();
    },
    [geometry, skirt],
  );

  return (
    <group>
      <mesh geometry={geometry} receiveShadow>
        <meshStandardMaterial key={maps ? "maps" : "plain"} vertexColors roughness={1} {...maps} />
      </mesh>
      <mesh geometry={skirt} receiveShadow>
        <meshStandardMaterial color={colors.wall} roughness={1} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function buildTerrain(venue: VenueConfig) {
  const inner = outerBackRadius(venue);
  const radii = ringRadii(inner);
  const n = ANGLE_SEGMENTS;
  const pos: number[] = [];
  const uv: number[] = []; // meters
  const kinds: { kind: "paving" | "road" | "grass" }[] = [];
  for (const r of radii) {
    for (let j = 0; j <= n; j++) {
      const a = (j / n) * Math.PI * 2 - Math.PI;
      const x = r * Math.sin(a);
      const z = r * Math.cos(a);
      pos.push(x, terrainHeightAt(venue, x, z) + GROUND_Y, z);
      uv.push(x, z);
      kinds.push({ kind: groundKindAt(venue, x, z) });
    }
  }
  const index: number[] = [];
  const row = n + 1;
  for (let i = 0; i < radii.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * row + j;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      // Counter-clockwise seen from above so the faces point up.
      index.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(new Array(pos.length).fill(1), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  fixWinding(geometry);

  // Skirt: vertical wall at the inner ring from the ground up to the terrain.
  const sk: number[] = [];
  for (let j = 0; j < n; j++) {
    const p0 = [pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]];
    const p1 = [pos[(j + 1) * 3], pos[(j + 1) * 3 + 1], pos[(j + 1) * 3 + 2]];
    if (p0[1] <= 0.02 && p1[1] <= 0.02) continue;
    sk.push(p0[0], GROUND_Y, p0[2], p1[0], GROUND_Y, p1[2], p1[0], p1[1], p1[2]);
    sk.push(p0[0], GROUND_Y, p0[2], p1[0], p1[1], p1[2], p0[0], p0[1], p0[2]);
  }
  const skirt = new THREE.BufferGeometry();
  skirt.setAttribute("position", new THREE.Float32BufferAttribute(sk, 3));
  skirt.computeVertexNormals();
  return { geometry, skirt, kinds };
}

/** Flips the triangle order if the first normal points down, so the surface faces up. */
function fixWinding(geo: THREE.BufferGeometry) {
  const normals = geo.getAttribute("normal");
  let sum = 0;
  for (let i = 0; i < normals.count; i += 97) sum += normals.getY(i);
  if (sum >= 0) return;
  const idx = geo.getIndex()!;
  for (let i = 0; i < idx.count; i += 3) {
    const b = idx.getX(i + 1);
    idx.setX(i + 1, idx.getX(i + 2));
    idx.setX(i + 2, b);
  }
  idx.needsUpdate = true;
  geo.computeVertexNormals();
}

function fract(x: number): number {
  return x - Math.floor(x);
}
