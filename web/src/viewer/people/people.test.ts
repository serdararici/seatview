// The detailed people must block as much as the simple body model that picking
// and the sight-line calculation use, and nobody may sit next to a twin.
import { describe, expect, it } from "vitest";
import { audienceFor, personAt, withHairInFrontOf } from "@/engine/audience";
import { generateSeats } from "@/engine/generators/amphitheater";
import { loadVenue } from "@/engine/loadVenue";
import { bodyPrimitives, HAIR, HAIR_STYLES, HEAD_UP, plainShape, POSE, SHOULDER, TOP, TOPS } from "@/engine/people/body";
import { assignVersions, NEIGHBOR_RADIUS } from "@/engine/people/variety";
import { type Field, primitiveField } from "./field";
import { HAIR_VARIANTS } from "./hair";
import { buildPart, partName } from "./parts";

/** Shaved heads have no strands; their scalp is part of the face. */
const STRANDS = HAIR_STYLES.filter((s) => s !== HAIR.shaved);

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
  it.each(STRANDS)("hair style %i", (style) => {
    const f = solids(plainShape(style));
    const names =
      style === HAIR.scarf ? [0, 1, 2].map((v) => partName.cover(style, v, "fine")) : Array.from({ length: HAIR_VARIANTS }, (_, v) => partName.hair(style, v, "fine"));
    for (const name of names) {
      const d = distances(name, f, true);
      // Loose strands may stick out a little; the volume may not.
      // Long hair lies on the clothes of the back (a layer toward the viewer, not a wider outline).
      expect(d[Math.floor(d.length * 0.99)], name).toBeLessThan(style === HAIR.long ? 0.02 : 0.012);
      expect(d.at(-1), name).toBeLessThan(0.03);
    }
  });

  // What the eye sees of a head from behind is its outline: height and width must fit.
  it.each(STRANDS)("hair style %i is as high and as wide as the solids", (style) => {
    const f = solids(plainShape(style));
    const inside = (x: number, y: number) => {
      for (let z = -0.13; z < 0.12; z += 0.004) if (f(x, y, z) < 0) return true;
      return false;
    };
    let top = HEAD_UP;
    while (inside(0, top)) top += 0.0005;
    let side = 0;
    while (inside(side, HEAD_UP + 0.03)) side += 0.0005;
    const parts = style === HAIR.scarf || style === HAIR.cap ? [partName.cover(style, 0, "fine")] : [partName.hair(style, 0, "fine"), partName.face(false, 0, style, "fine")];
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

  it("long hair over a hood and scarves on the shoulders lie close to the clothes", () => {
    const hooded = solids({ ...plainShape(HAIR.long), top: TOP.hoodie });
    for (let v = 0; v < HAIR_VARIANTS; v++) {
      const d = distances(partName.hair(HAIR.long, v, "fine", true), hooded, true);
      expect(d[Math.floor(d.length * 0.99)], "99 percent").toBeLessThan(0.02);
      expect(d.at(-1)).toBeLessThan(0.04); // single loose ends
    }
    for (const build of [0, 2]) for (const v of [0, 1, 2]) {
      const d = distances(partName.drape(TOP.shirt, build, v, "plain"), solids({ ...plainShape(HAIR.scarf), build }), true);
      expect(d[Math.floor(d.length * 0.99)], "99 percent").toBeLessThan(0.02);
      expect(d.at(-1)).toBeLessThan(0.03);
    }
  });

  it("the scalp of bald and shaved heads fills the outline, and its hair fades out softly", () => {
    for (const style of [HAIR.bald, HAIR.shaved]) {
      const { position, shade } = buildPart(partName.face(true, 0, style, "fine")).attributes;
      const p = position.array;
      const top = Math.max(...Array.from({ length: p.length / 3 }, (_, i) => p[i * 3 + 1]));
      expect(Math.abs(top - (HEAD_UP + 0.1099))).toBeLessThan(0.004);
      // At the back of the head, from the crown down to the dense part.
      const cover = Array.from({ length: p.length / 3 }, (_, i) => i).filter((i) => Math.abs(p[i * 3]) < 0.02 && p[i * 3 + 2] < -0.05);
      const between = cover.filter((i) => shade.array[i * 4 + 3] > 25 && shade.array[i * 4 + 3] < 230).map((i) => p[i * 3 + 1]).filter((y) => y > HEAD_UP);
      if (style === HAIR.bald) expect(Math.max(...between) - Math.min(...between)).toBeGreaterThan(0.02);
      else expect(Math.max(...cover.map((i) => shade.array[i * 4 + 3]))).toBeLessThan(110);
    }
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
      const d = distances(partName.face(male, v, HAIR.buzz, "fine"), solids(plainShape(HAIR.bald)));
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
  const venueSeats = generateSeats(loadVenue("harbiye-acikhava"));
  const thin = (style: number) => style === HAIR.bald || style === HAIR.shaved;

  it("about a tenth of the audience at most is bald or balding", () => {
    const share = venueSeats.filter((s, i) => thin(personAt(s, i).hairStyle)).length / venueSeats.length;
    expect(share).toBeGreaterThan(0.06);
    expect(share).toBeLessThan(0.11);
  });

  it("nobody right in front of a pictured seat is bald, and the outlines stay", () => {
    const links = ["c:5:14", "l:17:10", "p:20:8"];
    for (const link of links) {
      const viewer = venueSeats.findIndex((s) => `${s.blockId}:${s.row}:${s.number}` === link);
      const before = audienceFor(venueSeats, viewer, "full");
      const after = withHairInFrontOf(before, venueSeats, links);
      const [x, , z] = venueSeats[viewer].position;
      const close = after.filter((p) => Math.hypot(venueSeats[p.seatIndex].position[0] - x, venueSeats[p.seatIndex].position[2] - z) < 0.95 && Math.hypot(venueSeats[p.seatIndex].position[0], venueSeats[p.seatIndex].position[2]) < Math.hypot(x, z) - 0.3);
      expect(close.length).toBeGreaterThan(0);
      expect(close.some((p) => thin(p.hairStyle))).toBe(false);
      after.forEach((p, i) => p.hairStyle !== before[i].hairStyle && expect(bodyPrimitives(p)).toEqual(bodyPrimitives(before[i])));
    }
  });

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
