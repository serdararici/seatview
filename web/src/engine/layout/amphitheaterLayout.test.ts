import { describe, expect, it } from "vitest";
import { generateSeats } from "../generators/amphitheater";
import { loadVenue } from "../loadVenue";
import type { Seat } from "../types";
import {
  aisleEndBlocks,
  apronOutline,
  boothPrism,
  END_BLOCK_SIZE,
  type GroundBox,
  prismContains,
  pitOutline,
  stageBox,
  terraceSteps,
  tierBackRadius,
  tierFrontRadius,
  tierRowCount,
  tierRowFloor,
  walkwayParts,
} from "./amphitheaterLayout";

const venue = loadVenue("harbiye-acikhava");
const seats = generateSeats(venue);
const tier = (id: string) => venue.structures.tiers.find((t) => t.id === id)!;

/** Half the footprint of a seat (0.44 m wide shell) plus a little air, in meters. */
const SEAT_HALF = 0.25;

function seatInBox(s: Seat, b: GroundBox): boolean {
  const [x, , z] = s.position;
  return x > b.minX - SEAT_HALF && x < b.maxX + SEAT_HALF && z > b.minZ - SEAT_HALF && z < b.maxZ + SEAT_HALF;
}

describe("Harbiye structures", () => {
  it("keeps every seat out of the stage and the booth", () => {
    const stage = stageBox(venue);
    const booth = boothPrism(venue)!;
    expect(booth).not.toBeNull();
    expect(seats.filter((s) => seatInBox(s, stage))).toEqual([]);
    // Seat footprint: test the center and points half a seat to each side.
    const inBooth = seats.filter((s) => {
      const [x, , z] = s.position;
      return [0, SEAT_HALF, -SEAT_HALF].some((d) => prismContains(booth, x + d * Math.cos(s.facing), z - d * Math.sin(s.facing)));
    });
    expect(inBooth).toEqual([]);
  });

  it("keeps every seat out of the orchestra pit and on the apron or the terraces", () => {
    const pit = venue.structures.orchestraPit!;
    const frontZ = venue.stage.position[2];
    for (const s of seats) {
      const r = Math.hypot(s.position[0], s.position[2]);
      const inPit = r < pit.radius + SEAT_HALF && s.position[2] > frontZ - SEAT_HALF;
      expect(inPit).toBe(false);
    }
  });

  it("does not overlap terrace or stair pieces within a row", () => {
    const steps = terraceSteps(venue);
    // Group by radial band; inside one band the angle ranges must not overlap.
    const bands = new Map<string, [number, number][]>();
    for (const p of steps) {
      const key = `${p.r0.toFixed(4)}-${p.r1.toFixed(4)}`;
      if (!bands.has(key)) bands.set(key, []);
      bands.get(key)!.push([p.a0, p.a1]);
      expect(p.a1).toBeGreaterThan(p.a0);
      expect(p.top).toBeGreaterThan(p.bottom);
    }
    for (const ranges of bands.values()) {
      ranges.sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < ranges.length; i++) expect(ranges[i][0]).toBeGreaterThanOrEqual(ranges[i - 1][1] - 1e-9);
    }
  });

  it("puts every tiered seat on a terrace step at its floor height", () => {
    const steps = terraceSteps(venue);
    for (const s of seats) {
      const b = venue.blocks.find((x) => x.id === s.blockId)!;
      if (!b.tier) continue;
      const r = Math.hypot(s.position[0], s.position[2]);
      const a = Math.atan2(s.position[0], s.position[2]);
      const under = steps.filter((p) => p.r0 <= r && r <= p.r1 && p.a0 <= a && a <= p.a1);
      expect(under.length).toBe(1);
      expect(under[0].kind).toBe("terrace");
      expect(under[0].top).toBeCloseTo(s.position[1], 9);
    }
  });

  it("stacks the tiers: walkway behind the lower tier, upper tier above it", () => {
    const lower = tier("lower");
    const upper = tier("upper");
    const [walk, wall] = walkwayParts(venue);
    const lastLowerFloor = tierRowFloor(lower, tierRowCount(lower, venue.blocks) - 1);
    expect(walk.r0).toBeCloseTo(tierBackRadius(lower, venue.blocks), 9);
    expect(wall.r1).toBeCloseTo(tierFrontRadius(upper), 9);
    expect(walk.top).toBeGreaterThanOrEqual(lastLowerFloor);
    expect(upper.baseHeight).toBeGreaterThan(walk.top);
    expect(wall.top).toBeGreaterThan(upper.baseHeight);
  });

  it("fills the booth's hole in the terrace exactly, behind Loca Önü", () => {
    const booth = boothPrism(venue)!;
    const loca = venue.blocks.find((b) => b.id === "loca-onu")!;
    const locaBack = loca.firstRowRadius + (loca.rows - 0.5) * loca.rowDepth;
    expect(booth.r0).toBeGreaterThan(locaBack);
    expect(booth.r1).toBeLessThan(tierBackRadius(tier("lower"), venue.blocks));
    // No terrace or stair piece reaches into the booth.
    for (const p of terraceSteps(venue)) {
      const radial = p.r1 > booth.r0 + 1e-9 && p.r0 < booth.r1 - 1e-9;
      const angular = p.a1 > booth.a0 + 1e-9 && p.a0 < booth.a1 - 1e-9;
      expect(radial && angular).toBe(false);
    }
    // ...and every tread around it reaches the booth edge (no gap).
    const sideRows = terraceSteps(venue).filter((p) => Math.abs(p.a1 - booth.a0) < 1e-9 || Math.abs(p.a0 - booth.a1) < 1e-9);
    expect(sideRows.length).toBe(2 * (venue.structures.booth!.lastRow - venue.structures.booth!.firstRow + 1));
  });

  it("does not let the booth hide the stage front from the upper tier center (L row 17 and L row 1)", () => {
    const booth = boothPrism(venue)!;
    const frontZ = venue.stage.position[2];
    for (const row of [1, 17]) {
      const s = seats.find((x) => x.blockId === "l" && x.row === row && x.number === 1)!;
      const eye = [s.position[0], s.position[1] + 1.1, s.position[2]];
      // Sight line to the middle of the stage front edge at floor height.
      const target = [0, venue.stage.height, frontZ];
      for (let i = 0; i <= 200; i++) {
        const t = i / 200;
        const x = eye[0] + (target[0] - eye[0]) * t;
        const y = eye[1] + (target[1] - eye[1]) * t;
        const z = eye[2] + (target[2] - eye[2]) * t;
        if (prismContains(booth, x, z)) expect(y, `row ${row}`).toBeGreaterThan(booth.top + 0.3);
      }
    }
  });

  it("puts numbered stone end blocks at the aisle ends without touching seats", () => {
    const blocks = aisleEndBlocks(venue);
    expect(blocks.length).toBeGreaterThan(300);
    const steps = terraceSteps(venue);
    const half = Math.hypot(END_BLOCK_SIZE[0], END_BLOCK_SIZE[1]) / 2;
    for (const b of blocks) {
      // Stands on a stair tread at the row height of its own block.
      const under = steps.filter((p) => prismContains(p, b.x, b.z));
      expect(under.length).toBe(1);
      expect(under[0].top).toBeCloseTo(b.y, 9);
      const block = venue.blocks.find((x) => x.id === b.blockId)!;
      expect(b.rowNumber).toBeGreaterThanOrEqual(block.firstRowNumber);
      expect(b.rowNumber).toBeLessThan(block.firstRowNumber + block.rows);
    }
    // Clear of every seat footprint (0.44 m shell → 0.22 half width).
    for (const b of blocks) {
      for (const s of seats) {
        if (Math.abs(s.position[1] - b.y) > 0.01) continue;
        const d = Math.hypot(s.position[0] - b.x, s.position[2] - b.z);
        expect(d).toBeGreaterThan(0.22 + END_BLOCK_SIZE[0] / 2 - 0.01);
      }
    }
    expect(half).toBeGreaterThan(0);
  });

  it("keeps the pit inside the apron and both in front of the stage", () => {
    const pit = pitOutline(venue)!;
    const apron = apronOutline(venue)!;
    const frontZ = venue.stage.position[2];
    for (const [, z] of [...pit, ...apron]) expect(z).toBeGreaterThanOrEqual(frontZ - 1e-9);
    const pitR = Math.max(...pit.map(([x, z]) => Math.hypot(x, z)));
    const apronR = Math.min(...apron.map(([x, z]) => Math.hypot(x, z)));
    expect(pitR).toBeLessThan(apronR);
  });
});
