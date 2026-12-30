// The body model of a seated person. Pure math, no venue, no seats, no React
// or Three.js: a theater, a cinema or a train car can seat the same people.
//
// One description is used three times: to draw people (viewer/people builds
// the meshes from these solids), to test sight lines and to pick a seat with
// the pointer (rays against the same solids). So what is drawn is what blocks
// the view. Hair style, build, clothes and posture change the solids, colors
// and small details do not.
//
// Local frame: origin = top of the seat pan, +y up, +z the way the seat faces,
// at REFERENCE_STATURE. Meters and radians. A body has three groups that move
// against each other:
//   legs   stay on the seat: T(origin) · Ry(yaw) · S(scale)
//   body   leans from the hips: T(origin) · Ry(yaw) · Rx(lean) · S(scale)
//   head   also turns on the neck: body · T(NECK) · Ry · Rx · Rz · T(−NECK)
//
// Body proportions are ratios of standing height (stature) [P]: S. Pheasant &
// C. Haslegrave, "Bodyspace", 3rd ed., anthropometric tables for British
// adults (used as a generic adult body). "Estimate" = not from a source.

import type { Vec3 } from "../types";

/** Sitting height (seat to top of head) as a share of stature [P]: 910 / 1755 ≈ 0.52. */
export const SITTING_HEIGHT_RATIO = 0.52;
/** Sitting eye height (seat to eye) as a share of stature [P]: 790 / 1755 ≈ 0.45. */
export const SITTING_EYE_RATIO = 0.45;
/** Sitting shoulder height (seat to shoulder) as a share of stature [P]: 595 / 1755 ≈ 0.34. */
export const SITTING_SHOULDER_RATIO = 0.34;
/** Head radius as a sphere, m [P]: head breadth ~0.155, length ~0.195 → ~0.09–0.10. */
export const HEAD_RADIUS = 0.095;
/** Stature the body primitives are defined at, m. */
export const REFERENCE_STATURE = 1.7;

/** What a person wears on the head; the index is PersonLook.hairStyle. */
export const HAIR = { short: 0, long: 1, buzz: 2, tied: 3, scarf: 4, cap: 5, bob: 6, bun: 7, curly: 8, bald: 9, shaved: 10 } as const;
export const HAIR_STYLES: number[] = Object.values(HAIR);
/** What a person wears on the upper body; the index is PersonLook.top. */
export const TOP = { tee: 0, shirt: 1, knit: 2, hoodie: 3, jacket: 4 } as const;
export const TOPS: number[] = Object.values(TOP);
/** Slim, average, broad; the index is PersonLook.build. */
export const BUILDS = [0, 1, 2];
/** What the arms do; the index is PersonLook.pose. "low": phone in the lap, "film": phone held up. */
export const POSE = { lap: 0, crossed: 1, chin: 2, clap: 3, film: 4, low: 5 } as const;
export const POSES: number[] = Object.values(POSE);

/** Everything about a person that does not depend on where they sit. */
export interface PersonLook {
  stature: number;
  /** Forward lean of the upper body, radians (positive = forward). */
  lean: number;
  /** Turn of the whole body relative to the seat, radians. */
  yaw: number;
  /** Head on the neck, radians: turn (positive = to the person's left, +x), nod (positive = down), tilt to the side. */
  headYaw: number;
  headNod: number;
  headTilt: number;
  /** Indexes into the viewer's clothing, hair and skin palettes. */
  clothes: number;
  hair: number;
  skin: number;
  hairStyle: number;
  top: number;
  build: number;
  pose: number;
  /** A scarf around the neck. */
  wrap: boolean;
  /** Beard and wider jaw (drawing only). */
  male: boolean;
}

/** "cover" = headscarf or cap, "wrap" = scarf around the neck. */
export type BodyPart = "clothes" | "trousers" | "skin" | "hair" | "cover" | "wrap" | "phone";
/** Which group a solid moves with (see the top of this file); default "body". */
export type BodyGroup = "legs" | "body" | "head";

export interface Capsule {
  kind: "capsule";
  a: Vec3;
  b: Vec3;
  r: number;
  /** Axis-aligned scale in the local frame (an elliptical cross-section), default 1. */
  scale?: Vec3;
  part: BodyPart;
  group?: BodyGroup;
  /** Drawn in the cheap far model too (the near model draws everything). */
  far?: boolean;
}

export interface Sphere {
  kind: "sphere";
  c: Vec3;
  r: number;
  scale?: Vec3;
  part: BodyPart;
  group?: BodyGroup;
  far?: boolean;
}

export type Primitive = Capsule | Sphere;

/** Shoulder height above the pan, m ≈ 0.58. */
export const SHOULDER = SITTING_SHOULDER_RATIO * REFERENCE_STATURE;
/** Height of the head center above the pan, m ≈ 0.78. */
export const HEAD_UP = SITTING_HEIGHT_RATIO * REFERENCE_STATURE - HEAD_RADIUS * 1.08;
/** Center of the head in the local frame (the viewer shapes hairline and face around it). */
export const HEAD_CENTER: Vec3 = [0, HEAD_UP, 0];
/** Skull: an ellipsoid narrower than deep; its top is the sitting height. */
export const HEAD_SCALE: Vec3 = [0.86, 1.08, 1.02];
/** The point the head turns around: the top of the neck. */
export const NECK: Vec3 = [0, HEAD_UP - 0.09, -0.02];

const SH = SHOULDER;

/** Widths per build: trunk, shoulders, limbs (estimates; shoulders stay near the 0.48 m seat spacing). */
const WIDTH = [
  { trunk: 0.88, shoulder: 0.93, limb: 0.9 },
  { trunk: 1, shoulder: 1, limb: 1 },
  { trunk: 1.16, shoulder: 1.05, limb: 1.14 },
];

type Side = -1 | 1;
const SIDES: Side[] = [-1, 1];

/** Elbow and hand of one arm (s = side) for a posture. */
export function armOf(pose: number, s: Side): { elbow: Vec3; hand: Vec3 } {
  switch (pose) {
    case POSE.crossed:
      // One forearm lies above the other.
      return { elbow: [s * 0.215, SH - 0.31, 0.03], hand: [-s * 0.11, SH - 0.3 + s * 0.025, 0.17 + s * 0.02] };
    case POSE.chin:
      // One hand at the chin, its elbow on the other forearm.
      return s > 0 ? { elbow: [0.14, SH - 0.29, 0.13], hand: [0.045, SH + 0.055, 0.14] } : { elbow: [-0.21, SH - 0.32, 0.02], hand: [0.08, SH - 0.33, 0.2] };
    case POSE.clap:
      return { elbow: [s * 0.215, SH - 0.28, 0.05], hand: [s * 0.03, SH - 0.13, 0.29] };
    case POSE.film:
      return { elbow: [s * 0.18, SH - 0.24, 0.14], hand: [s * 0.075, SH + 0.06, 0.33] };
    case POSE.low:
      return { elbow: [s * 0.215, SH - 0.31, 0.02], hand: [s * 0.045, 0.23, 0.26] };
    default:
      return { elbow: [s * 0.21, SH - 0.32, 0.01], hand: [s * 0.1, 0.145, 0.28] };
  }
}

/** Phone in the hands: center, size (w, h) and tilt about x; null when there is none. */
export function phoneOf(pose: number): { c: Vec3; w: number; h: number; tilt: number } | null {
  if (pose === POSE.film) return { c: [0, SH + 0.1, 0.345], w: 0.152, h: 0.074, tilt: -0.12 };
  if (pose === POSE.low) return { c: [0, 0.26, 0.27], w: 0.072, h: 0.15, tilt: -0.95 };
  return null;
}

function bodySolids(top: number, build: number, pose: number, wrap: boolean): Primitive[] {
  const w = WIDTH[build] ?? WIDTH[1];
  // A coat or a hooded sweater is thicker than a T-shirt.
  const cloth = top === TOP.jacket || top === TOP.hoodie ? 0.006 : top === TOP.tee ? -0.003 : 0;
  const sx = w.shoulder;
  const out: Primitive[] = [
    // Torso: wider than deep, from the hips to the base of the neck.
    { kind: "capsule", a: [0, 0.12, -0.06], b: [0, SH - 0.1, -0.05], r: 0.13, scale: [1.25 * w.trunk, 1, 0.85 * w.trunk], part: "clothes", far: true },
    // Upper back between the shoulder blades.
    { kind: "sphere", c: [0, SH - 0.14, -0.075], r: 0.15, scale: [1.2 * sx, 0.95, 0.68], part: "clothes" },
    // Collar around the base of the neck.
    { kind: "capsule", a: [-0.028, SH + 0.034, -0.046], b: [0.028, SH + 0.034, -0.046], r: 0.04, scale: [1, 0.7, 1], part: "clothes" },
  ];
  for (const s of SIDES) {
    const { elbow, hand } = armOf(pose, s);
    out.push(
      // Shoulders: a slope from the side of the neck (trapezius) down to each rounded shoulder joint.
      { kind: "capsule", a: [s * 0.03, SH + 0.005, -0.05], b: [s * 0.17 * sx, SH - 0.055, -0.05], r: 0.052, part: "clothes", far: true },
      // Upper arm down to the elbow, forearm to the hand.
      { kind: "capsule", a: [s * 0.185 * sx, SH - 0.075, -0.05], b: elbow, r: 0.05 * w.limb + cloth, part: "clothes" },
      { kind: "capsule", a: elbow, b: hand, r: 0.04 * w.limb + cloth * 0.7, part: "clothes" },
      { kind: "sphere", c: beyond(elbow, hand, 0.035), r: 0.045, scale: [0.9, 0.8, 1.05], part: "skin" },
      // Thighs on the pan, shins down to the floor in front of the seat.
      { kind: "capsule", a: [s * 0.09, 0.07, -0.02], b: [s * 0.1, 0.08, 0.4], r: 0.075 * Math.min(1.08, w.limb), part: "trousers", group: "legs", far: true },
      { kind: "capsule", a: [s * 0.1, 0.06, 0.42], b: [s * 0.1, -0.4, 0.45], r: 0.055, part: "trousers", group: "legs" },
    );
  }
  // The hood lies folded behind the neck; a jacket has a standing collar.
  if (top === TOP.hoodie) out.push({ kind: "sphere", c: [0, SH + 0.012, -0.108], r: 0.09, scale: [1.18, 0.68, 0.62], part: "clothes" });
  if (top === TOP.jacket) out.push({ kind: "capsule", a: [0, SH + 0.025, -0.046], b: [0, SH + 0.062, -0.04], r: 0.064, scale: [1.08, 0.6, 1], part: "clothes" });
  if (wrap) out.push({ kind: "capsule", a: [-0.02, SH + 0.055, -0.038], b: [0.02, SH + 0.055, -0.038], r: 0.082, scale: [1, 0.62, 1], part: "wrap" });
  const phone = phoneOf(pose);
  if (phone) out.push({ kind: "sphere", c: phone.c, r: 0.08, scale: [phone.w * 6.4, phone.h * 6.4, 0.18], part: "phone" });
  out.push(
    // Neck: from inside the torso top to inside the skull.
    { kind: "capsule", a: [0, SH - 0.01, -0.038], b: [0, HEAD_UP - 0.06, -0.018], r: 0.05, scale: [1.02, 1, 1.04], part: "skin" },
    // Head: skull, jaw, ears and nose.
    { kind: "sphere", c: [0, HEAD_UP, 0], r: HEAD_RADIUS, scale: HEAD_SCALE, part: "skin", group: "head", far: true },
    { kind: "sphere", c: [0, HEAD_UP - 0.052, 0.024], r: 0.068, scale: [0.86, 0.95, 1], part: "skin", group: "head" },
    { kind: "sphere", c: [-0.084, HEAD_UP - 0.014, -0.006], r: 0.032, scale: [0.48, 1, 0.64], part: "skin", group: "head" },
    { kind: "sphere", c: [0.084, HEAD_UP - 0.014, -0.006], r: 0.032, scale: [0.48, 1, 0.64], part: "skin", group: "head" },
    { kind: "sphere", c: [0, HEAD_UP - 0.022, 0.1], r: 0.016, scale: [0.8, 1.2, 1], part: "skin", group: "head" },
  );
  return out;
}

/** The point `d` meters past b on the line from a to b. */
function beyond(a: Vec3, b: Vec3, d: number): Vec3 {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
  return [b[0] + ((b[0] - a[0]) / l) * d, b[1] + ((b[1] - a[1]) / l) * d, b[2] + ((b[2] - a[2]) / l) * d];
}

/**
 * Hair on the skull: an ellipsoid `thick` meters larger than the skull,
 * shifted up and back so that it leaves the face free (the viewer cuts the
 * hairline into it), plus the hair at the nape.
 */
function scalpHair(thick: number): Primitive[] {
  const r = HEAD_RADIUS + thick;
  return [
    { kind: "sphere", c: [0, HEAD_UP + 0.006, -0.012], r, scale: [0.88, 1.06, 1.01], part: "hair", group: "head", far: true },
    { kind: "sphere", c: [0, HEAD_UP - 0.048, -0.046], r: 0.052 + thick * 0.6, scale: [1.2, 0.95, 0.8], part: "hair", group: "head" },
  ];
}

const HEADWEAR: Record<number, Primitive[]> = {
  [HAIR.short]: scalpHair(0.011),
  [HAIR.buzz]: scalpHair(0.003),
  // Bald on top, short hair around the sides and the back.
  [HAIR.bald]: scalpHair(0.003),
  // Fully shaved: the same outline as very short hair.
  [HAIR.shaved]: scalpHair(0.003),
  // Long: a soft volume behind the head that falls onto the upper back.
  [HAIR.long]: [
    ...scalpHair(0.013),
    { kind: "capsule", a: [0, HEAD_UP - 0.01, -0.048], b: [0, SH, -0.09], r: 0.062, scale: [1.4, 1, 0.78], part: "hair", group: "head", far: true },
  ],
  // Bob: ends between the jaw and the shoulders.
  [HAIR.bob]: [
    ...scalpHair(0.014),
    { kind: "capsule", a: [0, HEAD_UP - 0.01, -0.03], b: [0, HEAD_UP - 0.07, -0.036], r: 0.07, scale: [1.38, 1, 0.98], part: "hair", group: "head", far: true },
  ],
  // Tied: close to the head, with a knot and a ponytail.
  [HAIR.tied]: [
    ...scalpHair(0.007),
    { kind: "sphere", c: [0, HEAD_UP + 0.015, -0.115], r: 0.03, part: "hair", group: "head", far: true },
    { kind: "capsule", a: [0, HEAD_UP + 0.002, -0.136], b: [0, HEAD_UP - 0.15, -0.122], r: 0.026, scale: [1.15, 1, 0.9], part: "hair", group: "head" },
  ],
  // Bun: pulled back into a knot high on the back of the head.
  [HAIR.bun]: [...scalpHair(0.007), { kind: "sphere", c: [0, HEAD_UP + 0.045, -0.118], r: 0.042, scale: [1.1, 0.95, 0.9], part: "hair", group: "head", far: true }],
  // Curly: a wide, soft volume.
  [HAIR.curly]: [
    ...scalpHair(0.026),
    { kind: "sphere", c: [0, HEAD_UP - 0.045, -0.03], r: 0.092, scale: [1.12, 0.92, 0.95], part: "hair", group: "head", far: true },
  ],
  // Headscarf: around the head and neck, spreading onto the shoulders.
  [HAIR.scarf]: [
    { kind: "sphere", c: [0, HEAD_UP + 0.004, -0.013], r: 0.107, scale: [0.9, 1.05, 1.02], part: "cover", group: "head", far: true },
    { kind: "capsule", a: [0, HEAD_UP - 0.06, -0.03], b: [0, SH + 0.04, -0.046], r: 0.074, scale: [1.15, 1, 1], part: "cover", group: "head", far: true },
    { kind: "sphere", c: [0, SH, -0.05], r: 0.12, scale: [1.25, 0.55, 0.95], part: "cover", group: "head" },
  ],
  // Baseball cap over short hair, visor to the front.
  [HAIR.cap]: [
    { kind: "sphere", c: [0, HEAD_UP + 0.026, -0.006], r: 0.104, scale: [0.9, 0.86, 1.04], part: "cover", group: "head", far: true },
    { kind: "sphere", c: [0, HEAD_UP + 0.03, 0.115], r: 0.075, scale: [0.95, 0.11, 0.95], part: "cover", group: "head" },
    ...scalpHair(0.006),
  ],
};

export type BodyShape = Pick<PersonLook, "hairStyle" | "top" | "build" | "pose" | "wrap">;

const cache = new Map<string, Primitive[]>();

/** All solids of a person in the local frame at REFERENCE_STATURE (shared, do not change). */
export function bodyPrimitives({ hairStyle, top, build, pose, wrap }: BodyShape): Primitive[] {
  const key = `${hairStyle}-${top}-${build}-${pose}-${wrap ? 1 : 0}`;
  let p = cache.get(key);
  if (!p) cache.set(key, (p = [...bodySolids(top, build, pose, wrap), ...(HEADWEAR[hairStyle] ?? HEADWEAR[HAIR.short])]));
  return p;
}

/** The body the coarse models stand in for: average build, hands in the lap. */
export function plainShape(hairStyle: number): BodyShape {
  return { hairStyle, top: TOP.shirt, build: 1, pose: POSE.lap, wrap: false };
}

/** Bounding sphere of every body primitive in the local frame, for any lean (fast ray rejection). */
export const BODY_BOUNDS = { c: [0, 0.2, 0.15] as Vec3, r: 0.92 };

/** Placement of a person in the world. */
export interface Placement {
  /** World point of the top of the seat pan. */
  origin: Vec3;
  /** World yaw (seat facing + personal turn) and forward lean of the upper body, radians. */
  yaw: number;
  lean: number;
  /** Uniform scale = stature / REFERENCE_STATURE. */
  scale: number;
  /** Turn, nod and tilt of the head on the neck, radians. */
  head: Vec3;
}

/** Seats a person on a pan at `origin` that faces `facing` (radians from +z toward +x). */
export function placeOn(origin: Vec3, facing: number, p: PersonLook): Placement {
  return { origin, yaw: facing + p.yaw, lean: p.lean, scale: p.stature / REFERENCE_STATURE, head: [p.headYaw, p.headNod, p.headTilt] };
}

const rx = ([x, y, z]: Vec3, a: number): Vec3 => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
const ry = ([x, y, z]: Vec3, a: number): Vec3 => [x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)];
const rz = ([x, y, z]: Vec3, a: number): Vec3 => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z];

/** Local point of a group → world point. */
export function toWorld(pl: Placement, v: Vec3, group: BodyGroup = "body"): Vec3 {
  let p = v;
  if (group === "head") {
    const q = ry(rx(rz([p[0] - NECK[0], p[1] - NECK[1], p[2] - NECK[2]], pl.head[2]), pl.head[1]), pl.head[0]);
    p = [q[0] + NECK[0], q[1] + NECK[1], q[2] + NECK[2]];
  }
  p = [p[0] * pl.scale, p[1] * pl.scale, p[2] * pl.scale];
  if (group !== "legs") p = rx(p, pl.lean);
  p = ry(p, pl.yaw);
  return [p[0] + pl.origin[0], p[1] + pl.origin[1], p[2] + pl.origin[2]];
}

/** A world ray (origin, direction) in the frame of each group; the ray parameter t is kept. */
export function toLocalRays(pl: Placement, o: Vec3, d: Vec3): Record<BodyGroup, { o: Vec3; d: Vec3 }> {
  const k = 1 / pl.scale;
  const small = ([x, y, z]: Vec3): Vec3 => [x * k, y * k, z * k];
  const legs = { o: small(ry([o[0] - pl.origin[0], o[1] - pl.origin[1], o[2] - pl.origin[2]], -pl.yaw)), d: small(ry(d, -pl.yaw)) };
  const body = { o: rx(legs.o, -pl.lean), d: rx(legs.d, -pl.lean) };
  const [hy, hx, hz] = pl.head;
  const back = (v: Vec3) => rz(rx(ry(v, -hy), -hx), -hz);
  const h = back([body.o[0] - NECK[0], body.o[1] - NECK[1], body.o[2] - NECK[2]]);
  return { legs, body, head: { o: [h[0] + NECK[0], h[1] + NECK[1], h[2] + NECK[2]], d: back(body.d) } };
}
