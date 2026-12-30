"use client";

// Seated audience as instanced meshes, built from the same body model
// (engine/audience.ts) that picking and the sight-line check use, so what is
// drawn is what blocks the view.
//
// Three levels of detail around the "near center" seats:
// - near (NEAR_RADIUS): full shape with hairline, strands, ears and folds;
// - mid (`midRadius`, 0 on weak devices): the same shape, coarser;
// - far: only the solids marked `far`.
// The parent picks the near centers so the switch never happens in view: the
// old and new seat stay detailed during a camera move, and the old one is
// dropped only after arrival (see SeatScene).

import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { HAIR, HAIR_STYLES, type Person, placementOf } from "@/engine/audience";
import type { Seat } from "@/engine/types";
import { crowdPalette, type LightMode, scenePalettes } from "@/theme";
import { type Detail, personPart } from "./personGeometry";
import type { Quality } from "./quality";
import { withStageGlow } from "./stageGlow";

/** People within this horizontal distance of a near center seat get the near model, m (about 3 rows). */
export const NEAR_RADIUS = 3;

/** Whether seat `seatIndex` is within `radius` meters of a near center. */
export function isNearSeat(seats: Seat[], centers: number[], seatIndex: number, radius: number = NEAR_RADIUS): boolean {
  const s = seats[seatIndex].position;
  return centers.some((ci) => {
    const c = seats[ci].position;
    return Math.hypot(s[0] - c[0], s[2] - c[2]) <= radius;
  });
}

/** Phone in the hands: size (m), place in the person's local frame and tilt toward the face. */
const PHONE = { w: 0.072, h: 0.15, at: [0, 0.25, 0.27] as const, tilt: -0.95 };

const color = new THREE.Color();
/** Color of what a person wears on the head. */
function headColor(p: Person): THREE.Color {
  if (p.hairStyle === HAIR.scarf) return color.set(crowdPalette.scarves[p.clothes % crowdPalette.scarves.length]);
  if (p.hairStyle === HAIR.cap) return color.set(crowdPalette.caps[p.clothes % crowdPalette.caps.length]);
  return color.set(crowdPalette.hair[p.hair]);
}

/** Builds and fills the instanced meshes of one detail level. */
function buildMeshes(people: Person[], seats: Seat[], detail: Detail): THREE.InstancedMesh[] {
  if (people.length === 0) return [];
  const fine = detail === "near" || detail === "nearMedium" || detail === "mid";
  const o = new THREE.Object3D();
  const matrices = people.map((p) => {
    const pl = placementOf(seats[p.seatIndex], p);
    o.position.set(...pl.origin);
    // Same order as the engine: yaw around y, then lean around the local x axis.
    o.rotation.set(pl.lean, pl.yaw, 0, "YXZ");
    o.scale.setScalar(pl.scale);
    o.updateMatrix();
    return o.matrix.clone();
  });
  const out: THREE.InstancedMesh[] = [];
  const add = (geometry: THREE.BufferGeometry | null, material: THREE.MeshStandardMaterial, who: number[], tint: (p: Person) => THREE.Color) => {
    if (!geometry || who.length === 0) {
      material.dispose();
      return;
    }
    const m = new THREE.InstancedMesh(geometry, material, who.length);
    who.forEach((i, k) => {
      m.setMatrixAt(k, matrices[i]);
      m.setColorAt(k, tint(people[i]));
    });
    // Seat of each instance: lets the pick check (viewer/PickProbe) tell which seat a pixel belongs to.
    m.userData.seatOf = who.map((i) => people[i].seatIndex);
    m.computeBoundingSphere();
    // The mask check (sight-line validation) renders people on layer 2 only.
    m.layers.enable(2);
    out.push(m);
  };
  const mat = (kind: "cloth" | "skin" | "hair", roughness: number) =>
    withStageGlow(new THREE.MeshStandardMaterial({ roughness, metalness: 0, vertexColors: true }), kind, fine);
  // A little variation in brightness, so equal clothes do not repeat exactly.
  const vary = (p: Person) => 0.75 + 0.5 * fract(Math.sin(p.seatIndex * 7.13) * 4371.3);
  const everyone = people.map((_, i) => i);
  add(personPart("clothes", 0, detail), mat("cloth", 0.92), everyone, (p) => color.set(crowdPalette.clothes[p.clothes]).multiplyScalar(vary(p)));
  add(personPart("trousers", 0, detail), mat("cloth", 0.92), everyone, (p) => color.set(crowdPalette.trousers[p.clothes % crowdPalette.trousers.length]));
  add(personPart("skin", 0, detail), mat("skin", 0.75), everyone, (p) => color.set(crowdPalette.skin[p.skin]));
  // Weak devices: fewer head shapes, so no more draw calls than needed (far away only long hair and everything else).
  const shapeOf = (p: Person) => {
    if (detail === "low") return p.hairStyle === HAIR.long ? HAIR.long : HAIR.short;
    if (detail === "nearLow" && (p.hairStyle === HAIR.buzz || p.hairStyle === HAIR.tied)) return HAIR.short;
    return p.hairStyle;
  };
  for (const style of HAIR_STYLES) {
    const who = everyone.filter((i) => shapeOf(people[i]) === style);
    add(personPart("head", style, detail), style === HAIR.scarf || style === HAIR.cap ? mat("cloth", 0.95) : mat("hair", 0.74), who, headColor);
  }
  return out;
}

/** Lit phone screens in some hands (evening only): one small quad each. */
function buildPhones(people: Person[], seats: Seat[]): THREE.InstancedMesh | null {
  const who = people.filter((p) => p.phone);
  if (who.length === 0) return null;
  const g = new THREE.PlaneGeometry(PHONE.w, PHONE.h);
  // Faces up and back toward the person's own eyes.
  g.rotateY(Math.PI);
  g.rotateX(-PHONE.tilt);
  g.translate(...PHONE.at);
  const m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: scenePalettes.evening.phone, side: THREE.DoubleSide }), who.length);
  const o = new THREE.Object3D();
  who.forEach((p, k) => {
    const pl = placementOf(seats[p.seatIndex], p);
    o.position.set(...pl.origin);
    o.rotation.set(pl.lean, pl.yaw, 0, "YXZ");
    o.scale.setScalar(pl.scale);
    o.updateMatrix();
    m.setMatrixAt(k, o.matrix);
    m.setColorAt(k, color.setScalar(0.45 + 0.55 * fract(p.seatIndex * 0.377)));
  });
  m.computeBoundingSphere();
  m.userData.noProbe = true; // not part of the pickable body
  return m;
}

interface Props {
  seats: Seat[];
  /** Seated people (engine/audience.ts audienceFor; computed by the parent, which also uses them for click targets). */
  people: Person[];
  /** Seats whose surroundings get the near model (see SeatScene for the timing). */
  nearCenters: number[];
  quality: Quality;
  /** Radius of the mid level, m (0 = none). */
  midRadius: number;
  mode: LightMode;
}

export default function Audience({ seats, people, nearCenters, quality, midRadius, mode }: Props) {
  const centersKey = nearCenters.join(",");

  const meshes = useMemo(() => {
    const centers = centersKey ? centersKey.split(",").map(Number) : [];
    const near: Person[] = [];
    const mid: Person[] = [];
    const far: Person[] = [];
    for (const p of people) {
      if (isNearSeat(seats, centers, p.seatIndex)) near.push(p);
      else if (midRadius > 0 && isNearSeat(seats, centers, p.seatIndex, midRadius)) mid.push(p);
      else far.push(p);
    }
    const low = quality === "low";
    return [
      ...buildMeshes(near, seats, low ? "nearLow" : quality === "medium" ? "nearMedium" : "near"),
      ...buildMeshes(mid, seats, "mid"),
      ...buildMeshes(far, seats, low ? "low" : "far"),
    ];
  }, [people, seats, centersKey, quality, midRadius]);
  const phones = useMemo(() => (mode === "evening" && quality !== "low" ? buildPhones(people, seats) : null), [people, seats, mode, quality]);

  // Geometry of the bodies is shared and cached (personGeometry.ts); only materials and buffers are ours.
  useLayoutEffect(
    () => () => {
      for (const m of meshes) {
        (m.material as THREE.Material).dispose();
        m.dispose();
      }
    },
    [meshes],
  );
  useLayoutEffect(
    () => () => {
      phones?.geometry.dispose();
      (phones?.material as THREE.Material | undefined)?.dispose();
      phones?.dispose();
    },
    [phones],
  );

  if (people.length === 0) return null;
  return (
    <group>
      {meshes.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
      {phones && <primitive object={phones} />}
    </group>
  );
}

function fract(x: number): number {
  return x - Math.floor(x);
}
