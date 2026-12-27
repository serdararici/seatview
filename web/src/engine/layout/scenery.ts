// Surroundings of an amphitheater venue as plain numbers: terrain height,
// colonnade, scattered trees and city blocks, stage roof shape, and the
// highest surface at a point (used to keep camera moves clear of geometry).
// Everything is derived from `venue.scenery` (estimated data in the JSON) and
// is deterministic: the same JSON always gives the same trees and buildings.
//
// Coordinates as in ../types.ts: meters and radians, origin = arc center.

import type { ScatterArea, VenueConfig } from "../types";
import {
  builtPrisms,
  outerBackRadius,
  prismContains,
  type SectorPrism,
  stageBox,
  tierBackRadius,
  tierRowCount,
  tierRowExtent,
} from "./amphitheaterLayout";

/** Small fast deterministic PRNG (mulberry32); returns numbers in [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * Height of the natural ground (not the built venue) at (x, z), in meters.
 * Inside the venue's outer radius it is 0 (the terraces stand on it). Behind
 * the top row the venue sits in a hillside: a plateau at plateauHeight out to
 * plateauRadius, then the hill falls back to 0 over `falloff` meters. The hill
 * only spans ±hillHalfAngle around the audience direction (+z).
 */
export function terrainHeightAt(venue: VenueConfig, x: number, z: number): number {
  const t = venue.scenery?.terrain;
  if (!t) return 0;
  const r = Math.hypot(x, z);
  const rb = outerBackRadius(venue);
  if (r < rb) return 0;
  const a = Math.abs(Math.atan2(x, z));
  const angular = 1 - smoothstep(t.hillHalfAngle, t.hillHalfAngle + 0.35, a);
  const radial = 1 - smoothstep(t.plateauRadius, t.plateauRadius + t.falloff, r);
  return t.plateauHeight * angular * radial;
}

/** What the ground at (x, z) is made of, for coloring the terrain. */
export type GroundKind = "paving" | "road" | "grass";

export function groundKindAt(venue: VenueConfig, x: number, z: number): GroundKind {
  const t = venue.scenery?.terrain;
  if (!t) return "grass";
  const r = Math.hypot(x, z);
  const a = Math.abs(Math.atan2(x, z));
  const rb = outerBackRadius(venue);
  if (a < t.hillHalfAngle + 0.1) {
    if (r >= rb && r <= t.plateauRadius) return "paving";
    if (r > t.plateauRadius && r <= t.plateauRadius + 9) return "road";
  }
  return "grass";
}

export interface Colonnade {
  /** Ring slice of the whole colonnade footprint. */
  r0: number;
  r1: number;
  a0: number;
  a1: number;
  /** Ground (plateau) height it stands on, and roof bottom/top heights. */
  base: number;
  roofBottom: number;
  roofTop: number;
  /** Square piers: center [x, z] and facing angle. */
  piers: { x: number; z: number; angle: number }[];
  /** Lamps under the roof: [x, y, z]. */
  lamps: [number, number, number][];
}

/** Thickness of the colonnade's flat roof slab, in meters. */
const COLONNADE_ROOF = 0.55;

const colonnadeCache = new WeakMap<VenueConfig, Colonnade | null>();

export function colonnade(venue: VenueConfig): Colonnade | null {
  if (colonnadeCache.has(venue)) return colonnadeCache.get(venue)!;
  const result = buildColonnade(venue);
  colonnadeCache.set(venue, result);
  return result;
}

function buildColonnade(venue: VenueConfig): Colonnade | null {
  const c = venue.scenery?.colonnade;
  if (!c) return null;
  const tier = venue.structures.tiers.find((t) => t.id === c.tier)!;
  const lastRow = tierRowCount(tier, venue.blocks) - 1;
  const extent = tierRowExtent(tier, venue.blocks, lastRow);
  if (!extent) return null;
  const r0 = tierBackRadius(tier, venue.blocks) + c.offset;
  const r1 = r0 + c.depth;
  const base = terrainHeightAt(venue, 0, (r0 + r1) / 2);
  const roofBottom = base + c.height;
  // Piers along the front and back edges, evenly spaced over the arc.
  const piers: Colonnade["piers"] = [];
  const lamps: Colonnade["lamps"] = [];
  for (const [rr, withLamps] of [
    [r0 + c.pierSize / 2, true],
    [r1 - c.pierSize / 2, false],
  ] as const) {
    const n = Math.max(2, Math.round(((extent[1] - extent[0]) * rr) / c.pierSpacing) + 1);
    for (let i = 0; i < n; i++) {
      const angle = extent[0] + ((extent[1] - extent[0]) * i) / (n - 1);
      piers.push({ x: rr * Math.sin(angle), z: rr * Math.cos(angle), angle });
      if (withLamps && i < n - 1 && i % 2 === 0) {
        // A lamp in the middle of every other bay, just under the roof.
        const la = angle + (extent[1] - extent[0]) / (n - 1) / 2;
        const lr = (r0 + r1) / 2;
        lamps.push([lr * Math.sin(la), roofBottom - 0.35, lr * Math.cos(la)]);
      }
    }
  }
  return { r0, r1, a0: extent[0], a1: extent[1], base, roofBottom, roofTop: roofBottom + COLONNADE_ROOF, piers, lamps };
}

/** Spacing of the street lamps along the road behind the plateau, in meters. */
const LAMP_SPACING = 14;

/**
 * Street lamps along the inner edge of the road that runs behind the paved
 * plateau (same angular range as the hillside). Ground points [x, y, z].
 */
export function roadLamps(venue: VenueConfig): [number, number, number][] {
  const t = venue.scenery?.terrain;
  if (!t) return [];
  const r = t.plateauRadius + 0.8;
  const span = 2 * t.hillHalfAngle;
  const n = Math.max(2, Math.floor((span * r) / LAMP_SPACING) + 1);
  return Array.from({ length: n }, (_, i) => {
    const a = -t.hillHalfAngle + (span * i) / (n - 1);
    const x = r * Math.sin(a);
    const z = r * Math.cos(a);
    return [x, terrainHeightAt(venue, x, z), z] as [number, number, number];
  });
}

/** A scattered instance: position on the ground, size and a random value. */
export interface ScatterItem {
  x: number;
  y: number;
  z: number;
  /** Uniform scale or height, depending on what is scattered. */
  size: number;
  /** Second size (e.g. footprint) and rotation. */
  size2: number;
  rotation: number;
  /** Random value in [0, 1) for color variation. */
  tint: number;
}

/** Uniformly spread points in a ring sector (area-correct radius sampling). */
function scatter(area: ScatterArea, accept: (x: number, z: number) => boolean, make: (r: () => number) => [number, number, number]) {
  const random = rng(area.seed);
  const out: { x: number; z: number; s: [number, number, number]; tint: number }[] = [];
  let attempts = 0;
  while (out.length < area.count && attempts < area.count * 20) {
    attempts++;
    const a = area.angleMin + (area.angleMax - area.angleMin) * random();
    const r = Math.sqrt(area.radiusMin ** 2 + (area.radiusMax ** 2 - area.radiusMin ** 2) * random());
    const x = r * Math.sin(a);
    const z = r * Math.cos(a);
    const s = make(random);
    const tint = random();
    if (!accept(x, z)) continue;
    out.push({ x, z, s, tint });
  }
  return out;
}

/** Margin kept free around built structures when placing trees, in meters. */
const TREE_CLEARANCE = 3;

/**
 * Trees from the venue's tree areas, kept off everything built (terraces,
 * stage, roof, colonnade, paved plateau and road). Size = tree height.
 */
export function treeInstances(venue: VenueConfig): ScatterItem[] {
  const s = venue.scenery;
  if (!s) return [];
  const blocked = obstacleTest(venue, TREE_CLEARANCE);
  const items: ScatterItem[] = [];
  for (const area of s.trees) {
    for (const p of scatter(area, (x, z) => !blocked(x, z) && groundKindAt(venue, x, z) === "grass", (r) => [
      7 + r() * 9, // height 7-16 m
      0.75 + r() * 0.5, // crown width factor
      r() * Math.PI * 2,
    ])) {
      items.push({ x: p.x, y: terrainHeightAt(venue, p.x, p.z), z: p.z, size: p.s[0], size2: p.s[1], rotation: p.s[2], tint: p.tint });
    }
  }
  return items;
}

/** City blocks: size = height, size2 = footprint width, rotated to face the venue. */
export function cityBuildings(venue: VenueConfig): ScatterItem[] {
  const s = venue.scenery;
  if (!s) return [];
  const items: ScatterItem[] = [];
  for (const area of s.city) {
    // Mostly low blocks (10-22 m) with a few taller ones up to ~40 m.
    for (const p of scatter(area, () => true, (r) => [10 + r() ** 3 * 30, 14 + r() * 20, r()])) {
      items.push({
        x: p.x,
        y: terrainHeightAt(venue, p.x, p.z),
        z: p.z,
        size: p.s[0],
        size2: p.s[1],
        // Face the arc center, with a little jitter.
        rotation: Math.atan2(p.x, p.z) + (p.s[2] - 0.5) * 0.4,
        tint: p.tint,
      });
    }
  }
  return items;
}

/** Returns a test that is true where something built stands within `margin` meters. */
function obstacleTest(venue: VenueConfig, margin: number): (x: number, z: number) => boolean {
  const s = venue.scenery;
  const rb = outerBackRadius(venue);
  const roof = s?.stageRoof;
  const col = colonnade(venue);
  const stage = stageBox(venue);
  return (x, z) => {
    const r = Math.hypot(x, z);
    const a = Math.abs(Math.atan2(x, z));
    // The seating bowl: everything inside the outer radius on the audience side.
    if (r < rb + margin && a < Math.PI / 2 + 0.15) return true;
    if (x > stage.minX - margin && x < stage.maxX + margin && z > stage.minZ - margin && z < stage.maxZ + margin) return true;
    if (roof) {
      const half = Math.max(roof.frontWidth, roof.backWidth) / 2 + margin;
      if (Math.abs(x) < half && z < roof.frontZ + margin && z > roof.backZ - margin) return true;
    }
    if (col && r > col.r0 - margin && r < col.r1 + margin && Math.atan2(x, z) > col.a0 - 0.05 && Math.atan2(x, z) < col.a1 + 0.05) {
      return true;
    }
    return false;
  };
}

/** Half width of the stage roof's footprint at depth z (it widens toward the back). */
export function roofHalfWidthAt(venue: VenueConfig, z: number): number {
  const roof = venue.scenery!.stageRoof;
  const t = (roof.frontZ - z) / (roof.frontZ - roof.backZ);
  return (roof.frontWidth + (roof.backWidth - roof.frontWidth) * Math.min(1, Math.max(0, t))) / 2;
}

/** Depth of the stage roof's edge band (fascia) below the eaves, in meters. */
export const ROOF_FASCIA = 0.6;

/**
 * Height of the lowest overhead surface at (x, z): the underside of the stage
 * roof inside its footprint, Infinity elsewhere. Cameras under the roof must
 * stay below this.
 */
export function ceilingHeightAt(venue: VenueConfig, x: number, z: number): number {
  const roof = venue.scenery?.stageRoof;
  if (roof && z <= roof.frontZ && z >= roof.backZ && Math.abs(x) <= roofHalfWidthAt(venue, z)) {
    return roof.eaveHeight - ROOF_FASCIA;
  }
  return Infinity;
}

const prismCache = new WeakMap<VenueConfig, SectorPrism[]>();

/**
 * Highest solid surface standing on the ground at (x, z): built prisms, stage,
 * colonnade roof and terrain. The stage roof is not included: it is overhead
 * (see ceilingHeightAt) and seats stand under its front edge. Seats and people
 * are not included either; callers add their own clearance.
 */
export function surfaceHeightAt(venue: VenueConfig, x: number, z: number): number {
  let prisms = prismCache.get(venue);
  if (!prisms) {
    prisms = builtPrisms(venue);
    prismCache.set(venue, prisms);
  }
  let h = terrainHeightAt(venue, x, z);
  for (const p of prisms) if (p.top > h && prismContains(p, x, z)) h = p.top;
  const stage = stageBox(venue);
  if (x >= stage.minX && x <= stage.maxX && z >= stage.minZ && z <= stage.maxZ) h = Math.max(h, stage.height);
  const col = colonnade(venue);
  if (col) {
    const r = Math.hypot(x, z);
    const a = Math.atan2(x, z);
    if (r >= col.r0 && r <= col.r1 && a >= col.a0 && a <= col.a1) h = Math.max(h, col.roofTop);
  }
  return h;
}
