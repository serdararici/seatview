import { describe, expect, it } from "vitest";
import { generateSeats } from "@/engine/generators/amphitheater";
import { loadVenue } from "@/engine/loadVenue";
import {
  afterSeatClick,
  blockPicked,
  escapeAction,
  hintFor,
  labelsVisible,
  moveKindFor,
  navFromSearch,
  navToSearch,
  OVERVIEW,
  parentOf,
  seatClicked,
  type NavState,
  type View,
} from "./navigation";

const venue = loadVenue("harbiye-acikhava");
const seats = generateSeats(venue);
const blockIds = venue.blocks.map((b) => b.id);
const at = (block: string, row: number, n: number) => seats.findIndex((s) => s.blockId === block && s.row === row && s.number === n);

describe("click rule", () => {
  const l = at("l", 12, 8);
  const a = at("a", 21, 10);
  const from: NavState[] = [OVERVIEW, blockPicked("l"), blockPicked("e"), seatClicked(seats, a), { view: "top", blockId: null, seat: null }];

  it.each(from.map((s) => [s.view + (s.blockId ? ` ${s.blockId}` : ""), s] as const))("a seat click from %s goes straight into that seat", (_name, s) => {
    expect(afterSeatClick(s, seats, l)).toEqual({ view: "seat", blockId: "l", seat: l });
  });

  it("a letter zooms to its block, from any view", () => {
    expect(blockPicked("k")).toEqual({ view: "block", blockId: "k", seat: null });
  });

  it("one level up: seat → its block → overview", () => {
    expect(parentOf(seatClicked(seats, l))).toEqual(blockPicked("l"));
    expect(parentOf(blockPicked("l"))).toEqual(OVERVIEW);
    expect(parentOf(OVERVIEW)).toEqual(OVERVIEW);
  });
});

describe("block letters", () => {
  it.each<[View, boolean, boolean]>([
    ["overview", false, true],
    ["top", false, true],
    ["block", false, true],
    ["seat", false, false],
    ["overview", true, false],
    ["block", true, false],
  ])("view %s, finder open %s → visible %s", (view, finder, visible) => {
    expect(labelsVisible(view, finder)).toBe(visible);
  });

  it("hints match the views", () => {
    expect(hintFor("overview")).toBe("Koltuğuna tıkla ya da bir blok seç.");
    expect(hintFor("block")).toBe("Koltuğuna tıkla.");
    expect(hintFor("seat")).toBeNull();
  });
});

describe("links and history steps", () => {
  const l = at("l", 12, 8);

  it("writes and reads ?seat= and ?block=, keeping other parameters", () => {
    const base = new URLSearchParams("light=day&crowd=bos");
    const seatQ = navToSearch(seatClicked(seats, l), seats, base);
    expect(seatQ.get("seat")).toBe("l:12:8");
    expect(seatQ.get("block")).toBeNull();
    expect(seatQ.get("light")).toBe("day");
    expect(navFromSearch(seatQ, seats, blockIds)).toEqual(seatClicked(seats, l));

    const blockQ = navToSearch(blockPicked("l"), seats, seatQ);
    expect(blockQ.toString()).toBe("light=day&crowd=bos&block=l");
    expect(navFromSearch(blockQ, seats, blockIds)).toEqual(blockPicked("l"));

    const overQ = navToSearch(OVERVIEW, seats, blockQ);
    expect(overQ.toString()).toBe("light=day&crowd=bos");
    expect(navFromSearch(overQ, seats, blockIds)).toEqual(OVERVIEW);
  });

  it("falls back to the overview for unknown seats and blocks", () => {
    expect(navFromSearch(new URLSearchParams("seat=l:99:1"), seats, blockIds)).toEqual(OVERVIEW);
    expect(navFromSearch(new URLSearchParams("block=zz"), seats, blockIds)).toEqual(OVERVIEW);
  });

  it("Esc steps back through visited views, else goes one level up", () => {
    // Visited overview → block → seat: two entries to go back through.
    expect(escapeAction(seatClicked(seats, l), 2)).toBe("back");
    expect(escapeAction(blockPicked("l"), 1)).toBe("back");
    // Opened from a shared seat link: nothing visited before, so up one level.
    expect(escapeAction(seatClicked(seats, l), 0)).toEqual({ replace: blockPicked("l") });
    expect(escapeAction(blockPicked("l"), 0)).toEqual({ replace: OVERVIEW });
    expect(escapeAction(OVERVIEW, 0)).toBeNull();
  });

  it("picks the camera move for each step", () => {
    expect(moveKindFor("overview", "seat")).toBe("overviewToSeat");
    expect(moveKindFor("top", "seat")).toBe("overviewToSeat");
    expect(moveKindFor("block", "seat")).toBe("blockToSeat");
    expect(moveKindFor("seat", "seat")).toBe("seatToSeat");
    expect(moveKindFor("seat", "block")).toBe("leaveSeat");
    expect(moveKindFor("seat", "overview")).toBe("leaveSeat");
    expect(moveKindFor("overview", "block")).toBe("orbit");
    expect(moveKindFor("block", "overview")).toBe("orbit");
  });
});
