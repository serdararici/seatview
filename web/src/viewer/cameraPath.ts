// Camera move planning. Pure math on [x, y, z] arrays (meters), no React or
// Three.js, so it can be unit tested.
//
// A move glides over the stands instead of cutting straight through them:
// - Horizontally it interpolates in polar coordinates around the arc center
//   (radius and angle), so it follows the curve of the seating instead of
//   crossing the stage or the pit.
// - Vertically it follows a lifted curve that is raised until it stays a
//   clearance above every surface (terraces, booth, roofs, terrain) — the
//   caller passes that surface as `heightAt`.
// - Moves into a seat reach the seat horizontally a little before the end and
//   then settle down vertically into the eye point. From the overview the
//   camera first glides toward the block at height and only then descends.
// - Leaving a seat rises first and then pulls back, the mirror image.

import type { Vec3 } from "@/engine/types";

export interface CameraPoint {
  position: Vec3;
  target: Vec3;
}

/**
 * - overviewToSeat / blockToSeat / seatToSeat: into a seat (from the overview,
 *   a block view or another seat),
 * - leaveSeat: from a seat back up to a view from above,
 * - orbit: between two views from above (overview ↔ block, block ↔ block).
 */
export type MoveKind = "overviewToSeat" | "blockToSeat" | "seatToSeat" | "leaveSeat" | "orbit";

export interface PlanOptions {
  kind: MoveKind;
  /** Height of the highest solid surface at (x, z), in meters. */
  heightAt: (x: number, z: number) => number;
  /** Height of the lowest overhead surface at (x, z) (Infinity if none), e.g. a roof underside. */
  ceilingAt?: (x: number, z: number) => number;
  /**
   * Speed at the start, as a fraction of the average speed of the new move
   * (0 = start from rest). Used when a new click redirects a running move so
   * the camera does not stop dead first.
   */
  startSpeed?: number;
}

export interface CameraPath {
  /** Duration in seconds. */
  duration: number;
  /** Camera position and look target at progress u in [0, 1]. */
  at(u: number): CameraPoint;
}

/** Minimum distance kept between the camera and any surface, in meters (seats and heads included). */
export const CLEARANCE = 2.2;
/** Share of the move after which a seat move only descends vertically. */
const SETTLE_START = 0.86;
/** Samples used to check the clearance along the path. */
const SAMPLES = 96;
/** Distance kept below a ceiling, in meters. */
const CEILING_MARGIN = 1.2;
/** Softness of the ceiling clamp, in meters (no kink where the path goes under a roof). */
const CEILING_SOFTNESS = 0.8;

/** Duration of each kind of move, in seconds (long enough to follow where the camera goes). */
export const MOVE_DURATION: Record<MoveKind, number> = {
  overviewToSeat: 2.5,
  blockToSeat: 1.8,
  seatToSeat: 1.2,
  leaveSeat: 2.0,
  orbit: 1.5,
};
/** Share of an overview-to-seat move spent gliding at height before the descent starts. */
const DESCENT_DELAY = 0.2;
/** Leaving a seat: share of the move spent rising before pulling back, and when the rise ends. */
const PULLBACK_DELAY = 0.2;
const RISE_END = 0.65;

/** Duration of a move in seconds. */
export function moveDuration(kind: MoveKind): number {
  return MOVE_DURATION[kind];
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

/**
 * Cubic Hermite ease from s(0)=0 to s(1)=1 with start slope v0 and end slope
 * 0. v0 = 0 gives the classic smoothstep; v0 up to 3 stays monotonic.
 */
export function ease(t: number, v0 = 0): number {
  const c = Math.min(1, Math.max(0, t));
  const h10 = c * c * c - 2 * c * c + c;
  const h01 = -2 * c * c * c + 3 * c * c;
  return v0 * h10 + h01;
}

/** Shortest signed angle from a to b, in radians. */
function angleDelta(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function planCameraPath(from: CameraPoint, to: CameraPoint, opts: PlanOptions): CameraPath {
  const { kind, heightAt } = opts;
  const ceilingAt = opts.ceilingAt ?? (() => Infinity);
  const v0 = Math.min(2.5, Math.max(0, opts.startSpeed ?? 0));
  const duration = moveDuration(kind);
  const settles = kind === "overviewToSeat" || kind === "blockToSeat" || kind === "seatToSeat";
  const leaves = kind === "leaveSeat";
  // A redirected move (v0 > 0) already moves, so it starts both parts at once.
  const delayed = v0 === 0;

  const [x0, y0, z0] = from.position;
  const [x1, y1, z1] = to.position;
  const r0 = Math.hypot(x0, z0);
  const r1 = Math.hypot(x1, z1);
  const a0 = Math.atan2(x0, z0);
  const da = angleDelta(a0, Math.atan2(x1, z1));
  // Polar interpolation only makes sense away from the arc center.
  const polar = r0 > 1 && r1 > 1;

  // Horizontal progress: into a seat it ends early (then only the descent is
  // left); leaving a seat it starts late (after the first part of the rise).
  const hProgress = (u: number) => {
    if (settles) return ease(Math.min(1, u / SETTLE_START), v0);
    if (leaves && delayed) return ease(clamp01((u - PULLBACK_DELAY) / (1 - PULLBACK_DELAY)));
    return ease(u, v0);
  };
  // Vertical progress: from the overview the descent waits until the camera
  // is on its way to the block; leaving a seat the rise comes first.
  const vProgress = (u: number) => {
    if (kind === "overviewToSeat" && delayed) return ease(clamp01((u - DESCENT_DELAY) / (1 - DESCENT_DELAY)));
    if (leaves && delayed) return ease(clamp01(u / RISE_END));
    return ease(u, v0);
  };

  const horizontal = (u: number): [number, number] => {
    const s = hProgress(u);
    if (!polar) return [lerp(x0, x1, s), lerp(z0, z1, s)];
    const r = lerp(r0, r1, s);
    const a = a0 + da * s;
    return [r * Math.sin(a), r * Math.cos(a)];
  };

  // Base height: eased from start to end plus a small lift in the middle.
  const span = Math.hypot(x1 - x0, z1 - z0);
  const lift = kind === "seatToSeat" ? Math.min(6, 1.2 + span * 0.08) : settles ? 1.5 : 0;
  // Lift profile: 0 at both ends, 1 in the middle. Driven by the eased
  // parameter (not raw u) so it starts and ends with zero vertical speed; a
  // raw sin(πu) would make the camera shoot up in the first frame when the
  // path has to climb over higher rows.
  const bump = (u: number) => Math.sin(Math.PI * ease(u));
  const baseY = (u: number) => lerp(y0, y1, vProgress(u)) + lift * bump(u);

  // Required clearance: full during the glide, fading out while settling into
  // the seat (the eye point itself is only ~1.2 m above the row floor), and
  // fading in while rising out of one.
  const clearance = (u: number) => {
    if (settles) return CLEARANCE * (1 - smooth01((u - SETTLE_START + 0.04) / (1 - SETTLE_START)));
    if (leaves) return CLEARANCE * smooth01(u / (RISE_END * 0.4));
    return CLEARANCE;
  };

  // Raise the whole curve by k·bump until every sample clears the surface.
  // bump is 0 at both ends (with zero slope), so the end points stay exactly
  // where they are and the camera never jumps at the start.
  let k = 0;
  for (let i = 1; i < SAMPLES; i++) {
    const u = i / SAMPLES;
    const b = bump(u);
    if (b < 0.03) continue;
    const [x, z] = horizontal(u);
    const deficit = heightAt(x, z) + clearance(u) - baseY(u);
    if (deficit > 0) k = Math.max(k, deficit / b);
  }

  return {
    duration,
    at(u: number): CameraPoint {
      // Land exactly on the end pose (no float noise in the final frame).
      if (u >= 1) return { position: [...to.position], target: [...to.target] };
      const c = Math.max(0, u);
      const [x, z] = horizontal(c);
      // Under a roof the path stays below its underside (soft minimum).
      const y = softMin(baseY(c) + k * bump(c), ceilingAt(x, z) - CEILING_MARGIN, CEILING_SOFTNESS);
      const s = leaves ? hProgress(c) : ease(c, v0);
      return {
        position: [x, y, z],
        target: [lerp(from.target[0], to.target[0], s), lerp(from.target[1], to.target[1], s), lerp(from.target[2], to.target[2], s)],
      };
    },
  };
}

/** Smooth minimum of a and b; equals min(a, b) when they are far apart. */
function softMin(a: number, b: number, k: number): number {
  if (!Number.isFinite(b)) return a;
  const m = Math.min(a, b);
  return m - k * Math.log(Math.exp((m - a) / k) + Math.exp((m - b) / k));
}

function smooth01(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}
