import { describe, expect, it } from "vitest";
import { listVenueSlugs, loadVenue, parseVenue, VenueNotFoundError } from "./loadVenue";

describe("loadVenue", () => {
  it("loads every venue JSON in /venues", () => {
    const slugs = listVenueSlugs();
    expect(slugs).toContain("harbiye-acikhava");
    for (const slug of slugs) expect(loadVenue(slug).id).toBe(slug);
  });

  it("marks the Harbiye placeholder as sample data", () => {
    expect(loadVenue("harbiye-acikhava").dataStatus).toBe("sample");
  });

  it("rejects unknown and unsafe slugs with VenueNotFoundError", () => {
    expect(() => loadVenue("does-not-exist")).toThrow(VenueNotFoundError);
    expect(() => loadVenue("../package")).toThrow(VenueNotFoundError);
  });
});

describe("parseVenue", () => {
  const valid = loadVenue("harbiye-acikhava");
  const withBlock = (patch: object, i = 1) => ({
    ...valid,
    blocks: valid.blocks.map((b, k) => (k === i ? { ...b, ...patch } : b)),
  });

  it("names the offending field", () => {
    expect(() => parseVenue(withBlock({ seatSpacing: 0 }, 0))).toThrow(
      "venue.blocks[0].seatSpacing must be greater than 0.",
    );
  });

  it("rejects duplicate block ids", () => {
    const bad = { ...valid, blocks: [valid.blocks[0], valid.blocks[0]] };
    expect(() => parseVenue(bad)).toThrow(/duplicate id/);
  });

  it("rejects a seatsPerRow array with the wrong length", () => {
    expect(() => parseVenue(withBlock({ seatsPerRow: [1, 2] }))).toThrow(/one entry per row/);
  });

  it("rejects an unknown tier", () => {
    expect(() => parseVenue(withBlock({ tier: "balcony" }))).toThrow(/not defined in structures.tiers/);
  });

  it("rejects a block that leaves its tier's row grid", () => {
    expect(() => parseVenue(withBlock({ firstRowRadius: 15.9 }))).toThrow(/not on the row grid/);
    expect(() => parseVenue(withBlock({ baseHeight: 1 }))).toThrow(/baseHeight must be/);
  });

  it("rejects a row wider than half a circle", () => {
    expect(() => parseVenue(withBlock({ seatSpacing: 10 }))).toThrow(/half a circle/);
  });
});
