import { describe, expect, it } from "vitest";
import { readTrainLink, trainQuery } from "./link";
import { listTrainIds, loadTrain, parseTrain } from "./loadTrain";
import { atTable, findSeat, isSingle, matches, nearby, parseSeatName, ride, seatName, type SeatFilter } from "./seats";
import type { Train } from "./types";

const six = loadTrain("yht-6");
const eight = loadTrain("yht-8");
const seat = (t: Train, car: number, name: string) => findSeat(t.cars[car - 1], name)!;
const count = (t: Train, cls: string) => t.cars.flatMap((c) => c.seats).filter((s) => s.class === cls).length;
const spaces = (t: Train) => t.cars.flatMap((c) => c.features).filter((f) => f.type === "wheelchair").map((f) => f.label).sort();

describe("train data", () => {
  it("has both trains", () => expect(listTrainIds()).toEqual(["yht-6", "yht-8"]));

  it("has the official totals", () => {
    expect([six.cars.length, count(six, "business"), count(six, "loca"), count(six, "economy")]).toEqual([6, 55, 0, 354]);
    expect([eight.cars.length, count(eight, "business"), count(eight, "loca"), count(eight, "economy")]).toEqual([8, 45, 12, 424]);
    expect(spaces(six)).toEqual(["10h", "9h"]);
    expect(spaces(eight)).toEqual(["10h", "9h"]);
  });

  it("has clear windows exactly for the reported rows, nothing else", () => {
    const reported: Record<number, number[]> = {
      1: [2, 4, 6, 8, 10, 12, 14],
      2: [8, 10, 12, 13, 15, 17],
      3: [],
      4: [2, 3, 4, 5, 7, 9, 11, 12, 13, 16],
      5: [1, 2, 4, 6, 8, 9, 11, 13, 15, 16, 18, 20],
      6: [1, 2, 4, 6, 8, 9, 11, 13, 15, 16, 18, 20],
      7: [1, 2, 3, 4, 6, 8, 9, 11, 13, 15, 16, 18, 20],
      8: [2, 4, 5, 6, 7, 9, 11, 12, 14, 16],
    };
    for (const car of eight.cars) {
      for (const s of car.seats) {
        const listed = reported[car.number].includes(s.row);
        // The ticket screen draws a window in every compartment of car 2.
        const other = s.class === "loca" ? ["drawn", "drawing"] : ["unknown", "unknown"];
        expect([car.number, seatName(s), s.window, s.windowStatus]).toEqual([car.number, seatName(s), ...(listed ? ["clear", "reported"] : other)]);
      }
    }
    const atWindow = eight.cars.flatMap((c) => c.seats).filter((s) => s.position === "window");
    expect([atWindow.filter((s) => s.window === "clear").length, atWindow.length]).toEqual([139, 248]);
  });

  it("has no window data for the 6-car train", () => {
    expect(six.cars.flatMap((c) => c.seats).every((s) => s.window === "unknown")).toBe(true);
    expect(six.windowSource).toBeNull();
  });
});

describe("parseTrain", () => {
  const patch = (i: number, p: object) => ({
    ...eight,
    cars: eight.cars.map((c, k) => (k === 0 ? { ...c, seats: c.seats.map((s, n) => (n === i ? { ...s, ...p } : s)) } : c)),
  });

  it("names the offending field", () => {
    expect(() => parseTrain(patch(0, { facing: "up" }))).toThrow("train.cars[0].seats[0].facing must be one of: left, right.");
    expect(() => parseTrain(patch(0, { column: 40 }))).toThrow(/seats\[0\].column/);
  });
  it("rejects a window state without a source", () => {
    expect(() => parseTrain(patch(0, { window: "wall", windowStatus: "unknown" }))).toThrow(/does not go with/);
    expect(() => parseTrain(patch(0, { window: "clear", windowStatus: "drawing" }))).toThrow(/does not go with/);
    expect(() => parseTrain(patch(0, { window: "drawn", windowStatus: "reported" }))).toThrow(/does not go with/);
    expect(() => parseTrain({ ...eight, windowSource: null })).toThrow(/windowSource/);
  });
  it("rejects doubled seats and seats on a table", () => {
    const [a, b] = eight.cars[0].seats;
    expect(() => parseTrain(patch(1, { row: a.row, letter: a.letter }))).toThrow(/duplicate seat/);
    expect(() => parseTrain(patch(1, { ...a, row: b.row, letter: b.letter }))).toThrow(/lies on another seat/);
    expect(() => parseTrain(patch(0, { column: 9 }))).toThrow(/lies on a table/);
  });
});

describe("direction", () => {
  it("rides forward when the seat faces the side of the label", () => {
    expect(ride({ facing: "right" }, "right")).toBe("forward");
    expect(ride({ facing: "left" }, "right")).toBe("backward");
    expect(ride({ facing: "right" }, "left")).toBe("backward");
    expect(ride({ facing: "left" }, "left")).toBe("forward");
    expect(ride({ facing: "left" }, null)).toBeNull();
  });
  it("turns every seat around with the other side", () => {
    const seats = [six, eight].flatMap((t) => t.cars.flatMap((c) => c.seats));
    for (const s of seats) expect(ride(s, "left")).not.toBe(ride(s, "right"));
    expect(ride(seat(eight, 5, "13a"), "right")).toBe("backward");
    expect(ride(seat(eight, 5, "13a"), "left")).toBe("forward");
  });
});

describe("seat facts", () => {
  it("finds the seats at a table", () => {
    const names = (t: Train, car: number) => t.cars[car - 1].seats.filter((s) => atTable(t.cars[car - 1], s)).map(seatName).sort();
    expect(names(eight, 5)).toEqual(["8a", "8b", "8c", "8d", "9a", "9b", "9c", "9d"]);
    // Car 4: one table per side, with a wheelchair space across from the seats.
    expect(names(eight, 4)).toEqual(["2a", "2b", "3c", "3d"]);
  });
  it("finds the single seats", () => {
    const singles = (t: Train) => t.cars[0].seats.filter((s) => isSingle(t.cars[0], s)).map(seatName);
    expect(singles(eight)).toHaveLength(15);
    // 19 single seats and the two places without a seat b next to them.
    expect(singles(six)).toHaveLength(21);
    expect(singles(six)).toEqual(expect.arrayContaining(["1a", "19a", "10c"]));
    expect(eight.cars.slice(1).some((c) => c.seats.some((s) => isSingle(c, s)))).toBe(false);
  });
  it("knows what is close", () => {
    expect(nearby(eight.cars[4], seat(eight, 5, "1a"))).toEqual(["wc"]);
    expect(nearby(eight.cars[4], seat(eight, 5, "13a"))).toEqual([]);
    expect(nearby(six.cars[2], seat(six, 3, "10a"))).toEqual(["wc", "luggage"]);
    expect(nearby(six.cars[2], seat(six, 3, "11a"))).toEqual(["wc", "luggage", "door"]);
  });
  it("filters", () => {
    const n = (car: number, f: SeatFilter[], side: "left" | "right" | null = null) => {
      const c = eight.cars[car - 1];
      return c.seats.filter((s) => matches(c, s, new Set(f), side)).length;
    };
    expect(n(5, [])).toBe(84);
    expect(n(5, ["window"])).toBe(24); // window seats only, not their neighbors
    expect([n(5, ["forward"], "right"), n(5, ["forward"], "left"), n(5, ["forward"])]).toEqual([32, 52, 84]);
    expect(n(5, ["window", "table"])).toBe(4);
    expect(n(1, ["single"])).toBe(15);
    // A window that is only drawn does not count as a clear one.
    expect(eight.cars[1].seats.filter((s) => s.class === "loca" && matches(eight.cars[1], s, new Set(["window"]), null))).toEqual([]);
  });
  it("reads typed seat names", () => {
    expect(["13A", " 13 a ", "13-a", "05b"].map(parseSeatName)).toEqual(["13a", "13a", "13a", "5b"]);
    expect(["", "a", "13", "013xx", "0a"].map(parseSeatName)).toEqual([null, null, null, null, null]);
  });
});

describe("link", () => {
  it("survives a round trip", () => {
    const q = "tren=8&yon=sag&vagon=5&koltuk=13a";
    expect(readTrainLink(new URLSearchParams(q))).toEqual({ train: 8, direction: "right", car: 5, seat: "13a" });
    expect(trainQuery(readTrainLink(new URLSearchParams(q)))).toBe(q);
  });
  it("ignores nonsense", () => {
    expect(readTrainLink(new URLSearchParams("tren=x&yon=constructor&vagon=-1&koltuk=zz"))).toEqual({ train: null, direction: null, car: null, seat: null });
    expect(trainQuery({ train: null, direction: null, car: null, seat: null })).toBe("");
  });
});
