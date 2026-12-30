// Sight line check: how much of the performance area a seat can see.
// Pure math (no React or Three.js). Meters and radians.
//
// From the seated eye, rays go to a grid of points on the stage: 7 across the
// stage width, 4 deep from the front edge, each at floor, waist and head
// height (84 rays). Rays are weighted toward where performers stand: the
// center of the stage, the front part, waist and head height. A ray is blocked
// by the first thing it hits:
//   people in front (the same capsules and spheres the 3D people are built
//   from: head, hair, neck, shoulders, torso, arms, legs), stage columns, the
//   underside of the stage roof, the LED screens, the technical booth and the
//   low wall and hedge between the tiers.
// Not included (yet): seat backs, the stage truss and lights, the terrace
// steps themselves. Row heights are estimates, so the result is an estimate.

import {
  type AudienceMode,
  BODY_BOUNDS,
  bodyPrimitives,
  eyeOf,
  type Person,
  personAt,
  type Placement,
  placementOf,
  type Primitive,
  seatInFront,
  tallPerson,
  toLocalRays,
  toWorld,
} from "./audience";
import { boothPrism, prismContains, type SectorPrism, walkwayParts } from "./layout/amphitheaterLayout";
import { ROOF_FASCIA, roofHalfWidthAt } from "./layout/scenery";
import type { Seat, Vec3, VenueConfig } from "./types";

export type Occluder = "person" | "tallPerson" | "column" | "roof" | "screen" | "booth" | "wall";
export type SightLevel = "clear" | "partial" | "restricted";

export interface SightResult {
  /** Weighted share of rays that reach the stage, 0..1. */
  visible: number;
  level: SightLevel;
  /** Occluder that blocks the most rays, or null if nothing blocks. */
  mainReason: Occluder | null;
  /** Blocked weight per occluder (first hit along each ray), as a share of the total weight. */
  blocked: Partial<Record<Occluder, number>>;
  rays: number;
}

/** Grid of the performance area. */
const GRID_ACROSS = 7;
/** Depths behind the stage front edge, m, and their weights (performers mostly stand in front). */
const GRID_DEPTHS = [1.5, 3, 5, 7.5];
const DEPTH_WEIGHTS = [1, 1, 0.75, 0.45];
/** Floor (just above it), waist and head height of a standing performer, m (estimate), and weights. */
const GRID_HEIGHTS = [0.05, 1.0, 1.6];
const HEIGHT_WEIGHTS = [0.6, 1, 1.2];
/** Spread of the across-stage weight around the center line, m (estimate: performers stay near the middle). */
const CENTER_SIGMA = 4;
/** Distance kept from the stage sides for the grid, m. */
const GRID_SIDE_MARGIN = 1.5;

/** Visible share at or above which a seat counts as clear, and as partial. */
export const CLEAR_FROM = 0.85;
export const PARTIAL_FROM = 0.5;

/** Radius difference below which a seat counts as being in the viewer's own row, m. */
const SAME_ROW_TOLERANCE = 0.2;

/** Step of the ray march through the booth and wall prisms, m. */
const MARCH_STEP = 0.25;

export interface StageTarget {
  p: Vec3;
  /** Weight of this ray in the visible share. */
  w: number;
}

/** Weighted points on the performance area the rays aim at. */
export function stageTargets(venue: VenueConfig): StageTarget[] {
  const { position, width, height } = venue.stage;
  const [cx, , front] = position;
  const out: StageTarget[] = [];
  for (let i = 0; i < GRID_ACROSS; i++) {
    const dx = -width / 2 + GRID_SIDE_MARGIN + ((width - 2 * GRID_SIDE_MARGIN) * i) / (GRID_ACROSS - 1);
    const wx = Math.exp(-(dx * dx) / (2 * CENTER_SIGMA * CENTER_SIGMA));
    GRID_DEPTHS.forEach((d, j) =>
      GRID_HEIGHTS.forEach((h, k) => out.push({ p: [cx + dx, height + h, front - d], w: wx * DEPTH_WEIGHTS[j] * HEIGHT_WEIGHTS[k] })),
    );
  }
  return out;
}

export function levelOf(visible: number): SightLevel {
  return visible >= CLEAR_FROM ? "clear" : visible >= PARTIAL_FROM ? "partial" : "restricted";
}

/**
 * Prepared, venue-wide occluders (everything except people), so checking many
 * seats does not rebuild them.
 */
export interface StaticOccluders {
  columns: { x: number; z: number; r: number; top: number }[];
  roof: { y: number } | null;
  screens: { center: Vec3; right: Vec3; up: Vec3; normal: Vec3; halfW: number; halfH: number }[];
  prisms: { prism: SectorPrism; kind: Occluder }[];
}

export function staticOccluders(venue: VenueConfig): StaticOccluders {
  const s = venue.scenery;
  const booth = boothPrism(venue);
  const prisms: StaticOccluders["prisms"] = [];
  if (booth) prisms.push({ prism: booth, kind: "booth" });
  for (const p of walkwayParts(venue)) if (p.kind === "wall" || p.kind === "hedge") prisms.push({ prism: p, kind: "wall" });
  return {
    columns: s ? s.columns.positions.map(([x, z]) => ({ x, z, r: s.columns.radius, top: s.stageRoof.eaveHeight })) : [],
    roof: s ? { y: s.stageRoof.eaveHeight - ROOF_FASCIA } : null,
    screens: s
      ? s.screens.map((sc) => {
          // The screen faces along its yaw (from +z toward +x); the frame adds 0.2 m.
          const normal: Vec3 = [Math.sin(sc.yaw), 0, Math.cos(sc.yaw)];
          const right: Vec3 = [Math.cos(sc.yaw), 0, -Math.sin(sc.yaw)];
          return { center: sc.center, right, up: [0, 1, 0], normal, halfW: sc.width / 2 + 0.2, halfH: sc.height / 2 + 0.2 };
        })
      : [],
    prisms,
  };
}

/** Sight line check for one seat in an audience mode. */
export function sightline(
  venue: VenueConfig,
  seats: Seat[],
  index: number,
  mode: AudienceMode,
  prepared: StaticOccluders = staticOccluders(venue),
  people?: Occupant[],
): SightResult {
  const eye = eyeOf(seats[index]);
  const targets = stageTargets(venue);
  const crowd = people ?? peopleBetween(venue, seats, index, mode);
  const blocked: Partial<Record<Occluder, number>> = {};
  let visible = 0;
  let total = 0;

  for (const t of targets) {
    total += t.w;
    const hit = firstHit(venue, eye, t.p, prepared, crowd);
    if (hit === null) visible += t.w;
    else blocked[hit] = (blocked[hit] ?? 0) + t.w;
  }
  for (const k of Object.keys(blocked) as Occluder[]) blocked[k] = blocked[k]! / total;
  let mainReason: Occluder | null = null;
  let most = 0;
  for (const [k, n] of Object.entries(blocked) as [Occluder, number][]) {
    if (n > most) {
      most = n;
      mainReason = k;
    }
  }
  const share = visible / total;
  return { visible: share, level: levelOf(share), mainReason, blocked, rays: targets.length };
}

/** A seated person as an occluder: placement, primitives and a world bounding sphere. */
export interface Occupant {
  placement: Placement;
  prims: Primitive[];
  tall: boolean;
  bound: { c: Vec3; r: number };
}

/** Occupants already worked out; people are shared objects too (personAt). */
const occupants = new WeakMap<Person, { seat: Seat; occupant: Occupant }>();

/** The occluder of person `p` on `seat`. Shared: do not change it. */
export function occupantOf(seat: Seat, p: Person): Occupant {
  const known = occupants.get(p);
  if (known?.seat === seat) return known.occupant;
  const placement = placementOf(seat, p);
  const occupant: Occupant = {
    placement,
    prims: bodyPrimitives(p),
    tall: p.tall,
    bound: { c: toWorld(placement, BODY_BOUNDS.c), r: BODY_BOUNDS.r * placement.scale },
  };
  occupants.set(p, { seat, occupant });
  return occupant;
}

/**
 * People who can stand between a seat and the stage: everyone closer to the
 * stage than the viewer and not farther away than the stage itself. Pass the
 * precomputed crowd (`everyone[i]` = person on seat i) when checking many seats.
 */
export function peopleBetween(venue: VenueConfig, seats: Seat[], index: number, mode: AudienceMode, everyone?: Person[]): Occupant[] {
  if (mode === "empty") return [];
  const eye = eyeOf(seats[index]);
  const rEye = Math.hypot(eye[0], eye[2]);
  const { position, width } = venue.stage;
  const reach = Math.hypot(position[0] - eye[0], position[2] - eye[2]) + width / 2;
  const front = mode === "tall" ? seatInFront(seats, index) : null;
  const out: Occupant[] = [];
  for (let i = 0; i < seats.length; i++) {
    if (i === index) continue; // the viewer's own seat is always empty
    const s = seats[i];
    // Only rows closer to the stage: the viewer's own row has the same radius
    // (allow for float rounding), so require at least SAME_ROW_TOLERANCE less.
    if (Math.hypot(s.position[0], s.position[2]) > rEye - SAME_ROW_TOLERANCE) continue;
    if (Math.hypot(s.position[0] - eye[0], s.position[2] - eye[2]) > reach) continue;
    const base = everyone?.[i] ?? personAt(s, i);
    const p = i === front ? tallPerson(base) : base;
    out.push(occupantOf(s, p));
  }
  return out;
}

/** First occluder hit by the segment eye → target, or null. */
function firstHit(
  venue: VenueConfig,
  eye: Vec3,
  target: Vec3,
  occ: StaticOccluders,
  crowd: Occupant[],
): Occluder | null {
  const d: Vec3 = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
  let best = Infinity;
  let kind: Occluder | null = null;
  const consider = (t: number | null, k: Occluder) => {
    if (t !== null && t > 1e-4 && t < 1 - 1e-4 && t < best) {
      best = t;
      kind = k;
    }
  };

  for (const p of crowd) {
    // Cheap rejection first: most people are nowhere near the ray.
    const tb = raySphere(eye, d, p.bound.c, p.bound.r);
    if (tb === null || tb > 1 || tb > best) continue;
    consider(rayBody(eye, d, p), p.tall ? "tallPerson" : "person");
  }
  for (const c of occ.columns) consider(rayVerticalCylinder(eye, d, c.x, c.z, c.r, 0, c.top), "column");
  if (occ.roof) consider(rayRoof(venue, eye, d, occ.roof.y), "roof");
  for (const s of occ.screens) consider(rayRect(eye, d, s), "screen");
  for (const { prism, kind: k } of occ.prisms) consider(rayPrismMarch(eye, d, prism), k);
  return kind;
}

/** Ray vs a person's body primitives (each in the frame of its group); smallest t or null. */
export function rayBody(o: Vec3, d: Vec3, p: Occupant): number | null {
  const rays = toLocalRays(p.placement, o, d);
  let best: number | null = null;
  for (const prim of p.prims) {
    const { o: ol, d: dl } = rays[prim.group ?? "body"];
    const s = prim.scale ?? [1, 1, 1];
    // An axis-aligned scale is a linear map: dividing by it keeps the ray parameter t.
    const os: Vec3 = [ol[0] / s[0], ol[1] / s[1], ol[2] / s[2]];
    const ds: Vec3 = [dl[0] / s[0], dl[1] / s[1], dl[2] / s[2]];
    const t =
      prim.kind === "sphere"
        ? raySphere(os, ds, [prim.c[0] / s[0], prim.c[1] / s[1], prim.c[2] / s[2]], prim.r)
        : rayCapsule(os, ds, [prim.a[0] / s[0], prim.a[1] / s[1], prim.a[2] / s[2]], [prim.b[0] / s[0], prim.b[1] / s[1], prim.b[2] / s[2]], prim.r);
    if (t !== null && t > 0 && (best === null || t < best)) best = t;
  }
  return best;
}

/**
 * Ray (o + t·d) vs capsule from a to b with radius r: smallest t, or null.
 * After Inigo Quilez's capsule intersection, with d normalized internally.
 */
export function rayCapsule(o: Vec3, d: Vec3, a: Vec3, b: Vec3, r: number): number | null {
  const len = Math.hypot(d[0], d[1], d[2]);
  const rd: Vec3 = [d[0] / len, d[1] / len, d[2] / len];
  const ba: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const oa: Vec3 = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
  const dot = (u: Vec3, v: Vec3) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const baba = dot(ba, ba);
  const bard = dot(ba, rd);
  const baoa = dot(ba, oa);
  const rdoa = dot(rd, oa);
  const oaoa = dot(oa, oa);
  const A = baba - bard * bard;
  const B = baba * rdoa - baoa * bard;
  const C = baba * oaoa - baoa * baoa - r * r * baba;
  const h = B * B - A * C;
  if (h >= 0 && A > 1e-12) {
    const t = (-B - Math.sqrt(h)) / A;
    const y = baoa + t * bard;
    if (y > 0 && y < baba) return t / len; // body of the capsule
  }
  // End caps: the sphere at the nearer end.
  for (const c of [a, b]) {
    const oc: Vec3 = [o[0] - c[0], o[1] - c[1], o[2] - c[2]];
    const bb = dot(rd, oc);
    const cc = dot(oc, oc) - r * r;
    const hh = bb * bb - cc;
    if (hh > 0) {
      const t = -bb - Math.sqrt(hh);
      const y = baoa + t * bard;
      // Accept the cap only on its own side of the cylinder part.
      if ((c === a && y <= 0) || (c === b && y >= baba)) return t / len;
    }
  }
  return null;
}

/** Ray (o + t·d) vs sphere: smallest t, or null. */
export function raySphere(o: Vec3, d: Vec3, c: Vec3, r: number): number | null {
  const ox = o[0] - c[0];
  const oy = o[1] - c[1];
  const oz = o[2] - c[2];
  const a = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const b = 2 * (ox * d[0] + oy * d[1] + oz * d[2]);
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - 4 * a * cc;
  if (disc < 0) return null;
  return (-b - Math.sqrt(disc)) / (2 * a);
}

/** Ray vs vertical cylinder at (cx, cz) with radius r between heights y0 and y1. */
export function rayVerticalCylinder(o: Vec3, d: Vec3, cx: number, cz: number, r: number, y0: number, y1: number): number | null {
  const ox = o[0] - cx;
  const oz = o[2] - cz;
  const a = d[0] * d[0] + d[2] * d[2];
  if (a < 1e-12) return null;
  const b = 2 * (ox * d[0] + oz * d[2]);
  const c = ox * ox + oz * oz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
    const y = o[1] + t * d[1];
    if (y >= y0 && y <= y1) return t;
  }
  return null;
}

/**
 * Ray vs the stage roof as a horizontal plate at its underside, inside the
 * roof footprint. Only rays coming from above the underside can hit it (the
 * targets are under the roof).
 */
export function rayRoof(venue: VenueConfig, o: Vec3, d: Vec3, y: number): number | null {
  if (o[1] <= y || Math.abs(d[1]) < 1e-9) return null;
  const t = (y - o[1]) / d[1];
  const x = o[0] + t * d[0];
  const z = o[2] + t * d[2];
  const roof = venue.scenery!.stageRoof;
  if (z > roof.frontZ || z < roof.backZ || Math.abs(x) > roofHalfWidthAt(venue, z)) return null;
  return t;
}

/** Ray vs an upright rectangle (a screen with its frame). */
export function rayRect(o: Vec3, d: Vec3, s: StaticOccluders["screens"][number]): number | null {
  const denom = d[0] * s.normal[0] + d[1] * s.normal[1] + d[2] * s.normal[2];
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((s.center[0] - o[0]) * s.normal[0] + (s.center[1] - o[1]) * s.normal[1] + (s.center[2] - o[2]) * s.normal[2]) / denom;
  const p: Vec3 = [o[0] + t * d[0] - s.center[0], o[1] + t * d[1] - s.center[1], o[2] + t * d[2] - s.center[2]];
  const u = p[0] * s.right[0] + p[1] * s.right[1] + p[2] * s.right[2];
  const v = p[1];
  return Math.abs(u) <= s.halfW && Math.abs(v) <= s.halfH ? t : null;
}

/** Ray vs a ring-slice solid, by marching along the ray (prisms are curved). */
export function rayPrismMarch(o: Vec3, d: Vec3, p: SectorPrism): number | null {
  const len = Math.hypot(d[0], d[1], d[2]);
  const steps = Math.ceil(len / MARCH_STEP);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const y = o[1] + t * d[1];
    if (y > p.top || y < p.bottom) continue;
    if (prismContains(p, o[0] + t * d[0], o[2] + t * d[2])) return t;
  }
  return null;
}
