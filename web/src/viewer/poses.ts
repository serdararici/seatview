// Camera poses for the venue scene. Plain math on [x, y, z] arrays (meters),
// same coordinate system as src/engine/types.ts. The arc center is the origin,
// but cameras aim at the stage, which is placed independently of it.

import { venueBounds, venueOutlinePoints } from "@/engine/layout/amphitheaterLayout";
import { rowFloorHeight, rowRadius } from "@/engine/generators/amphitheater";
import { EYE_HEIGHT } from "@/engine/audience";
import type { BlockConfig, Seat, Vec3, VenueConfig } from "@/engine/types";

export interface CameraPose {
  /** Camera position. */
  position: Vec3;
  /** Point the camera looks at (also the orbit pivot in orbit modes). */
  target: Vec3;
}

/** Vertical field of view of the scene camera, in degrees. */
export const CAMERA_FOV = 60;

/** Seated eye height above the row floor, in meters (see engine/audience.ts for the source). */
export { EYE_HEIGHT } from "@/engine/audience";

/**
 * Portrait screens look from the side of the stage: the bowl is much wider
 * than deep, so its long axis has to run along the long side of the screen.
 * Seen from behind the audience it could never fill more than a third of a
 * phone. Angles in degrees; yaw 0 = from behind the audience.
 */
const PORTRAIT = { yaw: 78, elevation: 52 };
/** Landscape: from behind the audience, ~55° down (see overviewPose). */
const LANDSCAPE = { yaw: 0, elevation: 55 };
/** Portrait: rows up to this share of every main block stay in frame; the last rows and the road may be cut at the side. */
const PORTRAIT_ROWS = 0.85;

/** Extra room around the venue in the framed views (1.1 = 10 % margin). */
const FRAME_MARGIN = 1.1;

/** Half of the vertical and horizontal field of view, in radians. */
function halfFov(aspect: number): { v: number; h: number } {
  const v = (CAMERA_FOV * Math.PI) / 360;
  return { v, h: Math.atan(Math.tan(v) * aspect) };
}

/**
 * Elevated view of the whole venue: from behind the audience, on portrait
 * screens from the side. Finds the smallest distance at which every point that
 * matters projects inside the frame (with margin). Fitting the real points matters:
 * the near edge of the seating is much closer to the camera than the center,
 * and a bounding sphere would leave the venue far too small.
 */
export function overviewPose(venue: VenueConfig, aspect: number): CameraPose {
  const { min, max } = venueBounds(venue);
  const portrait = aspect < 1;
  // Landscape: steep enough that the colonnade and road behind the top row
  // stay a thin band at the bottom and the stands and stage fill the frame.
  const { yaw: yawDeg, elevation } = portrait ? PORTRAIT : LANDSCAPE;
  const yaw = (yawDeg * Math.PI) / 180;
  const elev = (elevation * Math.PI) / 180;
  const { v, h } = halfFov(aspect);
  const tanV = Math.tan(v) / FRAME_MARGIN;
  const tanH = Math.tan(h) / FRAME_MARGIN;
  // Frame the seating bowl and stage; the colonnade behind the last row may be
  // cut at the edge (fitting it too leaves the bowl small).
  const points = portrait ? portraitPoints(venue) : venueOutlinePoints(venue);
  const center: Vec3 = [(min[0] + max[0]) / 2, max[1] / 3, (min[2] + max[2]) / 2];
  if (portrait) {
    const zs = points.map((p) => p[2]);
    center[2] = (Math.min(...zs) + Math.max(...zs)) / 2;
  }

  // Camera basis: dir = center -> camera, forward = -dir, right = the
  // horizontal axis across the view, up = perpendicular to both.
  const dir: Vec3 = [Math.sin(yaw) * Math.cos(elev), Math.sin(elev), Math.cos(yaw) * Math.cos(elev)];
  const right: Vec3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const up: Vec3 = [-Math.sin(yaw) * Math.sin(elev), Math.cos(elev), -Math.cos(yaw) * Math.sin(elev)];
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // A point is in frame when |right offset| <= depth·tanH and |up offset| <= depth·tanV.
  const fits = (dist: number) =>
    points.every((p) => {
      const q: Vec3 = [p[0] - center[0] - dist * dir[0], p[1] - center[1] - dist * dir[1], p[2] - center[2] - dist * dir[2]];
      const depth = -dot(q, dir);
      return depth > 0.1 && Math.abs(dot(q, right)) <= depth * tanH && Math.abs(dot(q, up)) <= depth * tanV;
    });

  // Bisection between a distance that is too close and one that surely fits.
  let lo = 1;
  let hi = 2000;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return {
    position: [center[0] + hi * dir[0], center[1] + hi * dir[1], center[2] + hi * dir[2]],
    target: center,
  };
}

/** What a portrait overview has to show: most rows of every main block at three angles, and the stage. */
function portraitPoints(venue: VenueConfig): Vec3[] {
  const { position: [sx, , sz], width, depth, height } = venue.stage;
  const points: Vec3[] = [-0.5, 0.5].flatMap((k) => [
    [sx + k * width, height, sz] as Vec3,
    [sx + k * width, height, sz - depth] as Vec3,
  ]);
  for (const b of venue.blocks.filter((x) => x.label.length === 1)) {
    const row = Math.floor((b.rows - 1) * PORTRAIT_ROWS);
    const r = rowRadius(b, row);
    points.push([r * Math.sin(b.centerAngle), rowFloorHeight(b, row), r * Math.cos(b.centerAngle)]);
  }
  return points;
}

/** Height of the block camera above the block's last row, in meters. */
const BLOCK_UP = 12;

/**
 * Closer view of one block: from above its own back rows, looking down across
 * its rows toward the stage (the rows read the same way as from a seat, the
 * stage beyond them). The camera stays inside the block's radius range, so
 * nothing behind the block (walkway, colonnade) fills the foreground.
 */
export function blockPose(block: BlockConfig): CameraPose {
  const last = block.rows - 1;
  const a = block.centerAngle;
  const rCam = rowRadius(block, last) - 1;
  const rTarget = rowRadius(block, 0) - 3; // just in front of the first row
  return {
    position: [rCam * Math.sin(a), rowFloorHeight(block, last) + BLOCK_UP, rCam * Math.cos(a)],
    target: [rTarget * Math.sin(a), rowFloorHeight(block, 0), rTarget * Math.cos(a)],
  };
}

/** Eye height of a standing performer above the stage floor, in meters. */
export const PERFORMER_HEIGHT = 1.6;
/** How far behind the stage front edge performers usually stand, in meters. */
const DOWNSTAGE = 3;

/**
 * What a seat looks at: a performer's head height, a few meters behind the
 * stage front edge (downstage center), not the stage floor.
 */
export function performerTarget(venue: VenueConfig): Vec3 {
  const { position: [x, , z], height } = venue.stage;
  return [x, height + PERFORMER_HEIGHT, z - DOWNSTAGE];
}

/** First-person view from a seat: eye above the seat, looking at performer height on stage. */
export function seatPose(seat: Seat, venue: VenueConfig): CameraPose {
  const [x, y, z] = seat.position;
  return {
    position: [x, y + EYE_HEIGHT, z],
    target: performerTarget(venue),
  };
}

/** Straight-down view over the whole venue (stage, both tiers), to check the layout. */
export function topDownPose(venue: VenueConfig, aspect: number): CameraPose {
  const { min, max } = venueBounds(venue);
  const cx = (min[0] + max[0]) / 2;
  const cz = (min[2] + max[2]) / 2;
  const { v, h } = halfFov(aspect);
  // Looking down -y, screen up = -z (stage at the top of the screen, like the
  // seating plan): x extent fills the horizontal FOV, z extent the vertical one.
  // Height is measured from the tallest structure so its top is in frame too.
  const height =
    max[1] + FRAME_MARGIN * Math.max((max[2] - min[2]) / 2 / Math.tan(v), (max[0] - min[0]) / 2 / Math.tan(h));
  return {
    // Tiny z offset: looking exactly along -y makes lookAt/orbit degenerate.
    position: [cx, height, cz + 0.01],
    target: [cx, 0, cz],
  };
}
