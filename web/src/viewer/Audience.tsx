"use client";

// Seated audience as instanced meshes, built from the same body primitives
// (capsules and spheres in engine/audience.ts) that the sight-line check uses,
// so what is drawn is what blocks the view.
//
// Two levels of detail:
// - near: people within NEAR_RADIUS of a "near center" seat get every
//   primitive, finely tessellated with smooth shading (rounded head, neck,
//   sloped shoulders, arms, legs, soft hair);
// - far: everyone else gets only the primitives marked `far`, coarsely.
// The parent picks the near centers so the switch never happens in view: the
// old and new seat stay detailed during a camera move, and the old one is
// dropped only after arrival (see SeatScene).

import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type BodyPart, bodyPrimitives, type Person, placementOf, type Primitive } from "@/engine/audience";
import type { Seat } from "@/engine/types";
import { crowdPalette } from "@/theme";

/** People within this horizontal distance of a near center seat get the near model, m (about 3 rows). */
export const NEAR_RADIUS = 3;

type Detail = "near" | "nearLow" | "far" | "low";
/** Tessellation per detail level: capsule cap and radial segments, sphere width/height segments. */
const SEGMENTS: Record<Detail, { cap: number; radial: number; sw: number; sh: number }> = {
  near: { cap: 3, radial: 12, sw: 16, sh: 12 },
  nearLow: { cap: 2, radial: 7, sw: 9, sh: 7 },
  far: { cap: 1, radial: 5, sw: 6, sh: 4 },
  low: { cap: 1, radial: 4, sw: 4, sh: 3 },
};
/** Primitives drawn per level (near: all; far: those marked far; low: torso and head only). */
function drawn(p: Primitive, detail: Detail, index: number): boolean {
  if (detail === "near" || detail === "nearLow") return true;
  if (detail === "far") return Boolean(p.far);
  return Boolean(p.far) && (index === 0 || p.part === "skin");
}

/** Mesh for one primitive in the person's local frame (same shape the ray test uses). */
function primitiveGeometry(p: Primitive, detail: Detail): THREE.BufferGeometry {
  const seg = SEGMENTS[detail];
  const s = p.scale ?? [1, 1, 1];
  let g: THREE.BufferGeometry;
  if (p.kind === "sphere") {
    // Low quality: an 8-triangle octahedron of the same radius.
    g = detail === "low" ? new THREE.OctahedronGeometry(p.r) : new THREE.SphereGeometry(p.r, seg.sw, seg.sh);
    g.translate(p.c[0] / s[0], p.c[1] / s[1], p.c[2] / s[2]);
  } else if (detail === "low") {
    // Low quality: a four-sided prism with the capsule's radius and full length (end caps included).
    const a = new THREE.Vector3(p.a[0] / s[0], p.a[1] / s[1], p.a[2] / s[2]);
    const b = new THREE.Vector3(p.b[0] / s[0], p.b[1] / s[1], p.b[2] / s[2]);
    const axis = b.clone().sub(a);
    g = new THREE.CylinderGeometry(p.r, p.r, axis.length() + 2 * p.r, 4, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  } else {
    // The ray test divides by the scale, so build the capsule in scaled space and scale it back.
    const a = new THREE.Vector3(p.a[0] / s[0], p.a[1] / s[1], p.a[2] / s[2]);
    const b = new THREE.Vector3(p.b[0] / s[0], p.b[1] / s[1], p.b[2] / s[2]);
    const axis = b.clone().sub(a);
    g = new THREE.CapsuleGeometry(p.r, axis.length(), seg.cap, seg.radial);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  }
  g.scale(s[0], s[1], s[2]);
  return g;
}

/** Whether the person on seat `seatIndex` gets the near model (within NEAR_RADIUS of a near center). */
export function isNearSeat(seats: Seat[], centers: number[], seatIndex: number): boolean {
  const s = seats[seatIndex].position;
  return centers.some((ci) => {
    const c = seats[ci].position;
    return Math.hypot(s[0] - c[0], s[2] - c[2]) <= NEAR_RADIUS;
  });
}

/** Whole body (all parts, near detail) in the person's local frame, e.g. for an outline. */
export function personGeometry(hairStyle: Person["hairStyle"]): THREE.BufferGeometry {
  const prims = bodyPrimitives(hairStyle);
  const parts = (["clothes", "trousers", "skin", "hair"] as BodyPart[]).map((part) => partGeometry(prims, part, "nearLow")).filter((g): g is THREE.BufferGeometry => g !== null);
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

/** Merged, smooth-shaded geometry of all drawn primitives of one body part. */
function partGeometry(prims: Primitive[], part: BodyPart, detail: Detail): THREE.BufferGeometry | null {
  const parts = prims.map((p, i) => [p, i] as const).filter(([p, i]) => p.part === part && drawn(p, detail, i));
  if (parts.length === 0) return null;
  const geos = parts.map(([p]) => {
    const g = primitiveGeometry(p, detail);
    g.deleteAttribute("uv");
    // Shared vertices → smooth normals.
    const m = mergeVertices(g, 1e-5);
    g.dispose();
    m.computeVertexNormals();
    return m;
  });
  const merged = mergeGeometries(geos)!;
  geos.forEach((g) => g.dispose());
  return merged;
}

interface MeshSet {
  clothes: THREE.InstancedMesh | null;
  trousers: THREE.InstancedMesh | null;
  skin: THREE.InstancedMesh | null;
  hairShort: THREE.InstancedMesh | null;
  hairLong: THREE.InstancedMesh | null;
}

const material = (roughness: number) => new THREE.MeshStandardMaterial({ roughness, metalness: 0 });

/** Builds the instanced meshes of one detail level for a list of people. */
function buildSet(people: Person[], detail: Detail): MeshSet {
  // Hair geometry: short-hair primitive alone, and the extra long-hair volume.
  const short = bodyPrimitives(0);
  const long = bodyPrimitives(1);
  const base = bodyPrimitives(2);
  const mk = (geo: THREE.BufferGeometry | null, count: number, roughness: number) =>
    geo && count > 0 ? new THREE.InstancedMesh(geo, material(roughness), count) : (geo?.dispose(), null);
  const hairShortGeo = partGeometry(short.filter((p) => p.part === "hair"), "hair", detail);
  const hairLongGeo = partGeometry(long.filter((p) => p.part === "hair" && !short.includes(p)), "hair", detail);
  return {
    clothes: mk(partGeometry(base, "clothes", detail), people.length, 0.9),
    trousers: mk(partGeometry(base, "trousers", detail), people.length, 0.9),
    skin: mk(partGeometry(base, "skin", detail), people.length, 0.7),
    hairShort: mk(hairShortGeo, people.filter((p) => p.hairStyle !== 2).length, 0.6),
    hairLong: mk(hairLongGeo, people.filter((p) => p.hairStyle === 1).length, 0.6),
  };
}

function fill(set: MeshSet, people: Person[], seats: Seat[]) {
  const o = new THREE.Object3D();
  const c = new THREE.Color();
  let iShort = 0;
  let iLong = 0;
  // Seat of each instance, per mesh (hair meshes skip people without that hair):
  // lets the pick check (viewer/PickProbe) tell which seat a pixel belongs to.
  const seatOf: Record<keyof MeshSet, number[]> = { clothes: [], trousers: [], skin: [], hairShort: [], hairLong: [] };
  people.forEach((p, i) => {
    seatOf.clothes.push(p.seatIndex);
    seatOf.trousers.push(p.seatIndex);
    seatOf.skin.push(p.seatIndex);
    if (p.hairStyle !== 2) seatOf.hairShort.push(p.seatIndex);
    if (p.hairStyle === 1) seatOf.hairLong.push(p.seatIndex);
    const pl = placementOf(seats[p.seatIndex], p);
    o.position.set(...pl.origin);
    // Same order as the engine: yaw around y, then lean around the local x axis.
    o.rotation.set(pl.lean, pl.yaw, 0, "YXZ");
    o.scale.setScalar(pl.scale);
    o.updateMatrix();
    const put = (m: THREE.InstancedMesh | null, k: number, color: string) => {
      if (!m) return;
      m.setMatrixAt(k, o.matrix);
      m.setColorAt(k, c.set(color));
    };
    put(set.clothes, i, crowdPalette.clothes[p.clothes]);
    put(set.trousers, i, crowdPalette.trousers[p.clothes % crowdPalette.trousers.length]);
    put(set.skin, i, crowdPalette.skin[p.skin]);
    if (p.hairStyle !== 2) put(set.hairShort, iShort++, crowdPalette.hair[p.hair]);
    if (p.hairStyle === 1) put(set.hairLong, iLong++, crowdPalette.hair[p.hair]);
  });
  for (const [key, m] of Object.entries(set) as [keyof MeshSet, THREE.InstancedMesh | null][]) {
    if (!m) continue;
    m.userData.seatOf = seatOf[key];
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    // The mask check (sight-line validation) renders people on layer 2 only.
    m.layers.enable(2);
  }
}

function disposeSet(set: MeshSet) {
  for (const m of Object.values(set)) {
    if (!m) continue;
    m.geometry.dispose();
    (m.material as THREE.Material).dispose();
  }
}

interface Props {
  seats: Seat[];
  /** Seated people (engine/audience.ts audienceFor; computed by the parent, which also uses them for click targets). */
  people: Person[];
  /** Seats whose surroundings get the near model (see SeatScene for the timing). */
  nearCenters: number[];
  /** Weak devices: coarser near model and a far model of torso and head only. */
  lowDetail: boolean;
}

export default function Audience({ seats, people, nearCenters, lowDetail }: Props) {
  const centersKey = nearCenters.join(",");

  const { near, far } = useMemo(() => {
    const centers = centersKey ? centersKey.split(",").map(Number) : [];
    const isNear = (p: Person) => isNearSeat(seats, centers, p.seatIndex);
    const nearPeople = people.filter(isNear);
    const farPeople = people.filter((p) => !isNear(p));
    return {
      near: { people: nearPeople, set: buildSet(nearPeople, lowDetail ? "nearLow" : "near") },
      far: { people: farPeople, set: buildSet(farPeople, lowDetail ? "low" : "far") },
    };
  }, [people, seats, centersKey, lowDetail]);

  useLayoutEffect(() => {
    fill(near.set, near.people, seats);
    fill(far.set, far.people, seats);
  }, [near, far, seats]);

  useLayoutEffect(
    () => () => {
      disposeSet(near.set);
      disposeSet(far.set);
    },
    [near, far],
  );

  if (people.length === 0) return null;
  return (
    <group>
      {[near.set, far.set].flatMap((set, k) =>
        Object.entries(set)
          .filter(([, m]) => m)
          .map(([name, m]) => <primitive key={`${k}-${name}`} object={m!} />),
      )}
    </group>
  );
}
