// What can be said about a train seat, from the schematic plan alone.

import type { DrawingSide, FeatureType, TrainCar, TrainSeat } from "./types";

/** Seat name as on the ticket screen: "13a". */
export function seatName(s: Pick<TrainSeat, "row" | "letter">): string {
  return `${s.row}${s.letter}`;
}

/**
 * Forward when the seat faces the side of the drawing where the ticket screen
 * shows the direction label. Null while that side is not known.
 */
export function ride(seat: Pick<TrainSeat, "facing">, trainSide: DrawingSide | null): "forward" | "backward" | null {
  if (trainSide === null) return null;
  return seat.facing === trainSide ? "forward" : "backward";
}

/** A table stands right in front of the seat, on its side of the corridor. */
export function atTable(car: TrainCar, seat: TrainSeat): boolean {
  const ahead = seat.column + (seat.facing === "right" ? 1 : -1);
  return car.features.some((f) => f.type === "table" && (f.side === "both" || f.side === seat.side) && ahead >= f.from && ahead <= f.to);
}

/** Nobody can sit next to this seat: no other seat in its row on its side. */
export function isSingle(car: TrainCar, seat: TrainSeat): boolean {
  return !car.seats.some((s) => s !== seat && s.side === seat.side && s.column === seat.column);
}

export type NearbyKind = "wc" | "luggage" | "door";
const NEARBY: Partial<Record<FeatureType, NearbyKind>> = { wc: "wc", "accessible-wc": "wc", luggage: "luggage", door: "door" };
/** "Close" = next to the seat row or one row further, on either side of the corridor. */
const NEARBY_COLUMNS = 2;

export function nearby(car: TrainCar, seat: TrainSeat): NearbyKind[] {
  const found = new Set<NearbyKind>();
  for (const f of car.features) {
    const kind = NEARBY[f.type];
    const gap = Math.max(f.from - seat.column, seat.column - f.to);
    if (kind && gap <= NEARBY_COLUMNS) found.add(kind);
  }
  return (["wc", "luggage", "door"] as const).filter((k) => found.has(k));
}

export type SeatFilter = "window" | "forward" | "table" | "single";

export function matches(car: TrainCar, seat: TrainSeat, filters: ReadonlySet<SeatFilter>, trainSide: DrawingSide | null): boolean {
  // Only the seat at the window: its neighbor shares the row, not the window.
  if (filters.has("window") && !(seat.window === "clear" && seat.position === "window")) return false;
  // Without a known direction there is nothing to filter by.
  if (filters.has("forward") && trainSide !== null && ride(seat, trainSide) !== "forward") return false;
  if (filters.has("table") && !atTable(car, seat)) return false;
  if (filters.has("single") && !isSingle(car, seat)) return false;
  return true;
}

/** Reads what people type for a seat: "13A", "13 a", "13-a". */
export function parseSeatName(input: string): string | null {
  const m = /^\s*0*([1-9]\d?)\s*[-/.]?\s*([a-z])\s*$/i.exec(input);
  return m ? `${m[1]}${m[2].toLowerCase()}` : null;
}

export function findSeat(car: TrainCar, name: string): TrainSeat | undefined {
  return car.seats.find((s) => seatName(s) === name);
}
