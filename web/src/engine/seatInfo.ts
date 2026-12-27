// Facts about a seat's view of the stage, for the seat card. Pure math, no
// React or Three.js. Meters and degrees.

import type { Seat, VenueConfig } from "./types";

/** Seats within this angle of the stage axis count as "in front" (degrees). */
export const FRONT_ANGLE_DEG = 30;

export interface SeatViewInfo {
  /** Horizontal distance from the seat to the nearest point of the stage front edge, in meters. */
  distance: number;
  /**
   * Angle between the stage axis (straight out from the stage, +z) and the
   * line from the stage front center to the seat, in degrees (0 = dead center).
   */
  angleDeg: number;
  /** "front" within FRONT_ANGLE_DEG of the axis, otherwise "side". */
  facing: "front" | "side";
}

export function seatViewInfo(venue: VenueConfig, seat: Seat): SeatViewInfo {
  const { position, width } = venue.stage;
  const [sx, , sz] = position; // front-edge center of the stage
  const [x, , z] = seat.position;
  // Nearest point on the front edge segment (x from sx - w/2 to sx + w/2 at z = sz).
  const nx = Math.min(sx + width / 2, Math.max(sx - width / 2, x));
  const distance = Math.hypot(x - nx, z - sz);
  const angleDeg = (Math.atan2(Math.abs(x - sx), Math.max(1e-6, z - sz)) * 180) / Math.PI;
  return { distance, angleDeg, facing: angleDeg <= FRONT_ANGLE_DEG ? "front" : "side" };
}
