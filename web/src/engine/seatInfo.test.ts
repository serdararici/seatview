import { describe, expect, it } from "vitest";
import { generateSeats } from "./generators/amphitheater";
import { loadVenue } from "./loadVenue";
import { seatViewInfo } from "./seatInfo";

const venue = loadVenue("harbiye-acikhava");
const seats = generateSeats(venue);
const seat = (b: string, row: number, n: number) => seats.find((s) => s.blockId === b && s.row === row && s.number === n)!;

describe("seatViewInfo", () => {
  it("puts C row 1 in front of the stage, about 9.6 m from its front edge", () => {
    const info = seatViewInfo(venue, seat("c", 1, 10));
    expect(info.facing).toBe("front");
    expect(info.angleDeg).toBeLessThan(2);
    // Row 1 radius 15.6, stage front edge at z = 6.
    expect(info.distance).toBeCloseTo(9.6, 1);
  });

  it("puts the outer side blocks to the side", () => {
    expect(seatViewInfo(venue, seat("a", 21, 10)).facing).toBe("side");
    expect(seatViewInfo(venue, seat("p", 20, 10)).facing).toBe("side");
  });

  it("measures the upper tier center as front and far", () => {
    const info = seatViewInfo(venue, seat("l", 17, 10));
    expect(info.facing).toBe("front");
    expect(info.distance).toBeGreaterThan(35);
  });

  it("grows the distance with the row number in a block", () => {
    expect(seatViewInfo(venue, seat("b", 21, 10)).distance).toBeGreaterThan(seatViewInfo(venue, seat("b", 1, 5)).distance);
  });
});
