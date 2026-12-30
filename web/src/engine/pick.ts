// Which seat is under the pointer: a ray from the camera against the seats
// and the people sitting in them, with the solid scenery in the way. Pure
// math, no React or Three.js, so it can be unit tested.
//
// - People use the shared body model (engine/audience.ts), the same capsules
//   and spheres that are drawn and that the sight-line check uses. People
//   drawn with the far model only count with the primitives drawn far away.
//   A ray that passes beside a head goes on to the seat behind it.
// - The seat itself is the drawn plastic shell (engine/seatShell.ts), triangle
//   by triangle.
// - Roof, columns, LED screens, walls and hedges, and the booth block the ray
//   (staticOccluders from the sight-line check).
// - The viewer's own seat (seat view) is ignored, so the ray starts free.
// Units: meters; the ray is origin + t·dir with t ≥ 0.

import { type Person, type Primitive } from "./audience";
import { seatShellTriangles } from "./seatShell";
import {
  type Occupant,
  occupantOf,
  rayBody,
  rayPrismMarch,
  rayRect,
  rayRoof,
  raySphere,
  rayVerticalCylinder,
  type StaticOccluders,
  staticOccluders,
} from "./sightline";
import type { Seat, Vec3, VenueConfig } from "./types";

/** The seat shell in the seat frame, as (corner, edge 1, edge 2) for the ray test. */
const SHELL: [Vec3, Vec3, Vec3][] = seatShellTriangles(8).map(([a, b, c]) => [a, [b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]]);
/** Bounding sphere of a seat shell around (0, SEAT_BOUND_UP, 0) in the seat frame. */
const SEAT_BOUND_UP = 0.45;
const SEAT_BOUND_R = 0.55;

/** Longest pick distance, meters (beyond the whole venue). */
const MAX_DISTANCE = 1500;

export interface PickScene {
  venue: VenueConfig;
  seats: Seat[];
  /** Occupant on each seat, or null for an empty seat. */
  occupants: (Occupant | null)[];
  occluders: StaticOccluders;
}

/**
 * Builds the pick scene for the current audience. `drawnFar(i)` tells whether
 * the person on seat i is drawn with the far model (only `far` primitives);
 * leave it out to use every primitive.
 */
export function buildPickScene(venue: VenueConfig, seats: Seat[], people: Person[], drawnFar?: (seatIndex: number) => boolean): PickScene {
  const occupants: (Occupant | null)[] = seats.map(() => null);
  for (const p of people) {
    const o = occupantOf(seats[p.seatIndex], p);
    occupants[p.seatIndex] = drawnFar?.(p.seatIndex) ? farOccupant(o) : o;
  }
  return { venue, seats, occupants, occluders: staticOccluders(venue) };
}

const farOccupants = new WeakMap<Occupant, Occupant>();
/** The same occupant with only the primitives that are drawn far away. */
function farOccupant(o: Occupant): Occupant {
  let far = farOccupants.get(o);
  if (!far) farOccupants.set(o, (far = { ...o, prims: o.prims.filter((q: Primitive) => q.far) }));
  return far;
}

export interface PickHit {
  seatIndex: number;
  /** Distance along the (normalized) ray, meters. */
  distance: number;
  /** What was hit: the seat shell or the person sitting in it. */
  part: "seat" | "person";
}

/** First seat or seated person hit by the ray, unless solid scenery is in front; null if none. */
export function pickSeat(scene: PickScene, origin: Vec3, dir: Vec3, ignore: number | null = null): PickHit | null {
  const len = Math.hypot(dir[0], dir[1], dir[2]);
  if (len < 1e-12) return null;
  // A long segment: t in [0, 1] covers MAX_DISTANCE meters.
  const d: Vec3 = [(dir[0] / len) * MAX_DISTANCE, (dir[1] / len) * MAX_DISTANCE, (dir[2] / len) * MAX_DISTANCE];
  let best = Infinity;
  let hit: Omit<PickHit, "distance"> | null = null;

  const { seats, occupants } = scene;
  for (let i = 0; i < seats.length; i++) {
    if (i === ignore) continue;
    const s = seats[i];
    const p = occupants[i];
    if (p) {
      const tb = raySphere(origin, d, p.bound.c, p.bound.r);
      if (tb !== null && tb < best) {
        const t = rayBody(origin, d, p);
        if (t !== null && t > 0 && t < best) {
          best = t;
          hit = { seatIndex: i, part: "person" };
        }
      }
    }
    const c: Vec3 = [s.position[0], s.position[1] + SEAT_BOUND_UP, s.position[2]];
    const ts = raySphere(origin, d, c, SEAT_BOUND_R);
    if (ts === null || ts > best) continue;
    const t = raySeat(origin, d, s);
    if (t !== null && t < best) {
      best = t;
      hit = { seatIndex: i, part: "seat" };
    }
  }
  if (!hit) return null;

  // Solid scenery in front of the hit blocks it. Check only up to the hit, so
  // the marching test for the walls stays short.
  const seg: Vec3 = [d[0] * best, d[1] * best, d[2] * best];
  if (blocked(scene, origin, seg)) return null;
  return { ...hit, distance: best * MAX_DISTANCE };
}

/** Whether solid scenery cuts the segment origin → origin + seg (t in (0, 1)). */
function blocked(scene: PickScene, o: Vec3, seg: Vec3): boolean {
  const occ = scene.occluders;
  const inside = (t: number | null) => t !== null && t > 1e-4 && t < 1 - 1e-4;
  for (const c of occ.columns) if (inside(rayVerticalCylinder(o, seg, c.x, c.z, c.r, 0, c.top))) return true;
  if (occ.roof && inside(rayRoof(scene.venue, o, seg, occ.roof.y))) return true;
  for (const s of occ.screens) if (inside(rayRect(o, seg, s))) return true;
  for (const { prism } of occ.prisms) if (inside(rayPrismMarch(o, seg, prism))) return true;
  return false;
}

/** Ray vs the seat shell (seen from either side); smallest t ≥ 0 or null. */
export function raySeat(o: Vec3, d: Vec3, s: Seat): number | null {
  // World → seat frame: translate to the floor point, rotate by −facing about y.
  // Seat.facing turns +z toward +x (local +z = world (sin f, 0, cos f)).
  const c = Math.cos(s.facing);
  const sn = Math.sin(s.facing);
  const px = o[0] - s.position[0];
  const py = o[1] - s.position[1];
  const pz = o[2] - s.position[2];
  const lo: Vec3 = [c * px - sn * pz, py, sn * px + c * pz];
  const ld: Vec3 = [c * d[0] - sn * d[2], d[1], sn * d[0] + c * d[2]];
  let best: number | null = null;
  for (const [a, e1, e2] of SHELL) {
    const t = rayTriangle(lo, ld, a, e1, e2);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

/** Ray vs triangle a, a + e1, a + e2 (Möller–Trumbore, both sides); t ≥ 0 or null. */
function rayTriangle(o: Vec3, d: Vec3, a: Vec3, e1: Vec3, e2: Vec3): number | null {
  const px = d[1] * e2[2] - d[2] * e2[1];
  const py = d[2] * e2[0] - d[0] * e2[2];
  const pz = d[0] * e2[1] - d[1] * e2[0];
  const det = e1[0] * px + e1[1] * py + e1[2] * pz;
  if (Math.abs(det) < 1e-12) return null;
  const sx = o[0] - a[0];
  const sy = o[1] - a[1];
  const sz = o[2] - a[2];
  const u = (sx * px + sy * py + sz * pz) / det;
  if (u < 0 || u > 1) return null;
  const qx = sy * e1[2] - sz * e1[1];
  const qy = sz * e1[0] - sx * e1[2];
  const qz = sx * e1[1] - sy * e1[0];
  const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
  if (v < 0 || u + v > 1) return null;
  const t = (e2[0] * qx + e2[1] * qy + e2[2] * qz) / det;
  return t >= 0 ? t : null;
}
