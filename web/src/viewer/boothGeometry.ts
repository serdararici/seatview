// Detailed technical booth built inside the booth's ring segment from the
// venue data (boothPrism): a body with a recessed, dark front opening facing
// the stage, simple desks in the recess, a raised roof edge and a railing on
// the roof. Proportions are generic booth styling (not venue data); the
// footprint and roof height come from the JSON. Meters, same axes as types.ts.

import type * as THREE from "three";
import type { SectorPrism } from "@/engine/layout/amphitheaterLayout";
import { mergePrisms } from "./geometry";

/** Depth of the recess behind the front opening, in meters. */
const RECESS = 1.4;
/** Height of the opening's bottom edge (desk level) below the roof, in meters. */
const SILL_BELOW_ROOF = 2.1;
/** Height of the lintel above the opening, in meters. */
const LINTEL = 0.45;
/** Width of the solid side jambs of the opening, in meters. */
const JAMB = 0.45;
/** Raised roof edge (parapet): width and height, in meters. */
const PARAPET = [0.25, 0.3] as const;
/** Railing on the roof: height above the parapet and rail thickness, in meters. */
const RAIL = [0.7, 0.06] as const;
/** Spacing of the railing posts along the front, in meters. */
const POST_SPACING = 1.6;

export interface BoothParts {
  /** Light rendered walls, roof and parapet. */
  body: THREE.BufferGeometry | null;
  /** Dark back face of the recess (reads as the opening). */
  opening: THREE.BufferGeometry | null;
  /** Desks inside the recess. */
  desks: THREE.BufferGeometry | null;
  /** Black metal railing. */
  railing: THREE.BufferGeometry | null;
}

export function boothParts(b: SectorPrism): BoothParts {
  const roof = b.top;
  const sill = roof - SILL_BELOW_ROOF;
  const rIn = b.r0 + RECESS; // back of the recess
  // Angle widths are measured at the front radius.
  const jamb = JAMB / b.r0;
  const part = (r0: number, r1: number, a0: number, a1: number, bottom: number, top: number): SectorPrism => ({
    r0,
    r1,
    a0,
    a1,
    bottom,
    top,
    kind: "booth",
  });

  const body = [
    part(rIn, b.r1, b.a0, b.a1, 0, roof), // main body behind the recess
    part(b.r0, rIn, b.a0, b.a1, 0, sill), // under the opening (desk platform)
    part(b.r0, rIn, b.a0, b.a1, roof - LINTEL, roof), // lintel over the opening
    part(b.r0, rIn, b.a0, b.a0 + jamb, sill, roof - LINTEL), // side jambs
    part(b.r0, rIn, b.a1 - jamb, b.a1, sill, roof - LINTEL),
    // Raised roof edge on all four sides (sits on the roof).
    part(b.r0, b.r0 + PARAPET[0], b.a0, b.a1, roof, roof + PARAPET[1]),
    part(b.r1 - PARAPET[0], b.r1, b.a0, b.a1, roof, roof + PARAPET[1]),
    part(b.r0 + PARAPET[0], b.r1 - PARAPET[0], b.a0, b.a0 + PARAPET[0] / b.r0, roof, roof + PARAPET[1]),
    part(b.r0 + PARAPET[0], b.r1 - PARAPET[0], b.a1 - PARAPET[0] / b.r0, b.a1, roof, roof + PARAPET[1]),
  ];

  // Dark panel just in front of the recess back wall, between the jambs.
  const opening = [part(rIn - 0.04, rIn, b.a0 + jamb, b.a1 - jamb, sill, roof - LINTEL)];

  // Three desks on the platform, along the opening.
  const desks: SectorPrism[] = [];
  const inner0 = b.a0 + jamb + 0.4 / b.r0;
  const inner1 = b.a1 - jamb - 0.4 / b.r0;
  const deskAngle = (inner1 - inner0) / 3;
  for (let i = 0; i < 3; i++) {
    const a0 = inner0 + i * deskAngle + 0.15 / b.r0;
    const a1 = inner0 + (i + 1) * deskAngle - 0.15 / b.r0;
    desks.push(part(b.r0 + 0.35, b.r0 + 0.95, a0, a1, sill, sill + 0.75));
  }

  // Railing along the front edge of the roof: posts and a top rail.
  const railR0 = b.r0 + PARAPET[0] / 2 - RAIL[1] / 2;
  const railR1 = railR0 + RAIL[1];
  const railTop = roof + PARAPET[1] + RAIL[0];
  const railing: SectorPrism[] = [part(railR0, railR1, b.a0, b.a1, railTop - RAIL[1], railTop)];
  const posts = Math.max(2, Math.round(((b.a1 - b.a0) * b.r0) / POST_SPACING) + 1);
  for (let i = 0; i < posts; i++) {
    const a = b.a0 + ((b.a1 - b.a0) * i) / (posts - 1);
    const half = RAIL[1] / b.r0;
    const a0 = Math.max(b.a0, a - half);
    const a1 = Math.min(b.a1, a + half);
    railing.push(part(railR0, railR1, a0, a1, roof + PARAPET[1], railTop - RAIL[1]));
  }

  return { body: mergePrisms(body), opening: mergePrisms(opening), desks: mergePrisms(desks), railing: mergePrisms(railing) };
}
