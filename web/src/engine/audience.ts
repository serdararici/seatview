// Seated audience: who sits where, how tall they are and the simple shapes
// used to test whether they block the view. Pure, deterministic functions (no
// React or Three.js): the same venue JSON always gives the same crowd, so a
// shared seat link shows the same scene. Meters.
//
// Body proportions are ratios of standing height (stature). Sources:
//   [P] S. Pheasant & C. Haslegrave, "Bodyspace", 3rd ed., anthropometric
//       tables for British adults (used here as a generic adult body; no
//       Turkish seated data was available).
//   [N] NCD Risk Factor Collaboration (2016), "A century of trends in adult
//       human height", eLife 5:e13410 – mean adult height in Turkey.
// Values marked "estimate" are not from a source.

import type { Seat, Vec3 } from "./types";

/** Mean stature of Turkish adult men and women, m [N] (rounded). */
export const STATURE_MEAN = { male: 1.76, female: 1.62 } as const;
/** Standard deviation of stature, m (estimate, typical for adult populations). */
export const STATURE_SD = 0.07;
/** Stature of the "tall person in front" option, m (as asked: about 1.95 m). */
export const TALL_STATURE = 1.95;
/** Stature used for the viewer's own eye height, m: the mean of men and women [N]. */
export const VIEWER_STATURE = (STATURE_MEAN.male + STATURE_MEAN.female) / 2;

/** Sitting height (seat to top of head) as a share of stature [P]: 910 / 1755 ≈ 0.52. */
export const SITTING_HEIGHT_RATIO = 0.52;
/** Sitting eye height (seat to eye) as a share of stature [P]: 790 / 1755 ≈ 0.45. */
export const SITTING_EYE_RATIO = 0.45;
/** Sitting shoulder height (seat to shoulder) as a share of stature [P]: 595 / 1755 ≈ 0.34. */
export const SITTING_SHOULDER_RATIO = 0.34;
/** Head radius as a sphere, m [P]: head breadth ~0.155, length ~0.195 → ~0.09–0.10. */
export const HEAD_RADIUS = 0.095;
/** Torso as a vertical cylinder, radius in m (estimate: half the shoulder-to-chest bulk). */
export const TORSO_RADIUS = 0.17;

/** Height of the seat pan above the row floor, m (estimate; matches the seat model). */
export const SEAT_HEIGHT = 0.44;
/** Seated eye height above the row floor for the viewer, m: seat pan + sitting eye height. */
export const EYE_HEIGHT = SEAT_HEIGHT + SITTING_EYE_RATIO * VIEWER_STATURE;

export type AudienceMode = "empty" | "full" | "tall";

/** One seated person. Colors and pose are indexes/values the viewer maps to looks. */
export interface Person {
  seatIndex: number;
  stature: number;
  /** The tall person placed in front of the viewer. */
  tall: boolean;
  /** Forward lean, radians (positive = toward the stage). */
  lean: number;
  /** Turn of the body relative to the seat, radians. */
  yaw: number;
  /** Indexes into the viewer's clothing, hair and skin palettes. */
  clothes: number;
  hair: number;
  skin: number;
  /** Hair style: 0 short, 1 long, 2 none (bald or cap-like). */
  hairStyle: number;
}

/** FNV-1a hash of a string, as an unsigned 32-bit integer. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic random numbers in [0, 1) from a seat id. */
function seatRandom(seat: Seat): () => number {
  let a = hash(`${seat.blockId}:${seat.row}:${seat.number}`);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Normal-ish random value (sum of uniforms), mean 0 and SD ~1. */
function gaussian(r: () => number): number {
  return (r() + r() + r() + r() - 2) * Math.sqrt(3);
}

/** Palette sizes the viewer provides (kept here so the engine picks valid indexes). */
export const PALETTE_SIZES = { clothes: 10, hair: 5, skin: 4 } as const;

/** The person a seat would hold, independent of the viewer's choice. */
export function personAt(seat: Seat, seatIndex: number): Person {
  const r = seatRandom(seat);
  const male = r() < 0.5;
  const stature = Math.min(2.02, Math.max(1.45, (male ? STATURE_MEAN.male : STATURE_MEAN.female) + gaussian(r) * STATURE_SD));
  return {
    seatIndex,
    stature,
    tall: false,
    lean: -0.05 + r() * 0.17,
    yaw: (r() - 0.5) * 0.3,
    clothes: Math.floor(r() * PALETTE_SIZES.clothes),
    hair: Math.floor(r() * PALETTE_SIZES.hair),
    skin: Math.floor(r() * PALETTE_SIZES.skin),
    hairStyle: male ? (r() < 0.2 ? 2 : 0) : r() < 0.6 ? 1 : 0,
  };
}

/**
 * Index of the seat directly in front of `index`: the nearest seat one or two
 * rows closer to the stage (same tier or the flat floor in front), close to
 * the same arc angle. Null if nobody can sit in front (e.g. the first row
 * with an aisle or apron ahead).
 */
export function seatInFront(seats: Seat[], index: number): number | null {
  const s = seats[index];
  const r = Math.hypot(s.position[0], s.position[2]);
  const a = Math.atan2(s.position[0], s.position[2]);
  let best: number | null = null;
  let bestScore = Infinity;
  for (let i = 0; i < seats.length; i++) {
    if (i === index) continue;
    const o = seats[i];
    const ro = Math.hypot(o.position[0], o.position[2]);
    const dr = r - ro; // how much closer to the stage
    if (dr < 0.3 || dr > 1.7) continue;
    const lateral = Math.abs(Math.atan2(o.position[0], o.position[2]) - a) * r;
    if (lateral > 0.5) continue;
    const score = dr + lateral * 2;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

/**
 * Everyone in the audience for a mode. "empty": nobody. "full": every seat
 * except the viewer's own. "tall": like full, but the person directly in front
 * of the viewer is TALL_STATURE.
 */
export function audienceFor(seats: Seat[], viewerIndex: number | null, mode: AudienceMode): Person[] {
  if (mode === "empty") return [];
  const front = mode === "tall" && viewerIndex !== null ? seatInFront(seats, viewerIndex) : null;
  const out: Person[] = [];
  for (let i = 0; i < seats.length; i++) {
    if (i === viewerIndex) continue;
    const p = personAt(seats[i], i);
    if (i === front) {
      p.stature = TALL_STATURE;
      p.tall = true;
      p.lean = 0; // sits upright: the worst case for the view behind
    }
    out.push(p);
  }
  return out;
}

/** Simple occluding shapes of a seated person, in world coordinates. */
export interface PersonShape {
  /** Head sphere center and radius. */
  head: Vec3;
  headRadius: number;
  /** Torso: vertical cylinder at (x, z) from y0 to y1. */
  torso: { x: number; z: number; y0: number; y1: number; radius: number };
}

/**
 * Head and torso of a person on a seat. The whole seated body leans around
 * the seat pan (as the 3D figure does), so the head center moves toward the
 * stage by its height above the pan × sin(lean).
 */
export function personShape(seat: Seat, p: Person): PersonShape {
  const [x, y, z] = seat.position;
  const seatTop = y + SEAT_HEIGHT;
  const headUp = SITTING_HEIGHT_RATIO * p.stature - HEAD_RADIUS; // head center above the pan, upright
  const fx = Math.sin(seat.facing + p.yaw);
  const fz = Math.cos(seat.facing + p.yaw);
  const forward = headUp * Math.sin(p.lean);
  return {
    head: [x + fx * forward, seatTop + headUp * Math.cos(p.lean), z + fz * forward],
    headRadius: HEAD_RADIUS,
    torso: { x, z, y0: seatTop, y1: seatTop + SITTING_SHOULDER_RATIO * p.stature, radius: TORSO_RADIUS },
  };
}

/** Eye point of a seat for the viewer (seat floor + EYE_HEIGHT). */
export function eyeOf(seat: Seat): Vec3 {
  return [seat.position[0], seat.position[1] + EYE_HEIGHT, seat.position[2]];
}
