// Seating plan of a venue as SVG path data, drawn from the venue's own
// geometry (seen from above, stage at the top). Plan units are meters.

import { rowAngleRange, rowRadius } from "@/engine/generators/amphitheater";
import type { BlockConfig, Seat, VenueConfig } from "@/engine/types";

export interface SeatPlan {
  /** SVG viewBox: x, y, width, height. */
  box: [number, number, number, number];
  blocks: { id: string; d: string }[];
  /** Stage from above: x, y, width, height. */
  stage: [number, number, number, number];
}

/** Free space around the plan, m. */
const MARGIN = 3;

const f = (n: number) => n.toFixed(1);
// From above with the stage at the top: x stays x, z (away from the stage) runs down.
const at = (r: number, a: number): [number, number] => [r * Math.sin(a), r * Math.cos(a)];

/** Outline of one block: along the front row, up one side, back along the last row, down the other side. */
function outline(b: BlockConfig): [number, number][] {
  const half = b.rowDepth / 2;
  const rows = Array.from({ length: b.rows }, (_, i) => ({ r: rowRadius(b, i), range: rowAngleRange(b, i) }));
  const front = rows[0];
  const back = rows[rows.length - 1];
  const arc = (r: number, a0: number, a1: number) => Array.from({ length: 7 }, (_, i) => at(r, a0 + ((a1 - a0) * i) / 6));
  return [
    ...arc(front.r - half, front.range[0], front.range[1]),
    ...arc(back.r + half, back.range[1], back.range[0]),
  ];
}

export function seatPlan(venue: VenueConfig): SeatPlan {
  const outlines = venue.blocks.map((b) => ({ id: b.id, points: outline(b) }));
  const { position, width, depth } = venue.stage;
  const stage: SeatPlan["stage"] = [position[0] - width / 2, position[2] - depth, width, depth];
  const xs = [stage[0], stage[0] + width, ...outlines.flatMap((o) => o.points.map((p) => p[0]))];
  const ys = [stage[1], position[2], ...outlines.flatMap((o) => o.points.map((p) => p[1]))];
  const x0 = Math.min(...xs) - MARGIN;
  const y0 = Math.min(...ys) - MARGIN;
  return {
    box: [x0, y0, Math.max(...xs) + MARGIN - x0, Math.max(...ys) + MARGIN - y0],
    blocks: outlines.map((o) => ({ id: o.id, d: `M${o.points.map((p) => p.map(f).join(" ")).join("L")}Z` })),
    stage,
  };
}

/** Place of a seat on the plan, as shares of its width and height. */
export function onPlan(plan: SeatPlan, seat: Seat): [number, number] {
  const [x, y, w, h] = plan.box;
  return [(seat.position[0] - x) / w, (seat.position[2] - y) / h];
}

/** What the seat looks at: the triangle from the seat to both ends of the stage front. */
export function viewCone(plan: SeatPlan, seat: Seat): string {
  const [x, y, w, h] = plan.stage;
  return `M${f(seat.position[0])} ${f(seat.position[2])}L${f(x)} ${f(y + h)}L${f(x + w)} ${f(y + h)}Z`;
}
