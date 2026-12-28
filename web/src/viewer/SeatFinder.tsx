"use client";

// "Biletindeki koltuğu bul": pick block, row and seat with native selects,
// which work fully with keyboard and screen readers (seats in the 3D scene
// cannot be picked that way). Only values that exist can be chosen: the row
// list follows the block, the seat list follows the row.

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { rowNumber, seatsInRow } from "@/engine/generators/amphitheater";
import type { BlockConfig, VenueConfig } from "@/engine/types";
import styles from "./SeatScene.module.css";

interface Props {
  venue: VenueConfig;
  /** Block to start with (e.g. the one being looked at). */
  initialBlock: string | null;
  name: (b: BlockConfig) => string;
  onFind: (blockId: string, row: number, seat: number) => void;
  onClose: () => void;
}

/** Blocks in reading order for the list: A, B, C, C Sağ, … (Turkish collation). */
function sortedBlocks(venue: VenueConfig): BlockConfig[] {
  return [...venue.blocks].sort((a, b) => a.label.localeCompare(b.label, "tr"));
}

export default function SeatFinder({ venue, initialBlock, name, onFind, onClose }: Props) {
  const id = useId();
  const blocks = useMemo(() => sortedBlocks(venue), [venue]);
  const [blockId, setBlockId] = useState(initialBlock ?? blocks[0].id);
  const block = venue.blocks.find((b) => b.id === blockId)!;
  const rows = useMemo(() => Array.from({ length: block.rows }, (_, i) => rowNumber(block, i)), [block]);
  const [row, setRow] = useState(rows[0]);
  // Keep the row valid when the block changes (rows differ per block).
  const validRow = rows.includes(row) ? row : rows[0];
  const seatCount = seatsInRow(block, validRow - block.firstRowNumber);
  const [seat, setSeat] = useState(1);
  const validSeat = Math.min(seat, seatCount);
  const first = useRef<HTMLSelectElement>(null);

  // Focus the first field when the panel opens; Escape closes it.
  useEffect(() => {
    first.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  return (
    <section className={styles.finder} aria-labelledby={`${id}-title`}>
      <div className={styles.finderHead}>
        <h2 id={`${id}-title`} className={styles.finderTitle}>
          Biletindeki koltuğu bul
        </h2>
        <button type="button" className={styles.finderClose} onClick={onClose}>
          Kapat
        </button>
      </div>
      <form
        className={styles.finderForm}
        onSubmit={(e) => {
          e.preventDefault();
          onFind(blockId, validRow, validSeat);
        }}
      >
        <label className={styles.field}>
          <span>Blok</span>
          <select ref={first} value={blockId} onChange={(e) => setBlockId(e.target.value)}>
            {blocks.map((b) => (
              <option key={b.id} value={b.id}>
                {name(b)}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>Sıra</span>
          <select value={validRow} onChange={(e) => setRow(Number(e.target.value))}>
            {rows.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>Koltuk</span>
          <select value={validSeat} onChange={(e) => setSeat(Number(e.target.value))}>
            {Array.from({ length: seatCount }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <p className={styles.finderNote} aria-live="polite">
          {name(block)}, {validRow}. sırada {seatCount} koltuk var.
        </p>
        <button type="submit" className={styles.primary}>
          Koltuğa git
        </button>
      </form>
    </section>
  );
}
