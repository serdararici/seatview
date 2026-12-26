import { describe, expect, it } from "vitest";
import { generateSeats } from "../generators/amphitheater";
import { loadVenue } from "../loadVenue";
import type { Seat } from "../types";
import {
  apronOutline,
  boothBox,
  type GroundBox,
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
    const booth = boothBox(venue)!;
    expect(booth).not.toBeNull();
    expect(seats.filter((s) => seatInBox(s, stage))).toEqual([]);
    expect(seats.filter((s) => seatInBox(s, booth))).toEqual([]);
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

  it("keeps the booth behind Loca Önü and inside the lower tier", () => {
    const booth = boothBox(venue)!;
    const loca = venue.blocks.find((b) => b.id === "loca-onu")!;
    const locaBack = loca.firstRowRadius + (loca.rows - 0.5) * loca.rowDepth;
    expect(booth.minZ).toBeGreaterThan(locaBack);
    // Back corners stay in front of the walkway.
    expect(Math.hypot(booth.maxX, booth.maxZ)).toBeLessThan(tierBackRadius(tier("lower"), venue.blocks));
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
