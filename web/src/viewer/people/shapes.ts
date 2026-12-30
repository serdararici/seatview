// Detailed surfaces of a seated person: garments with folds, collars and
// hoods, bare arms, neck and hands, faces and ears, headscarves and caps. Pure
// math, runs in a worker (worker.ts). Everything is carved out of, or stays
// within about a centimeter of, the solids of engine/people/body.ts.
// Local frame of the body model, meters. The strands of the hair are in hair.ts.

import { armOf, bodyPrimitives, type BodyShape, HAIR, HEAD_UP as HY, plainShape, POSE, type Primitive, SHOULDER as SH, TOP } from "@/engine/people/body";
import { scalpCover } from "./hair";
import { blend, boundsOf, type Box, ellipsoid, type Field, len, meshField, noise3, primitiveField, type Surface } from "./field";

/** Surface kinds of the cloth material (see materials.ts). */
export const KIND = { tee: 0, shirt: 1, knit: 2, hoodie: 3, jacket: 4, trousers: 5, scarf: 6, plain: 7, veil: 8, drape: 9 } as const;

export interface Mesh extends Surface {
  /** Per vertex, multiplied with the color of the person (shade in folds, lips, brows). */
  color: Float32Array;
  /** Per vertex, 0..1: painted hair on the skin (heads without strands). */
  hair?: Float32Array;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Smooth union / subtraction with a joint of `k` meters. */
const join = (a: number, b: number, k: number) => {
  const h = Math.max(0, k - Math.abs(a - b)) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
/** Smooth intersection: a rounded edge instead of a sharp one. */
const cut = (a: number, b: number, k: number) => -join(-a, -b, k);
const carve = (a: number, b: number, k: number) => -join(-a, b, k);
/** A crease: 1 along thin winding lines, 0 between them. */
const crease = (x: number, y: number, z: number) => {
  const n = 1 - Math.abs(noise3(x, y, z)) * 1.6;
  return n > 0 ? n * n * n : 0;
};

/** Meshes a field and colors its vertices. */
function paint(f: Field, box: Box, cell: number, tone: (x: number, y: number, z: number, n: [number, number, number]) => number | [number, number, number]): Mesh {
  const s = meshField(f, box, cell);
  const color = new Float32Array(s.position.length);
  for (let i = 0; i < color.length; i += 3) {
    const c = tone(s.position[i], s.position[i + 1], s.position[i + 2], [s.normal[i], s.normal[i + 1], s.normal[i + 2]]);
    if (typeof c === "number") color.fill(c, i, i + 3);
    else color.set(c, i);
  }
  return { ...s, color };
}

// --- Garments ---------------------------------------------------------------

/** How deep the folds are, how close they lie and how soft (per TOP). */
const FOLDS = [
  { deep: 0.0125, scale: 1, joint: 0.034 }, // T-shirt
  { deep: 0.014, scale: 1.12, joint: 0.032 }, // shirt
  { deep: 0.011, scale: 0.75, joint: 0.045 }, // knitted sweater
  { deep: 0.015, scale: 0.68, joint: 0.05 }, // hooded sweater
  { deep: 0.0165, scale: 0.8, joint: 0.04 }, // jacket
];

/** Depth of the folds in the cloth of the upper body, 0..1. */
function foldAt(x: number, y: number, z: number, k: number, seed: number): number {
  const ax = Math.abs(x);
  // Each kind of fold only counts in its own zone; skip the noise elsewhere.
  const back = smooth(SH - 0.02, SH - 0.14, y);
  const armpit = smooth(0.2, 0.04, len(ax - 0.17, y - (SH - 0.17), 0));
  const waist = smooth(0.3, 0.13, y);
  const arm = ax > 0.165 ? smooth(0.165, 0.2, ax) * smooth(SH - 0.08, SH - 0.2, y) : 0;
  // Long soft folds falling from the shoulder blades, bent a little by a slow wave.
  const drape = back > 0 ? crease(x * 11 * k + noise3(x * 5 + seed, y * 4, z * 5) * 0.7 + seed, y * 3.4 * k, z * 7 * k) * back : 0;
  // Pulled from the armpit toward the spine.
  const pull = armpit > 0 ? crease((ax - 0.17) * 6 * k + (y - SH) * 13 * k + seed * 2, (y - SH) * 3, z * 6) * armpit : 0;
  // Pushed together at the waist by sitting.
  const gather = waist > 0 ? crease(x * 4.5 * k + seed, y * 21 * k + noise3(x * 9, y * 5, seed) * 1.3, z * 5) * waist : 0;
  // Rings around the bent sleeves.
  const sleeve = arm > 0 ? crease(x * 9, y * 20 * k + z * 14 * k + seed, z * 7) * arm : 0;
  return Math.min(1, drape * 0.75 + pull * 0.7 + gather * 0.85 + sleeve * 0.75);
}

/** Distance to a band around the neck: radius r (growing by `flare` per meter downward), from y0 to y1. */
function neckBand(x: number, y: number, z: number, r: number, thick: number, y0: number, y1: number, flare: number): number {
  const cz = -0.038 + (y - SH) * 0.16; // the neck leans forward
  const rad = Math.sqrt((x / 1.03) ** 2 + (z - cz) ** 2);
  const side = Math.abs(rad - (r + (y1 - y) * flare)) - thick;
  // Lower at the throat than at the back.
  const front = smooth(-0.02, 0.05, z - cz) * 0.016;
  const cap = Math.max(y - (y1 - front), y0 - front - y);
  return Math.max(side, cap) + (side > 0 && cap > 0 ? Math.min(side, cap) * 0.4 : 0);
}

function garment(shape: BodyShape, cell: number): Mesh {
  const { top, pose } = shape;
  const all = bodyPrimitives(shape).filter((p) => p.part === "clothes");
  const style = FOLDS[top];
  // A T-shirt ends above the elbow; the bare arm is drawn with the skin.
  const forearms = all.filter((p) => p.kind === "capsule" && p.a[1] < SH - 0.2 && Math.abs(p.a[0]) > 0.1);
  const worn = top === TOP.tee ? all.filter((p) => !forearms.includes(p)) : all;
  // The hood and the collar are shaped by hand below.
  const base = blend(worn.filter((p) => !(p.kind === "sphere" && p.c[2] < -0.1)).map(primitiveField), style.joint);
  const seed = top * 7.3 + pose * 3.1 + shape.build * 1.7;
  const hem = SH - 0.225;
  const cuffs = [-1, 1].map((s) => armOf(pose, s as -1 | 1));
  const f: Field = (x, y, z) => {
    let d = base(x, y, z);
    // Folds only matter near the surface.
    if (d < 0.02 && d > -0.02) {
      const fold = foldAt(x, y, z, style.scale, seed);
      d += fold * style.deep - 0.004 + noise3(x * 13 + seed, y * 11, z * 13) * 0.0025;
      // The furrow of the spine shows through the cloth.
      if (z < -0.06) d += Math.exp(-((x / 0.022) ** 2)) * 0.004 * smooth(0.2, 0.34, y) * smooth(SH + 0.02, SH - 0.06, y);
    }
    // Open at the neck; the collar follows as a finer mesh.
    d = Math.max(d, y - (SH + 0.036) + smooth(-0.04, 0.04, z) * (top === TOP.tee ? 0.03 : 0.012));
    if (top === TOP.tee) {
      if (Math.abs(x) > 0.15) d = Math.max(d, hem - y + noise3(x * 20, 1, z * 20) * 0.004);
      return d;
    }
    // The sleeves end at the wrist.
    for (const { elbow: e, hand: h } of cuffs) {
      const ux = h[0] - e[0];
      const uy = h[1] - e[1];
      const uz = h[2] - e[2];
      const along = ((x - h[0]) * ux + (y - h[1]) * uy + (z - h[2]) * uz) / len(ux, uy, uz);
      if (along > -0.02 && len(x - h[0], y - h[1], z - h[2]) < 0.09) d = Math.max(d, along - 0.004);
    }
    return d;
  };
  const body = paint(f, boundsOf(all, cell * 2 + 0.014), cell, (x, y, z) => {
    const fold = foldAt(x, y, z, style.scale, seed);
    // Darker in the folds and where the arms lie against the body.
    const inside = smooth(0.035, 0, Math.abs(Math.abs(x) - 0.165)) * smooth(SH - 0.12, SH - 0.22, y);
    return (1 - 0.5 * fold) * (1 - 0.35 * inside) * (0.55 + 0.45 * smooth(0.08, 0.3, y));
  });
  return merge(body, collar(top, shape.build, seed, cell < 0.015 ? 0.0046 : 0.0062));
}

/** What sits around the neck: rib, shirt collar, hood or standing collar. */
function collar(top: number, build: number, seed: number, cell: number): Mesh {
  const neckAxis = (y: number) => -0.038 + (y - SH) * 0.16;
  const ring = (x: number, y: number, z: number, r: number, up: number, drop: number, thick: number) =>
    len(Math.sqrt(x * x + (z - neckAxis(y)) ** 2) - r, y - (SH + up) + smooth(-0.02, 0.05, z) * drop, 0) - thick;
  const back = blend(bodyPrimitives({ ...plainShape(HAIR.short), build }).filter((p) => p.part === "clothes").map(primitiveField), 0.046);
  // Shallow swags hanging between the shoulders, and the seam down the middle of the hood.
  const swag = (x: number, y: number) => pleat((SH + 0.03 - y + x * x * 4.2) * 21 + noise3(x * 7, y * 6, seed) * 0.35) * smooth(0.1, 0.05, Math.abs(x));
  const seam = (x: number) => Math.exp(-((x / 0.0035) ** 2));
  const fields: Field[] = [
    (x, y, z) => ring(x, y, z, 0.0625, 0.034, 0.03, 0.0065),
    (x, y, z) => {
      // Stands at the neck, turned down on the outside with two points in front.
      const stand = neckBand(x, y, z, 0.0555, 0.0052, SH + 0.02, SH + 0.07, 0.05);
      const fall = neckBand(x, y, z, 0.0585, 0.005, SH + 0.03, SH + 0.07, 0.2);
      return join(Math.min(stand, fall), len(Math.sqrt(x * x + (z - neckAxis(y)) ** 2) - 0.058, y - (SH + 0.069) + smooth(-0.02, 0.05, z - neckAxis(y)) * 0.016, 0) - 0.006, 0.004);
    },
    (x, y, z) => ring(x, y, z, 0.061, 0.043, 0.016, 0.0095),
    (x, y, z) => {
      // The empty hood lies flat on the back: two layers of cloth in the shape of a rounded triangle,
      // open at the top, where its edge runs around the neck.
      const low = SH - 0.092 + Math.abs(x) ** 1.7 * 3.4;
      const flat = cut(cut(back(x, y, z) - 0.0072, (low - y) * 0.75, 0.007), z + 0.055, 0.02);
      const lie = ellipsoid(0, SH + 0.012, -0.1, 0.098, 0.044, 0.042)(x, y, z);
      const hollow = ellipsoid(0, SH + 0.066, -0.078, 0.078, 0.034, 0.038)(x, y, z);
      const rim = len(Math.sqrt((x * 0.9) ** 2 + (z + 0.034) ** 2) - 0.0615, (y - (SH + 0.04) + smooth(-0.03, 0.06, z) * 0.026) * 0.7, 0) - 0.006;
      let d = join(carve(join(flat, lie, 0.02), hollow, 0.012), rim, 0.012);
      if (d < 0.012 && d > -0.012 && z < -0.05) d += 0.0002 - swag(x, y) * 0.0035 + seam(x) * 0.0012;
      return d;
    },
    (x, y, z) => Math.max(neckBand(x, y, z, 0.0635, 0.0065, SH + 0.01, SH + 0.076, 0.22) + noise3(x * 18, y * 9, z * 18) * 0.002, z > 0 ? 0.022 - Math.abs(x) : -1),
  ];
  const box: Box = { min: [-0.135, SH - 0.115, -0.215], max: [0.135, SH + 0.09, 0.075] };
  return paint(fields[top], box, cell, (x, y, z) => (top === TOP.hoodie ? (z < -0.05 ? 0.84 + 0.12 * swag(x, y) - 0.12 * seam(x) : 0.92) : 0.94));
}

function merge(a: Mesh, b: Mesh): Mesh {
  const join2 = (p: Float32Array, q: Float32Array) => {
    const out = new Float32Array(p.length + q.length);
    out.set(p);
    out.set(q, p.length);
    return out;
  };
  const index = new Uint32Array(a.index.length + b.index.length);
  index.set(a.index);
  const n = a.position.length / 3;
  b.index.forEach((v, i) => (index[a.index.length + i] = v + n));
  return { position: join2(a.position, b.position), normal: join2(a.normal, b.normal), color: join2(a.color, b.color), index };
}

function legs(shape: BodyShape, cell: number): Mesh {
  const prims = bodyPrimitives(shape).filter((p) => p.part === "trousers");
  const base = blend(prims.map(primitiveField), 0.03);
  return paint(
    (x, y, z) => base(x, y, z) + crease(x * 12, y * 12, z * 16) * 0.007 - 0.002,
    boundsOf(prims, cell * 2 + 0.01),
    cell,
    (x, y, z) => (1 - 0.35 * crease(x * 12, y * 12, z * 16)) * (0.7 + 0.3 * smooth(-0.2, 0.05, y)),
  );
}

/** Scarf around the neck: two loose turns and an end hanging down the back. */
function neckScarf(cell: number): Mesh {
  const prims = bodyPrimitives({ ...plainShape(HAIR.short), wrap: true }).filter((p) => p.part === "wrap");
  // Narrow, mostly flat folds that run along the scarf and drift up and down a little.
  const fold = (a: number, y: number) => pleat((y - SH) * 44 + Math.sin(a + 0.6) * 1.5 + noise3(Math.sin(a) * 1.8, Math.cos(a) * 1.8, 4) * 0.7);
  const f: Field = (x, y, z) => {
    const a = Math.atan2(x, z + 0.038);
    const rad = Math.sqrt((x * 0.92) ** 2 + (z + 0.038) ** 2);
    const uneven = noise3(Math.sin(a) * 1.6, 3 + Math.cos(a) * 1.6, y * 9) * 0.0025;
    // Two turns of thin cloth, taller than thick; the outer one crosses over the other.
    const turn = (up: number, r: number, tilt: number) => len(rad - r, (y - (SH + up) - Math.sin(a + up * 60) * tilt) * 0.52, 0) - 0.0165;
    return join(turn(0.036, 0.07, 0.009), turn(0.068, 0.0655, 0.005), 0.006) + uneven + 0.0015 - fold(a, y) * 0.0038;
  };
  return paint(f, boundsOf(prims, cell * 2 + 0.014), cell, (x, y, z) => 0.8 + 0.2 * fold(Math.atan2(x, z + 0.038), y));
}

// --- Skin ---------------------------------------------------------------------

/** Neck, hands and (under short sleeves) bare arms. */
function limbs(shape: BodyShape, cell: number): Mesh {
  const all = bodyPrimitives(shape);
  const skin = all.filter((p) => p.part === "skin" && p.group !== "head" && !(p.kind === "sphere"));
  const parts: Field[] = skin.map(primitiveField);
  const bounds: Primitive[] = [...skin];
  for (const s of [-1, 1] as const) {
    const { elbow, hand } = armOf(shape.pose, s);
    if (shape.top === TOP.tee) {
      const upper: Primitive = { kind: "capsule", a: [s * 0.19, SH - 0.17, -0.03], b: elbow, r: 0.039, part: "skin" };
      const lower: Primitive = { kind: "capsule", a: elbow, b: hand, r: 0.031, part: "skin" };
      parts.push(primitiveField(upper), primitiveField(lower));
      bounds.push(upper, lower);
    }
    parts.push(handField(elbow, hand, shape.pose, s));
    bounds.push({ kind: "sphere", c: hand, r: 0.09, part: "skin" });
  }
  const neck = blend(parts, 0.02);
  const f: Field = (x, y, z) => {
    let d = neck(x, y, z);
    if (y > SH - 0.03 && Math.abs(x) < 0.09) {
      // The neck widens into the shoulders; two cords and a hollow between them at the nape.
      const base = ellipsoid(0, SH + 0.005, -0.045, 0.085, 0.036, 0.058)(x, y, z);
      d = join(d, base, 0.045);
      if (z < -0.03) d += Math.exp(-((x / 0.011) ** 2)) * 0.0016 - Math.exp(-(((Math.abs(x) - 0.022) / 0.013) ** 2)) * 0.001;
      // Creases of the skin.
      d += Math.exp(-(((y - (SH + 0.098 + x * x * 3)) / 0.0035) ** 2)) * 0.0009;
    }
    return d;
  };
  return paint(f, boundsOf(bounds, cell * 2 + 0.03), cell, (x, y, z) => {
    if (y < SH - 0.05) return 1 - 0.16 * clamp01(noise3(x * 60, y * 60, z * 60));
    // Shaded under the hair and at the collar; a little redder at the nape.
    const shade = 0.72 + 0.28 * smooth(SH + 0.02, SH + 0.07, y);
    return [shade, shade * 0.95, shade * 0.92];
  });
}

/** A hand past the wrist: palm, four fingers together (bent) and a thumb. */
function handField(elbow: readonly number[], hand: readonly number[], pose: number, s: number): Field {
  const u = norm([hand[0] - elbow[0], hand[1] - elbow[1], hand[2] - elbow[2]]);
  // Which way the back of the hand looks, and across the knuckles.
  const want: number[] = pose === POSE.clap || pose === POSE.film ? [s, 0, 0] : pose === POSE.chin && s > 0 ? [0, 0, 1] : [0, 1, 0.2];
  const across = norm(cross(want, u));
  const out = cross(u, across);
  const at = (a: number, b: number, c: number): [number, number, number] => [0, 1, 2].map((i) => hand[i] + u[i] * a + across[i] * b + out[i] * c) as [number, number, number];
  const bend = pose === POSE.clap ? 0 : -0.02;
  const cap = (a: [number, number, number], b: [number, number, number], r: number) => primitiveField({ kind: "capsule", a, b, r, part: "skin" });
  const palm = blend([cap(at(-0.03, 0, 0), at(0.01, 0, 0), 0.024), ...[-0.024, -0.008, 0.008, 0.024].map((b) => cap(at(0.015, b * 0.7, 0), at(0.055, b, 0.002), 0.0125))], 0.012);
  const fingers = [-0.026, -0.009, 0.009, 0.025].map((b, i) => cap(at(0.058, b, 0.002), at(0.09 - Math.abs(i - 1.4) * 0.006, b * 0.95, bend), 0.0088));
  const thumb = cap(at(0.012, -s * 0.024, -0.004), at(0.055, -s * 0.044, -0.016), 0.0105);
  const all = [palm, ...fingers, thumb];
  return (x, y, z) => {
    if (len(x - hand[0], y - hand[1], z - hand[2]) > 0.16) return len(x - hand[0], y - hand[1], z - hand[2]) - 0.1;
    let d = Infinity;
    for (const g of all) d = d === Infinity ? g(x, y, z) : join(d, g(x, y, z), 0.005);
    return d;
  };
}

function cross(a: readonly number[], b: readonly number[]): number[] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a: readonly number[]): number[] {
  const l = Math.sqrt(a[0] ** 2 + a[1] ** 2 + a[2] ** 2) || 1;
  return a.map((v) => v / l);
}

/** Outer ear, on the +x side: rim, hollow and lobe, turned a little away from the head. */
function ear(x: number, y: number, z: number): number {
  // Ear frame: v up along the ear (leaning back), w front to back, h out of its plane.
  const px = x - 0.081;
  const py = y - (HY - 0.014);
  const pz = z + 0.006;
  const c = Math.cos(0.42);
  const s = Math.sin(0.42);
  const w0 = -pz * c + px * s;
  const h = px * c + pz * s;
  const w = w0 - py * 0.2;
  const v = py;
  const rad = Math.sqrt((w / 0.0165) ** 2 + (v / 0.029) ** 2);
  const plate = Math.max((rad - 1) * 0.0165, Math.abs(h - 0.004 - w * 0.2) - 0.0032);
  const rim = len((rad - 0.88) * 0.018, h - 0.0065 - w * 0.25, 0) - 0.0034;
  const bowl = ellipsoid(0.008, 0.002, -0.004, 0.006, 0.0135, 0.0095)(h, v, w);
  const lobe = len(h - 0.004, v + 0.026, (w + 0.003) * 0.9) - 0.0068;
  let d = join(plate, lobe, 0.006);
  if (v > -0.02) d = join(d, rim, 0.004);
  return carve(d, bowl, 0.004);
}

/** Head without hair: skull, brow, cheeks, nose, lips, chin and ears. `v` varies the proportions and the painted hair of bald heads. */
function face(male: boolean, v: number, hairStyle: number, cell: number): Mesh {
  const ears = hairStyle !== HAIR.scarf;
  const bare = hairStyle === HAIR.bald || hairStyle === HAIR.shaved;
  // Without a volume of hair the scalp itself fills the outline of the body model.
  const scalp = bare ? blend(bodyPrimitives(plainShape(hairStyle)).filter((p) => p.part === "hair").map(primitiveField), 0.03) : null;
  const wide = [0, 0.0025, -0.002][v % 3];
  const jaw = male ? 0.003 : -0.002;
  const y0 = HY;
  const skull = ellipsoid(0, y0, 0, 0.0817 + wide * 0.4, 0.1026, 0.0969);
  const solids: [Field, number][] = [
    [ellipsoid(0, y0 - 0.056, 0.03, 0.054 + jaw + wide, 0.05, 0.056), 0.03], // jaw
    [ellipsoid(0, y0 - 0.094, 0.066, 0.02 + jaw, 0.015, 0.018), 0.022], // chin
    [ellipsoid(0, y0 + 0.021, 0.083, 0.046, 0.01, 0.014), 0.02], // brow
    [(x, y, z) => ellipsoid(0.043, y0 - 0.026, 0.066, 0.02, 0.015, 0.02)(Math.abs(x), y, z), 0.024], // cheekbones
    [primitiveField({ kind: "capsule", a: [0, y0 + 0.006, 0.094], b: [0, y0 - 0.03, 0.109 + jaw * 0.5], r: 0.0068, part: "skin" }), 0.012], // bridge of the nose
    [(x, y, z) => ellipsoid(0.0085, y0 - 0.034, 0.1, 0.0085, 0.0075, 0.01)(Math.abs(x), y, z), 0.007], // nostrils
    [ellipsoid(0, y0 - 0.0585, 0.0885, 0.021, 0.0055, 0.0085), 0.006], // upper lip
    [ellipsoid(0, y0 - 0.0695, 0.0875, 0.0175, 0.0058, 0.0085), 0.006], // lower lip
  ];
  const socket = ellipsoid(0.031, y0 + 0.001, 0.1, 0.017, 0.0105, 0.0165);
  const ball = ellipsoid(0.031, y0 + 0.0005, 0.0745, 0.0125, 0.012, 0.0125);
  const mouth = ellipsoid(0, y0 - 0.0635, 0.1, 0.021, 0.0011, 0.012);
  const f: Field = (x, y, z) => {
    let d = skull(x, y, z);
    if (scalp) d = join(d, scalp(x, y, z) + 0.0015, 0.008);
    if (z > -0.03 && y < y0 + 0.05) {
      const ax = Math.abs(x);
      for (const [g, k] of solids) d = join(d, g(x, y, z), k);
      if (z > 0.04) {
        d = carve(d, socket(ax, y, z), 0.014);
        d = Math.min(d, ball(ax, y, z));
        d = carve(d, mouth(x, y, z), 0.003);
      }
    }
    if (ears && Math.abs(x) > 0.066) d = join(d, ear(Math.abs(x), y, z), 0.005);
    return d;
  };
  const box: Box = { min: [-0.112, y0 - 0.125, bare ? -0.124 : -0.108], max: [0.112, y0 + 0.112, 0.13] };
  const mesh = paint(f, box, cell, (x, y, z) => {
    const ax = Math.abs(x);
    if (z > 0.05) {
      const eye = ball(ax, y, z);
      if (eye < 0.0012 && Math.abs(y - y0) < 0.0062) return len(ax - 0.031, y - y0, 0) < 0.0056 ? [0.1, 0.07, 0.05] : [0.88, 0.95, 1.05];
      if (y > y0 + 0.0145 && y < y0 + 0.0255 && ax > 0.012 && ax < 0.05) return [0.3, 0.24, 0.2]; // eyebrows
      if (Math.abs(y - (y0 - 0.064)) < 0.0105 && ax < 0.021 - Math.abs(y - (y0 - 0.064)) * 0.7) return [0.86, 0.56, 0.54];
    }
    if (ax > 0.083) return [1.02, 0.86, 0.8]; // ears: redder
    // Shadow of a shaved or short beard.
    if (male && v !== 1 && y < y0 - 0.03 && z > 0.005) {
      const beard = smooth(y0 - 0.028, y0 - 0.05, y) * smooth(0.0, 0.03, z) * (v === 2 ? 0.72 : 0.3);
      return [1 - beard * 0.85, 1 - beard * 0.88, 1 - beard * 0.85];
    }
    const blush = z > 0.03 ? smooth(0.03, 0, len(ax - 0.045, y - (y0 - 0.03), 0)) : 0;
    return [1, 1 - blush * 0.08, 1 - blush * 0.08];
  });
  if (!bare) return mesh;
  const p = mesh.position;
  const hair = new Float32Array(p.length / 3);
  // None on the ears.
  for (let i = 0; i < hair.length; i++) hair[i] = Math.abs(p[i * 3]) > 0.0875 && p[i * 3 + 2] > -0.04 ? 0 : scalpCover(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], hairStyle, v);
  return { ...mesh, hair };
}

// --- Headwear -------------------------------------------------------------------

/**
 * Flat pleats of thin cloth: 0 on the lying side, rising slowly to 1 and
 * falling off at the fold. `p` counts the pleats across.
 */
const pleat = (p: number) => {
  const f = p - Math.floor(p);
  return f < 0.78 ? smooth(0, 0.78, f) : smooth(1, 0.78, f);
};

/** How the scarf is worn: ends tucked in, pointed shawl on the back, or smooth over the shoulders. Hem heights below the shoulders at the spine, m, and its rise to the sides. */
const WORN = [
  { hem: 0.035, rise: 0.12 },
  { hem: 0.165, rise: 0.85 },
  { hem: 0.105, rise: 0.22 },
];

/** Headscarf on the head and the neck: thin cloth that follows the head, with a few flat folds running to the nape. */
function headscarf(v: number, cell: number): Mesh {
  const prims = bodyPrimitives(plainShape(HAIR.scarf)).filter((p) => p.part === "cover");
  const head = primitiveField(prims[0]);
  // The gathered hair under the cloth, low at the back of the head.
  const knot = ellipsoid(0, HY - 0.028, -0.063, 0.054, 0.04, 0.036);
  const neck = primitiveField({ kind: "capsule", a: [0, HY - 0.05, -0.03], b: [0, SH - 0.01, -0.046], r: 0.0765, scale: [1.1, 1, 1.05], part: "cover" });
  const open = ellipsoid(0, HY - 0.028, 0.1, 0.064, 0.086, 0.075);
  const side = v % 2 ? 1 : -1;
  const fold = (x: number, y: number, z: number) => {
    // From above the ears down to the nape, closer together toward the nape; the cloth crosses over to one side.
    const wave = noise3(x * 7 + v * 5, y * 6, z * 7) * 0.5;
    const around = pleat((y - HY) * 19 - x * side * 11 - Math.abs(x) * 5 + wave + v * 0.37) * smooth(HY + 0.055, HY - 0.05, y) * smooth(0.07, 0.0, z);
    // Around the neck the cloth lies in two or three wraps, slightly slanted.
    const wraps = pleat((y - SH) * 27 + x * side * 6 + wave) * smooth(HY - 0.07, HY - 0.1, y);
    return Math.min(1, around * 0.8 + wraps * 0.7);
  };
  const f: Field = (x, y, z) => {
    let d = join(join(head(x, y, z), knot(x, y, z), 0.03), neck(x, y, z), 0.032);
    if (d < 0.015 && d > -0.015) d += 0.002 - fold(x, y, z) * 0.0032 + noise3(x * 13, y * 11, z * 13 + v) * 0.0012;
    d = Math.max(d, SH - 0.005 - y);
    return carve(d, open(x, y, z), 0.004);
  };
  const mesh = paint(f, boundsOf(prims, cell * 2 + 0.012), cell, (x, y, z) => 0.86 + 0.14 * fold(x, y, z));
  return withHem(mesh, () => 1);
}

/** The scarf on the shoulders and the back: a thin layer over the clothes that ends in a visible edge. */
function drape(top: number, build: number, v: number, cell: number): Mesh {
  const shape = { ...plainShape(HAIR.short), top, build };
  const worn = WORN[v % 3];
  const clothes = blend(bodyPrimitives(shape).filter((p) => p.part === "clothes").map(primitiveField), 0.045);
  // The cloth bridges the corner between neck and shoulders.
  const slope = primitiveField({ kind: "capsule", a: [0, SH + 0.1, -0.04], b: [0, SH + 0.01, -0.05], r: 0.0765, scale: [1.1, 1, 1.04], part: "cover" });
  const side = v % 2 ? 1 : -1;
  const hemAt = (x: number, z: number) => {
    const ax = Math.sqrt(x * x + 0.0004) - 0.02;
    const back = SH - worn.hem + ax * worn.rise + 9 * Math.max(0, ax - 0.06) ** 2 + noise3(x * 11 + v * 3, v, 1) * 0.006;
    return back + smooth(-0.08, 0.02, z) * Math.max(0, worn.hem - 0.05);
  };
  const fold = (x: number, y: number, z: number) => {
    const wave = noise3(x * 6 + v * 4, y * 5, z * 6) * 0.55;
    // Falling from the neck, fanning out toward the edge.
    const fan = pleat((x / (0.06 + Math.max(0, SH + 0.09 - y) * 0.55)) * 1.9 * side + wave) * smooth(SH + 0.075, SH + 0.01, y);
    const wrap = pleat((y - SH) * 24 + x * side * 7 + wave) * smooth(SH + 0.045, SH + 0.075, y) * 0.8;
    return Math.max(fan * 0.8, wrap);
  };
  const f: Field = (x, y, z) => {
    let d = join(clothes(x, y, z) - 0.0078, slope(x, y, z), 0.036);
    if (d < 0.015 && d > -0.015) d += 0.0015 - fold(x, y, z) * 0.0035;
    // Below the edge there is nothing; above the wraps the head part goes on.
    d = cut(d, (hemAt(x, z) - y) * 0.8, 0.007);
    return cut(d, y - (SH + 0.104) - smooth(-0.02, -0.1, z) * 0.012 + x * side * 0.12, 0.006);
  };
  const box: Box = { min: [-0.25, SH - worn.hem - 0.04, -0.23], max: [0.25, SH + 0.15, 0.16] };
  const mesh = paint(f, box, cell, (x, y, z) => 0.84 + 0.16 * fold(x, y, z));
  return withHem(mesh, (x, y, z) => clamp01((y - hemAt(x, z)) / HEM));
}
/** Width of the zone in which the shader knows the distance to the edge of a scarf, m. */
const HEM = 0.03;

/** Stores the distance to the edge of the cloth in the third color value (kinds veil and drape). */
function withHem(m: Mesh, at: (x: number, y: number, z: number) => number): Mesh {
  for (let i = 0; i < m.color.length; i += 3) m.color[i + 2] = at(m.position[i], m.position[i + 1], m.position[i + 2]);
  return m;
}

/** Baseball cap: panels, a button on top, a visor and the gap above the strap at the back. */
function cap(cell: number): Mesh {
  const prims = bodyPrimitives(plainShape(HAIR.cap)).filter((p) => p.part === "cover");
  const [crown, visor] = prims.map(primitiveField);
  const f: Field = (x, y, z) => {
    let d = crown(x, y, z);
    const a = Math.atan2(x, z + 0.006);
    const seam = Math.abs(Math.sin(a * 3)) * Math.sqrt(x * x + (z + 0.006) ** 2);
    if (d < 0.02) d += Math.exp(-((seam / 0.006) ** 2)) * 0.0022;
    // Level edge above the ears.
    d = Math.max(d, HY + 0.012 + z * 0.12 - y);
    // Half-moon opening above the strap.
    if (z < -0.06) d = carve(d, len(x, (y - (HY + 0.021)) * 1.1, 0) - 0.021, 0.004);
    d = join(d, len(x, (y - (HY + 0.1145)) * 1.6, z + 0.006) - 0.007, 0.004);
    return Math.min(d, Math.max(visor(x, y - x * x * -1.6, z), 0.07 - z));
  };
  return paint(f, boundsOf(prims, cell * 2 + 0.012), cell, (x, y, z) => (z < -0.06 && len(x, y - (HY + 0.021), 0) < 0.026 ? 0.6 : 1));
}

// --- What the drawing code asks for ------------------------------------------------

/** Grid cells in meters: "fine" up close, "plain" a little farther away. */
export type Lod = "fine" | "plain";
const CELL = {
  fine: { top: 0.0115, legs: 0.026, limbs: 0.0078, face: 0.0044, cover: 0.0062, wrap: 0.006 },
  plain: { top: 0.02, legs: 0.036, limbs: 0.0125, face: 0.0078, cover: 0.011, wrap: 0.0105 },
};

export const garmentMesh = (top: number, build: number, pose: number, lod: Lod) => garment({ ...plainShape(HAIR.short), top, build, pose }, CELL[lod].top);
export const legsMesh = (build: number, lod: Lod) => legs({ ...plainShape(HAIR.short), build }, CELL[lod].legs);
export const limbsMesh = (top: number, pose: number, lod: Lod) => limbs({ ...plainShape(HAIR.short), top, pose }, CELL[lod].limbs);
export const faceMesh = (male: boolean, v: number, hairStyle: number, lod: Lod) => face(male, v, hairStyle, CELL[lod].face);
export const coverMesh = (style: number, v: number, lod: Lod) => (style === HAIR.scarf ? headscarf(v, CELL[lod].cover) : cap(CELL[lod].cover));
export const drapeMesh = (top: number, build: number, v: number, lod: Lod) => drape(top, build, v, CELL[lod].cover * 0.85);
export const wrapMesh = (lod: Lod) => neckScarf(CELL[lod].wrap);
