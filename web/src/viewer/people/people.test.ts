// The detailed people must block as much as the simple body model that picking
// and the sight-line calculation use, and nobody may sit next to a twin.
import { describe, expect, it } from "vitest";
import { personAt } from "@/engine/audience";
import { generateSeats } from "@/engine/generators/amphitheater";
import { loadVenue } from "@/engine/loadVenue";
import { bodyPrimitives, HAIR, HAIR_STYLES, HEAD_UP, plainShape, POSE, SHOULDER, TOP, TOPS } from "@/engine/people/body";
import { assignVersions, NEIGHBOR_RADIUS } from "@/engine/people/variety";
import { type Field, primitiveField } from "./field";
import { HAIR_VARIANTS } from "./hair";
import { buildPart, partName } from "./parts";

const solids = (shape: Parameters<typeof bodyPrimitives>[0]): Field => {
  const fields = bodyPrimitives(shape).map(primitiveField);
  return (x, y, z) => Math.min(...fields.map((f) => f(x, y, z)));
};

/** Distances of the vertices of a part to the body model, m (outside positive), sorted. */
function distances(name: string, f: Field, used = false) {
  const { attributes, index } = buildPart(name);
  const p = attributes.position.array;
  const ids = used ? [...new Set(index)] : Array.from({ length: p.length / 3 }, (_, i) => i);
  // Every third vertex is dense enough (a few millimeters apart).
  return Float64Array.from(ids.filter((_, k) => k % 3 === 0).map((i) => f(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]))).sort();
}

describe("detailed people stay inside the body model", { timeout: 20000 }, () => {
  it.each(HAIR_STYLES)("hair style %i", (style) => {
    const f = solids(plainShape(style));
    const names =
      style === HAIR.scarf ? [0, 1, 2].map((v) => partName.cover(style, v, "fine")) : Array.from({ length: HAIR_VARIANTS }, (_, v) => partName.hair(style, v, "fine"));
    for (const name of names) {
      const d = distances(name, f, true);
      // Loose strands may stick out a little; the volume may not.
      expect(d[Math.floor(d.length * 0.99)], name).toBeLessThan(0.012);
      expect(d.at(-1), name).toBeLessThan(0.03);
    }
  });

  // What the eye sees of a head from behind is its outline: height and width must fit.
  it.each(HAIR_STYLES)("hair style %i is as high and as wide as the solids", (style) => {
    const f = solids(plainShape(style));
    const inside = (x: number, y: number) => {
      for (let z = -0.13; z < 0.12; z += 0.004) if (f(x, y, z) < 0) return true;
      return false;
    };
    let top = HEAD_UP;
    while (inside(0, top)) top += 0.0005;
    let side = 0;
    while (inside(side, HEAD_UP + 0.03)) side += 0.0005;
    const parts = style === HAIR.scarf || style === HAIR.cap ? [partName.cover(style, 0, "fine")] : [partName.hair(style, 0, "fine"), partName.face(false, 0, true, "fine")];
    let high = 0;
    let wide = 0;
    for (const name of parts) {
      const p = buildPart(name).attributes.position.array;
      for (let i = 0; i < p.length; i += 3) {
        if (Math.abs(p[i]) < 0.03) high = Math.max(high, p[i + 1]);
        if (Math.abs(p[i + 1] - HEAD_UP - 0.03) < 0.01) wide = Math.max(wide, Math.abs(p[i]));
      }
    }
    expect(Math.abs(high - top), `height ${high} for ${top}`).toBeLessThan(0.006);
    expect(Math.abs(wide - side), `width ${wide} for ${side}`).toBeLessThan(0.012);
  });

  it.each(TOPS)("garment %i", (top) => {
    for (const [build, pose] of [[0, POSE.lap], [1, POSE.crossed], [2, POSE.film]]) {
      const name = partName.garment(top, build, pose, "plain");
      const d = distances(name, solids({ hairStyle: HAIR.short, top, build, pose, wrap: false }));
      expect(d[Math.floor(d.length * 0.99)], name).toBeLessThan(0.02);
      expect(d.at(-1), name).toBeLessThan(0.03);
    }
  });

  it("faces keep the size of the head", () => {
    for (const male of [false, true]) for (const v of [0, 1, 2]) {
      const d = distances(partName.face(male, v, true, "fine"), solids(plainShape(HAIR.bald)));
      expect(d.at(-1)).toBeLessThan(0.03); // the tip of the nose, the ears
    }
  });

  it("fills the model: the shoulders are as wide as the solids", () => {
    const { attributes } = buildPart(partName.garment(TOP.knit, 1, POSE.lap, "plain"));
    const p = attributes.position.array;
    let wide = 0;
    for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i + 1] - (SHOULDER - 0.12)) < 0.02) wide = Math.max(wide, Math.abs(p[i]));
    const f = solids({ hairStyle: HAIR.short, top: TOP.knit, build: 1, pose: POSE.lap, wrap: false });
    let solid = 0;
    for (let x = 0; x < 0.4; x += 0.001) for (let z = -0.15; z < 0.1; z += 0.01) if (f(x, SHOULDER - 0.12, z) < 0) solid = Math.max(solid, x);
    expect(Math.abs(wide - solid)).toBeLessThan(0.02);
  });
});

describe("variety", () => {
  it("no two people next to each other have the same head in Harbiye", () => {
    const seats = generateSeats(loadVenue("harbiye-acikhava"));
    const styles = seats.map((s, i) => personAt(s, i).hairStyle);
    const points = seats.map((s) => [s.position[0], s.position[2]] as const);
    const versions = assignVersions(points, styles, HAIR_VARIANTS);
    // Side by side is about 0.5 m, the row in front about 0.8 m.
    const cells = new Map<string, number[]>();
    let twins = 0;
    points.forEach(([x, z], i) => {
      const cx = Math.floor(x / NEIGHBOR_RADIUS);
      const cz = Math.floor(z / NEIGHBOR_RADIUS);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++)
        for (const j of cells.get(`${cx + a},${cz + b}`) ?? [])
          if (styles[i] === styles[j] && versions[i] === versions[j] && Math.hypot(points[j][0] - x, points[j][1] - z) < 0.9) twins++;
      const k = `${cx},${cz}`;
      cells.set(k, [...(cells.get(k) ?? []), i]);
    });
    expect(twins).toBe(0);
  });
});
