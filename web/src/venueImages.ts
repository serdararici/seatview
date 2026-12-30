// Rendered pictures of a venue (made by scripts/render-images.mjs from our own
// 3D scene), found by file name in public/images/venues/<slug>/. All are
// optional: a venue without pictures works, only without posters.
// Server-side only.
//
//   overview.webp, overview-portrait.webp   evening overview (loading poster)
//   day.webp                                overview by day (homepage)
//   seat-<block>-<row>-<number>.webp        evening view from a seat

import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

export interface VenueImages {
  overview: string | null;
  overviewPortrait: string | null;
  day: string | null;
  /** Seat views by seat link ("l:17:10"). */
  seats: Record<string, string>;
}

export function venueImages(slug: string): VenueImages {
  const dir = path.join(process.cwd(), "public", "images", "venues", slug);
  const files = existsSync(dir) ? readdirSync(dir) : [];
  const url = (name: string) => (files.includes(name) ? `/images/venues/${slug}/${name}` : null);
  const seats: Record<string, string> = {};
  for (const f of files) {
    // Block ids may contain dashes themselves ("c-sag").
    const m = /^seat-(.+)-(\d+)-(\d+)\.webp$/.exec(f);
    if (m) seats[`${m[1]}:${m[2]}:${m[3]}`] = `/images/venues/${slug}/${f}`;
  }
  return { overview: url("overview.webp"), overviewPortrait: url("overview-portrait.webp"), day: url("day.webp"), seats };
}
