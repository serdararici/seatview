import { describe, expect, it } from "vitest";
import { audienceFor, eyeOf, seatedTop } from "./audience";
import { generateSeats } from "./generators/amphitheater";
import { loadVenue } from "./loadVenue";
import { buildPickScene, pickSeat } from "./pick";
import type { Vec3 } from "./types";

const venue = loadVenue("harbiye-acikhava");
const seats = generateSeats(venue);
const at = (b: string, row: number, n: number) => seats.findIndex((s) => s.blockId === b && s.row === row && s.number === n);
const link = (i: number | undefined) => (i === undefined ? "none" : `${seats[i].blockId}:${seats[i].row}:${seats[i].number}`);
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

describe("seat picking", () => {
  const viewer = at("l", 12, 8);
  const people = audienceFor(seats, viewer, "full");
  const scene = buildPickScene(venue, seats, people);
  const eye = eyeOf(seats[viewer]);
  const head = (i: number): Vec3 => {
    const p = people.find((x) => x.seatIndex === i)!;
    const s = seats[i].position;
    return [s[0], s[1] + seatedTop(p) - 0.1, s[2]];
  };

  it("a click on a head picks that person's seat", () => {
    const front = at("l", 11, 8);
    expect(link(pickSeat(scene, eye, sub(head(front), eye), viewer)?.seatIndex)).toBe("l:11:8");
  });

  it("passes beside a near head and reaches the seats behind it (the old invisible wall)", () => {
    // From L 12/8 toward the far stand on the right (block G, upper rows): the
    // neighbours in row 12 used to catch this ray with their tall boxes.
    let far = 0;
    let total = 0;
    for (const n of [4, 8, 12, 16]) {
      for (const row of [6, 10, 14]) {
        const target = at("g", row, n);
        if (target === -1) continue;
        total++;
        const hit = pickSeat(scene, eye, sub(head(target), eye), viewer);
        if (hit && seats[hit.seatIndex].blockId !== "l") far++;
      }
    }
    expect(total).toBeGreaterThan(6);
    expect(far / total).toBeGreaterThan(0.8);
  });

  it("a ray just over a head does not stick to that person", () => {
    const front = at("l", 11, 8);
    const over: Vec3 = [...head(front)];
    over[1] += 0.2;
    // Goes on over the rows ahead (here all the way to the stage: no seat).
    const hit = pickSeat(scene, eye, sub(over, eye), viewer);
    expect(hit?.seatIndex).not.toBe(front);
  });

  it("ignores the viewer's own seat", () => {
    const down: Vec3 = [0, -1, 0.02];
    const own = pickSeat(scene, eye, down, null);
    expect(own?.seatIndex).toBe(viewer);
    expect(pickSeat(scene, eye, down, viewer)?.seatIndex).not.toBe(viewer);
  });

  it("an empty seat is picked by its shell", () => {
    const empty = buildPickScene(venue, seats, []);
    const s = seats[at("d", 5, 3)].position;
    const from: Vec3 = [s[0], s[1] + 5, s[2]];
    const hit = pickSeat(empty, from, [0, -1, 0]);
    expect(hit?.part).toBe("seat");
    expect(link(hit?.seatIndex)).toBe("d:5:3");
  });

  it("a stage column in the way blocks the pick", () => {
    const col = venue.scenery!.columns.positions[0];
    const target = seats[at("a", 5, 5)].position;
    const t: Vec3 = [target[0], target[1] + 0.45, target[2]];
    // From the far side of the column, through its axis at 2 m height, to the seat.
    const c: Vec3 = [col[0], 2, col[1]];
    const away = sub(c, t);
    const n = Math.hypot(...away);
    const from: Vec3 = [c[0] + (away[0] / n) * 3, c[1] + (away[1] / n) * 3, c[2] + (away[2] / n) * 3];
    const empty = buildPickScene(venue, seats, []);
    expect(pickSeat(empty, from, sub(t, from))).toBeNull();
  });
});
