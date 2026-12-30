// Geometry of the stage equipment and the stand-in performers, merged by
// material: "body" (vertex colors, matte) and "metal" (cymbals, stands,
// fittings). Generic shapes, no brands. Units: meters, stage floor at y = 0,
// each piece facing +z (the audience) before its own turn.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Primitive } from "@/engine/audience";
import type { PerformerConfig, StageGearConfig, TrussConfig, Vec3 } from "@/engine/types";
import { colors, crowdPalette } from "@/theme";
import { blend, boundsOf, meshField, primitiveField } from "../sdf";

type Layer = "body" | "metal";
interface Piece {
  g: THREE.BufferGeometry;
  layer: Layer;
}

const BLACK = "#17181a";
const DARK = "#232528";
const GRILLE = "#0d0e0f";
const CHROME = "#b9bcc0";
const BRASS = "#c39a45";
const SHELL = "#5d1f22"; // drum shells
const SKIN = "#e4ded2"; // drum heads
const WOOD = "#7a4a26"; // guitar bodies

/** Height of the drum riser, m. */
export const RISER = 0.45;

class Kit {
  readonly pieces: Piece[] = [];
  private readonly m = new THREE.Matrix4();
  constructor(place: THREE.Matrix4) {
    this.m.copy(place);
  }
  add(g: THREE.BufferGeometry, color: string, at: Vec3, turn: Vec3 = [0, 0, 0], layer: Layer = "body") {
    const local = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).setPosition(...at);
    const plain = g.index ? g.toNonIndexed() : g;
    plain.deleteAttribute("uv");
    plain.applyMatrix4(local).applyMatrix4(this.m);
    paint(plain, color);
    if (plain !== g) g.dispose();
    this.pieces.push({ g: plain, layer });
  }
  box(size: Vec3, color: string, at: Vec3, turn?: Vec3, layer?: Layer) {
    this.add(new THREE.BoxGeometry(...size), color, at, turn, layer);
  }
  tube(r: number, from: Vec3, to: Vec3, color: string, layer: Layer = "metal") {
    const a = new THREE.Vector3(...from);
    const d = new THREE.Vector3(...to).sub(a);
    const g = new THREE.CylinderGeometry(r, r, d.length(), 6, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    this.add(g, color, [a.x + d.x / 2, a.y + d.y / 2, a.z + d.z / 2], undefined, layer);
  }
}

function paint(g: THREE.BufferGeometry, hex: string) {
  const c = new THREE.Color(hex);
  const n = g.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
}

function placeAt([x, z]: readonly [number, number], y: number, yaw: number): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
}

/** Speaker box with a recessed grille and a visible frame. */
function speaker(k: Kit, w: number, h: number, d: number, at: Vec3, tilt = 0) {
  k.box([w, h, d], BLACK, at, [tilt, 0, 0]);
  const f = new THREE.Vector3(0, 0, d / 2 + 0.006).applyAxisAngle(new THREE.Vector3(1, 0, 0), tilt);
  k.box([w * 0.92, h * 0.84, 0.02], GRILLE, [at[0], at[1] + f.y, at[2] + f.z], [tilt, 0, 0]);
  for (const s of [-1, 1]) k.box([0.03, h * 0.9, d * 0.96], DARK, [at[0] + (s * (w + 0.02)) / 2, at[1], at[2]], [tilt, 0, 0]);
}

const GEAR: Record<StageGearConfig["kind"], (k: Kit, up: number) => void> = {
  /** Line array hanging from its top (`up`): eight boxes curving down toward the front rows. */
  array(k, up) {
    let y = up;
    let z = 0;
    let tilt = 0;
    k.tube(0.03, [-0.35, up + 0.1, 0], [-0.35, up + 1.2, 0], DARK);
    k.tube(0.03, [0.35, up + 0.1, 0], [0.35, up + 1.2, 0], DARK);
    k.box([1.1, 0.1, 0.6], DARK, [0, up + 0.05, 0]);
    for (let i = 0; i < 8; i++) {
      const h = 0.34;
      speaker(k, 1.05, h - 0.02, 0.55, [0, y - (h / 2) * Math.cos(tilt), z - (h / 2) * Math.sin(tilt)], tilt);
      y -= h * Math.cos(tilt);
      z -= h * Math.sin(tilt);
      tilt += 0.012 + i * 0.011;
    }
  },
  sub(k) {
    speaker(k, 1.2, 0.62, 0.8, [0, 0.31, 0]);
    speaker(k, 1.2, 0.62, 0.8, [0, 0.94, 0]);
  },
  /** Wedge monitor on the floor, its face tilted up toward the performer (behind it). */
  monitor(k) {
    const s = new THREE.Shape([new THREE.Vector2(-0.24, 0), new THREE.Vector2(0.24, 0), new THREE.Vector2(0.2, 0.36), new THREE.Vector2(0.02, 0.4)]);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.62, bevelEnabled: false });
    g.translate(0, 0, -0.31);
    g.rotateY(-Math.PI / 2);
    k.add(g, BLACK, [0, 0, 0]);
    k.box([0.54, 0.4, 0.015], GRILLE, [0, 0.2, -0.118], [-0.57, 0, 0]);
  },
  amp(k) {
    speaker(k, 0.76, 0.76, 0.34, [0, 0.4, 0]);
    k.box([0.74, 0.24, 0.28], DARK, [0, 0.92, 0]);
    k.box([0.68, 0.07, 0.012], "#8f8468", [0, 0.9, 0.145]);
    for (const x of [-0.24, -0.12, 0, 0.12, 0.24]) k.box([0.03, 0.03, 0.03], BLACK, [x, 0.9, 0.155]);
  },
  mic(k) {
    k.add(new THREE.CylinderGeometry(0.14, 0.15, 0.03, 14), BLACK, [0, 0.015, 0]);
    k.tube(0.012, [0, 0.02, 0], [0, 1.42, 0], CHROME);
    k.tube(0.012, [0, 1.42, 0.02], [0, 1.52, -0.22], CHROME);
    k.add(new THREE.CapsuleGeometry(0.024, 0.12, 3, 8), BLACK, [0, 1.54, -0.29], [Math.PI / 2 - 0.3, 0, 0]);
  },
  keys(k) {
    for (const s of [-1, 1]) {
      k.tube(0.018, [s * 0.5, 0, -0.18], [-s * 0.35, 0.88, 0.1], DARK);
      k.tube(0.018, [s * 0.5, 0, 0.18], [-s * 0.35, 0.88, -0.1], DARK);
    }
    k.box([1.3, 0.11, 0.34], BLACK, [0, 0.93, 0]);
    k.box([1.18, 0.02, 0.16], "#d9d6cc", [0, 0.99, -0.07]);
    k.box([1.05, 0.09, 0.28], "#31343a", [0, 1.16, 0.1], [0.25, 0, 0]);
    k.box([0.94, 0.02, 0.12], "#d9d6cc", [0, 1.215, 0.03], [0.25, 0, 0]);
  },
  /** Drum kit on a riser; the drummer sits behind it. */
  drums(k) {
    k.box([3, RISER, 2.6], DARK, [0, RISER / 2, -0.4]);
    k.box([3.04, 0.05, 2.64], BLACK, [0, RISER - 0.02, -0.4]);
    const y = RISER;
    const drum = (r: number, h: number, at: Vec3, turn: Vec3) => {
      k.add(new THREE.CylinderGeometry(r, r, h, 22, 1, true), SHELL, at, turn);
      const e = new THREE.Euler(...turn);
      for (const s of [-1, 1]) {
        const n = new THREE.Vector3(0, (s * h) / 2, 0).applyEuler(e);
        const p: Vec3 = [at[0] + n.x, at[1] + n.y, at[2] + n.z];
        k.add(new THREE.CylinderGeometry(r * 0.99, r * 0.99, 0.012, 22), SKIN, p, turn);
        k.add(new THREE.TorusGeometry(r, 0.014, 6, 22), CHROME, p, [turn[0] + Math.PI / 2, turn[1], turn[2]], "metal");
      }
    };
    drum(0.29, 0.44, [0, y + 0.3, 0.3], [Math.PI / 2, 0, 0]); // bass drum
    drum(0.15, 0.2, [-0.2, y + 0.78, 0.2], [0.35, 0, 0.1]);
    drum(0.16, 0.22, [0.2, y + 0.78, 0.2], [0.35, 0, -0.1]);
    drum(0.2, 0.38, [0.62, y + 0.42, -0.25], [0.06, 0, 0]);
    drum(0.18, 0.15, [-0.42, y + 0.6, -0.2], [0.08, 0, 0]);
    const cymbal = (r: number, at: Vec3, tilt: number) => {
      k.add(new THREE.ConeGeometry(r, 0.035, 24, 1, true), BRASS, at, [tilt, 0, 0.12], "metal");
      k.tube(0.012, [at[0], y, at[2] - 0.05], [at[0], at[1], at[2]], CHROME);
    };
    cymbal(0.24, [-0.72, y + 1.12, 0.25], 0.25);
    cymbal(0.27, [0.72, y + 1.16, 0.22], 0.25);
    cymbal(0.18, [-0.8, y + 0.86, -0.15], 0.05);
    cymbal(0.3, [0.98, y + 1.02, -0.1], 0.2);
    k.add(new THREE.CylinderGeometry(0.17, 0.17, 0.08, 14), BLACK, [0, y + 0.5, -0.6]);
    k.tube(0.03, [0, y, -0.6], [0, y + 0.5, -0.6], DARK);
  },
};

/** Cables lying on the floor: from each piece in loose curves to the back of the stage. */
function cable(k: Kit, from: readonly [number, number], backZ: number, seed: number) {
  const [x, z] = from;
  const wob = (i: number) => Math.sin(seed * 12.9 + i * 2.3) * 0.55;
  const end = x * 0.7 + wob(5);
  const pts = [0, 0.25, 0.5, 0.75, 1].map((t, i) => new THREE.Vector3(x + (end - x) * t * t + (i ? wob(i) : 0), 0.014, z - 0.1 + (backZ - z) * t));
  k.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, 0.014, 4), "#0b0b0c", [0, 0, 0]);
}

/** Stand-in person: a smooth body posed for a role. */
function performer(k: Kit, p: PerformerConfig, i: number, fine: boolean) {
  const seated = p.role === "drums";
  const lift = seated ? RISER : 0;
  const hip = seated ? 0.6 : 0.93;
  const sh = hip + 0.5; // shoulder height
  type Limb = [Vec3, Vec3, number];
  const cap = ([a, b, r]: Limb): Primitive => ({ kind: "capsule", a, b, r, part: "clothes" });
  const legs: Limb[] = seated
    ? [[[-0.1, hip, 0], [-0.2, hip - 0.04, 0.42], 0.075], [[0.1, hip, 0], [0.2, hip - 0.04, 0.42], 0.075], [[-0.2, hip - 0.04, 0.42], [-0.2, 0.06, 0.46], 0.055], [[0.2, hip - 0.04, 0.42], [0.2, 0.06, 0.46], 0.055]]
    : [[[-0.09, hip, 0], [-0.14, 0.5, 0.05], 0.078], [[0.09, hip, 0], [0.16, 0.5, 0.0], 0.078], [[-0.14, 0.5, 0.05], [-0.16, 0.06, 0], 0.055], [[0.16, 0.5, 0], [0.2, 0.06, -0.03], 0.055]];
  // Hands: where the role needs them.
  const hands: Record<PerformerConfig["role"], [Vec3, Vec3]> = {
    singer: [[0.05, sh + 0.02, 0.24], [0.42, sh - 0.12, 0.26]],
    guitar: [[-0.1, hip + 0.12, 0.22], [0.5, hip + 0.32, 0.24]],
    keys: [[-0.2, hip + 0.1, 0.42], [0.2, hip + 0.1, 0.42]],
    drums: [[-0.34, hip + 0.22, 0.42], [0.36, hip + 0.3, 0.42]],
  };
  const [hl, hr] = hands[p.role];
  const elbow = (s: number, h: Vec3): Vec3 => [s * 0.3 + h[0] * 0.12, sh - 0.27, h[2] * 0.25];
  const arms: Limb[] = ([[-1, hl], [1, hr]] as [number, Vec3][]).flatMap(([s, h]) => {
    const e = elbow(s, h);
    return [[[s * 0.18, sh - 0.03, 0], e, 0.048] as Limb, [e, h, 0.038] as Limb];
  });
  const shirt: Primitive[] = [
    { kind: "capsule", a: [0, hip + 0.02, 0], b: [0, sh - 0.1, 0], r: 0.125, scale: [1.25, 1, 0.8], part: "clothes" },
    cap([[0, sh + 0.02, 0], [-0.17, sh - 0.03, 0], 0.05]),
    cap([[0, sh + 0.02, 0], [0.17, sh - 0.03, 0], 0.05]),
    ...arms.map(cap),
  ];
  const skin: Primitive[] = [
    { kind: "capsule", a: [0, sh, 0], b: [0, sh + 0.12, 0.01], r: 0.05, part: "skin" },
    { kind: "sphere", c: [0, sh + 0.22, 0.02], r: 0.1, scale: [0.84, 1.1, 1], part: "skin" },
    { kind: "sphere", c: hl, r: 0.045, part: "skin" },
    { kind: "sphere", c: hr, r: 0.045, part: "skin" },
  ];
  const hair: Primitive[] = [{ kind: "sphere", c: [0, sh + 0.245, 0], r: 0.108, scale: [0.88, 1.02, 0.98], part: "hair" }];
  if (i % 2 === 1) hair.push({ kind: "capsule", a: [0, sh + 0.2, -0.05], b: [0, sh + 0.02, -0.08], r: 0.06, scale: [1.4, 1, 0.8], part: "hair" });
  const add = (prims: Primitive[], color: string, joint: number, fineCell: number) => {
    const cell = fine ? fineCell : fineCell * 2.2;
    k.add(meshField(blend(prims.map(primitiveField), joint), boundsOf(prims, cell * 2), cell), color, [0, lift, 0]);
  };
  add(legs.map(cap), colors.performer, 0.04, 0.032);
  for (const s of [-1, 1]) k.box([0.1, 0.09, 0.27], BLACK, [s * 0.18, lift + 0.045, seated ? 0.52 : 0.04]);
  add(shirt, crowdPalette.performerShirts[i % crowdPalette.performerShirts.length], 0.05, 0.028);
  add(skin, colors.performerHead, 0.02, 0.018);
  add(hair, colors.performerHair, 0.02, 0.018);
  if (p.role === "guitar") {
    // Body at the hip, neck up to the fretting hand, strap over the shoulder.
    const body = new THREE.CylinderGeometry(0.19, 0.19, 0.05, 20);
    body.scale(1.15, 1, 0.82);
    k.add(body, i % 2 ? WOOD : "#1c2433", [-0.06, lift + hip + 0.1, 0.17], [Math.PI / 2, 0, 0.35]);
    k.box([0.72, 0.05, 0.03], "#3a2416", [0.32, lift + hip + 0.25, 0.2], [0, 0, 0.38]);
    k.box([0.15, 0.08, 0.025], BLACK, [0.72, lift + hip + 0.41, 0.2], [0, 0, 0.38]);
    k.tube(0.018, [-0.16, lift + sh + 0.03, 0.09], [0.1, lift + hip + 0.18, 0.16], BLACK, "body");
  }
  if (p.role === "drums") {
    k.tube(0.009, [hl[0], lift + hl[1], hl[2]], [hl[0] + 0.12, lift + hl[1] + 0.02, hl[2] + 0.36], "#c9a878", "body");
    k.tube(0.009, [hr[0], lift + hr[1], hr[2]], [hr[0] - 0.06, lift + hr[1] + 0.1, hr[2] + 0.36], "#c9a878", "body");
  }
}

/**
 * Everything standing on (or hanging over) the stage, per material layer.
 * Not `fine` (weak devices): coarser performers, no cables, all in one layer.
 */
export function stageGearGeometry(gear: StageGearConfig[], performers: PerformerConfig[], stageTop: number, backZ: number, fine: boolean): Record<Layer, THREE.BufferGeometry | null> {
  const pieces: Piece[] = [];
  gear.forEach((g, i) => {
    const k = new Kit(placeAt(g.position, stageTop, g.yaw));
    GEAR[g.kind](k, g.up);
    pieces.push(...k.pieces);
    if (fine && g.kind !== "array") {
      const floor = new Kit(placeAt([0, 0], stageTop, 0));
      cable(floor, g.position, backZ, i + 1);
      pieces.push(...floor.pieces);
    }
  });
  performers.forEach((p, i) => {
    const k = new Kit(placeAt(p.position, stageTop, p.yaw));
    performer(k, p, i, fine);
    pieces.push(...k.pieces);
  });
  if (!fine) for (const p of pieces) p.layer = "body";
  return { body: merge(pieces, "body"), metal: merge(pieces, "metal") };
}

/** Lattice box truss along x, centered on x = 0: four chords with zigzag bracing. */
export function trussGeometry(t: TrussConfig): THREE.BufferGeometry {
  const k = new Kit(new THREE.Matrix4().setPosition(0, t.height, t.z));
  const h = t.size / 2;
  const w = t.width / 2;
  for (const y of [-h, h]) for (const z of [-h, h]) k.tube(0.035, [-w, y, z], [w, y, z], "#2b2d30");
  const n = Math.round(t.width / t.size);
  for (let i = 0; i < n; i++) {
    const x0 = -w + (t.width * i) / n;
    const x1 = -w + (t.width * (i + 1)) / n;
    const s = i % 2 ? 1 : -1;
    for (const z of [-h, h]) k.tube(0.018, [x0, s * h, z], [x1, -s * h, z], "#2b2d30");
    for (const y of [-h, h]) k.tube(0.018, [x0, y, s * h], [x1, y, -s * h], "#2b2d30");
  }
  return merge(k.pieces, "metal")!;
}

function merge(pieces: Piece[], layer: Layer): THREE.BufferGeometry | null {
  const own = pieces.filter((p) => p.layer === layer).map((p) => p.g);
  if (own.length === 0) return null;
  const g = mergeGeometries(own)!;
  own.forEach((o) => o.dispose());
  return g;
}
