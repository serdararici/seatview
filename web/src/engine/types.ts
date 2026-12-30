// Venue data model. Pure types, no React / Three.js imports.
//
// Units: all lengths are meters, all angles are radians.
//
// World coordinate system (right-handed, same as Three.js):
//   x = right (seen from the audience, looking at the stage)
//   y = up
//   z = from the stage toward the audience
// The origin is the ARC CENTER: every seat row is a circle arc around (0, 0, 0)
// on the ground plane. The stage is placed independently (see StageConfig);
// at Harbiye its front edge is about 6 m in front of the arc center.
//
// An angle θ is measured around the y axis from the +z axis toward +x:
// 0 = straight out from the arc center, positive = audience's right side.
// A point at radius r and angle θ is (r·sin θ, y, r·cos θ).

/** Kind of venue. Each type has its own seat generator. */
export type VenueType = "amphitheater" | "cinema" | "train";

/** Whether the measurements are real or placeholders. */
export type DataStatus = "sample" | "verified";

/** A 3D point or offset in meters: [x, y, z]. */
export type Vec3 = [number, number, number];

/** A point on the ground plane in meters: [x, z]. */
export type Vec2 = [number, number];

export interface StageConfig {
  /** Stage width along the x axis, in meters. */
  width: number;
  /** Stage depth along the z axis (extends away from the audience), in meters. */
  depth: number;
  /** Height of the stage floor above the ground, in meters. */
  height: number;
  /** Center of the stage's front edge at ground level, [x, y, z] in meters. */
  position: Vec3;
}

export interface BlockConfig {
  /** Unique slug within the venue, e.g. "a", "c-sag". */
  id: string;
  /** Display name, e.g. "C Sağ", "Loca Önü". */
  label: string;
  /**
   * Id of the terrace tier the block sits on (see TierConfig). Omitted for
   * blocks on the flat floor (e.g. removable event seating).
   */
  tier?: string;
  /** Row number printed on the first (closest) row, usually 1. */
  firstRowNumber: number;
  /** Number of rows in the block. */
  rows: number;
  /** Seats in the first row. */
  firstRowSeats: number;
  /**
   * Seats in the last row. Rows in between are interpolated linearly and
   * rounded half to even (that rounding reproduces the published plan totals).
   */
  lastRowSeats: number;
  /** Optional exact seat count per row (length = rows); overrides first/last. */
  seatsPerRow?: number[];
  /** Center-to-center distance between neighbouring seats along the arc, in meters. */
  seatSpacing: number;
  /** Radius of the first row around the arc center (origin), in meters. */
  firstRowRadius: number;
  /** Radial distance between two consecutive rows, in meters. */
  rowDepth: number;
  /** Height gained per row (the rake of the seating), in meters. */
  rowRise: number;
  /** Floor height of the first row above the ground, in meters. */
  baseHeight: number;
  /** Angle of the block's center line, in radians. Every row is centered on it. */
  centerAngle: number;
}

/**
 * A continuous stepped terrace shared by several blocks. Its rows form a grid
 * (radius and floor height per row); each block on the tier must sit exactly on
 * that grid so the slope is continuous across blocks.
 */
export interface TierConfig {
  id: string;
  /** Radius of the tier's first row, in meters. */
  firstRowRadius: number;
  /** Radial distance between rows, in meters. */
  rowDepth: number;
  /** Height gained per row, in meters. */
  rowRise: number;
  /** Floor height of the tier's first row, in meters. */
  baseHeight: number;
  /** Flat stone beyond the outermost seats at each end of a row, in meters. */
  sideMargin: number;
  /** Maximum width of the stair strip in an aisle between blocks, in meters. */
  stairWidth: number;
}

/** Curved walkway between the lower and the upper tier. */
export interface WalkwayConfig {
  /** Id of the tier in front of the walkway (its last row borders it). */
  lowerTier: string;
  /** Id of the tier behind the walkway (its first row borders it). */
  upperTier: string;
  /** Floor height of the walkway, in meters. */
  height: number;
  /** Thickness of the low wall at the back of the walkway, in meters. */
  wallThickness: number;
  /** How far the wall top rises above the upper tier's first row floor, in meters. */
  wallHeightAboveUpper: number;
}

/** Sunken orchestra pit: the area r <= radius in front of the stage front edge. */
export interface OrchestraPitConfig {
  radius: number;
  /** Depth of the pit floor below the ground, in meters. */
  depth: number;
}

/**
 * Technical booth: a solid ring segment that replaces the terrace on some grid
 * rows of a tier, centered on angle 0. Its roof is flat.
 */
export interface BoothConfig {
  /** Tier whose terrace the booth sits in. */
  tier: string;
  /** First and last tier grid row (0-based) the booth occupies. */
  firstRow: number;
  lastRow: number;
  /** Half of the booth's angular width, in radians. */
  halfAngle: number;
  /** Height of the flat roof above the ground, in meters. */
  roofHeight: number;
}

/** Built structures around the seats (amphitheater venues). */
export interface StructuresConfig {
  tiers: TierConfig[];
  walkway?: WalkwayConfig;
  orchestraPit?: OrchestraPitConfig;
  booth?: BoothConfig;
}

export interface VenueConfig {
  /** URL-safe slug, equal to the JSON file name, e.g. "harbiye-acikhava". */
  id: string;
  /** Display name. */
  name: string;
  /** Shorter name for links and lists, e.g. "Harbiye Açıkhava". */
  shortName?: string;
  /** City the venue is in. */
  city: string;
  /** Venue type; selects the seat generator. */
  type: VenueType;
  /** Stage geometry. */
  stage: StageConfig;
  /** Seat blocks; at least one. */
  blocks: BlockConfig[];
  /** Terraces, walkway, pit, booth. */
  structures: StructuresConfig;
  /** Colors and other look-only data. */
  appearance: AppearanceConfig;
  /** Estimated surroundings: stage set, colonnade, terrain, trees, city. */
  scenery?: SceneryConfig;
  /** "sample" = placeholder numbers, "verified" = checked on site. */
  dataStatus: DataStatus;
  /** What to search for on a map; gives the venue its map link (see mapUrl). */
  mapQuery?: string;
  /** Short facts for visitors, each with its source. */
  about?: AboutConfig;
  /** Free-text remarks, e.g. what still has to be verified. */
  notes?: string;
}

/** One fact about a venue in Turkish, and the web page it was taken from. */
export interface VenueFact {
  value: string;
  source: string;
}

/** Facts for visitors. Leave out what has no source. */
export interface AboutConfig {
  /** Year of opening. */
  opened?: VenueFact;
  address?: VenueFact;
  /** How to get there by public transport. */
  transit?: VenueFact;
}

/** Look-only venue data. Colors are CSS hex strings, e.g. "#1f5ad6". */
export interface AppearanceConfig {
  seatColor: string;
}

/**
 * Hipped stage roof over a trapezoid footprint: front edge (toward the
 * audience) at frontZ, back edge at backZ; eaves at eaveHeight, a ridge along
 * x at ridgeHeight, shortened by ridgeInset at each end.
 */
export interface StageRoofConfig {
  frontZ: number;
  backZ: number;
  frontWidth: number;
  backWidth: number;
  eaveHeight: number;
  ridgeHeight: number;
  ridgeInset: number;
  color: string;
}

/** Light-carrying truss across the front of the stage. */
export interface TrussConfig {
  z: number;
  height: number;
  width: number;
  /** Cross-section of the box truss, in meters. */
  size: number;
  /** Number of stage lights hanging from it. */
  lights: number;
}

/** LED screen beside the stage. center = [x, y, z] of the panel center. */
export interface ScreenConfig {
  center: Vec3;
  width: number;
  height: number;
  /** Rotation around y (radians, from +z toward +x) of the screen's facing. */
  yaw: number;
}

/** Stone colonnade with a flat roof behind the last row of a tier. */
export interface ColonnadeConfig {
  tier: string;
  /** Distance behind the tier's back edge where the colonnade starts, in meters. */
  offset: number;
  depth: number;
  height: number;
  /** Center-to-center spacing of the square piers along the front, in meters. */
  pierSpacing: number;
  pierSize: number;
}

/**
 * Ground around the venue: a plateau at the top of the back tier (the venue
 * is built into a hillside) that falls back to the ground level away from it.
 */
export interface TerrainConfig {
  /** Height of the plateau behind the top row, in meters. */
  plateauHeight: number;
  /** Outer radius of the paved plateau, in meters. */
  plateauRadius: number;
  /** Angular half-width of the hillside, in radians (beyond it the ground is flat). */
  hillHalfAngle: number;
  /** Distance over which the hill falls back to the ground, in meters. */
  falloff: number;
}

/** A ring sector (around the arc center) filled with scattered instances. */
export interface ScatterArea {
  angleMin: number;
  angleMax: number;
  radiusMin: number;
  radiusMax: number;
  count: number;
  seed: number;
}

export const PERFORMER_ROLES = ["singer", "guitar", "keys", "drums"] as const;
export const GEAR_KINDS = ["drums", "keys", "amp", "monitor", "mic", "sub", "array", "rug", "riser", "case", "guitars", "uplight", "bits"] as const;

/** Stand-in performer: position [x, z] on the stage and turn (radians from +z toward +x). */
export interface PerformerConfig {
  position: Vec2;
  yaw: number;
  role: (typeof PERFORMER_ROLES)[number];
}

/** One piece of stage equipment. */
export interface StageGearConfig {
  kind: (typeof GEAR_KINDS)[number];
  position: Vec2;
  yaw: number;
  /** Height above the stage floor (hanging arrays and platforms: their top), in meters. */
  up: number;
}

export interface SceneryConfig {
  stageRoof: StageRoofConfig;
  /** Round black roof columns: radius and ground positions [x, z]. */
  columns: { radius: number; positions: Vec2[] };
  truss: TrussConfig;
  /** Stone wall at the back of the stage. */
  backWall: { z: number; width: number; height: number; thickness: number };
  screens: ScreenConfig[];
  /** Stand-in performers on the stage, for scale. */
  performers: PerformerConfig[];
  /** Instruments, speakers and monitors on the stage. */
  stageGear: StageGearConfig[];
  colonnade: ColonnadeConfig;
  /** Clipped hedge in front of the walkway wall, in meters. */
  hedge: { depth: number; heightAboveUpper: number };
  terrain: TerrainConfig;
  trees: ScatterArea[];
  city: ScatterArea[];
  /** Sun direction for the day mode: azimuth from +z toward +x and elevation, radians. */
  sun: { azimuth: number; elevation: number };
}

export interface Seat {
  /** Id of the block this seat belongs to. */
  blockId: string;
  /** Displayed row number (block.firstRowNumber for the closest row). */
  row: number;
  /** Seat number within the row, starting at 1 on the +x side. */
  number: number;
  /**
   * Seat position [x, y, z] in meters. x/z = center of the seat on the row's arc,
   * y = floor height of the row (add ~1.1 m for a seated eye height).
   */
  position: Vec3;
  /**
   * Facing direction as a yaw angle in radians around the y axis, measured from
   * +z toward +x. Seats face the arc center: their own arc angle + PI.
   */
  facing: number;
}
