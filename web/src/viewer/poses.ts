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

/** Extra horizontal reach on portrait screens (1.25 = the outer ends may crop slightly; every block stays in frame). */
const PORTRAIT_CROP = 1.25;

/** Extra room around the venue in the framed views (1.1 = 10 % margin). */
const FRAME_MARGIN = 1.1;

/** Half of the vertical and horizontal field of view, in radians. */
function halfFov(aspect: number): { v: number; h: number } {
  const v = (CAMERA_FOV * Math.PI) / 360;
  return { v, h: Math.atan(Math.tan(v) * aspect) };
}

/**
 * Elevated view from behind the audience, looking at the middle of the venue.
 * Finds the smallest distance at which every outline point of the venue
 * projects inside the frame (with margin). Fitting the real points matters:
 * the near edge of the seating is much closer to the camera than the center,
 * and a bounding sphere would leave the venue far too small.
 */
export function overviewPose(venue: VenueConfig, aspect: number): CameraPose {
  const { min, max } = venueBounds(venue);
  const center: Vec3 = [(min[0] + max[0]) / 2, max[1] / 3, (min[2] + max[2]) / 2];
  // Look down at ~55° from behind the audience (+z side): steep enough that
  // the colonnade and road behind the top row stay a thin band at the bottom
  // and the stands and stage fill the frame.
  const elev = (55 * Math.PI) / 180;
  const dir: Vec3 = [0, Math.sin(elev), Math.cos(elev)]; // center -> camera
  const { v, h } = halfFov(aspect);
  const tanV = Math.tan(v) / FRAME_MARGIN;
  // On portrait screens the full width of the bowl would leave it a thin band:
  // let the outer ends of the stands crop at the sides instead (the user can
  // drag to look around).
  const portraitCrop = aspect < 1 ? PORTRAIT_CROP : 1;
  const tanH = (Math.tan(h) * portraitCrop) / FRAME_MARGIN;
  // Frame the seating bowl and stage; the colonnade behind the last row may be
  // cut at the bottom edge (fitting it too leaves the bowl small).
  const points = venueOutlinePoints(venue);

  // Camera basis: forward = -dir = (0, -sin, -cos), right = +x and
  // up = (0, cos, -sin), perpendicular to forward in the y/z plane.
  // A point is in frame when |right offset| <= depth·tanH and |up offset| <= depth·tanV.
  const fits = (dist: number) =>
    points.every(([x, y, z]) => {
      const px = x - center[0];
      const py = y - (center[1] + dist * dir[1]);
      const pz = z - (center[2] + dist * dir[2]);
      const depth = -(py * dir[1] + pz * dir[2]); // along the view direction
      if (depth <= 0.1) return false;
      const up = py * Math.cos(elev) - pz * Math.sin(elev);
      return Math.abs(px) <= depth * tanH && Math.abs(up) <= depth * tanV;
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
    position: [center[0], center[1] + hi * dir[1], center[2] + hi * dir[2]],
    target: center,
  };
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
