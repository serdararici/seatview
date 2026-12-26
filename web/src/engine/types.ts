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

/** Technical booth: a box standing on the ground. */
export interface BoothConfig {
  /** Center of the booth footprint on the ground, [x, z] in meters. */
  center: Vec2;
  /** Size along x, in meters. */
  width: number;
  /** Size along z, in meters. */
  depth: number;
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
  /** "sample" = placeholder numbers, "verified" = checked on site. */
  dataStatus: DataStatus;
  /** Free-text remarks, e.g. what still has to be verified. */
  notes?: string;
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
