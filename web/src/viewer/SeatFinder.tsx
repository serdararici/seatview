"use client";

// "Biletindeki koltuğu bul": pick block, row and seat with native selects,
// which work fully with keyboard and screen readers (seats in the 3D scene
// cannot be picked that way). The choice itself lives in seatChoice.ts.

import { useEffect, useId, useRef } from "react";
import type { BlockConfig, VenueConfig } from "@/engine/types";
import { useSeatChoice } from "./seatChoice";
import styles from "./SeatScene.module.css";

interface Props {
  venue: VenueConfig;
  /** Block to start with (e.g. the one being looked at). */
  initialBlock: string | null;
  name: (b: BlockConfig) => string;
  onFind: (blockId: string, row: number, seat: number) => void;
  onClose: () => void;
}

export default function SeatFinder({ venue, initialBlock, name, onFind, onClose }: Props) {
  const id = useId();
  const choice = useSeatChoice(venue.blocks, { blockId: initialBlock ?? undefined });
  const { block, row, seat } = choice;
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
          onFind(block.id, row, seat);
        }}
      >
        <label className={styles.field}>
          <span>Blok</span>
          <select ref={first} value={block.id} onChange={(e) => choice.setBlockId(e.target.value)}>
            {choice.blocks.map((b) => (
              <option key={b.id} value={b.id}>
                {name(b)}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>Sıra</span>
          <select value={row} onChange={(e) => choice.setRow(Number(e.target.value))}>
            {choice.rows.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>Koltuk</span>
          <select value={seat} onChange={(e) => choice.setSeat(Number(e.target.value))}>
            {choice.seatNumbers.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <p className={styles.finderNote} aria-live="polite">
          {name(block)}, {row}. sırada {choice.seatNumbers.length} koltuk var.
        </p>
        <button type="submit" className={styles.primary}>
          Koltuğa git
        </button>
      </form>
    </section>
  );
}
