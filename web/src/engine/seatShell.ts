// Shape of the plastic shell seat as plain triangles, shared by the drawing
// (viewer/seatGeometry.ts) and the pick test (engine/pick.ts), so a click hits
// exactly what is visible. Meters, in the seat's local frame: +z = the
// direction the seat faces (toward the stage), y = up, origin = the floor
// point under the seat center (Seat.position).

import type { Vec3 } from "./types";

type Triangle = [Vec3, Vec3, Vec3];

/** Turns a point about the x axis (right-handed, radians) and moves it. */
function place(p: Vec3, tilt: number, move: Vec3): Vec3 {
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  return [p[0] + move[0], p[1] * c - p[2] * s + move[1], p[1] * s + p[2] * c + move[2]];
}

/** Two triangles of the quad a-b-c-d (counterclockwise seen from its front). */
function quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3): Triangle[] {
  return [
    [a, b, c],
    [a, c, d],
  ];
}

function box(w: number, h: number, d: number, tilt: number, move: Vec3): Triangle[] {
  const p = (x: number, y: number, z: number) => place([(x * w) / 2, (y * h) / 2, (z * d) / 2], tilt, move);
  return [
    ...quad(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1)), // front (+z)
    ...quad(p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1)), // back
    ...quad(p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1)), // right (+x)
    ...quad(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1)), // left
    ...quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1)), // top
    ...quad(p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1)), // bottom
  ];
}

/** Seat back: arc it covers (radians), radius, height (m) and lean (radians). */
const BACK_ARC = 1.35;
const BACK_RADIUS = 0.33;
const BACK_HEIGHT = 0.4;
export const BACK_LEAN = -0.16;

/** Point on the seat back at an angle (from +z toward +x; PI = the middle) and a height share 0..1, `out` meters outside it. */
export function backPoint(angle: number, up: number, out = 0): Vec3 {
  const r = BACK_RADIUS * (0.94 + 0.06 * up) + out;
  return place([r * Math.sin(angle), BACK_HEIGHT * up, 0.13 + r * Math.cos(angle)], BACK_LEAN, [0, 0.47, 0]);
}

/**
 * Shell seat: a thin seat pan, a curved back (a slice of a cylinder around the
 * sitter, leaning back a little), a lip joining them and a central support.
 * `detail` = arc segments of the back (4 on weak devices, 8 normally).
 */
export function seatShellTriangles(detail: number): Triangle[] {
  const out: Triangle[] = [
    ...box(0.44, 0.045, 0.4, -0.07, [0, 0.44, 0.03]), // pan, tilted back 4°
    ...box(0.4, 0.06, 0.05, 0, [0, 0.47, -0.17]), // lip
    ...box(0.07, 0.42, 0.07, 0, [0, 0.21, -0.04]), // support
  ];
  // Back: cylinder slice around an axis 0.13 m in front of the seat center,
  // so its middle is at z = -0.20; a little narrower at the bottom.
  const at = (k: number, top: boolean) => backPoint(Math.PI - BACK_ARC / 2 + (BACK_ARC * k) / detail, top ? 1 : 0);
  for (let k = 0; k < detail; k++) out.push(...quad(at(k, false), at(k + 1, false), at(k + 1, true), at(k, true)));
  return out;
}
