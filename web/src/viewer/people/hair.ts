// Hair of the people near the viewer: a dark inner volume and, on top of it,
// several hundred thin ribbons ("cards") that carry a picture of strands
// (materials.ts). The ribbons start on the scalp, follow the way the hair is
// combed and stay just under the hair solid of the body model, so the outline
// is loose but the head blocks as much as the sight-line check says. Pure
// math, runs in a worker. Local frame of the body model, meters.

import { bodyPrimitives, HAIR, HEAD_UP as HY, plainShape, SHOULDER as SH } from "@/engine/people/body";
import { blend, boundsOf, ellipsoid, type Field, len, meshField, noise3, primitiveField } from "./field";
import type { Lod } from "./shapes";

export interface HairMesh {
  position: Float32Array;
  normal: Float32Array;
  index: Uint32Array;
  /** u across the strand picture, v from root (0) to tip (1); u < 0 marks the inner volume. */
  uv: Float32Array;
  /** Direction of the strands, for the shine. */
  flow: Float32Array;
  /** Brightness (dark near the roots) and cover (1 = full, less = stubble fading out). */
  tone: Float32Array;
}

/** Different heads of hair per style; neighbors never get the same one (see engine/people/variety.ts). */
export const HAIR_VARIANTS = 5;

type V3 = [number, number, number];

interface Cut {
  /** Ribbons on a whole head (fine) and their width, m. */
  cards: number;
  width: number;
  steps: number;
  /** Length of the strands on top, at the sides and at the neck, m. */
  long: V3;
  /** Depth of the ribbons below the outside of the hair, m. */
  depth: number;
  /** Curl radius, m. */
  curl: number;
  /** How far single strands stick out at the tips, m. */
  flick: number;
}

const CUTS: Record<number, Cut> = {
  [HAIR.short]: { cards: 2100, width: 0.0095, steps: 5, long: [0.062, 0.04, 0.02], depth: 0.006, curl: 0, flick: 0.003 },
  [HAIR.cap]: { cards: 1300, width: 0.007, steps: 3, long: [0.02, 0.028, 0.017], depth: 0.003, curl: 0, flick: 0.002 },
  [HAIR.bald]: { cards: 1700, width: 0.006, steps: 3, long: [0.016, 0.02, 0.014], depth: 0.002, curl: 0, flick: 0.002 },
  [HAIR.long]: { cards: 1150, width: 0.013, steps: 12, long: [0.36, 0.33, 0.27], depth: 0.012, curl: 0, flick: 0.005 },
  [HAIR.bob]: { cards: 1200, width: 0.0125, steps: 9, long: [0.21, 0.17, 0.1], depth: 0.011, curl: 0, flick: 0.004 },
  [HAIR.tied]: { cards: 900, width: 0.011, steps: 8, long: [0.2, 0.17, 0.14], depth: 0.004, curl: 0, flick: 0.002 },
  [HAIR.bun]: { cards: 900, width: 0.011, steps: 8, long: [0.17, 0.16, 0.16], depth: 0.004, curl: 0, flick: 0.002 },
  [HAIR.curly]: { cards: 1300, width: 0.007, steps: 13, long: [0.1, 0.1, 0.085], depth: 0.016, curl: 0.0065, flick: 0.006 },
};

/** Where the hair is gathered. */
const TIE: Record<number, V3> = { [HAIR.tied]: [0, HY + 0.015, -0.112], [HAIR.bun]: [0, HY + 0.045, -0.108] };

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const ramp = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function random(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How far a point of the scalp is inside the hair, about -1..1 (0 = hairline), from its direction seen from the head center. */
function scalpAt([x, y, z]: V3, style: number): number {
  const az = Math.abs(Math.atan2(x, z)) * 57.3; // 0 = front
  const el = Math.asin(Math.min(1, Math.max(-1, y))) * 57.3;
  // Lower edge of the hair around the head, in degrees above the head center.
  const line =
    az < 48 ? 40 - ramp(20, 48, az) * 6 : az < 74 ? 34 - ramp(48, 74, az) * 30 : az < 86 ? 4 - ramp(74, 80, az) * 26 : az < 112 ? -22 + ramp(86, 92, az) * 34 - ramp(100, 112, az) * 34 : -22 - ramp(112, 140, az) * 24;
  let inside = (el - line) / 14;
  if (style === HAIR.bald) inside = Math.min(inside, (22 - el - ramp(100, 180, az) * -6) / 12);
  if (style === HAIR.cap) inside = Math.min(inside, (14 - el) / 6);
  return Math.max(-1, Math.min(1, inside));
}

const gradient = (f: Field, [x, y, z]: V3): V3 => {
  const e = 0.0015;
  const g: V3 = [f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)];
  const l = len(...g) || 1;
  return [g[0] / l, g[1] / l, g[2] / l];
};
const unit = (v: V3): V3 => {
  const l = len(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The way the hair is combed at a point (not yet along the surface). */
function combed(p: V3, style: number, variant: number, part: number, rnd: number): V3 {
  const x = p[0];
  const y = p[1] - HY;
  const z = p[2];
  const tie = TIE[style];
  if (tie) return unit([tie[0] - p[0], tie[1] - p[1] + 0.02 * Math.sign(z), tie[2] - p[2]]);
  if (style === HAIR.long || style === HAIR.bob) {
    // From the parting to both sides, then down.
    const over = ramp(0.02, 0.09, y);
    return unit([(x > part ? 1 : -1) * over * 1.5, -0.35 - (1 - over) * 1.6, -0.55 * over - (z > 0.03 ? 0.5 : 0)]);
  }
  if (style === HAIR.curly) return unit([x * 6 + (rnd - 0.5), -0.6, z * 5 + (rnd * 7.3 - Math.floor(rnd * 7.3) - 0.5)]);
  // Short: away from the crown whorl; on top forward, back or to the side depending on the head.
  const wx = 0.016 * (variant % 2 ? 1 : -1);
  const away: V3 = unit([x - wx + (z + 0.055) * 0.5 * (variant % 2 ? 1 : -1), 0, z + 0.055]);
  const top = ramp(0.045, 0.085, y) * ramp(-0.05, 0.0, z);
  const style2: V3[] = [
    [0.5, 0, 0.8],
    [-0.9, 0, 0.35],
    [0.25, 0, -1],
    [1, 0, -0.35],
    [-0.35, 0, 0.9],
  ];
  const s = style2[variant % style2.length];
  const down = 1 - ramp(0.0, 0.08, y);
  return unit([away[0] * (1 - top) + s[0] * top, -down * 1.7 - 0.1, away[2] * (1 - top) + s[2] * top]);
}

/** Hair of a style; `variant` 0..HAIR_VARIANTS-1 changes parting, length, direction and every strand. */
export function hairMesh(style: number, variant: number, lod: Lod): HairMesh {
  const prims = bodyPrimitives(plainShape(style)).filter((p) => p.part === "hair");
  const outer = blend(prims.map(primitiveField), 0.022);
  const skull = ellipsoid(0, HY, 0, 0.0817, 0.1026, 0.0969);
  const out = { position: [] as number[], normal: [] as number[], index: [] as number[], uv: [] as number[], flow: [] as number[], tone: [] as number[] };
  const r = random(style * 97 + variant * 13 + 5);
  const cut = CUTS[style];
  const part = [0.02, -0.024, 0.002, -0.012, 0.03][variant % 5];
  const longer = [1, 0.82, 1.12, 0.9, 1.04][variant % 5];
  const fine = lod === "fine";

  inner(out, style, outer, skull, prims, fine, variant);
  if (!cut) return pack(out); // buzz cut: the inner volume with stubble is all

  const count = Math.round(cut.cards * (fine ? 1 : 0.42));
  const full = cut.width * (fine ? 1 : 1.75);
  const steps = fine ? cut.steps : Math.max(3, Math.round(cut.steps * 0.65));
  const lift = noise3(variant * 3.7, 1, style) * 0.0015;

  for (let i = 0; i < count; i++) {
    // Evenly spread directions (golden spiral), nudged a little.
    const t = (i + 0.5) / count;
    const ph = i * 2.399963 + r() * 0.5;
    const cy = 1 - 1.72 * t;
    const sy = Math.sqrt(Math.max(0, 1 - cy * cy));
    const u: V3 = [Math.sin(ph) * sy, cy, Math.cos(ph) * sy];
    const inside = scalpAt(u, style);
    const edge = noise3(u[0] * 9, u[1] * 9, u[2] * 9 + variant) * 0.35;
    // Fewer and fewer strands toward the border instead of a hard line.
    if (inside < edge * 0.6 + r() * (style === HAIR.bald ? 1.15 : 0.45) - 0.12) continue;
    // Root on the scalp (or on the nape): walk in from outside.
    const rootAt = root(u, outer, skull);
    if (!rootAt) continue;
    let p: V3 = rootAt;
    const nape = ramp(HY - 0.03, HY - 0.08, p[1]);
    const side = ramp(HY + 0.075, HY + 0.02, p[1]);
    let length = (cut.long[0] * (1 - side) + cut.long[1] * side) * (1 - nape) + cut.long[2] * nape;
    length *= longer * (0.72 + 0.5 * r());
    if (style !== HAIR.long && style !== HAIR.bob && !TIE[style]) length *= 0.45 + 0.55 * clamp01(inside * 1.6);
    // Thin single hairs at the border of a bald crown.
    const width = style === HAIR.bald ? full * (0.35 + 0.65 * clamp01(inside * 1.4)) : full;
    const seed = r();
    const under = cut.depth * Math.pow(r(), 1.6); // most ribbons lie near the outside
    const flick = cut.flick * (r() < 0.12 ? 2.2 : r());
    const ds = length / steps;
    let dir = combed(p, style, variant, part, seed);
    // The crown would stay thin, as all hair leads away from it: fill it from all sides.
    if (style === HAIR.short && len(p[0], p[1] - HY - 0.08, p[2] + 0.05) < 0.035) dir = unit([dir[0] + (r() - 0.5) * 2.4, dir[1], dir[2] + (r() - 0.5) * 2.4]);
    const column = Math.floor(r() * 4);
    const flip = r() < 0.5;
    const bright = 0.82 + 0.36 * r();
    const first = out.position.length / 3;
    const phase = seed * 6.28;
    const taper = cut.steps > 6 && !cut.curl ? 0.62 : 0.25;
    let made = 0;
    for (let k = 0; k <= steps; k++) {
      const s = k / steps;
      const n = gradient(outer, p);
      // Along the surface, then sideways across the ribbon.
      const dn = dir[0] * n[0] + dir[1] * n[1] + dir[2] * n[2];
      const along = unit([dir[0] - n[0] * dn, dir[1] - n[1] * dn, dir[2] - n[2] * dn]);
      const across = cross(n, along);
      const twist = (seed - 0.5) * 1.1 * (cut.curl ? 1.6 : 1);
      const ct = Math.cos(twist);
      const st = Math.sin(twist);
      // Full in the middle, pointed at the tip.
      const w = width * 0.5 * (0.6 + 0.4 * Math.min(1, s * 4)) * (1 - 0.82 * Math.max(0, (s - taper) / (1 - taper)) ** 1.3);
      const c: V3 = [...p];
      if (cut.curl) {
        // About one radian per step at most, else the curl turns into a zigzag.
        const a = phase + s * Math.min(length * 125, steps * 0.95);
        const rad = cut.curl * Math.min(1, s * 3);
        for (let j = 0; j < 3; j++) c[j] += (across[j] * Math.cos(a) + n[j] * (Math.sin(a) - 0.95)) * rad;
      }
      for (const e of [-1, 1]) {
        out.position.push(c[0] + (across[0] * ct + n[0] * st) * w * e, c[1] + (across[1] * ct + n[1] * st) * w * e, c[2] + (across[2] * ct + n[2] * st) * w * e);
        // Rounded shading: the edges of a ribbon look a little to the side.
        const m = unit([n[0] + across[0] * e * 0.35, n[1] + across[1] * e * 0.35, n[2] + across[2] * e * 0.35]);
        out.normal.push(...m);
        out.uv.push((column + (e < 0 === flip ? 0.03 : 0.97)) / 4, s);
        out.flow.push(...along);
        const deep = 1 - (under / cut.depth) * 0.45;
        out.tone.push(bright * deep * (0.6 + 0.4 * ramp(0, 0.3, s)), 1);
      }
      made++;
      // Next point: a step along the comb direction, back to the wanted depth under the outside.
      p = [p[0] + along[0] * ds, p[1] + along[1] * ds, p[2] + along[2] * ds];
      if (style === HAIR.long && p[1] < SH - 0.05 * longer + (seed - 0.5) * 0.085 + Math.abs(p[0]) * 0.35) break;
      if (style === HAIR.bob && p[1] < HY - 0.115 * (0.9 + longer * 0.12) + (seed - 0.5) * 0.034) break;
      const tie = TIE[style];
      if (tie && len(p[0] - tie[0], p[1] - tie[1], p[2] - tie[2]) < 0.022) break;
      const want = -under * ramp(0, 0.35, s) - (1 - ramp(0, 0.35, s)) * 0.003 + flick * ramp(0.55, 1, s) + lift;
      const d = outer(...p);
      const n2 = gradient(outer, p);
      const fix = want - d;
      p = [p[0] + n2[0] * fix, p[1] + n2[1] * fix, p[2] + n2[2] * fix];
      const next = combed(p, style, variant, part, seed);
      const wave = style === HAIR.long || style === HAIR.bob ? noise3(p[0] * 14 + variant * 9, p[1] * 11, p[2] * 14) * (variant % 2 ? 0.75 : 0.3) : noise3(p[0] * 40, p[1] * 40, p[2] * 40 + variant) * 0.6;
      dir = unit([dir[0] * 0.45 + next[0] * 0.55 + across[0] * wave * 0.5, dir[1] * 0.45 + next[1] * 0.55 + across[1] * wave * 0.5, dir[2] * 0.45 + next[2] * 0.55 + across[2] * wave * 0.5]);
    }
    for (let k = 0; k < made - 1; k++) {
      const a = first + k * 2;
      out.index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
    // Ribbons cut short still end in thin tips.
    if (made > 1 && made <= steps) for (let k = 0; k < made; k++) for (let e = 0; e < 2; e++) out.uv[(first + k * 2 + e) * 2 + 1] = k / (made - 1);
  }
  if (style === HAIR.tied) tail(out, r, variant, fine);
  if (style === HAIR.bun) knot(out, r, variant, fine);
  return pack(out);
}

type Parts = { position: number[]; normal: number[]; index: number[]; uv: number[]; flow: number[]; tone: number[] };

function pack(o: Parts): HairMesh {
  return {
    position: new Float32Array(o.position),
    normal: new Float32Array(o.normal),
    index: new Uint32Array(o.index),
    uv: new Float32Array(o.uv),
    flow: new Float32Array(o.flow),
    tone: new Float32Array(o.tone),
  };
}

/** Point of the scalp in direction u from the head center, a little inside the hair. */
function root(u: V3, outer: Field, skull: Field): V3 | null {
  for (let t = 0.15; t > 0.03; t -= 0.002) {
    const p: V3 = [u[0] * t, HY + u[1] * t, u[2] * t];
    if (outer(...p) < 0) {
      // Down to the skin where the skull is near, else just below the surface.
      const d = skull(...p);
      const n = gradient(outer, p);
      const k = Math.min(0.004, Math.max(0.001, d));
      return [p[0] - n[0] * k, p[1] - n[1] * k, p[2] - n[2] * k];
    }
  }
  return null;
}

/** The volume under the ribbons: hides the scalp, dark; at the hairline it thins out to stubble. */
function inner(out: Parts, style: number, outer: Field, skull: Field, prims: Parameters<typeof boundsOf>[0], fine: boolean, variant: number) {
  const stubble = style === HAIR.buzz || style === HAIR.bald;
  const sink = stubble ? 0.0006 : style === HAIR.curly ? 0.013 : style === HAIR.long || style === HAIR.bob ? 0.005 : 0.0045;
  const long = style === HAIR.long;
  const f: Field = (x, y, z) => {
    let d = outer(x, y, z) + sink;
    if (!stubble && d < 0.03) d += noise3(x * 60, y * (long ? 9 : 24), z * 60) * 0.002;
    // Never below the skin where there is hair, so the scalp does not shine through.
    if (!stubble) d = Math.min(d, skull(x, y, z) - 0.0012);
    // Open at the face, the ears and below the neckline.
    const face = ellipsoid(0, HY - 0.036, 0.094, 0.078, 0.087, 0.078)(x, y, z);
    d = Math.max(d, -face + noise3(x * 85, y * 30, z * 85) * 0.004);
    const covers = long || style === HAIR.bob || style === HAIR.curly;
    if (!covers) {
      d = Math.max(d, -ellipsoid(0.092, HY - 0.02, 0.0, 0.026, 0.036, 0.027)(Math.abs(x), y, z));
      if (z > -0.1) d = Math.max(d, HY - 0.088 - y);
    } else if (long) d = Math.max(d, SH - 0.025 - y);
    else d = Math.max(d, HY - 0.1 - y);
    return d;
  };
  const cell = fine ? 0.0085 : 0.0135;
  const s = meshField(f, boundsOf(prims, cell * 2 + 0.006), cell);
  const first = out.position.length / 3;
  for (let i = 0; i < s.position.length; i += 3) {
    const p: V3 = [s.position[i], s.position[i + 1], s.position[i + 2]];
    const n: V3 = [s.normal[i], s.normal[i + 1], s.normal[i + 2]];
    out.position.push(...p);
    out.normal.push(...n);
    const dir = combed(p, style, variant, 0, 0.5);
    const dn = dir[0] * n[0] + dir[1] * n[1] + dir[2] * n[2];
    out.flow.push(...unit([dir[0] - n[0] * dn, dir[1] - n[1] * dn, dir[2] - n[2] * dn]));
    out.uv.push(-1, 0.5);
    const u = unit([p[0], p[1] - HY, p[2]]);
    const inside = scalpAt(u, style);
    // Thins out over the last centimeters before the hairline; bald: over the crown.
    const cover = style === HAIR.long || style === HAIR.bob || style === HAIR.curly ? 1 : clamp01(inside * (style === HAIR.bald ? 0.75 : stubble ? 1.25 : 1.9) + 0.02);
    out.tone.push(stubble ? 0.8 : 0.42, cover);
  }
  for (const k of s.index) out.index.push(first + k);
}

/** Free ribbons along a curve given as points and radius. */
function strandsAlong(out: Parts, r: () => number, count: number, width: number, path: (t: number, a: number, q: number) => { p: V3; n: V3 }, steps: number) {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + r();
    const q = Math.sqrt(r()) * 0.35 + 0.65;
    const t0 = r() * 0.25;
    const t1 = 1 - r() * 0.3;
    const column = Math.floor(r() * 4);
    const bright = 0.8 + 0.4 * r();
    const first = out.position.length / 3;
    const pts = Array.from({ length: steps + 1 }, (_, k) => path(t0 + ((t1 - t0) * k) / steps, a, q));
    pts.forEach(({ p, n }, k) => {
      const b = pts[Math.min(steps, k + 1)].p;
      const c = pts[Math.max(0, k - 1)].p;
      const along = unit([b[0] - c[0], b[1] - c[1], b[2] - c[2]]);
      const across = cross(n, along);
      const w = width * 0.5 * (1 - 0.75 * Math.max(0, k / steps - 0.6) * 2.5);
      for (const e of [-1, 1]) {
        out.position.push(p[0] + across[0] * w * e, p[1] + across[1] * w * e, p[2] + across[2] * w * e);
        out.normal.push(...unit([n[0] + across[0] * e * 0.3, n[1] + across[1] * e * 0.3, n[2] + across[2] * e * 0.3]));
        out.uv.push((column + (e < 0 ? 0.03 : 0.97)) / 4, k / steps);
        out.flow.push(...along);
        out.tone.push(bright * (0.55 + 0.45 * q), 1);
      }
    });
    for (let k = 0; k < steps; k++) {
      const v = first + k * 2;
      out.index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
    }
  }
}

/** Ponytail: hangs from the knot, thickest in the middle, ending in a point. */
function tail(out: Parts, r: () => number, variant: number, fine: boolean) {
  const sway = (variant - 2) * 0.004;
  strandsAlong(
    out,
    r,
    fine ? 190 : 80,
    fine ? 0.011 : 0.018,
    (t, a, q) => {
      const y = HY + 0.02 - t * 0.185;
      const z = -0.118 - Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.6) * 0.02 + t * 0.012;
      const rad = 0.0215 * q * (0.45 + 0.85 * Math.sin(Math.min(1, 0.18 + t * 0.85) * Math.PI) ** 0.8);
      const n: V3 = [Math.sin(a), 0, Math.cos(a)];
      return { p: [n[0] * rad * 1.1 + sway * t * 4 + noise3(a * 2, t * 4, variant) * 0.004, y, z + n[2] * rad * 0.9], n };
    },
    7,
  );
}

/** Bun: strands wound around a ball. */
function knot(out: Parts, r: () => number, variant: number, fine: boolean) {
  const c: V3 = [0, HY + 0.045, -0.118];
  strandsAlong(
    out,
    r,
    fine ? 200 : 90,
    fine ? 0.01 : 0.017,
    (t, a, q) => {
      // Great circles, each tilted differently.
      const turn = t * 3.4 + a * 2;
      const tilt = Math.sin(a * 3 + variant) * 0.9;
      const x = Math.cos(turn);
      const y0 = Math.sin(turn);
      const n: V3 = unit([x, y0 * Math.cos(tilt), -y0 * Math.sin(tilt) - 0.35]);
      const rad = q * 0.96 * (1 + noise3(a * 3, t * 5, variant) * 0.05);
      return { p: [c[0] + n[0] * 0.044 * rad, c[1] + n[1] * 0.038 * rad, c[2] + n[2] * 0.036 * rad], n };
    },
    7,
  );
}
