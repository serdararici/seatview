"use client";

// Seated audience as a few instanced meshes: clothes (torso, arms, thighs),
// trousers (lower legs), heads, short hair caps and long hair. Who sits where
// and how tall comes from engine/audience.ts (deterministic per seat); the
// body is built at a reference stature and scaled per person, using the same
// proportions the sight-line check uses.

import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type AudienceMode, audienceFor, HEAD_RADIUS, SEAT_HEIGHT, SITTING_HEIGHT_RATIO, SITTING_SHOULDER_RATIO } from "@/engine/audience";
import type { Seat } from "@/engine/types";
import { crowdPalette } from "@/theme";

/** Stature the body meshes are modeled at, m; each person is scaled from it. */
const REFERENCE_STATURE = 1.7;

interface Props {
  seats: Seat[];
  /** The viewer's seat (always empty), or null in overview. */
  viewerIndex: number | null;
  mode: AudienceMode;
  /** Fewer triangles and no separate long hair on weak devices. */
  lowDetail: boolean;
}

/** Body parts in a seated pose, origin at the seat pan, facing +z. */
function bodyParts(low: boolean) {
  const s = REFERENCE_STATURE;
  const shoulder = SITTING_SHOULDER_RATIO * s; // ≈ 0.58
  const headUp = SITTING_HEIGHT_RATIO * s - HEAD_RADIUS; // head center ≈ 0.79

  if (low) {
    // Weak devices: one block from the seat to the shoulders and an
    // 8-triangle head (≈ 20 triangles per person, 2 draw calls).
    const block = new THREE.BoxGeometry(0.36, shoulder, 0.3);
    block.translate(0, shoulder / 2, 0.02);
    return { body: block, legs: null, head: lowHead(headUp), cap: null, long: null };
  }

  const parts: THREE.BufferGeometry[] = [];
  // Torso: a six-sided tapered prism from the pan to the shoulders.
  const torso = new THREE.CylinderGeometry(0.2, 0.16, shoulder - 0.04, 6, 1);
  torso.rotateY(Math.PI / 6);
  torso.scale(1, 1, 0.65);
  torso.translate(0, (shoulder - 0.04) / 2 + 0.04, -0.04);
  parts.push(torso);
  // Thighs on the seat pan, pointing toward the stage.
  const thighs = new THREE.BoxGeometry(0.34, 0.13, 0.42);
  thighs.translate(0, 0.07, 0.14);
  parts.push(thighs);
  // Arms hanging down and resting forward on the thighs.
  for (const x of [-0.21, 0.21]) {
    const arm = new THREE.BoxGeometry(0.08, 0.4, 0.09);
    arm.translate(0, -0.2, 0);
    arm.rotateX(-0.55);
    arm.translate(x, shoulder - 0.02, -0.02);
    parts.push(arm);
  }
  const body = mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
  parts.forEach((g) => g.dispose());

  // Lower legs from the front edge of the seat down to the floor (pan height below).
  const legs = new THREE.BoxGeometry(0.3, SEAT_HEIGHT, 0.12);
  legs.translate(0, -SEAT_HEIGHT / 2 + 0.03, 0.34);

  const head = smooth(new THREE.IcosahedronGeometry(HEAD_RADIUS, 0));
  head.scale(0.9, 1.08, 1);
  head.translate(0, headUp, 0);
  // Short hair: the top of a slightly larger sphere.
  const cap = new THREE.SphereGeometry(HEAD_RADIUS * 1.03, 8, 3, 0, Math.PI * 2, 0, Math.PI * 0.45);
  cap.translate(0, headUp + 0.012, -0.012);
  // Long hair: a panel down the back of the head.
  const long = new THREE.BoxGeometry(HEAD_RADIUS * 1.9, 0.22, 0.05);
  long.translate(0, headUp - 0.08, -HEAD_RADIUS * 0.85);
  return { body, legs, head, cap, long };
}

/** Shares vertices so computeVertexNormals gives smooth shading. */
function smooth(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.deleteAttribute("normal");
  g.deleteAttribute("uv");
  const merged = mergeVertices(g, 1e-4);
  g.dispose();
  merged.computeVertexNormals();
  return merged;
}

function lowHead(headUp: number) {
  const head = new THREE.OctahedronGeometry(HEAD_RADIUS, 0);
  head.translate(0, headUp, 0);
  return head;
}

export default function Audience({ seats, viewerIndex, mode, lowDetail }: Props) {
  const people = useMemo(() => audienceFor(seats, viewerIndex, mode), [seats, viewerIndex, mode]);

  const meshes = useMemo(() => {
    const g = bodyParts(lowDetail);
    const mk = (geo: THREE.BufferGeometry | null, count: number) =>
      geo ? new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), Math.max(1, count)) : null;
    const withCap = people.filter((p) => p.hairStyle !== 2);
    const withLong = people.filter((p) => p.hairStyle === 1);
    return {
      body: mk(g.body, people.length)!,
      legs: mk(g.legs, people.length),
      head: mk(g.head, people.length)!,
      cap: mk(g.cap, withCap.length),
      long: mk(g.long, withLong.length),
      withCap,
      withLong,
    };
  }, [people, lowDetail]);

  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    const place = (seat: Seat, p: (typeof people)[number]) => {
      const k = p.stature / REFERENCE_STATURE;
      o.position.set(seat.position[0], seat.position[1] + SEAT_HEIGHT, seat.position[2]);
      // Turn with the seat, then lean forward around the pan (local x axis).
      o.rotation.set(p.lean, seat.facing + p.yaw, 0, "YXZ");
      o.scale.set(k, k, k);
      o.updateMatrix();
    };
    people.forEach((p, i) => {
      place(seats[p.seatIndex], p);
      meshes.body.setMatrixAt(i, o.matrix);
      meshes.body.setColorAt(i, c.set(crowdPalette.clothes[p.clothes]));
      meshes.head.setMatrixAt(i, o.matrix);
      meshes.head.setColorAt(i, c.set(crowdPalette.skin[p.skin]));
      if (meshes.legs) {
        meshes.legs.setMatrixAt(i, o.matrix);
        meshes.legs.setColorAt(i, c.set(crowdPalette.trousers[p.clothes % crowdPalette.trousers.length]));
      }
    });
    meshes.withCap.forEach((p, i) => {
      if (!meshes.cap) return;
      place(seats[p.seatIndex], p);
      meshes.cap.setMatrixAt(i, o.matrix);
      meshes.cap.setColorAt(i, c.set(crowdPalette.hair[p.hair]));
    });
    meshes.withLong.forEach((p, i) => {
      if (!meshes.long) return;
      place(seats[p.seatIndex], p);
      meshes.long.setMatrixAt(i, o.matrix);
      meshes.long.setColorAt(i, c.set(crowdPalette.hair[p.hair]));
    });
    for (const m of [meshes.body, meshes.legs, meshes.head, meshes.cap, meshes.long]) {
      if (!m) continue;
      m.count = m === meshes.cap ? meshes.withCap.length : m === meshes.long ? meshes.withLong.length : people.length;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }, [people, seats, meshes]);

  useLayoutEffect(
    () => () => {
      for (const m of [meshes.body, meshes.legs, meshes.head, meshes.cap, meshes.long]) {
        if (!m) continue;
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    },
    [meshes],
  );

  if (people.length === 0) return null;
  return (
    <group>
      <primitive object={meshes.body} />
      {meshes.legs && <primitive object={meshes.legs} />}
      <primitive object={meshes.head} />
      {meshes.cap && <primitive object={meshes.cap} />}
      {meshes.long && <primitive object={meshes.long} />}
    </group>
  );
}
