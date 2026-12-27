import { describe, expect, it } from "vitest";
import { loadVenue } from "../loadVenue";
import type { BlockConfig, Seat, VenueConfig } from "../types";
import {
  blockSeatCount,
  generateSeats,
  roundHalfEven,
  rowFloorHeight,
  rowRadius,
  seatsInRow,
} from "./amphitheater";

function block(overrides: Partial<BlockConfig>): BlockConfig {
  return {
    id: "x",
    label: "X",
    firstRowNumber: 1,
    rows: 5,
    firstRowSeats: 4,
    lastRowSeats: 8,
    seatSpacing: 0.5,
    firstRowRadius: 10,
    rowDepth: 0.9,
    rowRise: 0.4,
    baseHeight: 0.3,
    centerAngle: 0,
    ...overrides,
  };
}

// Small hand-made venue: two blocks side by side, one with explicit seatsPerRow
// and a row numbering that does not start at 1.
const fixture: VenueConfig = {
  id: "fixture",
  name: "Fixture",
  city: "Nowhere",
  type: "amphitheater",
  dataStatus: "sample",
  stage: { width: 10, depth: 6, height: 1, position: [0, 0, 3] },
  structures: { tiers: [] },
  appearance: { seatColor: "#1f5ad6" },
  blocks: [
    block({ id: "a", centerAngle: -0.25 }),
    block({ id: "b", centerAngle: 0.25, firstRowNumber: 7, rows: 3, seatsPerRow: [3, 5, 4] }),
  ],
};

// The real sample venue from /venues (tests run with cwd = web/).
const harbiye = loadVenue("harbiye-acikhava");

/** Horizontal (x/z) distance between two seats, in meters. */
function groundDistance(a: Seat, b: Seat): number {
  return Math.hypot(a.position[0] - b.position[0], a.position[2] - b.position[2]);
}

function seatsOfRow(seats: Seat[], blockId: string, row: number): Seat[] {
  return seats.filter((s) => s.blockId === blockId && s.row === row).sort((p, q) => p.number - q.number);
}

describe("roundHalfEven / seatsInRow", () => {
  it("rounds exact halves to the even neighbour", () => {
    expect([0.5, 1.5, 2.5, 3.5, 2.4, 2.6].map(roundHalfEven)).toEqual([0, 2, 2, 4, 2, 3]);
  });

  it("interpolates between first and last row", () => {
    // 4 -> 8 over 5 rows: 4, 5, 6, 7, 8
    const b = block({});
    expect([0, 1, 2, 3, 4].map((i) => seatsInRow(b, i))).toEqual([4, 5, 6, 7, 8]);
  });

  it("lets seatsPerRow override the interpolation", () => {
    const b = fixture.blocks[1];
    expect([0, 1, 2].map((i) => seatsInRow(b, i))).toEqual([3, 5, 4]);
  });
});

describe.each([
  ["fixture", fixture],
  ["harbiye-acikhava", harbiye],
] as const)("generateSeats(%s)", (_name, venue) => {
  const seats = generateSeats(venue);

  it("produces seatsInRow seats for every row, numbered 1..n", () => {
    for (const b of venue.blocks) {
      for (let i = 0; i < b.rows; i++) {
        const numbers = seatsOfRow(seats, b.id, b.firstRowNumber + i).map((s) => s.number);
        expect(numbers).toEqual(Array.from({ length: seatsInRow(b, i) }, (_, k) => k + 1));
      }
    }
  });

  it("places every seat on its row's arc around the origin at the row height", () => {
    for (const s of seats) {
      const b = venue.blocks.find((x) => x.id === s.blockId)!;
      const i = s.row - b.firstRowNumber;
      expect(Math.hypot(s.position[0], s.position[2])).toBeCloseTo(rowRadius(b, i), 9);
      expect(s.position[1]).toBeCloseTo(rowFloorHeight(b, i), 9);
    }
  });

  it("puts seat 1 on the +x side and keeps seatSpacing along the row", () => {
    for (const b of venue.blocks) {
      for (let i = 0; i < b.rows; i++) {
        const row = seatsOfRow(seats, b.id, b.firstRowNumber + i);
        for (let k = 1; k < row.length; k++) {
          expect(row[k].position[0]).toBeLessThan(row[k - 1].position[0]);
          // Exactly seatSpacing of arc; the straight chord is a hair shorter.
          const d = groundDistance(row[k - 1], row[k]);
          expect(Math.abs(d - b.seatSpacing) / b.seatSpacing).toBeLessThan(0.001);
        }
      }
    }
  });

  it("centers every row on the block's centerAngle", () => {
    for (const b of venue.blocks) {
      for (let i = 0; i < b.rows; i++) {
        const row = seatsOfRow(seats, b.id, b.firstRowNumber + i);
        const first = Math.atan2(row[0].position[0], row[0].position[2]);
        const last = Math.atan2(row[row.length - 1].position[0], row[row.length - 1].position[2]);
        expect((first + last) / 2).toBeCloseTo(b.centerAngle, 9);
      }
    }
  });

  it("points every seat at the arc center", () => {
    for (const s of seats) {
      const len = Math.hypot(s.position[0], s.position[2]);
      const dot = (Math.sin(s.facing) * -s.position[0] + Math.cos(s.facing) * -s.position[2]) / len;
      expect(dot).toBeCloseTo(1, 9);
    }
  });

  it("keeps all seats at least 0.45 m apart (horizontal distance, all pairs)", () => {
    let closest = Infinity;
    for (let i = 0; i < seats.length; i++) {
      const a = seats[i].position;
      for (let j = i + 1; j < seats.length; j++) {
        const b = seats[j].position;
        const dx = a[0] - b[0];
        const dz = a[2] - b[2];
        const d2 = dx * dx + dz * dz;
        if (d2 < closest) closest = d2;
      }
    }
    expect(Math.sqrt(closest)).toBeGreaterThanOrEqual(0.45);
  });
});

describe("Harbiye seat plan", () => {
  const seats = generateSeats(harbiye);
  const byId = (id: string) => harbiye.blocks.find((b) => b.id === id)!;

  it("has 4,393 seats in total", () => {
    expect(seats.length).toBe(4393);
  });

  it("matches the per-block totals and first/last row counts", () => {
    // First/last row seats come from the Biletix plan; totals follow from the
    // linear interpolation with round-half-to-even.
    const expected: Record<string, [number, number, number]> = {
      a: [9, 19, 294], b: [9, 19, 294], c: [19, 27, 207], d: [9, 19, 294], e: [9, 19, 294],
      "c-sag": [3, 6, 54], "c-sol": [3, 6, 54], "loca-onu": [16, 16, 32], protokol: [25, 25, 100],
      f: [15, 20, 350], g: [15, 20, 350], h: [15, 20, 350], k: [14, 20, 340],
      l: [14, 20, 340], m: [15, 20, 350], n: [15, 20, 350], p: [14, 20, 340],
    };
    expect(harbiye.blocks.map((b) => b.id).sort()).toEqual(Object.keys(expected).sort());
    for (const [id, [first, last, total]] of Object.entries(expected)) {
      const b = byId(id);
      expect(seatsInRow(b, 0), id).toBe(first);
      expect(seatsInRow(b, b.rows - 1), id).toBe(last);
      expect(blockSeatCount(b), id).toBe(total);
      expect(seats.filter((s) => s.blockId === id).length, id).toBe(total);
    }
  });

  it("numbers rows as printed on the plan", () => {
    const rowsOf = (id: string) => [...new Set(seats.filter((s) => s.blockId === id).map((s) => s.row))];
    const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
    expect(rowsOf("c-sag")).toEqual(range(10, 21));
    expect(rowsOf("c-sol")).toEqual(range(10, 21));
    expect(rowsOf("c")).toEqual(range(1, 9));
    expect(rowsOf("a")).toEqual(range(1, 21));
    expect(rowsOf("loca-onu")).toEqual(range(1, 2));
    expect(rowsOf("protokol")).toEqual(range(1, 4));
    expect(rowsOf("l")).toEqual(range(1, 20));
  });

  it("continues C's slope in C Sağ and C Sol (row 10 sits right behind C row 9)", () => {
    const c = byId("c");
    const sag = byId("c-sag");
    expect(rowRadius(sag, 0)).toBeCloseTo(rowRadius(c, 8) + c.rowDepth, 9);
    expect(rowFloorHeight(sag, 0)).toBeCloseTo(rowFloorHeight(c, 8) + c.rowRise, 9);
  });
});
