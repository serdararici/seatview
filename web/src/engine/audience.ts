// Seated audience: who sits where, how tall they are and how they sit (their
// bodies are described in people/body.ts). Pure, deterministic functions (no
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

import { HAIR, type PersonLook, type Placement, placeOn, POSE, SITTING_EYE_RATIO, SITTING_HEIGHT_RATIO, TOP } from "./people/body";
import type { Seat, Vec3 } from "./types";

export * from "./people/body";

/** Mean stature of Turkish adult men and women, m [N] (rounded). */
export const STATURE_MEAN = { male: 1.76, female: 1.62 } as const;
/** Standard deviation of stature, m (estimate, typical for adult populations). */
export const STATURE_SD = 0.07;
/** Stature of the "tall person in front" option, m (as asked: about 1.95 m). */
export const TALL_STATURE = 1.95;
/** Stature used for the viewer's own eye height, m: the mean of men and women [N]. */
export const VIEWER_STATURE = (STATURE_MEAN.male + STATURE_MEAN.female) / 2;

/** Height of the seat pan above the row floor, m (estimate; matches the seat model). */
export const SEAT_HEIGHT = 0.44;
/** Seated eye height above the row floor for the viewer, m: seat pan + sitting eye height. */
export const EYE_HEIGHT = SEAT_HEIGHT + SITTING_EYE_RATIO * VIEWER_STATURE;

/** Share of people looking at a phone (estimate). */
const PHONE_SHARE = 0.03;

export type AudienceMode = "empty" | "full" | "tall";

/** One person in the audience: how they look and sit (engine/people/body.ts) and on which seat. */
export interface Person extends PersonLook {
  seatIndex: number;
  /** The tall person placed in front of the viewer. */
  tall: boolean;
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

/** People already drawn: always the same per seat, and asked for at every seat change. */
const drawn = new WeakMap<Seat, Person>();

/** The person a seat would hold, independent of the viewer's choice. Shared: copy it to change something. */
export function personAt(seat: Seat, seatIndex: number): Person {
  let p = drawn.get(seat);
  if (p?.seatIndex !== seatIndex) drawn.set(seat, (p = naturalHair(drawPerson(seat, seatIndex))));
  return p;
}

/** Cumulative shares of the head styles (estimates from the night photos). */
const MALE_STYLES: [number, number][] = [
  [0.62, HAIR.short],
  // These three have the same outline. Thinning and shaved: 16 % of the men, about 8 % of everyone.
  [0.66, HAIR.buzz],
  [0.74, HAIR.bald],
  [0.82, HAIR.shaved],
  [0.88, HAIR.curly],
  [1, HAIR.cap],
];
const FEMALE_STYLES: [number, number][] = [
  [0.36, HAIR.long],
  [0.52, HAIR.bob],
  [0.64, HAIR.tied],
  [0.74, HAIR.bun],
  [0.81, HAIR.curly],
  [0.95, HAIR.scarf],
  [1, HAIR.short],
];
/** Cumulative shares of clothes, builds and postures (estimates). */
const TOP_SHARES: [number, number][] = [
  [0.3, TOP.tee],
  [0.54, TOP.shirt],
  [0.7, TOP.knit],
  [0.84, TOP.hoodie],
  [1, TOP.jacket],
];
const BUILD_SHARES: [number, number][] = [
  [0.28, 0],
  [0.76, 1],
  [1, 2],
];
const POSE_SHARES: [number, number][] = [
  [0.6, POSE.lap],
  [0.75, POSE.crossed],
  [0.83, POSE.chin],
  [0.95, POSE.clap],
  [1, POSE.film],
];

function pickStyle(x: number, shares: [number, number][]): number {
  return shares.find(([upTo]) => x < upTo)![1];
}

function drawPerson(seat: Seat, seatIndex: number): Person {
  const r = seatRandom(seat);
  const male = r() < 0.5;
  const stature = Math.min(2.02, Math.max(1.45, (male ? STATURE_MEAN.male : STATURE_MEAN.female) + gaussian(r) * STATURE_SD));
  const lean = -0.05 + r() * 0.17;
  const yaw = (r() - 0.5) * 0.3;
  const clothes = Math.floor(r() * PALETTE_SIZES.clothes);
  const hair = Math.floor(r() * PALETTE_SIZES.hair);
  const skin = Math.floor(r() * PALETTE_SIZES.skin);
  const hairStyle = pickStyle(r(), male ? MALE_STYLES : FEMALE_STYLES);
  const phone = r() < PHONE_SHARE;
  const top = pickStyle(r(), TOP_SHARES);
  const build = pickStyle(r(), BUILD_SHARES);
  const pose = phone ? POSE.low : pickStyle(r(), POSE_SHARES);
  // Most look at the stage; some turn to a neighbor, lean their head, or look down at the phone.
  const toNeighbor = r() < 0.13;
  const turn = r() - 0.5;
  const headYaw = toNeighbor ? Math.sign(turn) * (0.45 + 0.6 * Math.abs(turn)) : turn * 0.3 - yaw * 0.7;
  const headNod = phone ? 0.42 : pose === POSE.chin ? 0.1 : (r() - 0.4) * 0.16;
  const headTilt = (r() - 0.5) * (toNeighbor ? 0.3 : 0.14);
  const forward = pose === POSE.lap && r() < 0.12 ? 0.2 : 0;
  // A headscarf already covers the neck.
  const wrap = r() < 0.07 && hairStyle !== HAIR.scarf && top !== TOP.hoodie;
  return { seatIndex, stature, tall: false, lean: lean + forward, yaw, headYaw, headNod, headTilt, clothes, hair, skin, hairStyle, top, build, pose, wrap, male };
}

/** Grey (the last hair color) only on short hair and bobs: long and tied hair keeps natural black to light brown. */
function naturalHair(p: Person): Person {
  const long = p.hairStyle === HAIR.long || p.hairStyle === HAIR.tied || p.hairStyle === HAIR.bun || p.hairStyle === HAIR.curly;
  return long && p.hair === PALETTE_SIZES.hair - 1 ? { ...p, hair: 1 } : p;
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
 * Gives thinning and shaved people right in front of the given seats (link
 * form "c:5:14") very short hair instead: those seats are the pictures of the
 * homepage. The outline of the body stays the same, so sight lines and
 * picking do not change.
 */
export function withHairInFrontOf(people: Person[], seats: Seat[], links: readonly string[]): Person[] {
  const viewers = seats.filter((s) => links.includes(`${s.blockId}:${s.row}:${s.number}`));
  if (viewers.length === 0) return people;
  return people.map((p) => {
    if (p.hairStyle !== HAIR.bald && p.hairStyle !== HAIR.shaved) return p;
    const [x, , z] = seats[p.seatIndex].position;
    const near = viewers.some((v) => {
      const r = Math.hypot(v.position[0], v.position[2]);
      const ahead = r - Math.hypot(x, z);
      const aside = Math.abs(Math.atan2(x, z) - Math.atan2(v.position[0], v.position[2])) * r;
      return ahead > 0.3 && ahead < IN_FRONT.rows && aside < IN_FRONT.aside;
    });
    if (!near) return p;
    let short = shortHaired.get(p);
    if (!short) shortHaired.set(p, (short = { ...p, hairStyle: HAIR.buzz }));
    return short;
  });
}
/** The same person with very short hair, kept so that nobody looks new after a seat change. */
const shortHaired = new WeakMap<Person, Person>();
/** One row ahead, and the seats next to the one straight ahead, m. */
const IN_FRONT = { rows: 1.4, aside: 0.85 };

/** The tall person in front: upright and looking ahead, the worst case for the view behind. */
export function tallPerson(p: Person): Person {
  return { ...p, stature: TALL_STATURE, tall: true, lean: 0, headNod: 0, headTilt: 0, headYaw: 0, pose: POSE.lap };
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
    out.push(i === front ? tallPerson(p) : p);
  }
  return out;
}

/** Where the person on a seat is (the body model starts at the top of the seat pan). */
export function placementOf(seat: Seat, p: PersonLook): Placement {
  return placeOn([seat.position[0], seat.position[1] + SEAT_HEIGHT, seat.position[2]], seat.facing, p);
}

/**
 * Top of a seated person's head above the seat's floor point, in meters:
 * seat pan height plus sitting height (seat surface to the top of the head),
 * plus a little for hair. Used for click targets, so a click on a head picks
 * that person's seat.
 */
export function seatedTop(p: Person): number {
  return SEAT_HEIGHT + SITTING_HEIGHT_RATIO * p.stature + 0.02;
}

/** Eye point of a seat for the viewer (seat floor + EYE_HEIGHT). */
export function eyeOf(seat: Seat): Vec3 {
  return [seat.position[0], seat.position[1] + EYE_HEIGHT, seat.position[2]];
}
