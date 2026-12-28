// Sight line check: how much of the performance area a seat can see.
// Pure math (no React or Three.js). Meters and radians.
//
// From the seated eye, rays go to a grid of points on the stage: 5 across the
// stage width, 3 deep from the front edge, each at floor, waist and head
// height (45 rays). A ray is blocked by the first thing it hits:
//   people in front (head sphere and torso cylinder), stage columns, the
//   underside of the stage roof, the LED screens, the technical booth and the
//   low wall and hedge between the tiers.
// Not included (yet): seat backs, the stage truss and lights, the terrace
// steps themselves. Row heights are estimates, so the result is an estimate.

import { type AudienceMode, eyeOf, type Person, personAt, personShape, type PersonShape, seatInFront, TALL_STATURE } from "./audience";
import { boothPrism, prismContains, type SectorPrism, walkwayParts } from "./layout/amphitheaterLayout";
import { ROOF_FASCIA, roofHalfWidthAt } from "./layout/scenery";
import type { Seat, Vec3, VenueConfig } from "./types";

export type Occluder = "person" | "tallPerson" | "column" | "roof" | "screen" | "booth" | "wall";
export type SightLevel = "clear" | "partial" | "restricted";

export interface SightResult {
  /** Share of rays that reach the stage, 0..1. */
  visible: number;
  level: SightLevel;
  /** Occluder that blocks the most rays, or null if nothing blocks. */
  mainReason: Occluder | null;
  /** Blocked rays per occluder (first hit along each ray). */
  blocked: Partial<Record<Occluder, number>>;
  rays: number;
}

/** Grid of the performance area: points across, rows deep, heights above the stage floor. */
const GRID_ACROSS = 5;
/** Depths behind the stage front edge, m (the front half of a 14 m deep stage). */
const GRID_DEPTHS = [1.5, 4.5, 7.5];
/** Floor (just above it), waist and head height of a standing performer, m (estimate). */
const GRID_HEIGHTS = [0.05, 1.0, 1.7];
/** Distance kept from the stage sides for the grid, m. */
const GRID_SIDE_MARGIN = 2;

/** Visible share at or above which a seat counts as clear, and as partial. */
export const CLEAR_FROM = 0.85;
export const PARTIAL_FROM = 0.5;

/** Step of the ray march through the booth and wall prisms, m. */
const MARCH_STEP = 0.25;

/** Points on the performance area the rays aim at. */
export function stageTargets(venue: VenueConfig): Vec3[] {
  const { position, width, height } = venue.stage;
  const [cx, , front] = position;
  const out: Vec3[] = [];
  for (let i = 0; i < GRID_ACROSS; i++) {
    const x = cx - width / 2 + GRID_SIDE_MARGIN + ((width - 2 * GRID_SIDE_MARGIN) * i) / (GRID_ACROSS - 1);
    for (const d of GRID_DEPTHS) for (const h of GRID_HEIGHTS) out.push([x, height + h, front - d]);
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
  people?: { shape: PersonShape; tall: boolean }[],
): SightResult {
  const eye = eyeOf(seats[index]);
  const targets = stageTargets(venue);
  const crowd = people ?? peopleBetween(venue, seats, index, mode);
  const blocked: Partial<Record<Occluder, number>> = {};
  let visible = 0;

  for (const t of targets) {
    const hit = firstHit(venue, eye, t, prepared, crowd);
    if (hit === null) visible++;
    else blocked[hit] = (blocked[hit] ?? 0) + 1;
  }
  let mainReason: Occluder | null = null;
  let most = 0;
  for (const [k, n] of Object.entries(blocked) as [Occluder, number][]) {
    if (n > most) {
      most = n;
      mainReason = k;
    }
  }
  const share = visible / targets.length;
  return { visible: share, level: levelOf(share), mainReason, blocked, rays: targets.length };
}

/**
 * People who can stand between a seat and the stage: everyone closer to the
 * stage than the viewer and not farther away than the stage itself. Pass the
 * precomputed crowd (`everyone[i]` = person on seat i) when checking many seats.
 */
export function peopleBetween(
  venue: VenueConfig,
  seats: Seat[],
  index: number,
  mode: AudienceMode,
  everyone?: Person[],
): { shape: PersonShape; tall: boolean }[] {
  if (mode === "empty") return [];
  const eye = eyeOf(seats[index]);
  const rEye = Math.hypot(eye[0], eye[2]);
  const { position, width } = venue.stage;
  const reach = Math.hypot(position[0] - eye[0], position[2] - eye[2]) + width / 2;
  const front = mode === "tall" ? seatInFront(seats, index) : null;
  const out: { shape: PersonShape; tall: boolean }[] = [];
  for (let i = 0; i < seats.length; i++) {
    if (i === index) continue; // the viewer's own seat is always empty
    const s = seats[i];
    if (Math.hypot(s.position[0], s.position[2]) >= rEye) continue;
    if (Math.hypot(s.position[0] - eye[0], s.position[2] - eye[2]) > reach) continue;
    const base = everyone?.[i] ?? personAt(s, i);
    const p = i === front ? { ...base, stature: TALL_STATURE, tall: true, lean: 0 } : base;
    out.push({ shape: personShape(s, p), tall: p.tall });
  }
  return out;
}

/** First occluder hit by the segment eye → target, or null. */
function firstHit(
  venue: VenueConfig,
  eye: Vec3,
  target: Vec3,
  occ: StaticOccluders,
  crowd: { shape: PersonShape; tall: boolean }[],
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
    const k: Occluder = p.tall ? "tallPerson" : "person";
    consider(raySphere(eye, d, p.shape.head, p.shape.headRadius), k);
    const tor = p.shape.torso;
    consider(rayVerticalCylinder(eye, d, tor.x, tor.z, tor.radius, tor.y0, tor.y1), k);
  }
  for (const c of occ.columns) consider(rayVerticalCylinder(eye, d, c.x, c.z, c.r, 0, c.top), "column");
  if (occ.roof) consider(rayRoof(venue, eye, d, occ.roof.y), "roof");
  for (const s of occ.screens) consider(rayRect(eye, d, s), "screen");
  for (const { prism, kind: k } of occ.prisms) consider(rayPrismMarch(eye, d, prism), k);
  return kind;
}

/** Ray (o + t·d) vs sphere: smallest t, or null. */
function raySphere(o: Vec3, d: Vec3, c: Vec3, r: number): number | null {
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
function rayVerticalCylinder(o: Vec3, d: Vec3, cx: number, cz: number, r: number, y0: number, y1: number): number | null {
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
function rayRoof(venue: VenueConfig, o: Vec3, d: Vec3, y: number): number | null {
  if (o[1] <= y || Math.abs(d[1]) < 1e-9) return null;
  const t = (y - o[1]) / d[1];
  const x = o[0] + t * d[0];
  const z = o[2] + t * d[2];
  const roof = venue.scenery!.stageRoof;
  if (z > roof.frontZ || z < roof.backZ || Math.abs(x) > roofHalfWidthAt(venue, z)) return null;
  return t;
}

/** Ray vs an upright rectangle (a screen with its frame). */
function rayRect(o: Vec3, d: Vec3, s: StaticOccluders["screens"][number]): number | null {
  const denom = d[0] * s.normal[0] + d[1] * s.normal[1] + d[2] * s.normal[2];
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((s.center[0] - o[0]) * s.normal[0] + (s.center[1] - o[1]) * s.normal[1] + (s.center[2] - o[2]) * s.normal[2]) / denom;
  const p: Vec3 = [o[0] + t * d[0] - s.center[0], o[1] + t * d[1] - s.center[1], o[2] + t * d[2] - s.center[2]];
  const u = p[0] * s.right[0] + p[1] * s.right[1] + p[2] * s.right[2];
  const v = p[1];
  return Math.abs(u) <= s.halfW && Math.abs(v) <= s.halfH ? t : null;
}

/** Ray vs a ring-slice solid, by marching along the ray (prisms are curved). */
function rayPrismMarch(o: Vec3, d: Vec3, p: SectorPrism): number | null {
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
