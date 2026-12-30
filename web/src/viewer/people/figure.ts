// Parts of a standing or seated performer, seen from about 10 m and more. Each
// part has its own frame so it can move at the joint (see performers.ts): the
// trunk starts at the hips, limbs hang down (−y) from their joint. Face and
// hair are the ones of the seated people. Pure math, runs in the worker. Meters.

import type { Primitive } from "@/engine/people/body";
import { blend, boundsOf, type Field, meshField, noise3, primitiveField } from "./field";
import type { Mesh } from "./shapes";

/** Joints of a figure of REFERENCE_STATURE, m. */
export const FIGURE = {
  hip: 0.9, // hips above the floor
  stool: 0.56, // hips above the floor when sitting on a drum stool
  shoulder: [0.172, 0.47, 0] as const, // from the hips
  neck: 0.515, // base of the neck above the hips
  upper: 0.285, // shoulder to elbow
  fore: 0.25, // elbow to wrist
} as const;

export const FIGURE_PARTS = ["trunk", "coat", "stand", "step", "sit", "shoes", "shoes2", "shoes3", "sleeve", "cuff", "bare", "hand", "neck"] as const;
export type FigurePart = (typeof FIGURE_PARTS)[number];

type P = [number, number, number];
const cap = (a: P, b: P, r: number, scale?: P): Primitive => ({ kind: "capsule", a, b, r, scale, part: "clothes" });
const ball = (c: P, r: number, scale?: P): Primitive => ({ kind: "sphere", c, r, scale, part: "clothes" });

const both = (make: (s: number) => Primitive[]) => [...make(-1), ...make(1)];

/** Feet per stance: ankle x, z and turn; the legs end there. */
const FEET: Record<string, { x: number; z: number; knee: P; ankle: number }[]> = {
  stand: [
    { x: -0.15, z: 0.02, knee: [-0.125, -0.43, 0.045], ankle: 0.1 },
    { x: 0.17, z: -0.03, knee: [0.135, -0.43, 0.02], ankle: 0.1 },
  ],
  step: [
    { x: -0.14, z: -0.1, knee: [-0.12, -0.43, 0.0], ankle: 0.1 },
    { x: 0.19, z: 0.16, knee: [0.15, -0.41, 0.14], ankle: 0.1 },
  ],
};

const SOLIDS: Record<FigurePart, () => { prims: Primitive[]; joint: number; cell: number; fold: number }> = {
  // Chest, waist and shoulders of a shirt that hangs over the belt.
  trunk: () => ({
    prims: [
      cap([0, -0.03, 0], [0, 0.16, 0], 0.118, [1.24, 1, 0.84]),
      cap([0, 0.2, 0], [0, 0.35, -0.005], 0.128, [1.28, 1, 0.84]),
      ...both((s) => [cap([s * 0.04, 0.485, -0.012], [s * 0.15, 0.462, -0.006], 0.05)]),
    ],
    joint: 0.05,
    cell: 0.0165,
    fold: 0.011,
  }),
  coat: () => ({
    prims: [
      cap([0, -0.12, 0], [0, 0.14, 0], 0.13, [1.27, 1, 0.88]),
      cap([0, 0.2, 0], [0, 0.35, -0.005], 0.136, [1.3, 1, 0.86]),
      ...both((s) => [cap([s * 0.04, 0.488, -0.012], [s * 0.155, 0.466, -0.006], 0.055)]),
      cap([-0.02, 0.51, -0.015], [0.02, 0.51, -0.015], 0.064, [1, 0.6, 1]),
    ],
    joint: 0.045,
    cell: 0.0165,
    fold: 0.012,
  }),
  stand: () => legs("stand"),
  step: () => legs("step"),
  sit: () => ({
    prims: [
      ball([0, -0.0, 0], 0.13, [1.25, 0.85, 1]),
      ...both((s) => [cap([s * 0.09, -0.01, 0.02], [s * 0.2, 0.0, 0.4], 0.078), cap([s * 0.2, -0.01, 0.41], [s * 0.21, -0.44, 0.47], 0.055)]),
    ],
    joint: 0.04,
    cell: 0.019,
    fold: 0.012,
  }),
  shoes: () => shoes(FEET.stand.map((f) => [f.x, 0, f.z] as P)),
  shoes2: () => shoes(FEET.step.map((f) => [f.x, 0, f.z] as P)),
  shoes3: () => shoes([[-0.21, 0, 0.47], [0.21, 0, 0.47]]),
  sleeve: () => ({ prims: [cap([0, 0, 0], [0, -FIGURE.upper, 0], 0.05, [1, 1, 1.05])], joint: 0.02, cell: 0.0155, fold: 0.01 }),
  cuff: () => ({ prims: [cap([0, 0, 0], [0, -FIGURE.fore + 0.03, 0], 0.042)], joint: 0.02, cell: 0.0145, fold: 0.01 }),
  // Forearm and hand below a rolled-up sleeve; "hand" alone for long sleeves.
  bare: () => ({ prims: [cap([0, 0, 0], [0, -0.1, 0.004], 0.04), cap([0, -0.09, 0.004], [0, -FIGURE.fore, 0], 0.028), ...hand()], joint: 0.025, cell: 0.0105, fold: 0 }),
  hand: () => ({ prims: [cap([0, -FIGURE.fore + 0.03, 0], [0, -FIGURE.fore, 0], 0.027), ...hand()], joint: 0.014, cell: 0.0098, fold: 0 }),
  neck: () => ({ prims: [cap([0, -0.04, -0.012], [0, 0.11, 0.012], 0.051), cap([-0.05, -0.045, -0.012], [0.05, -0.045, -0.012], 0.04)], joint: 0.04, cell: 0.0125, fold: 0 }),
};

/** A loosely closed hand past the wrist, thumb to the front. */
function hand(): Primitive[] {
  const y = -FIGURE.fore;
  return [cap([0, y - 0.02, 0], [0, y - 0.052, 0.008], 0.026, [0.8, 1, 1.25]), cap([0.004, y - 0.06, 0.012], [0.012, y - 0.082, -0.006], 0.022, [0.8, 1, 1.35]), cap([0.01, y - 0.028, 0.034], [0.014, y - 0.064, 0.036], 0.0105)];
}

function legs(stance: "stand" | "step") {
  const prims = [ball([0, -0.03, -0.005], 0.128, [1.22, 0.95, 0.92])];
  FEET[stance].forEach((f, i) => {
    const s = i === 0 ? -1 : 1;
    prims.push(cap([s * 0.082, -0.06, 0], f.knee, 0.071), cap(f.knee, [f.x, -FIGURE.hip + f.ankle, f.z], 0.052));
  });
  return { prims, joint: 0.035, cell: 0.0175, fold: 0.011 };
}

function shoes(at: P[]) {
  const y = -0.0;
  return {
    prims: at.flatMap(([x, , z]) => [cap([x, y + 0.045, z - 0.035], [x + Math.sign(x) * 0.02, y + 0.034, z + 0.15], 0.043, [1, 0.85, 1]), cap([x, y + 0.05, z - 0.01], [x, y + 0.12, z], 0.045)]),
    joint: 0.02,
    cell: 0.014,
    fold: 0,
  };
}

export function figureMesh(part: FigurePart): Mesh {
  const { prims, joint, cell, fold } = SOLIDS[part]();
  const base = blend(prims.map(primitiveField), joint);
  const crease = (x: number, y: number, z: number) => {
    const n = 1 - Math.abs(noise3(x * 10 + noise3(x * 4, y * 4, z * 4), y * 15 + Math.abs(x) * 8, z * 10)) * 1.6;
    return n > 0 ? n * n * n : 0;
  };
  // The trunk is shaped: narrower at the waist, flat over the chest.
  const f: Field = fold > 0 ? (x, y, z) => base(x, y, z) + crease(x, y, z) * fold - 0.002 : base;
  const s = meshField(f, boundsOf(prims, cell * 2 + 0.01), cell);
  const color = new Float32Array(s.position.length);
  for (let i = 0; i < color.length; i += 3) color.fill(fold > 0 ? 1 - 0.45 * crease(s.position[i], s.position[i + 1], s.position[i + 2]) : 1, i, i + 3);
  return { ...s, color };
}
