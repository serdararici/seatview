// Loads and validates venue JSON files from the repo-level `venues/` folder.
// Server-side only (uses Node's fs). No external validation library on purpose.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { rowRadius, seatsInRow } from "./generators/amphitheater";
import { tierRowCount } from "./layout/amphitheaterLayout";
import type {
  AboutConfig,
  AppearanceConfig,
  BlockConfig,
  ScatterArea,
  SceneryConfig,
  StageConfig,
  StructuresConfig,
  TierConfig,
  Vec2,
  Vec3,
  VenueConfig,
  VenueFact,
} from "./types";
import { GEAR_KINDS, PERFORMER_ROLES } from "./types";

const VENUE_TYPES = ["amphitheater", "cinema", "train"] as const;
const DATA_STATUSES = ["sample", "verified"] as const;

// Slugs become file names, so only allow a safe character set (no path traversal).
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Folder holding the venue JSON files. The Next.js app runs with cwd = web/. */
function venuesDir(): string {
  return path.resolve(process.cwd(), "..", "venues");
}

/** Thrown when no JSON file exists for a (well-formed or malformed) slug. */
export class VenueNotFoundError extends Error {}

/** Slugs of all venue JSON files, e.g. ["harbiye-acikhava"]. */
export function listVenueSlugs(): string[] {
  return readdirSync(venuesDir())
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length))
    .filter((slug) => SLUG_PATTERN.test(slug))
    .sort();
}

/** Reads `venues/<slug>.json` and returns the validated venue. */
export function loadVenue(slug: string): VenueConfig {
  if (!SLUG_PATTERN.test(slug)) {
    throw new VenueNotFoundError(`Invalid venue slug "${slug}": use lowercase letters, digits and hyphens.`);
  }
  const file = path.join(venuesDir(), `${slug}.json`);

  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new VenueNotFoundError(`Venue "${slug}" not found (expected file: ${file}).`);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new Error(`Venue "${slug}": invalid JSON (${(e as Error).message}).`);
  }

  const venue = parseVenue(raw, slug);
  if (venue.id !== slug) {
    throw new Error(`Venue "${slug}": "id" is "${venue.id}" but must match the file name.`);
  }
  return venue;
}

/** Validates already-parsed JSON. Pure function, easy to unit test. */
export function parseVenue(raw: unknown, label = "venue"): VenueConfig {
  const v = asObject(raw, label);
  const type = oneOf(v.type, VENUE_TYPES, `${label}.type`);
  const dataStatus = oneOf(v.dataStatus, DATA_STATUSES, `${label}.dataStatus`);

  if (!Array.isArray(v.blocks) || v.blocks.length === 0) {
    throw new Error(`${label}.blocks must be a non-empty array.`);
  }
  const blocks = v.blocks.map((b, i) => parseBlock(b, `${label}.blocks[${i}]`));
  uniqueIds(blocks, `${label}.blocks`);

  const structures = parseStructures(v.structures, `${label}.structures`);
  checkBlocksOnTiers(blocks, structures, label);

  const venue: VenueConfig = {
    id: str(v.id, `${label}.id`),
    name: str(v.name, `${label}.name`),
    city: str(v.city, `${label}.city`),
    type,
    stage: parseStage(v.stage, `${label}.stage`),
    blocks,
    structures,
    appearance: parseAppearance(v.appearance, `${label}.appearance`),
    dataStatus,
  };
  if (v.scenery !== undefined) venue.scenery = parseScenery(v.scenery, `${label}.scenery`, structures);
  if (v.shortName !== undefined) venue.shortName = str(v.shortName, `${label}.shortName`);
  if (v.mapQuery !== undefined) venue.mapQuery = str(v.mapQuery, `${label}.mapQuery`);
  if (v.about !== undefined) venue.about = parseAbout(v.about, `${label}.about`);
  if (v.notes !== undefined) venue.notes = str(v.notes, `${label}.notes`);
  return venue;
}

const ABOUT_FACTS = ["opened", "address", "transit"] as const;

function parseAbout(raw: unknown, label: string): AboutConfig {
  const a = asObject(raw, label);
  // An unknown key is most likely a typo and would silently not be shown.
  for (const key of Object.keys(a)) oneOf(key, ABOUT_FACTS, `${label} key "${key}"`);
  const about: AboutConfig = {};
  for (const key of ABOUT_FACTS) {
    if (a[key] !== undefined) about[key] = parseFact(a[key], `${label}.${key}`);
  }
  return about;
}

function parseFact(raw: unknown, label: string): VenueFact {
  const f = asObject(raw, label);
  const source = str(f.source, `${label}.source`);
  if (!/^https:\/\//.test(source) || !URL.canParse(source)) throw new Error(`${label}.source must be an https:// address.`);
  return { value: str(f.value, `${label}.value`), source };
}

function parseStage(raw: unknown, label: string): StageConfig {
  const s = asObject(raw, label);
  return {
    width: positive(s.width, `${label}.width`),
    depth: positive(s.depth, `${label}.depth`),
    height: nonNegative(s.height, `${label}.height`),
    position: vec3(s.position, `${label}.position`),
  };
}

function parseBlock(raw: unknown, label: string): BlockConfig {
  const b = asObject(raw, label);
  const block: BlockConfig = {
    id: str(b.id, `${label}.id`),
    label: str(b.label, `${label}.label`),
    firstRowNumber: positiveInt(b.firstRowNumber, `${label}.firstRowNumber`),
    rows: positiveInt(b.rows, `${label}.rows`),
    firstRowSeats: positiveInt(b.firstRowSeats, `${label}.firstRowSeats`),
    lastRowSeats: positiveInt(b.lastRowSeats, `${label}.lastRowSeats`),
    seatSpacing: positive(b.seatSpacing, `${label}.seatSpacing`),
    firstRowRadius: positive(b.firstRowRadius, `${label}.firstRowRadius`),
    rowDepth: positive(b.rowDepth, `${label}.rowDepth`),
    rowRise: nonNegative(b.rowRise, `${label}.rowRise`),
    baseHeight: nonNegative(b.baseHeight, `${label}.baseHeight`),
    centerAngle: finite(b.centerAngle, `${label}.centerAngle`),
  };
  if (b.tier !== undefined) block.tier = str(b.tier, `${label}.tier`);
  if (b.seatsPerRow !== undefined) {
    if (!Array.isArray(b.seatsPerRow) || b.seatsPerRow.length !== block.rows) {
      throw new Error(`${label}.seatsPerRow must be an array with one entry per row (${block.rows}).`);
    }
    block.seatsPerRow = b.seatsPerRow.map((n, i) => positiveInt(n, `${label}.seatsPerRow[${i}]`));
  }
  if (Math.abs(block.centerAngle) >= Math.PI / 2) {
    throw new Error(`${label}.centerAngle must be between -PI/2 and PI/2.`);
  }
  // Every row must fit in less than half a circle (seat 1 stays on the +x side).
  for (let i = 0; i < block.rows; i++) {
    const n = seatsInRow(block, i);
    const span = (n * block.seatSpacing) / rowRadius(block, i);
    if (span >= Math.PI) {
      throw new Error(`${label}: row ${i + 1} (${n} seats) spans more than half a circle.`);
    }
  }
  return block;
}

function parseStructures(raw: unknown, label: string): StructuresConfig {
  const s = asObject(raw, label);
  if (!Array.isArray(s.tiers)) throw new Error(`${label}.tiers must be an array.`);
  const tiers = s.tiers.map((t, i) => parseTier(t, `${label}.tiers[${i}]`));
  uniqueIds(tiers, `${label}.tiers`);
  const structures: StructuresConfig = { tiers };

  if (s.walkway !== undefined) {
    const w = asObject(s.walkway, `${label}.walkway`);
    structures.walkway = {
      lowerTier: tierRef(w.lowerTier, tiers, `${label}.walkway.lowerTier`),
      upperTier: tierRef(w.upperTier, tiers, `${label}.walkway.upperTier`),
      height: positive(w.height, `${label}.walkway.height`),
      wallThickness: positive(w.wallThickness, `${label}.walkway.wallThickness`),
      wallHeightAboveUpper: nonNegative(w.wallHeightAboveUpper, `${label}.walkway.wallHeightAboveUpper`),
    };
  }
  if (s.orchestraPit !== undefined) {
    const p = asObject(s.orchestraPit, `${label}.orchestraPit`);
    structures.orchestraPit = {
      radius: positive(p.radius, `${label}.orchestraPit.radius`),
      depth: positive(p.depth, `${label}.orchestraPit.depth`),
    };
  }
  if (s.booth !== undefined) {
    const b = asObject(s.booth, `${label}.booth`);
    structures.booth = {
      tier: tierRef(b.tier, tiers, `${label}.booth.tier`),
      firstRow: nonNegativeInt(b.firstRow, `${label}.booth.firstRow`),
      lastRow: nonNegativeInt(b.lastRow, `${label}.booth.lastRow`),
      halfAngle: positive(b.halfAngle, `${label}.booth.halfAngle`),
      roofHeight: positive(b.roofHeight, `${label}.booth.roofHeight`),
    };
    if (structures.booth.lastRow < structures.booth.firstRow) {
      throw new Error(`${label}.booth.lastRow must not be before firstRow.`);
    }
  }
  return structures;
}

/** Bright blue plastic shells: the default when a venue gives no seat color. */
export const DEFAULT_SEAT_COLOR = "#1f5ad6";

function parseAppearance(raw: unknown, label: string): AppearanceConfig {
  if (raw === undefined) return { seatColor: DEFAULT_SEAT_COLOR };
  const a = asObject(raw, label);
  return { seatColor: a.seatColor === undefined ? DEFAULT_SEAT_COLOR : hexColor(a.seatColor, `${label}.seatColor`) };
}

function parseScenery(raw: unknown, label: string, structures: StructuresConfig): SceneryConfig {
  const s = asObject(raw, label);
  const roof = asObject(s.stageRoof, `${label}.stageRoof`);
  const cols = asObject(s.columns, `${label}.columns`);
  const truss = asObject(s.truss, `${label}.truss`);
  const wall = asObject(s.backWall, `${label}.backWall`);
  const col = asObject(s.colonnade, `${label}.colonnade`);
  const hedge = asObject(s.hedge, `${label}.hedge`);
  const terrain = asObject(s.terrain, `${label}.terrain`);
  const sun = asObject(s.sun, `${label}.sun`);
  const scenery: SceneryConfig = {
    stageRoof: {
      frontZ: finite(roof.frontZ, `${label}.stageRoof.frontZ`),
      backZ: finite(roof.backZ, `${label}.stageRoof.backZ`),
      frontWidth: positive(roof.frontWidth, `${label}.stageRoof.frontWidth`),
      backWidth: positive(roof.backWidth, `${label}.stageRoof.backWidth`),
      eaveHeight: positive(roof.eaveHeight, `${label}.stageRoof.eaveHeight`),
      ridgeHeight: positive(roof.ridgeHeight, `${label}.stageRoof.ridgeHeight`),
      ridgeInset: nonNegative(roof.ridgeInset, `${label}.stageRoof.ridgeInset`),
      color: hexColor(roof.color, `${label}.stageRoof.color`),
    },
    columns: {
      radius: positive(cols.radius, `${label}.columns.radius`),
      positions: list(cols.positions, `${label}.columns.positions`, vec2),
    },
    truss: {
      z: finite(truss.z, `${label}.truss.z`),
      height: positive(truss.height, `${label}.truss.height`),
      width: positive(truss.width, `${label}.truss.width`),
      size: positive(truss.size, `${label}.truss.size`),
      lights: nonNegativeInt(truss.lights, `${label}.truss.lights`),
    },
    backWall: {
      z: finite(wall.z, `${label}.backWall.z`),
      width: positive(wall.width, `${label}.backWall.width`),
      height: positive(wall.height, `${label}.backWall.height`),
      thickness: positive(wall.thickness, `${label}.backWall.thickness`),
    },
    screens: list(s.screens, `${label}.screens`, (x, l) => {
      const o = asObject(x, l);
      return {
        center: vec3(o.center, `${l}.center`),
        width: positive(o.width, `${l}.width`),
        height: positive(o.height, `${l}.height`),
        yaw: finite(o.yaw, `${l}.yaw`),
      };
    }),
    performers: list(s.performers, `${label}.performers`, (x, l) => {
      const o = asObject(x, l);
      return { position: vec2(o.position, `${l}.position`), yaw: finite(o.yaw, `${l}.yaw`), role: oneOf(o.role, PERFORMER_ROLES, `${l}.role`) };
    }),
    stageGear: list(s.stageGear, `${label}.stageGear`, (x, l) => {
      const o = asObject(x, l);
      return {
        kind: oneOf(o.kind, GEAR_KINDS, `${l}.kind`),
        position: vec2(o.position, `${l}.position`),
        yaw: finite(o.yaw, `${l}.yaw`),
        up: nonNegative(o.up, `${l}.up`),
      };
    }),
    colonnade: {
      tier: tierRef(col.tier, structures.tiers, `${label}.colonnade.tier`),
      offset: nonNegative(col.offset, `${label}.colonnade.offset`),
      depth: positive(col.depth, `${label}.colonnade.depth`),
      height: positive(col.height, `${label}.colonnade.height`),
      pierSpacing: positive(col.pierSpacing, `${label}.colonnade.pierSpacing`),
      pierSize: positive(col.pierSize, `${label}.colonnade.pierSize`),
    },
    hedge: {
      depth: positive(hedge.depth, `${label}.hedge.depth`),
      heightAboveUpper: finite(hedge.heightAboveUpper, `${label}.hedge.heightAboveUpper`),
    },
    terrain: {
      plateauHeight: nonNegative(terrain.plateauHeight, `${label}.terrain.plateauHeight`),
      plateauRadius: positive(terrain.plateauRadius, `${label}.terrain.plateauRadius`),
      hillHalfAngle: positive(terrain.hillHalfAngle, `${label}.terrain.hillHalfAngle`),
      falloff: positive(terrain.falloff, `${label}.terrain.falloff`),
    },
    trees: list(s.trees, `${label}.trees`, scatterArea),
    city: list(s.city, `${label}.city`, scatterArea),
    sun: {
      azimuth: finite(sun.azimuth, `${label}.sun.azimuth`),
      elevation: positive(sun.elevation, `${label}.sun.elevation`),
    },
  };
  return scenery;
}

function scatterArea(raw: unknown, label: string): ScatterArea {
  const a = asObject(raw, label);
  const area: ScatterArea = {
    angleMin: finite(a.angleMin, `${label}.angleMin`),
    angleMax: finite(a.angleMax, `${label}.angleMax`),
    radiusMin: positive(a.radiusMin, `${label}.radiusMin`),
    radiusMax: positive(a.radiusMax, `${label}.radiusMax`),
    count: nonNegativeInt(a.count, `${label}.count`),
    seed: nonNegativeInt(a.seed, `${label}.seed`),
  };
  if (area.angleMax <= area.angleMin || area.radiusMax <= area.radiusMin) {
    throw new Error(`${label}: angleMax/radiusMax must be greater than angleMin/radiusMin.`);
  }
  return area;
}

function list<T>(x: unknown, label: string, item: (v: unknown, label: string) => T): T[] {
  if (!Array.isArray(x)) throw new Error(`${label} must be an array.`);
  return x.map((v, i) => item(v, `${label}[${i}]`));
}

function hexColor(x: unknown, label: string): string {
  if (typeof x !== "string" || !/^#[0-9a-fA-F]{6}$/.test(x)) throw new Error(`${label} must be a color like "#1f5ad6".`);
  return x;
}

function nonNegativeInt(x: unknown, label: string): number {
  const n = nonNegative(x, label);
  if (!Number.isInteger(n)) throw new Error(`${label} must be a whole number.`);
  return n;
}

function parseTier(raw: unknown, label: string): TierConfig {
  const t = asObject(raw, label);
  return {
    id: str(t.id, `${label}.id`),
    firstRowRadius: positive(t.firstRowRadius, `${label}.firstRowRadius`),
    rowDepth: positive(t.rowDepth, `${label}.rowDepth`),
    rowRise: positive(t.rowRise, `${label}.rowRise`),
    baseHeight: nonNegative(t.baseHeight, `${label}.baseHeight`),
    sideMargin: nonNegative(t.sideMargin, `${label}.sideMargin`),
    stairWidth: positive(t.stairWidth, `${label}.stairWidth`),
  };
}

/** Tolerance (m) when comparing block rows with the tier grid. */
const GRID_EPS = 1e-6;

/**
 * Each block on a tier must sit on the tier's row grid: same row depth and
 * rise, first row k rows behind the tier's first row, and the matching floor
 * height. This is what makes the slope continuous across blocks.
 */
function checkBlocksOnTiers(blocks: BlockConfig[], structures: StructuresConfig, label: string) {
  for (const b of blocks) {
    if (b.tier === undefined) continue;
    const where = `${label}.blocks["${b.id}"]`;
    const tier = structures.tiers.find((t) => t.id === b.tier);
    if (!tier) throw new Error(`${where}.tier "${b.tier}" is not defined in structures.tiers.`);
    if (Math.abs(b.rowDepth - tier.rowDepth) > GRID_EPS || Math.abs(b.rowRise - tier.rowRise) > GRID_EPS) {
      throw new Error(`${where}: rowDepth and rowRise must equal those of tier "${tier.id}".`);
    }
    const k = (b.firstRowRadius - tier.firstRowRadius) / tier.rowDepth;
    if (k < -GRID_EPS || Math.abs(k - Math.round(k)) > GRID_EPS) {
      throw new Error(`${where}: firstRowRadius is not on the row grid of tier "${tier.id}".`);
    }
    const expectedBase = tier.baseHeight + Math.round(k) * tier.rowRise;
    if (Math.abs(b.baseHeight - expectedBase) > GRID_EPS) {
      throw new Error(`${where}: baseHeight must be ${expectedBase.toFixed(3)} to continue tier "${tier.id}".`);
    }
  }

  const w = structures.walkway;
  if (w) {
    const lower = structures.tiers.find((t) => t.id === w.lowerTier)!;
    const upper = structures.tiers.find((t) => t.id === w.upperTier)!;
    const lowerRows = tierRowCount(lower, blocks);
    const lastLowerFloor = lower.baseHeight + (lowerRows - 1) * lower.rowRise;
    if (w.height < lastLowerFloor) {
      throw new Error(`${label}.structures.walkway.height must not be below the last lower row (${lastLowerFloor}).`);
    }
    if (upper.baseHeight <= w.height) {
      throw new Error(`${label}.structures.tiers["${upper.id}"].baseHeight must be above the walkway.`);
    }
    const lowerBack = lower.firstRowRadius + (lowerRows - 0.5) * lower.rowDepth;
    const upperFront = upper.firstRowRadius - upper.rowDepth / 2;
    if (upperFront - lowerBack <= w.wallThickness) {
      throw new Error(`${label}.structures.walkway: no room between the tiers for the walkway.`);
    }
  }
}

function uniqueIds(items: { id: string }[], label: string) {
  const ids = new Set<string>();
  for (const it of items) {
    if (ids.has(it.id)) throw new Error(`${label}: duplicate id "${it.id}".`);
    ids.add(it.id);
  }
}

function tierRef(x: unknown, tiers: TierConfig[], label: string): string {
  const id = str(x, label);
  if (!tiers.some((t) => t.id === id)) throw new Error(`${label} "${id}" is not defined in structures.tiers.`);
  return id;
}

// --- small validation helpers; each throws an error naming the offending field ---

function asObject(x: unknown, label: string): Record<string, unknown> {
  if (typeof x !== "object" || x === null || Array.isArray(x)) {
    throw new Error(`${label} must be an object.`);
  }
  return x as Record<string, unknown>;
}

function str(x: unknown, label: string): string {
  if (typeof x !== "string" || x.trim() === "") throw new Error(`${label} must be a non-empty string.`);
  return x;
}

function finite(x: unknown, label: string): number {
  if (typeof x !== "number" || !Number.isFinite(x)) throw new Error(`${label} must be a finite number.`);
  return x;
}

function positive(x: unknown, label: string): number {
  const n = finite(x, label);
  if (n <= 0) throw new Error(`${label} must be greater than 0.`);
  return n;
}

function nonNegative(x: unknown, label: string): number {
  const n = finite(x, label);
  if (n < 0) throw new Error(`${label} must not be negative.`);
  return n;
}

function positiveInt(x: unknown, label: string): number {
  const n = positive(x, label);
  if (!Number.isInteger(n)) throw new Error(`${label} must be a whole number.`);
  return n;
}

function vec3(x: unknown, label: string): Vec3 {
  if (!Array.isArray(x) || x.length !== 3) throw new Error(`${label} must be an array [x, y, z].`);
  return [finite(x[0], `${label}[0]`), finite(x[1], `${label}[1]`), finite(x[2], `${label}[2]`)];
}

function vec2(x: unknown, label: string): Vec2 {
  if (!Array.isArray(x) || x.length !== 2) throw new Error(`${label} must be an array [x, z].`);
  return [finite(x[0], `${label}[0]`), finite(x[1], `${label}[1]`)];
}

function oneOf<T extends string>(x: unknown, allowed: readonly T[], label: string): T {
  if (typeof x !== "string" || !(allowed as readonly string[]).includes(x)) {
    throw new Error(`${label} must be one of: ${allowed.join(", ")}.`);
  }
  return x as T;
}
