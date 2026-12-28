import { describe, expect, it } from "vitest";
import { generateSeats } from "@/engine/generators/amphitheater";
import { ceilingHeightAt, surfaceHeightAt } from "@/engine/layout/scenery";
import { loadVenue } from "@/engine/loadVenue";
import { CLEARANCE, ease, planCameraPath } from "./cameraPath";
import { blockPose, EYE_HEIGHT, overviewPose, seatPose, topDownPose } from "./poses";

const venue = loadVenue("harbiye-acikhava");
const seats = generateSeats(venue);
const heightAt = (x: number, z: number) => surfaceHeightAt(venue, x, z);
const ceilingAt = (x: number, z: number) => ceilingHeightAt(venue, x, z);
const opts = { heightAt, ceilingAt };
const seat = (block: string, row: number, n: number) => seats.find((s) => s.blockId === block && s.row === row && s.number === n)!;

/** Smallest gap between the camera and the surface below it along a path (sampled). */
function minGap(path: ReturnType<typeof planCameraPath>, from: number, to: number): number {
  let gap = Infinity;
  for (let i = 0; i <= 400; i++) {
    const u = from + ((to - from) * i) / 400;
    const [x, y, z] = path.at(u).position;
    gap = Math.min(gap, y - heightAt(x, z));
    // Never inside or above the stage roof where it is overhead.
    expect(y).toBeLessThan(ceilingAt(x, z));
  }
  return gap;
}

describe("camera path", () => {
  it("eases from 0 to 1 and keeps a given start speed", () => {
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect(ease(0.5)).toBeCloseTo(0.5, 9);
    // Slope at t = 0 equals v0.
    expect((ease(1e-6, 1.5) - ease(0, 1.5)) / 1e-6).toBeCloseTo(1.5, 3);
  });

  const targets = [seat("c", 1, 10), seat("a", 21, 10), seat("l", 17, 10), seat("e", 5, 3), seat("protokol", 1, 13)];

  it.each(targets.map((s) => [`${s.blockId} row ${s.row}`, s] as const))(
    "flies from the overview into %s without touching geometry and lands exactly",
    (_label, s) => {
      const from = overviewPose(venue, 16 / 9);
      const to = seatPose(s, venue);
      const path = planCameraPath(from, to, { kind: "overviewToSeat", ...opts });
      expect(path.duration).toBeCloseTo(2.5, 9);
      // During the glide: full clearance above every surface.
      expect(minGap(path, 0.02, 0.8)).toBeGreaterThanOrEqual(CLEARANCE - 1e-6);
      // While settling: never below eye height over the floor.
      expect(minGap(path, 0.8, 1)).toBeGreaterThanOrEqual(EYE_HEIGHT - 1e-6);
      expect(path.at(1).position).toEqual(to.position);
      expect(path.at(0).position).toEqual(from.position);
    },
  );

  it("moves seat to seat faster, across the whole venue, clear of geometry", () => {
    const pairs: [string, number, number, string, number, number][] = [
      ["a", 21, 10, "e", 21, 10], // across the bowl
      ["c", 1, 10, "l", 17, 10], // lower to upper tier
      ["p", 20, 10, "f", 1, 8], // upper tier end to end
    ];
    for (const [b1, r1, n1, b2, r2, n2] of pairs) {
      const path = planCameraPath(seatPose(seat(b1, r1, n1), venue), seatPose(seat(b2, r2, n2), venue), { kind: "seatToSeat", ...opts });
      expect(path.duration).toBeCloseTo(1.2, 9);
      expect(minGap(path, 0.1, 0.8)).toBeGreaterThanOrEqual(CLEARANCE - 1e-6);
      expect(minGap(path, 0, 1)).toBeGreaterThanOrEqual(EYE_HEIGHT - 1e-6);
    }
  });

  it("starts and ends every move without a jump (no frame faster than 3x the average speed)", () => {
    const cases = [
      planCameraPath(overviewPose(venue, 16 / 9), seatPose(seat("c", 1, 10), venue), { kind: "overviewToSeat", ...opts }),
      planCameraPath(blockPose(venue.blocks.find((b) => b.id === "l")!), seatPose(seat("l", 12, 8), venue), { kind: "blockToSeat", ...opts }),
      planCameraPath(seatPose(seat("l", 12, 8), venue), blockPose(venue.blocks.find((b) => b.id === "l")!), { kind: "leaveSeat", ...opts }),
      planCameraPath(seatPose(seat("c", 5, 14), venue), overviewPose(venue, 16 / 9), { kind: "leaveSeat", ...opts }),
      planCameraPath(overviewPose(venue, 16 / 9), blockPose(venue.blocks.find((b) => b.id === "e")!), { kind: "orbit", ...opts }),
      planCameraPath(seatPose(seat("l", 5, 4), venue), seatPose(seat("b", 21, 3), venue), { kind: "seatToSeat", ...opts }),
      planCameraPath(seatPose(seat("p", 20, 10), venue), seatPose(seat("f", 1, 8), venue), { kind: "seatToSeat", ...opts }),
    ];
    for (const path of cases) {
      const n = Math.round(path.duration * 60); // 60 fps frames
      const steps: number[] = [];
      for (let i = 1; i <= n; i++) {
        const a = path.at((i - 1) / n).position;
        const b = path.at(i / n).position;
        steps.push(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
      }
      const mean = steps.reduce((x, y) => x + y, 0) / steps.length;
      expect(Math.max(...steps)).toBeLessThan(3 * mean);
      // Soft start and landing: the first and last frames move less than the average.
      expect(steps[0]).toBeLessThan(mean);
      expect(steps[steps.length - 1]).toBeLessThan(mean);
    }
  });

  it("flies from the overview to every block and from a block into its seats, clear of geometry", () => {
    for (const b of venue.blocks) {
      const pose = blockPose(b);
      // The block camera itself floats clear above everything.
      expect(pose.position[1] - heightAt(pose.position[0], pose.position[2])).toBeGreaterThan(CLEARANCE);
      const toBlock = planCameraPath(overviewPose(venue, 16 / 9), pose, { kind: "orbit", ...opts });
      expect(toBlock.duration).toBeCloseTo(1.5, 9);
      expect(minGap(toBlock, 0, 1)).toBeGreaterThanOrEqual(CLEARANCE - 1e-6);
      const s = seats.find((x) => x.blockId === b.id && x.row === b.firstRowNumber + Math.floor(b.rows / 2))!;
      const toSeat = planCameraPath(pose, seatPose(s, venue), { kind: "blockToSeat", ...opts });
      expect(toSeat.duration).toBeCloseTo(1.8, 9);
      expect(minGap(toSeat, 0.02, 0.8)).toBeGreaterThanOrEqual(CLEARANCE - 1e-6);
      expect(minGap(toSeat, 0.8, 1)).toBeGreaterThanOrEqual(EYE_HEIGHT - 1e-6);
    }
  });

  it("goes back from a seat to the overview, top view and its block above everything", () => {
    const a = venue.blocks.find((b) => b.id === "a")!;
    for (const to of [overviewPose(venue, 16 / 9), topDownPose(venue, 16 / 9), blockPose(a)]) {
      const path = planCameraPath(seatPose(seat("a", 21, 10), venue), to, { kind: "leaveSeat", ...opts });
      expect(path.duration).toBeCloseTo(2, 9);
      expect(minGap(path, 0, 1)).toBeGreaterThanOrEqual(EYE_HEIGHT - 1e-6);
      expect(minGap(path, 0.15, 1)).toBeGreaterThanOrEqual(CLEARANCE - 1e-6);
    }
  });

  it("leaving a seat rises before it pulls back", () => {
    const from = seatPose(seat("l", 12, 8), venue);
    const path = planCameraPath(from, overviewPose(venue, 16 / 9), { kind: "leaveSeat", ...opts });
    const p = path.at(0.15).position;
    // After 15 % of the move: clearly higher, but still above the seat.
    expect(p[1] - from.position[1]).toBeGreaterThan(1);
    expect(Math.hypot(p[0] - from.position[0], p[2] - from.position[2])).toBeLessThan(0.05);
  });

  it("from the overview glides toward the block before it descends", () => {
    const from = overviewPose(venue, 16 / 9);
    const to = seatPose(seat("l", 12, 8), venue);
    const path = planCameraPath(from, to, { kind: "overviewToSeat", ...opts });
    const p = path.at(0.2).position;
    const along = (q: number[]) => Math.hypot(q[0] - from.position[0], q[2] - from.position[2]) / Math.hypot(to.position[0] - from.position[0], to.position[2] - from.position[2]);
    const down = (q: number[]) => (from.position[1] - q[1]) / (from.position[1] - to.position[1]);
    // Horizontal progress ahead of the descent early on; the last part is mostly the descent.
    expect(along(p)).toBeGreaterThan(down(p) + 0.05);
    const q = path.at(0.9).position;
    expect(along(q)).toBeGreaterThan(0.99);
    expect(down(q)).toBeLessThan(0.99);
  });
});
