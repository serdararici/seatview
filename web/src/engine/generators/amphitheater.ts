// Seat generator for amphitheaters: rows are concentric arcs around the arc
// center (the origin). Pure functions only: no React, Three.js or Node imports.
//
// Coordinate system (see ../types.ts): meters and radians, x = right, y = up,
// z = toward the audience. A point at radius r and angle θ is (r·sin θ, y, r·cos θ).
//
// Row indexes in this file are 0-based positions inside a block (0 = closest
// row). The printed row number is block.firstRowNumber + index.

import type { BlockConfig, Seat, Vec3, VenueConfig } from "../types";

/** Radius of a row from the arc center, in meters. */
export function rowRadius(block: BlockConfig, index: number): number {
  return block.firstRowRadius + index * block.rowDepth;
}

/** Floor height of a row, in meters: baseHeight plus one rowRise per row. */
export function rowFloorHeight(block: BlockConfig, index: number): number {
  return block.baseHeight + index * block.rowRise;
}

/** Printed row number of a row index. */
export function rowNumber(block: BlockConfig, index: number): number {
  return block.firstRowNumber + index;
}

/**
 * Rounds to the nearest integer; exact halves go to the even neighbour
 * (2.5 -> 2, 3.5 -> 4). With this rule the linear interpolation reproduces the
 * seat totals of the Harbiye plan notes; Math.round would add 20 seats.
 */
export function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  // Interpolated values are k/(rows-1) fractions; allow for float error at .5.
  if (Math.abs(d - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
  return Math.round(x);
}

/**
 * Seats in a row: seatsPerRow[index] when given, otherwise linear
 * interpolation from firstRowSeats (index 0) to lastRowSeats (last index).
 */
export function seatsInRow(block: BlockConfig, index: number): number {
  if (block.seatsPerRow) return block.seatsPerRow[index];
  if (block.rows === 1) return block.firstRowSeats;
  const t = index / (block.rows - 1);
  return roundHalfEven(block.firstRowSeats + (block.lastRowSeats - block.firstRowSeats) * t);
}

/** Total seats of a block. */
export function blockSeatCount(block: BlockConfig): number {
  let n = 0;
  for (let i = 0; i < block.rows; i++) n += seatsInRow(block, i);
  return n;
}

/**
 * Angles (radians) of the seats in a row, in seat-number order: seat 1 first.
 * Seats are spread at exactly `seatSpacing` meters of arc (= seatSpacing / r
 * radians) and centered on block.centerAngle. Seat 1 has the largest angle,
 * i.e. it is on the +x side of the row.
 */
export function seatAngles(block: BlockConfig, index: number): number[] {
  const n = seatsInRow(block, index);
  const step = block.seatSpacing / rowRadius(block, index);
  return Array.from({ length: n }, (_, k) => block.centerAngle + ((n - 1) / 2 - k) * step);
}

/**
 * Angular range [min, max] (radians) a row occupies: the outer seats plus half
 * a seat spacing on each side, so neighbouring ranges that just touch still
 * keep one full spacing between their seats.
 */
export function rowAngleRange(block: BlockConfig, index: number): [number, number] {
  const n = seatsInRow(block, index);
  const half = (n * block.seatSpacing) / 2 / rowRadius(block, index);
  return [block.centerAngle - half, block.centerAngle + half];
}

/**
 * Yaw (radians, from +z toward +x) of a direction (dx, dz) on the ground plane.
 * Matches the Seat.facing convention: facing f looks along (sin f, cos f).
 */
export function yawOf(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

/** Generates every seat of an amphitheater venue. */
export function generateSeats(venue: VenueConfig): Seat[] {
  const seats: Seat[] = [];
  for (const block of venue.blocks) {
    for (let i = 0; i < block.rows; i++) {
      const r = rowRadius(block, i);
      const y = rowFloorHeight(block, i);
      seatAngles(block, i).forEach((theta, k) => {
        const position: Vec3 = [r * Math.sin(theta), y, r * Math.cos(theta)];
        seats.push({
          blockId: block.id,
          row: rowNumber(block, i),
          number: k + 1,
          position,
          // Look from the seat back toward the arc center (the origin).
          facing: yawOf(-position[0], -position[2]),
        });
      });
    }
  }
  return seats;
}
