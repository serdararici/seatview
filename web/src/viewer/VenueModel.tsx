"use client";

// Built venue geometry from the plain-number layout in src/engine/layout:
// ground inside the bowl, apron, orchestra pit, stage, terraces with aisle
// stairs, walkway with wall and hedge, and the technical booth.

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  apronOutline,
  boothPrism,
  outerBackRadius,
  pitOutline,
  type SectorPrism,
  stageBox,
  terraceSteps,
  walkwayParts,
} from "@/engine/layout/amphitheaterLayout";
import type { Vec2, VenueConfig } from "@/engine/types";
import { colors, type LightMode, scenePalettes } from "@/theme";
import { circleOutline, flatShape, mergePrisms, sectorPrism } from "./geometry";
import { stoneGrainTexture } from "./scenery/textures";

/** The ground inside the bowl sits this far below y = 0 so solid bottoms never z-fight with it. */
const GROUND_Y = -0.01;
/** Height of the dark glass band on the booth's stage-facing side, in meters. */
const BOOTH_WINDOW = [1.7, 0.35] as const; // from roof - 1.7 to roof - 0.35

export default function VenueModel({ venue, mode }: { venue: VenueConfig; mode: LightMode }) {
  const geo = useMemo(() => buildVenueGeometry(venue), [venue]);
  const grain = useMemo(() => {
    const t = stoneGrainTexture();
    t.repeat.set(0.5, 0.5); // top-face UVs are meters: one tile per 2 m
    return t;
  }, []);

  // Free GPU buffers when the venue changes or the scene unmounts.
  useEffect(() => () => Object.values(geo).forEach((g) => g?.dispose()), [geo]);
  useEffect(() => () => grain.dispose(), [grain]);

  const stage = stageBox(venue);
  const palette = scenePalettes[mode];

  return (
    <group>
      <mesh geometry={geo.ground} receiveShadow>
        <meshStandardMaterial color={palette.paving} roughness={0.95} />
      </mesh>

      {geo.apron && (
        <mesh geometry={geo.apron} receiveShadow>
          {/* Flat on y = 0 just above the ground: polygonOffset keeps it from z-fighting. */}
          <meshStandardMaterial
            color={colors.apron}
            map={grain}
            roughness={0.9}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}

      {geo.pit && (
        <mesh geometry={geo.pit} receiveShadow>
          {/* Walls are seen from inside and outside the pit, so render both sides. */}
          <meshStandardMaterial color={colors.pit} side={THREE.DoubleSide} roughness={1} />
        </mesh>
      )}

      {/* Stage: wooden floor on a dark base. */}
      <mesh position={[(stage.minX + stage.maxX) / 2, stage.height / 2, (stage.minZ + stage.maxZ) / 2]} receiveShadow castShadow>
        <boxGeometry args={[stage.maxX - stage.minX, stage.height, stage.maxZ - stage.minZ]} />
        <meshStandardMaterial color={colors.stage} roughness={0.7} />
      </mesh>

      {geo.terrace && (
        <mesh geometry={geo.terrace} receiveShadow>
          <meshStandardMaterial color={colors.terrace} map={grain} roughness={0.92} />
        </mesh>
      )}
      {geo.stairs && (
        <mesh geometry={geo.stairs} receiveShadow>
          <meshStandardMaterial color={colors.stairs} map={grain} roughness={0.9} />
        </mesh>
      )}
      {geo.walkway && (
        <mesh geometry={geo.walkway} receiveShadow>
          <meshStandardMaterial color={colors.walkway} map={grain} roughness={0.92} />
        </mesh>
      )}
      {geo.wall && (
        <mesh geometry={geo.wall} receiveShadow castShadow>
          <meshStandardMaterial color={colors.wall} map={grain} roughness={0.9} />
        </mesh>
      )}
      {geo.hedge && (
        <mesh geometry={geo.hedge} receiveShadow>
          <meshStandardMaterial color={colors.hedge} roughness={1} />
        </mesh>
      )}
      {geo.booth && (
        <mesh geometry={geo.booth} receiveShadow castShadow>
          <meshStandardMaterial color={colors.booth} roughness={0.85} />
        </mesh>
      )}
      {geo.boothWindow && (
        <mesh geometry={geo.boothWindow}>
          <meshStandardMaterial color="#0d1117" roughness={0.15} metalness={0.2} />
        </mesh>
      )}
    </group>
  );
}

function buildVenueGeometry(venue: VenueConfig) {
  const prisms = [...terraceSteps(venue), ...walkwayParts(venue)];
  const byKind = (kind: SectorPrism["kind"]) => mergePrisms(prisms.filter((p) => p.kind === kind));

  const pit = pitOutline(venue);
  const apron = apronOutline(venue);
  const pitDepth = venue.structures.orchestraPit?.depth ?? 0;
  const booth = boothPrism(venue);

  return {
    // Ground inside the bowl, up to where the terrain (with its hillside) starts.
    // Same 256 segments as the terrain's inner ring, so the edges coincide exactly.
    ground: flatShape(circleOutline(outerBackRadius(venue), 256), pit, GROUND_Y),
    apron: apron ? flatShape(apron, pit, 0) : null,
    pit: pit ? pitGeometry(pit, pitDepth) : null,
    terrace: byKind("terrace"),
    stairs: byKind("stairs"),
    walkway: byKind("walkway"),
    wall: byKind("wall"),
    hedge: byKind("hedge"),
    booth: booth ? sectorPrism(booth) : null,
    // A thin dark glass band just in front of the booth's stage-facing side.
    boothWindow: booth
      ? sectorPrism({
          r0: booth.r0 - 0.03,
          r1: booth.r0,
          a0: booth.a0 + 0.01,
          a1: booth.a1 - 0.01,
          bottom: booth.top - BOOTH_WINDOW[0],
          top: booth.top - BOOTH_WINDOW[1],
          kind: "booth",
        })
      : null,
  };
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
  // mergeGeometries needs matching attributes: give the walls dummy uvs
  // (ShapeGeometry has position, normal, uv).
  walls.setAttribute("uv", new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  const merged = mergeGeometries([floor.toNonIndexed(), walls])!;
  floor.dispose();
  walls.dispose();
  return merged;
}
