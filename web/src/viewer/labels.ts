// Turkish names used in several places of the scene overlay, and the audience
// modes as they appear in the link.

import type { AudienceMode } from "@/engine/audience";
import type { BlockConfig, Seat, VenueConfig } from "@/engine/types";

/** Audience modes in the address (?crowd=). */
export const CROWD_PARAM: Record<AudienceMode, string> = { empty: "bos", full: "dolu", tall: "uzun" };

/** "L" → "L blok", "C Sağ" → "C Sağ blok"; word labels ("Loca Önü", "Protokol") stay as they are. */
export function blockName(block: BlockConfig): string {
  return block.label.length <= 2 || /^C (Sağ|Sol)$/.test(block.label) ? `${block.label} blok` : block.label;
}

/** Hover label: "L blok, 12. sıra, 8 numara". */
export function seatLabel(venue: VenueConfig, s: Seat): string {
  const b = venue.blocks.find((x) => x.id === s.blockId);
  return `${b ? blockName(b) : s.blockId}, ${s.row}. sıra, ${s.number} numara`;
}
