// Data for the homepage. Everything shown there about a venue or a seat is
// calculated here from the venue JSON and the engine; nothing is typed by
// hand. Server-side only.

import { generateSeatsForVenue } from "@/engine/generators";
import { listVenueSlugs, loadVenue } from "@/engine/loadVenue";
import { mapUrl } from "@/engine/mapUrl";
import { seatViewInfo } from "@/engine/seatInfo";
import { sightline, type SightLevel } from "@/engine/sightline";
import type { AboutConfig, VenueConfig, VenueType } from "@/engine/types";
import { venueImages } from "@/venueImages";
import { onPlan, seatPlan, type SeatPlan, viewCone } from "./plan";

/** The venue of the opening and of the three seats. */
export const FEATURED = "harbiye-acikhava";
/** Where the opening video ends; the seat finder starts with the same seat. */
export const OPENING_SEAT = { blockId: "l", row: 17, seat: 10 };
/** Same moment, three seats: next to the stage, across from it, at the far side. */
const COMPARED = [
  { blockId: "c", row: 5, seat: 14 },
  { blockId: "l", row: 17, seat: 10 },
  { blockId: "p", row: 20, seat: 8 },
];

/** Turkish name of each venue type. */
const VENUE_TYPE_LABEL: Record<VenueType, string> = {
  amphitheater: "açıkhava tiyatrosu",
  cinema: "sinema",
  train: "tren",
};

export interface VenueSummary {
  slug: string;
  name: string;
  city: string;
  typeLabel: string;
  seatCount: number;
  blockCount: number;
  /** Distance from the stage front of the nearest and the farthest seat, m. */
  nearest: number;
  farthest: number;
  image: string | null;
  shortName: string;
  about: AboutConfig | null;
  /** Google Maps search for the venue. */
  mapUrl: string | null;
}

export function venueSummaries(): VenueSummary[] {
  return listVenueSlugs().map((slug) => {
    const venue = loadVenue(slug);
    const seats = generateSeatsForVenue(venue);
    const distances = seats.map((s) => seatViewInfo(venue, s).distance);
    return {
      slug,
      name: venue.name,
      city: venue.city,
      typeLabel: VENUE_TYPE_LABEL[venue.type],
      seatCount: seats.length,
      blockCount: venue.blocks.length,
      nearest: Math.min(...distances),
      farthest: Math.max(...distances),
      image: venueImages(slug).day,
      shortName: venue.shortName ?? venue.name,
      about: venue.about ?? null,
      mapUrl: venue.mapQuery ? mapUrl(venue.mapQuery) : null,
    };
  });
}

export interface ComparedSeat {
  /** Seat link of the venue page, "c:5:14". */
  link: string;
  block: string;
  row: number;
  seat: number;
  image: string;
  distance: number;
  angleDeg: number;
  facing: "front" | "side";
  sight: SightLevel;
  /** Share of the stage that is visible with a full audience, 0..1. */
  visible: number;
  /** Place on the plan (shares of its size) and the view cone (path data). */
  at: [number, number];
  cone: string;
}

export function comparison(venue: VenueConfig): { plan: SeatPlan; seats: ComparedSeat[] } {
  const all = generateSeatsForVenue(venue);
  const images = venueImages(venue.id).seats;
  const plan = seatPlan(venue);
  const seats = COMPARED.flatMap(({ blockId, row, seat }) => {
    const link = `${blockId}:${row}:${seat}`;
    const index = all.findIndex((s) => s.blockId === blockId && s.row === row && s.number === seat);
    // Missing seat or picture: leave it out rather than show a wrong one.
    if (index === -1 || !images[link]) return [];
    const info = seatViewInfo(venue, all[index]);
    const sight = sightline(venue, all, index, "full");
    return [
      {
        link,
        block: venue.blocks.find((b) => b.id === blockId)!.label,
        row,
        seat,
        image: images[link],
        distance: info.distance,
        angleDeg: info.angleDeg,
        facing: info.facing,
        sight: sight.level,
        visible: sight.visible,
        at: onPlan(plan, all[index]),
        cone: viewCone(plan, all[index]),
      },
    ];
  });
  return { plan, seats };
}
