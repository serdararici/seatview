// Built geometry of an amphitheater venue, as plain numbers: terrace steps,
// aisle stairs and their stone end blocks, walkway with wall and hedge, apron,
// orchestra pit and booth. The viewer turns these into meshes; keeping the
// math here (no React / Three.js) makes it testable.
//
// Coordinates as in ../types.ts: meters and radians, origin = arc center,
// angle θ from +z toward +x, a point at (r, θ) is (r·sin θ, r·cos θ) on the ground.

import { rowAngleRange, rowFloorHeight, rowNumber, rowRadius } from "../generators/amphitheater";
import type { BlockConfig, TierConfig, Vec2, VenueConfig } from "../types";

/**
 * A ring slice (annular sector) between radii r0..r1 and angles a0..a1,
 * extruded from y = bottom to y = top. All built parts are solids that stand
 * on the ground (bottom = 0), so nothing can float.
 */
export interface SectorPrism {
  r0: number;
  r1: number;
  a0: number;
  a1: number;
  bottom: number;
  top: number;
  kind: "terrace" | "stairs" | "walkway" | "wall" | "hedge" | "booth";
}

/** Axis-aligned box on the ground plane. */
export interface GroundBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Height of the top face, in meters (the box starts at y = 0). */
  height: number;
}

/**
 * Stone block at the end of a row, next to an aisle stair, with the row
 * number painted on top. Position is the center of its footprint on the tread.
 */
export interface AisleEndBlock {
  x: number;
  z: number;
  /** Tread height the block stands on, in meters. */
  y: number;
  /** Arc angle of the block's position (the block is aligned with the row). */
  angle: number;
  rowNumber: number;
  blockId: string;
}

/** Size of an aisle end block: along the arc, radial, height (meters). */
export const END_BLOCK_SIZE: [number, number, number] = [0.3, 0.3, 0.42];
/** Aisles narrower than this get no end blocks, so they stay walkable (meters). */
const MIN_AISLE_FOR_BLOCKS = 0.9;

/** Index of a block's first row on its tier's row grid. */
export function tierRowOffset(tier: TierConfig, block: BlockConfig): number {
  return Math.round((block.firstRowRadius - tier.firstRowRadius) / tier.rowDepth);
}

/** Number of grid rows a tier needs to hold all of its blocks. */
export function tierRowCount(tier: TierConfig, blocks: BlockConfig[]): number {
  let rows = 0;
  for (const b of blocks) {
    if (b.tier === tier.id) rows = Math.max(rows, tierRowOffset(tier, b) + b.rows);
  }
  return rows;
}

/** Radius of a tier grid row (0-based), in meters. */
export function tierRowRadius(tier: TierConfig, row: number): number {
  return tier.firstRowRadius + row * tier.rowDepth;
}

/** Floor height of a tier grid row (0-based), in meters. */
export function tierRowFloor(tier: TierConfig, row: number): number {
  return tier.baseHeight + row * tier.rowRise;
}

/** Front (stage-side) edge radius of a tier's first row. */
export function tierFrontRadius(tier: TierConfig): number {
  return tier.firstRowRadius - tier.rowDepth / 2;
}

/** Back edge radius of a tier's last row. */
export function tierBackRadius(tier: TierConfig, blocks: BlockConfig[]): number {
  return tierRowRadius(tier, tierRowCount(tier, blocks) - 1) + tier.rowDepth / 2;
}

/** Radius of the outermost built edge (back of the last tier). */
export function outerBackRadius(venue: VenueConfig): number {
  const tiers = venue.structures.tiers;
  return tiers.length ? Math.max(...tiers.map((t) => tierBackRadius(t, venue.blocks))) : 0;
}

interface Zone {
  a0: number;
  a1: number;
  block: BlockConfig;
  /** Row index inside the block. */
  index: number;
}

/** Seat zones of one tier row with their blocks, sorted by angle. */
function zonesOf(tier: TierConfig, blocks: BlockConfig[], row: number): Zone[] {
  const zones: Zone[] = [];
  for (const b of blocks) {
    if (b.tier !== tier.id) continue;
    const i = row - tierRowOffset(tier, b);
    if (i < 0 || i >= b.rows) continue;
    // Sanity: the block's own row must match the tier grid (validated on load).
    if (Math.abs(rowRadius(b, i) - tierRowRadius(tier, row)) > 1e-6) continue;
    const [a0, a1] = rowAngleRange(b, i);
    zones.push({ a0, a1, block: b, index: i });
  }
  return zones.sort((p, q) => p.a0 - q.a0);
}

/**
 * Seat zones of one tier row: the angular ranges [a0, a1] of every block that
 * has a row on this grid row, sorted by angle.
 */
export function tierRowZones(tier: TierConfig, blocks: BlockConfig[], row: number): [number, number][] {
  return zonesOf(tier, blocks, row).map((z) => [z.a0, z.a1]);
}

/** Angular range [a0, a1] of a whole tier row including the side margins. */
export function tierRowExtent(tier: TierConfig, blocks: BlockConfig[], row: number): [number, number] | null {
  const zones = tierRowZones(tier, blocks, row);
  if (zones.length === 0) return null;
  const margin = tier.sideMargin / tierRowRadius(tier, row);
  return [zones[0][0] - margin, zones[zones.length - 1][1] + margin];
}

/** An aisle on one tier row: the seat zones left (smaller angle) and right of it. */
interface Aisle {
  tier: TierConfig;
  row: number;
  left: Zone;
  right: Zone;
}

interface TerraceBuild {
  prisms: SectorPrism[];
  aisles: Aisle[];
}

const buildCache = new WeakMap<VenueConfig, TerraceBuild>();

/**
 * Terrace steps, aisle stairs and the booth of every tier.
 *
 * Per grid row, the seat zones of the blocks are flat steps at the row's floor
 * height. The gaps between zones are aisles. An aisle holds a stair strip of at
 * most `tier.stairWidth`: two steps per row, the front half of the tread at
 * floor − rise/2 and the back half at floor, so climbing from row j−1 to j takes
 * two half-rise steps. A gap that is much wider than one stair (e.g. behind the
 * box seats, where the booth stands) gets a strip next to each block and flat
 * terrace in between. The ends of each row get a flat margin of sideMargin.
 * On the booth's rows its angle range is cut out of the flat terrace; the booth
 * prism fills that hole.
 */
function buildTerrace(venue: VenueConfig): TerraceBuild {
  const cached = buildCache.get(venue);
  if (cached) return cached;
  const prisms: SectorPrism[] = [];
  const aisles: Aisle[] = [];
  const booth = venue.structures.booth;

  for (const tier of venue.structures.tiers) {
    const rows = tierRowCount(tier, venue.blocks);
    for (let row = 0; row < rows; row++) {
      const r = tierRowRadius(tier, row);
      const floor = tierRowFloor(tier, row);
      const r0 = r - tier.rowDepth / 2;
      const r1 = r + tier.rowDepth / 2;
      const inBooth = booth !== undefined && booth.tier === tier.id && row >= booth.firstRow && row <= booth.lastRow;
      const cut: [number, number] | null = inBooth ? [-booth.halfAngle, booth.halfAngle] : null;

      const overlapsCut = (a0: number, a1: number) => cut !== null && a1 > cut[0] && a0 < cut[1];
      const flat = (a0: number, a1: number) => {
        if (a1 <= a0) return;
        if (cut && overlapsCut(a0, a1)) {
          // Keep only the parts outside the booth.
          if (a0 < cut[0]) prisms.push({ r0, r1, a0, a1: cut[0], bottom: 0, top: floor, kind: "terrace" });
          if (a1 > cut[1]) prisms.push({ r0, r1, a0: cut[1], a1, bottom: 0, top: floor, kind: "terrace" });
          return;
        }
        prisms.push({ r0, r1, a0, a1, bottom: 0, top: floor, kind: "terrace" });
      };
      const seats = (a0: number, a1: number) => {
        if (overlapsCut(a0, a1)) throw new Error(`Booth overlaps the seats of tier "${tier.id}" row ${row}.`);
        prisms.push({ r0, r1, a0, a1, bottom: 0, top: floor, kind: "terrace" });
      };
      const stairs = (a0: number, a1: number) => {
        if (a1 <= a0) return;
        if (overlapsCut(a0, a1)) throw new Error(`Booth overlaps an aisle stair of tier "${tier.id}" row ${row}.`);
        prisms.push({ r0, r1: r, a0, a1, bottom: 0, top: floor - tier.rowRise / 2, kind: "stairs" });
        prisms.push({ r0: r, r1, a0, a1, bottom: 0, top: floor, kind: "stairs" });
      };

      const zones = zonesOf(tier, venue.blocks, row);
      if (zones.length === 0) continue;
      const margin = tier.sideMargin / r;
      const stairAngle = tier.stairWidth / r;

      flat(zones[0].a0 - margin, zones[0].a0);
      zones.forEach((zone, z) => {
        seats(zone.a0, zone.a1);
        const next = zones[z + 1];
        if (!next) return;
        const g0 = zone.a1;
        const g1 = next.a0;
        const gap = g1 - g0;
        aisles.push({ tier, row, left: zone, right: next });
        if (gap <= stairAngle) {
          stairs(g0, g1);
        } else if (gap <= 3 * stairAngle) {
          // One stair strip in the middle of the aisle.
          const mid = (g0 + g1) / 2;
          flat(g0, mid - stairAngle / 2);
          stairs(mid - stairAngle / 2, mid + stairAngle / 2);
          flat(mid + stairAngle / 2, g1);
        } else {
          // Wide gap: a stair strip along each block edge.
          stairs(g0, g0 + stairAngle);
          flat(g0 + stairAngle, g1 - stairAngle);
          stairs(g1 - stairAngle, g1);
        }
      });
      const last = zones[zones.length - 1].a1;
      flat(last, last + margin);
    }
  }
  const build = { prisms, aisles };
  buildCache.set(venue, build);
  return build;
}

/** Terrace steps and aisle stairs of every tier (without the booth). */
export function terraceSteps(venue: VenueConfig): SectorPrism[] {
  return buildTerrace(venue).prisms;
}

/** The booth as a solid ring segment filling its hole in the terrace, or null. */
export function boothPrism(venue: VenueConfig): SectorPrism | null {
  const b = venue.structures.booth;
  if (!b) return null;
  const tier = venue.structures.tiers.find((t) => t.id === b.tier)!;
  return {
    r0: tierRowRadius(tier, b.firstRow) - tier.rowDepth / 2,
    r1: tierRowRadius(tier, b.lastRow) + tier.rowDepth / 2,
    a0: -b.halfAngle,
    a1: b.halfAngle,
    bottom: 0,
    top: b.roofHeight,
    kind: "booth",
  };
}

/**
 * Stone end blocks with painted row numbers at both ends of every aisle (the
 * gap between two seat zones on a row), right next to the outer seat. Each
 * block stands on the back half of the tread, which is at the row's floor
 * height whether the aisle there is stairs or flat terrace.
 */
export function aisleEndBlocks(venue: VenueConfig): AisleEndBlock[] {
  const out: AisleEndBlock[] = [];
  const [along] = END_BLOCK_SIZE;
  for (const s of buildTerrace(venue).aisles) {
    const r = tierRowRadius(s.tier, s.row);
    if ((s.right.a0 - s.left.a1) * r < MIN_AISLE_FOR_BLOCKS) continue;
    const rc = r + s.tier.rowDepth / 4; // middle of the back half of the tread
    const y = tierRowFloor(s.tier, s.row);
    const half = along / 2 / rc;
    const place = (angle: number, zone: Zone) =>
      out.push({
        x: rc * Math.sin(angle),
        z: rc * Math.cos(angle),
        y,
        angle,
        rowNumber: rowNumber(zone.block, zone.index),
        blockId: zone.block.id,
      });
    place(s.left.a1 + half, s.left);
    place(s.right.a0 - half, s.right);
  }
  return out;
}

/**
 * Walkway between the tiers: a flat slab from the lower tier's back edge, a
 * clipped hedge (when the venue has scenery data) and a low wall in front of
 * the upper tier's first row. All are solids from the ground up, side by side.
 * Returns [] when the venue has no walkway.
 */
export function walkwayParts(venue: VenueConfig): SectorPrism[] {
  const w = venue.structures.walkway;
  if (!w) return [];
  const lower = venue.structures.tiers.find((t) => t.id === w.lowerTier)!;
  const upper = venue.structures.tiers.find((t) => t.id === w.upperTier)!;
  const blocks = venue.blocks;
  const lowerLast = tierRowCount(lower, blocks) - 1;
  const e1 = tierRowExtent(lower, blocks, lowerLast);
  const e2 = tierRowExtent(upper, blocks, 0);
  if (!e1 || !e2) return [];
  const a0 = Math.min(e1[0], e2[0]);
  const a1 = Math.max(e1[1], e2[1]);

  const inner = tierBackRadius(lower, blocks);
  const outer = tierFrontRadius(upper);
  const wallInner = outer - w.wallThickness;
  const hedge = venue.scenery?.hedge;
  const hedgeInner = hedge ? wallInner - hedge.depth : wallInner;
  const parts: SectorPrism[] = [
    { r0: inner, r1: hedgeInner, a0, a1, bottom: 0, top: w.height, kind: "walkway" },
    {
      r0: wallInner,
      r1: outer,
      a0,
      a1,
      bottom: 0,
      top: upper.baseHeight + w.wallHeightAboveUpper,
      kind: "wall",
    },
  ];
  if (hedge) {
    parts.push({
      r0: hedgeInner,
      r1: wallInner,
      a0,
      a1,
      bottom: 0,
      top: upper.baseHeight + hedge.heightAboveUpper,
      kind: "hedge",
    });
  }
  return parts;
}

/** Arc segments per radian for outlines. */
const OUTLINE_STEPS_PER_RADIAN = 24;

/**
 * Outline [x, z] of the circle segment r <= radius on the audience side of the
 * line z = frontZ (winding is not guaranteed; the viewer does not depend on
 * it). Null if the circle does not reach past the line.
 */
export function segmentOutline(radius: number, frontZ: number): Vec2[] | null {
  if (frontZ >= radius) return null;
  // Half angle where the circle meets the line: r·cos α = frontZ.
  const alpha = Math.acos(Math.max(-1, frontZ / radius));
  const steps = Math.max(8, Math.ceil(2 * alpha * OUTLINE_STEPS_PER_RADIAN));
  const pts: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = -alpha + (2 * alpha * i) / steps;
    pts.push([radius * Math.sin(a), radius * Math.cos(a)]);
  }
  // The arc ends at z = frontZ on both sides; the closing edge runs along the line.
  return pts;
}

/** Z of the stage's front edge (the stage extends from there in -z). */
export function stageFrontZ(venue: VenueConfig): number {
  return venue.stage.position[2];
}

/** Stage footprint and height as a ground box. */
export function stageBox(venue: VenueConfig): GroundBox {
  const { width, depth, height, position } = venue.stage;
  return {
    minX: position[0] - width / 2,
    maxX: position[0] + width / 2,
    minZ: position[2] - depth,
    maxZ: position[2],
    height,
  };
}

/** Orchestra pit outline (pit floor at -depth), or null. */
export function pitOutline(venue: VenueConfig): Vec2[] | null {
  const pit = venue.structures.orchestraPit;
  return pit ? segmentOutline(pit.radius, stageFrontZ(venue)) : null;
}

/**
 * Flat apron: from the stage front edge out to the front edge of the first
 * terrace tier (the one closest to the arc center), minus the pit.
 */
export function apronOutline(venue: VenueConfig): Vec2[] | null {
  const tiers = venue.structures.tiers;
  if (tiers.length === 0) return null;
  const front = Math.min(...tiers.map(tierFrontRadius));
  return segmentOutline(front, stageFrontZ(venue));
}

/** True if (x, z) lies inside the ring slice of a prism. */
export function prismContains(p: SectorPrism, x: number, z: number): boolean {
  const r = Math.hypot(x, z);
  if (r < p.r0 || r > p.r1) return false;
  const a = Math.atan2(x, z);
  return a >= p.a0 && a <= p.a1;
}

/** All built prisms: terraces, stairs, walkway parts and booth. */
export function builtPrisms(venue: VenueConfig): SectorPrism[] {
  const booth = boothPrism(venue);
  return [...terraceSteps(venue), ...walkwayParts(venue), ...(booth ? [booth] : [])];
}

export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

/**
 * Sample points [x, y, z] on the outline of everything built (terrace and
 * walkway corners plus arc midpoints at their top height, stage corners,
 * flat-floor seat rows). Used to frame cameras on the real shape rather than
 * on a bounding box, which is much larger for an arc.
 */
export function venueOutlinePoints(venue: VenueConfig): [number, number, number][] {
  const pts: [number, number, number][] = [];
  for (const p of builtPrisms(venue)) {
    // Corners plus the arc middle: enough for arcs narrower than a half circle.
    for (const a of [p.a0, (p.a0 + p.a1) / 2, p.a1]) {
      for (const r of [p.r0, p.r1]) pts.push([r * Math.sin(a), p.top, r * Math.cos(a)]);
    }
  }
  const box = stageBox(venue);
  for (const x of [box.minX, box.maxX]) {
    for (const z of [box.minZ, box.maxZ]) pts.push([x, box.height, z], [x, 0, z]);
  }
  // Flat-floor blocks (no tier) are not covered by the terraces.
  for (const b of venue.blocks) {
    if (b.tier) continue;
    for (let i = 0; i < b.rows; i++) {
      const r = rowRadius(b, i);
      for (const a of rowAngleRange(b, i)) pts.push([r * Math.sin(a), rowFloorHeight(b, i), r * Math.cos(a)]);
    }
  }
  return pts;
}

/** Bounding box of venueOutlinePoints (min y is the ground, 0). */
export function venueBounds(venue: VenueConfig): Bounds {
  const min: [number, number, number] = [Infinity, 0, Infinity];
  const max: [number, number, number] = [-Infinity, 0, -Infinity];
  for (const [x, y, z] of venueOutlinePoints(venue)) {
    min[0] = Math.min(min[0], x);
    min[2] = Math.min(min[2], z);
    max[0] = Math.max(max[0], x);
    max[1] = Math.max(max[1], y);
    max[2] = Math.max(max[2], z);
  }
  return { min, max };
}
