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

/** Height of the seat pan above the row floor, m (estimate; matches the seat model). */
export const SEAT_HEIGHT = 0.44;
/** Seated eye height above the row floor for the viewer, m: seat pan + sitting eye height. */
export const EYE_HEIGHT = SEAT_HEIGHT + SITTING_EYE_RATIO * VIEWER_STATURE;

/** What a person wears on the head; the index is Person.hairStyle. */
export const HAIR = { short: 0, long: 1, buzz: 2, tied: 3, scarf: 4, cap: 5 } as const;
export const HAIR_STYLES: number[] = Object.values(HAIR);
/** Share of people looking at a phone (estimate). */
const PHONE_SHARE = 0.03;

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
  /** One of HAIR (what is on the head: hair, a headscarf or a cap). */
  hairStyle: number;
  /** Looks at a phone (drawn as a small lit screen in the hands). */
  phone: boolean;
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
  return naturalHair(drawPerson(seat, seatIndex));
}

/** Cumulative shares of the head styles (estimates from the night photos). */
const MALE_STYLES: [number, number][] = [
  [0.74, HAIR.short],
  [0.88, HAIR.buzz],
  [1, HAIR.cap],
];
const FEMALE_STYLES: [number, number][] = [
  [0.52, HAIR.long],
  [0.74, HAIR.tied],
  [0.88, HAIR.scarf],
  [1, HAIR.short],
];

function pickStyle(x: number, shares: [number, number][]): number {
  return shares.find(([upTo]) => x < upTo)![1];
}

function drawPerson(seat: Seat, seatIndex: number): Person {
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
    hairStyle: male ? pickStyle(r(), MALE_STYLES) : pickStyle(r(), FEMALE_STYLES),
    phone: r() < PHONE_SHARE,
  };
}

/** Grey (the last hair color) only on short hair: long and tied hair keeps natural black to light brown. */
function naturalHair(p: Person): Person {
  return (p.hairStyle === HAIR.long || p.hairStyle === HAIR.tied) && p.hair === PALETTE_SIZES.hair - 1 ? { ...p, hair: 1 } : p;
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

// --- Body model ------------------------------------------------------------
//
// One shared description of a seated person, used both to draw people (the
// viewer builds meshes from these primitives) and to test sight lines (the
// engine intersects rays with the same primitives). Primitives are capsules
// and spheres in the person's local frame at REFERENCE_STATURE:
//   origin = top of the seat pan, +y up, +z toward the stage.
// A person is placed with: translate(seat floor + SEAT_HEIGHT) · rotateY(facing
// + yaw) · rotateX(lean) · scale(stature / REFERENCE_STATURE).

/** Stature the body primitives are defined at, m. */
export const REFERENCE_STATURE = 1.7;

/** "cover" = headscarf or cap. */
export type BodyPart = "clothes" | "trousers" | "skin" | "hair" | "cover";

export interface Capsule {
  kind: "capsule";
  a: Vec3;
  b: Vec3;
  r: number;
  /** Axis-aligned scale in the local frame (an elliptical cross-section), default 1. */
  scale?: Vec3;
  part: BodyPart;
  /** Drawn in the cheap far model too (the near model draws everything). */
  far?: boolean;
}

export interface Sphere {
  kind: "sphere";
  c: Vec3;
  r: number;
  scale?: Vec3;
  part: BodyPart;
  far?: boolean;
}

export type Primitive = Capsule | Sphere;

const SH = SITTING_SHOULDER_RATIO * REFERENCE_STATURE; // shoulder height above the pan ≈ 0.58
const HEAD_UP = SITTING_HEIGHT_RATIO * REFERENCE_STATURE - HEAD_RADIUS * 1.08; // head center ≈ 0.72

/** Skull: an ellipsoid narrower than deep; its top is the sitting height. */
const HEAD_SCALE: Vec3 = [0.86, 1.08, 1.02];

/** Center of the head in the local frame (the viewer shapes hairline and face around it). */
export const HEAD_CENTER: Vec3 = [0, HEAD_UP, 0];

const BODY: Primitive[] = [
  // Torso: wider than deep, from the hips to the base of the neck.
  { kind: "capsule", a: [0, 0.12, -0.06], b: [0, SH - 0.1, -0.05], r: 0.13, scale: [1.25, 1, 0.85], part: "clothes", far: true },
  // Shoulders: a slope from the side of the neck (trapezius) down to each rounded shoulder joint.
  { kind: "capsule", a: [-0.03, SH + 0.005, -0.05], b: [-0.17, SH - 0.055, -0.05], r: 0.052, part: "clothes", far: true },
  { kind: "capsule", a: [0.03, SH + 0.005, -0.05], b: [0.17, SH - 0.055, -0.05], r: 0.052, part: "clothes", far: true },
  // Upper back between the shoulder blades.
  { kind: "sphere", c: [0, SH - 0.14, -0.075], r: 0.15, scale: [1.2, 0.95, 0.68], part: "clothes" },
  // Collar around the base of the neck.
  { kind: "capsule", a: [-0.028, SH + 0.034, -0.046], b: [0.028, SH + 0.034, -0.046], r: 0.04, scale: [1, 0.7, 1], part: "clothes" },
  // Arms: upper arm down to the elbow, forearm forward onto the lap.
  { kind: "capsule", a: [-0.19, SH - 0.075, -0.05], b: [-0.22, SH - 0.32, 0.01], r: 0.05, part: "clothes" },
  { kind: "capsule", a: [0.19, SH - 0.075, -0.05], b: [0.22, SH - 0.32, 0.01], r: 0.05, part: "clothes" },
  { kind: "capsule", a: [-0.22, SH - 0.32, 0.01], b: [-0.13, 0.13, 0.24], r: 0.04, part: "clothes" },
  { kind: "capsule", a: [0.22, SH - 0.32, 0.01], b: [0.13, 0.13, 0.24], r: 0.04, part: "clothes" },
  // Thighs on the pan, shins down to the floor in front of the seat.
  { kind: "capsule", a: [-0.09, 0.07, -0.02], b: [-0.1, 0.08, 0.4], r: 0.075, part: "trousers", far: true },
  { kind: "capsule", a: [0.09, 0.07, -0.02], b: [0.1, 0.08, 0.4], r: 0.075, part: "trousers", far: true },
  { kind: "capsule", a: [-0.1, 0.06, 0.42], b: [-0.1, -0.4, 0.45], r: 0.055, part: "trousers" },
  { kind: "capsule", a: [0.1, 0.06, 0.42], b: [0.1, -0.4, 0.45], r: 0.055, part: "trousers" },
  // Hands on the lap.
  { kind: "sphere", c: [-0.09, 0.145, 0.29], r: 0.045, scale: [1, 0.7, 1.1], part: "skin" },
  { kind: "sphere", c: [0.09, 0.145, 0.29], r: 0.045, scale: [1, 0.7, 1.1], part: "skin" },
  // Neck: from inside the torso top to inside the skull.
  { kind: "capsule", a: [0, SH - 0.01, -0.038], b: [0, HEAD_UP - 0.06, -0.018], r: 0.05, part: "skin" },
  // Head: skull, jaw, ears and nose.
  { kind: "sphere", c: [0, HEAD_UP, 0], r: HEAD_RADIUS, scale: HEAD_SCALE, part: "skin", far: true },
  { kind: "sphere", c: [0, HEAD_UP - 0.052, 0.024], r: 0.068, scale: [0.86, 0.95, 1], part: "skin" },
  { kind: "sphere", c: [-0.083, HEAD_UP - 0.014, -0.004], r: 0.03, scale: [0.36, 1, 0.62], part: "skin" },
  { kind: "sphere", c: [0.083, HEAD_UP - 0.014, -0.004], r: 0.03, scale: [0.36, 1, 0.62], part: "skin" },
  { kind: "sphere", c: [0, HEAD_UP - 0.022, 0.1], r: 0.016, scale: [0.8, 1.2, 1], part: "skin" },
];

/**
 * Hair on the skull: an ellipsoid `thick` meters larger than the skull,
 * shifted up and back so that it leaves the face free (the viewer cuts the
 * hairline into it), plus the hair at the nape.
 */
function scalpHair(thick: number): Primitive[] {
  const r = HEAD_RADIUS + thick;
  return [
    { kind: "sphere", c: [0, HEAD_UP + 0.006, -0.012], r, scale: [0.88, 1.06, 1.01], part: "hair", far: true },
    { kind: "sphere", c: [0, HEAD_UP - 0.048, -0.046], r: 0.052 + thick * 0.6, scale: [1.2, 0.95, 0.8], part: "hair" },
  ];
}

const HEADWEAR: Record<number, Primitive[]> = {
  [HAIR.short]: scalpHair(0.011),
  [HAIR.buzz]: scalpHair(0.003),
  // Long: a soft volume behind the head that falls onto the upper back.
  [HAIR.long]: [
    ...scalpHair(0.013),
    { kind: "capsule", a: [0, HEAD_UP - 0.01, -0.048], b: [0, SH + 0.0, -0.09], r: 0.062, scale: [1.4, 1, 0.78], part: "hair", far: true },
  ],
  // Tied: close to the head, with a knot and a ponytail.
  [HAIR.tied]: [
    ...scalpHair(0.007),
    { kind: "sphere", c: [0, HEAD_UP + 0.015, -0.115], r: 0.03, part: "hair", far: true },
    { kind: "capsule", a: [0, HEAD_UP + 0.002, -0.136], b: [0, HEAD_UP - 0.15, -0.122], r: 0.026, scale: [1.15, 1, 0.9], part: "hair" },
  ],
  // Headscarf: around the head and neck, spreading onto the shoulders.
  [HAIR.scarf]: [
    { kind: "sphere", c: [0, HEAD_UP + 0.004, -0.013], r: 0.107, scale: [0.9, 1.05, 1.02], part: "cover", far: true },
    { kind: "capsule", a: [0, HEAD_UP - 0.06, -0.03], b: [0, SH + 0.04, -0.046], r: 0.074, scale: [1.15, 1, 1], part: "cover", far: true },
    { kind: "sphere", c: [0, SH + 0.0, -0.05], r: 0.12, scale: [1.25, 0.55, 0.95], part: "cover" },
  ],
  // Baseball cap over short hair, visor to the front.
  [HAIR.cap]: [
    { kind: "sphere", c: [0, HEAD_UP + 0.026, -0.006], r: 0.104, scale: [0.9, 0.86, 1.04], part: "cover", far: true },
    { kind: "sphere", c: [0, HEAD_UP + 0.03, 0.115], r: 0.075, scale: [0.95, 0.11, 0.95], part: "cover" },
    ...scalpHair(0.006),
  ],
};

/** Body and headwear primitives for a head style (HAIR), in the local frame at REFERENCE_STATURE. */
export function bodyPrimitives(hairStyle: number): Primitive[] {
  return PRIMITIVES[hairStyle] ?? PRIMITIVES[HAIR.short];
}
const PRIMITIVES: Record<number, Primitive[]> = Object.fromEntries(HAIR_STYLES.map((h) => [h, [...BODY, ...HEADWEAR[h]]]));

/** Bounding sphere of every body primitive in the local frame (for fast ray rejection). */
export const BODY_BOUNDS = { c: [0, 0.2, 0.15] as Vec3, r: 0.85 };

/** Placement of a person: local → world is T(origin) · Ry(yaw) · Rx(lean) · S(scale). */
export interface Placement {
  origin: Vec3;
  /** World yaw (seat facing + personal turn) and forward lean, radians. */
  yaw: number;
  lean: number;
  /** Uniform scale = stature / REFERENCE_STATURE. */
  scale: number;
}

export function placementOf(seat: Seat, p: Person): Placement {
  return {
    origin: [seat.position[0], seat.position[1] + SEAT_HEIGHT, seat.position[2]],
    yaw: seat.facing + p.yaw,
    lean: p.lean,
    scale: p.stature / REFERENCE_STATURE,
  };
}

/** Local point → world point for a placement (used for bounds and tests). */
export function toWorld(pl: Placement, v: Vec3): Vec3 {
  const [x, y0, z0] = v.map((c) => c * pl.scale) as Vec3;
  // Rotate about x by lean (positive tilts +y toward +z), then about y by yaw.
  const y = y0 * Math.cos(pl.lean) - z0 * Math.sin(pl.lean);
  const z = y0 * Math.sin(pl.lean) + z0 * Math.cos(pl.lean);
  const cy = Math.cos(pl.yaw);
  const sy = Math.sin(pl.yaw);
  return [pl.origin[0] + x * cy + z * sy, pl.origin[1] + y, pl.origin[2] - x * sy + z * cy];
}

/** World direction → local direction (inverse rotation and scale), for ray tests. */
export function toLocalDir(pl: Placement, d: Vec3): Vec3 {
  const cy = Math.cos(pl.yaw);
  const sy = Math.sin(pl.yaw);
  // Inverse yaw.
  const x1 = d[0] * cy - d[2] * sy;
  const z1 = d[0] * sy + d[2] * cy;
  // Inverse lean.
  const y2 = d[1] * Math.cos(pl.lean) + z1 * Math.sin(pl.lean);
  const z2 = -d[1] * Math.sin(pl.lean) + z1 * Math.cos(pl.lean);
  return [x1 / pl.scale, y2 / pl.scale, z2 / pl.scale];
}

export function toLocalPoint(pl: Placement, p: Vec3): Vec3 {
  return toLocalDir(pl, [p[0] - pl.origin[0], p[1] - pl.origin[1], p[2] - pl.origin[2]]);
}

/** Eye point of a seat for the viewer (seat floor + EYE_HEIGHT). */
/**
 * Top of a seated person's head above the seat's floor point, in meters:
 * seat pan height plus sitting height (seat surface to the top of the head),
 * plus a little for hair. Used for click targets, so a click on a head picks
 * that person's seat.
 */
export function seatedTop(p: Person): number {
  return SEAT_HEIGHT + SITTING_HEIGHT_RATIO * p.stature + 0.02;
}

export function eyeOf(seat: Seat): Vec3 {
  return [seat.position[0], seat.position[1] + EYE_HEIGHT, seat.position[2]];
}
