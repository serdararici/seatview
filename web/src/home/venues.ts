// Data for the homepage venue list. Real venues come from /venues (one JSON
// per venue); adding a venue needs only its JSON (and, optionally, an image at
// public/images/venues/<slug>.webp). Server-side only.

import { existsSync } from "node:fs";
import path from "node:path";
import { generateSeatsForVenue } from "@/engine/generators";
import { listVenueSlugs, loadVenue } from "@/engine/loadVenue";
import type { DataStatus, VenueType } from "@/engine/types";

export interface VenueSummary {
  slug: string;
  name: string;
  city: string;
  type: VenueType;
  seatCount: number;
  dataStatus: DataStatus;
  /** Public path of the venue image, if one exists. */
  image: string | null;
}

/** Turkish name of each venue type, shown on the homepage and venue page. */
export const VENUE_TYPE_LABEL: Record<VenueType, string> = {
  amphitheater: "Açıkhava tiyatrosu",
  cinema: "Sinema",
  train: "Tren",
};

export function venueSummaries(): VenueSummary[] {
  return listVenueSlugs().map((slug) => {
    const venue = loadVenue(slug);
    const image = `/images/venues/${slug}.webp`;
    return {
      slug,
      name: venue.name,
      city: venue.city,
      type: venue.type,
      seatCount: generateSeatsForVenue(venue).length,
      dataStatus: venue.dataStatus,
      image: existsSync(path.join(process.cwd(), "public", image)) ? image : null,
    };
  });
}

/** Venue kinds that are planned but not built yet. No names, no numbers. */
export const UPCOMING = [
  { kind: "concert-hall", label: "Konser salonu", note: "Salon ve balkon koltukları" },
  { kind: "cinema", label: "Sinema", note: "Perdeye göre sıra ve koltuk" },
  { kind: "train", label: "Tren", note: "Cam kenarı ve yön bilgisi" },
  { kind: "bus", label: "Otobüs", note: "Hangi koltuk hangi tarafta" },
] as const;

export type UpcomingKind = (typeof UPCOMING)[number]["kind"];
