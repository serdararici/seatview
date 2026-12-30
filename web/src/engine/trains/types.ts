// Data model of a train: cars with seats and fixed features on a schematic
// grid. Separate from the theater types on purpose; a train has no blocks.
//
// Grid: `column` counts seat rows from the LEFT end of the drawing (0-based),
// `side` is the top or bottom half of the drawing, seen from above. Columns are
// not meters; real sizes come later with the 3D interior.

export type DrawingSide = "left" | "right";
export type LongSide = "top" | "bottom";
export type SeatClass = "business" | "loca" | "economy";
export type CarKind = "business" | "mixed" | "economy" | "cafe";
/**
 * What is next to the seat row. "unknown" is never shown as a wall. "drawn" =
 * the ticket screen draws a window there, which says nothing about how much of
 * it is next to the seat.
 */
export type WindowState = "clear" | "partial" | "wall" | "drawn" | "unknown";
/** verified = checked on a train, reported = told by passengers, drawing = read from the drawing of the ticket screen. */
export type WindowStatus = "verified" | "reported" | "drawing" | "unknown";
export type FeatureType = "table" | "wc" | "accessible-wc" | "luggage" | "door" | "cafe" | "wheelchair" | "compartment";

export interface TrainSeat {
  car: number;
  row: number;
  letter: string;
  class: SeatClass;
  side: LongSide;
  column: number;
  position: "window" | "aisle";
  /** Side of the drawing the passenger looks to. */
  facing: DrawingSide;
  /** Window state of the seat row, also given for its aisle seat. */
  window: WindowState;
  windowStatus: WindowStatus;
}

export interface TrainFeature {
  type: FeatureType;
  side: LongSide | "both";
  /** First and last column, both included. */
  from: number;
  to: number;
  /** Wheelchair space ("9h") or compartment number ("1"). */
  label?: string;
}

export interface TrainCar {
  number: number;
  kind: CarKind;
  columns: number;
  features: TrainFeature[];
  seats: TrainSeat[];
}

export interface Train {
  id: string;
  name: string;
  dataStatus: "sample" | "verified";
  /** Page the window reports come from; null when there are none. */
  windowSource: string | null;
  cars: TrainCar[];
}
