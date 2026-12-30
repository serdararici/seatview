import { describe, expect, it } from "vitest";
import { audienceFor, EYE_HEIGHT, personAt, seatInFront, SITTING_HEIGHT_RATIO, TALL_STATURE } from "./audience";
import { generateSeats } from "./generators/amphitheater";
import { loadVenue } from "./loadVenue";
import { peopleBetween, sightline, staticOccluders, stageTargets } from "./sightline";
import type { VenueConfig } from "./types";

const venue = loadVenue("harbiye-acikhava");
const seats = generateSeats(venue);
const find = (b: string, row: number, n: number) => seats.findIndex((s) => s.blockId === b && s.row === row && s.number === n);
const prepared = staticOccluders(venue);

describe("audience", () => {
  it("is deterministic and leaves the viewer's seat empty", () => {
    const i = find("l", 17, 10);
    const a = audienceFor(seats, i, "full");
    const b = audienceFor(seats, i, "full");
    expect(a).toEqual(b);
    expect(a.length).toBe(seats.length - 1);
    expect(a.some((p) => p.seatIndex === i)).toBe(false);
    expect(audienceFor(seats, i, "empty")).toEqual([]);
  });

  it("leaves the shared people as they are when someone tall sits in front", () => {
    const i = seats.findIndex((_, k) => seatInFront(seats, k) !== null);
    const front = seatInFront(seats, i)!;
    const before = { ...personAt(seats[front], front) };
    expect(audienceFor(seats, i, "tall").find((p) => p.seatIndex === front)!.tall).toBe(true);
    expect(personAt(seats[front], front)).toEqual(before);
    expect(audienceFor(seats, i, "full").every((p) => !p.tall)).toBe(true);
  });

  it("puts one 1.95 m person directly in front in the tall mode", () => {
    const i = find("c", 5, 14);
    const front = seatInFront(seats, i)!;
    expect(seats[front].blockId).toBe("c");
    expect(seats[front].row).toBe(4);
    const tall = audienceFor(seats, i, "tall").filter((p) => p.tall);
    expect(tall).toHaveLength(1);
    expect(tall[0].seatIndex).toBe(front);
    expect(tall[0].stature).toBe(TALL_STATURE);
  });

  it("gives plausible statures and an eye height of about 1.2 m", () => {
    const st = seats.map((s, i) => personAt(s, i).stature);
    const mean = st.reduce((x, y) => x + y, 0) / st.length;
    expect(mean).toBeGreaterThan(1.65);
    expect(mean).toBeLessThan(1.73);
    expect(EYE_HEIGHT).toBeGreaterThan(1.15);
    expect(EYE_HEIGHT).toBeLessThan(1.25);
    expect(SITTING_HEIGHT_RATIO * TALL_STATURE).toBeGreaterThan(1);
  });
});

describe("sightline", () => {
  it("aims 84 weighted rays at the performance area, weighted toward the center", () => {
    const t = stageTargets(venue);
    expect(t).toHaveLength(84);
    const center = t.filter((x) => Math.abs(x.p[0]) < 3).reduce((a, x) => a + x.w, 0) / t.filter((x) => Math.abs(x.p[0]) < 3).length;
    const side = t.filter((x) => Math.abs(x.p[0]) > 8).reduce((a, x) => a + x.w, 0) / t.filter((x) => Math.abs(x.p[0]) > 8).length;
    expect(center).toBeGreaterThan(2 * side);
    for (const {
      p: [x, y, z],
    } of t) {
      expect(Math.abs(x)).toBeLessThan(venue.stage.width / 2);
      expect(y).toBeGreaterThanOrEqual(venue.stage.height);
      expect(z).toBeLessThan(venue.stage.position[2]);
    }
  });

  it("sees the whole performance area from L 17/10 with an empty venue (clear seat)", () => {
    const r = sightline(venue, seats, find("l", 17, 10), "empty", prepared);
    expect(r.visible).toBe(1);
    expect(r.level).toBe("clear");
    expect(r.mainReason).toBeNull();
  });

  it("loses view behind the tall person at L 17/10 (the tall option makes a difference)", () => {
    // Far from the stage the lines of sight are nearly flat and pass just over the head in front.
    const i = find("l", 17, 10);
    const full = sightline(venue, seats, i, "full", prepared);
    const tall = sightline(venue, seats, i, "tall", prepared);
    expect(full.level).toBe("clear");
    expect(tall.visible).toBeLessThan(full.visible - 0.15);
    expect(tall.mainReason).toBe("tallPerson");
  });

  it("finds only a small difference from the tall person at C 5/14, close to the stage", () => {
    // Documents a model result, not a goal: with the estimated 0.35 m rise per
    // row the eye is about level with the top of a 1.95 m head in front, and
    // near the stage most rays go down steeply enough to clear it.
    const i = find("c", 5, 14);
    const full = sightline(venue, seats, i, "full", prepared).visible;
    const tall = sightline(venue, seats, i, "tall", prepared).visible;
    expect(full - tall).toBeGreaterThanOrEqual(0);
    expect(full - tall).toBeLessThan(0.05);
  });

  it("is partly blocked by a stage column at A 7/2 (a real Harbiye seat)", () => {
    const r = sightline(venue, seats, find("a", 7, 2), "empty", prepared);
    expect(r.visible).toBeLessThan(1);
    expect(r.mainReason).toBe("column");
  });

  it("is blocked by a column standing between the seat and the stage (fixture)", () => {
    // Fixture: the Harbiye venue with one extra column right in front of C 5/14.
    const i = find("c", 5, 14);
    const s = seats[i];
    const col: [number, number] = [s.position[0] * 0.75, (s.position[2] - 6) * 0.75 + 6];
    const fixture: VenueConfig = {
      ...venue,
      scenery: { ...venue.scenery!, columns: { radius: 0.6, positions: [...venue.scenery!.columns.positions, col] } },
    };
    const r = sightline(fixture, seats, i, "empty", staticOccluders(fixture));
    expect(r.visible).toBeLessThan(0.85);
    expect(r.mainReason).toBe("column");
  });

  it("counts only people closer to the stage, never the viewer", () => {
    const i = find("a", 21, 10);
    const people = peopleBetween(venue, seats, i, "full");
    expect(people.length).toBeGreaterThan(50);
    const rEye = Math.hypot(seats[i].position[0], seats[i].position[2]);
    for (const p of people) expect(Math.hypot(p.placement.origin[0], p.placement.origin[2])).toBeLessThan(rEye);
  });

  // REPORT=1 npx vitest run src/engine/sightline.test.ts → share of seats per level, worst 10.
  it.runIf(process.env.REPORT === "1")("report for every seat", () => {
    const everyone = seats.map((s, i) => personAt(s, i));
    for (const mode of ["empty", "full"] as const) {
      const results = seats.map((_, i) =>
        sightline(venue, seats, i, mode, prepared, peopleBetween(venue, seats, i, mode, everyone)),
      );
      const share = (lvl: string) => ((100 * results.filter((r) => r.level === lvl).length) / results.length).toFixed(1);
      const reasons: Record<string, number> = {};
      for (const r of results) if (r.mainReason) reasons[r.mainReason] = (reasons[r.mainReason] ?? 0) + 1;
      console.log(`\n[${mode}] clear ${share("clear")}%  partial ${share("partial")}%  restricted ${share("restricted")}%`);
      console.log(`[${mode}] main reasons:`, JSON.stringify(reasons));
      const worst = results
        .map((r, i) => ({ r, s: seats[i] }))
        .sort((p, q) => p.r.visible - q.r.visible)
        .slice(0, 10)
        .map(({ r, s }) => `${s.blockId} ${s.row}/${s.number}: ${(r.visible * 100).toFixed(0)}% ${r.mainReason ?? "-"} ${JSON.stringify(r.blocked)}`);
      console.log(`[${mode}] worst 10:\n  ` + worst.join("\n  "));
    }
  }, 600000);
});
