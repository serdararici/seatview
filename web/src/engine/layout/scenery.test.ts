import { describe, expect, it } from "vitest";
import { generateSeats } from "../generators/amphitheater";
import { loadVenue } from "../loadVenue";
import { builtPrisms, outerBackRadius, prismContains, stageBox } from "./amphitheaterLayout";
import { ceilingHeightAt, cityBuildings, colonnade, rng, roadLamps, ROOF_FASCIA, surfaceHeightAt, terrainHeightAt, treeInstances } from "./scenery";

const venue = loadVenue("harbiye-acikhava");

describe("Harbiye scenery", () => {
  it("is deterministic", () => {
    const a = rng(7);
    const b = rng(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(treeInstances(venue)).toEqual(treeInstances(venue));
  });

  it("puts the hillside plateau at the top row behind the upper tier", () => {
    const rb = outerBackRadius(venue);
    const t = venue.scenery!.terrain;
    expect(terrainHeightAt(venue, 0, rb + 2)).toBeCloseTo(t.plateauHeight, 6);
    expect(terrainHeightAt(venue, 0, rb - 1)).toBe(0);
    expect(terrainHeightAt(venue, 0, -60)).toBe(0); // behind the stage
    // The plateau is level with (not below) the last row's floor.
    const upper = venue.structures.tiers.find((x) => x.id === "upper")!;
    const lastFloor = Math.max(...generateSeats(venue).filter((s) => s.blockId === "l").map((s) => s.position[1]));
    expect(t.plateauHeight).toBeGreaterThanOrEqual(lastFloor);
    expect(upper).toBeDefined();
  });

  it("keeps trees off the venue, stage, roof and colonnade", () => {
    const trees = treeInstances(venue);
    expect(trees.length).toBeGreaterThan(500);
    const prisms = builtPrisms(venue);
    const stage = stageBox(venue);
    for (const t of trees) {
      expect(prisms.some((p) => prismContains(p, t.x, t.z))).toBe(false);
      expect(t.x > stage.minX && t.x < stage.maxX && t.z > stage.minZ && t.z < stage.maxZ).toBe(false);
      expect(t.y).toBeCloseTo(terrainHeightAt(venue, t.x, t.z), 9);
    }
  });

  it("stands the colonnade on the plateau behind the last row", () => {
    const c = colonnade(venue)!;
    expect(c.r0).toBeGreaterThan(outerBackRadius(venue));
    expect(c.base).toBeCloseTo(venue.scenery!.terrain.plateauHeight, 6);
    expect(c.piers.length).toBeGreaterThan(20);
    expect(c.lamps.length).toBeGreaterThan(5);
  });

  it("stands the road lamps on the ground behind the plateau", () => {
    const lamps = roadLamps(venue);
    expect(lamps.length).toBeGreaterThan(5);
    for (const [x, y, z] of lamps) {
      expect(y).toBeCloseTo(terrainHeightAt(venue, x, z), 9);
      expect(Math.hypot(x, z)).toBeGreaterThan(venue.scenery!.terrain.plateauRadius);
    }
  });

  it("puts the city far outside the venue", () => {
    for (const b of cityBuildings(venue)) expect(Math.hypot(b.x, b.z)).toBeGreaterThan(250);
  });

  it("reports the highest surface (used for camera clearance)", () => {
    const seat = generateSeats(venue).find((s) => s.blockId === "a" && s.row === 21)!;
    expect(surfaceHeightAt(venue, seat.position[0], seat.position[2])).toBeCloseTo(seat.position[1], 6);
    // On the stage: the stage floor; the roof above it is a ceiling, not ground.
    expect(surfaceHeightAt(venue, 0, 0)).toBeCloseTo(venue.stage.height, 6);
    const roof = venue.scenery!.stageRoof;
    expect(ceilingHeightAt(venue, 0, 0)).toBeCloseTo(roof.eaveHeight - ROOF_FASCIA, 6);
    expect(ceilingHeightAt(venue, 0, 30)).toBe(Infinity);
  });
});
