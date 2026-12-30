// The state of the train page as a link: ?tren=8&yon=sag&vagon=5&koltuk=13a

import { parseSeatName } from "./seats";
import type { DrawingSide } from "./types";

/** "unknown" = the visitor said so; null = not asked yet. */
export type DirectionChoice = DrawingSide | "unknown";

export interface TrainLink {
  /** Number of cars, which is how the visitor tells the trains apart. */
  train: number | null;
  direction: DirectionChoice | null;
  car: number | null;
  /** Seat name ("13a"); may not exist in that car. */
  seat: string | null;
}

const DIRECTION: Record<string, DirectionChoice> = { sol: "left", sag: "right", bilinmiyor: "unknown" };

function whole(v: string | null): number | null {
  return v !== null && /^\d{1,2}$/.test(v) ? Number(v) : null;
}

export function readTrainLink(params: Pick<URLSearchParams, "get">): TrainLink {
  const direction = params.get("yon") ?? "";
  return {
    train: whole(params.get("tren")),
    direction: Object.hasOwn(DIRECTION, direction) ? DIRECTION[direction] : null,
    car: whole(params.get("vagon")),
    seat: parseSeatName(params.get("koltuk") ?? ""),
  };
}

/** Query string without "?"; empty when nothing is chosen. */
export function trainQuery(link: TrainLink): string {
  const q = new URLSearchParams();
  if (link.train !== null) q.set("tren", String(link.train));
  const direction = Object.keys(DIRECTION).find((k) => DIRECTION[k] === link.direction);
  if (direction) q.set("yon", direction);
  if (link.car !== null) q.set("vagon", String(link.car));
  if (link.seat !== null) q.set("koltuk", link.seat);
  return q.toString();
}
