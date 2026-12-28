// Navigation rules of the venue scene, as plain functions (no React, no
// Three.js) so they can be unit tested:
// - which view a click or a letter leads to,
// - when block letters are shown,
// - how a view is written to and read from the address (?block=, ?seat=),
// - what Esc does,
// - which camera move connects two views.

import type { Seat } from "@/engine/types";
import type { MoveKind } from "./cameraPath";

/** "top" is a development view (?view=top), not offered in the UI. */
export type View = "overview" | "block" | "seat" | "top";

export interface NavState {
  view: View;
  /** Block in focus (block view) or of the selected seat (seat view). */
  blockId: string | null;
  /** Selected seat index (seat view only). */
  seat: number | null;
}

export const OVERVIEW: NavState = { view: "overview", blockId: null, seat: null };

/** A click or tap on any seat, in any view and any block, seats the user there. */
export function seatClicked(seats: Seat[], index: number): NavState {
  return { view: "seat", blockId: seats[index].blockId, seat: index };
}

/**
 * Where a seat click leads from the current state: always into that seat (no
 * "first zoom to the block" step, no exception for touch). Takes the current
 * state only to make that rule explicit and testable.
 */
export function afterSeatClick(_from: NavState, seats: Seat[], index: number): NavState {
  return seatClicked(seats, index);
}

/** Zooming to a block only happens through its letter. */
export function blockPicked(blockId: string): NavState {
  return { view: "block", blockId, seat: null };
}

/** One level up: seat → its block, block → overview. */
export function parentOf(s: NavState): NavState {
  if (s.view === "seat" && s.blockId) return blockPicked(s.blockId);
  return OVERVIEW;
}

/** Block letters show in every view from above; never in the seat view or over the seat finder. */
export function labelsVisible(view: View, finderOpen: boolean): boolean {
  return view !== "seat" && !finderOpen;
}

export function sameNav(a: NavState, b: NavState): boolean {
  return a.view === b.view && a.blockId === b.blockId && a.seat === b.seat;
}

/** Hint line under the view (null in the seat view, which has its card). */
export function hintFor(view: View): string | null {
  if (view === "overview" || view === "top") return "Koltuğuna tıkla ya da bir blok seç.";
  if (view === "block") return "Koltuğuna tıkla.";
  return null;
}

export function seatLink(s: Seat): string {
  return `${s.blockId}:${s.row}:${s.number}`;
}

/** Index of the seat named by "<blockId>:<row>:<number>", or null. */
export function parseSeatLink(value: string | null, seats: Seat[]): number | null {
  if (!value) return null;
  const [blockId, row, number] = value.split(":");
  const i = seats.findIndex((s) => s.blockId === blockId && s.row === Number(row) && s.number === Number(number));
  return i === -1 ? null : i;
}

/**
 * Writes the view into a copy of the query: ?seat=l:12:8 for a seat,
 * ?block=l for a block, nothing for the overview (?view=top kept for the
 * development view). Other parameters (light, crowd, debug…) stay.
 */
export function navToSearch(s: NavState, seats: Seat[], search: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams(search);
  out.delete("seat");
  out.delete("block");
  out.delete("view");
  if (s.view === "seat" && s.seat !== null) out.set("seat", seatLink(seats[s.seat]));
  else if (s.view === "block" && s.blockId) out.set("block", s.blockId);
  else if (s.view === "top") out.set("view", "top");
  return out;
}

/** Reads the view from the query; unknown seats or blocks fall back to the overview. */
export function navFromSearch(search: URLSearchParams, seats: Seat[], blockIds: string[]): NavState {
  const seat = parseSeatLink(search.get("seat"), seats);
  if (seat !== null) return seatClicked(seats, seat);
  const block = search.get("block");
  if (block && blockIds.includes(block)) return blockPicked(block);
  if (search.get("view") === "top") return { view: "top", blockId: null, seat: null };
  return OVERVIEW;
}

/**
 * What Esc does: step back through the views the user visited in this page
 * (the browser history entries it added, `depth` of them), or, when there is
 * nothing to go back to (e.g. opened from a shared seat link), go one level up
 * in place of the current entry. Nothing in the overview.
 */
export function escapeAction(s: NavState, depth: number): "back" | { replace: NavState } | null {
  if (depth > 0) return "back";
  if (s.view === "seat" || s.view === "block") return { replace: parentOf(s) };
  return null;
}

/** Camera move between two views. */
export function moveKindFor(from: View, to: View): MoveKind {
  if (to === "seat") {
    if (from === "seat") return "seatToSeat";
    if (from === "block") return "blockToSeat";
    return "overviewToSeat";
  }
  if (from === "seat") return "leaveSeat";
  return "orbit";
}
