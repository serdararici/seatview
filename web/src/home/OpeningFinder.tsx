"use client";

// The seat finder on the opening picture. Looks like the painted stone blocks
// at the aisle ends: the chosen values are the large red stencil numerals.
// Native selects, so keyboard, screen readers and phone pickers just work.

import { useRouter } from "next/navigation";
import { useId, useTransition } from "react";
import type { BlockConfig } from "@/engine/types";
import { type SeatChoice, useSeatChoice } from "@/viewer/seatChoice";
import styles from "./OpeningFinder.module.css";

interface Props {
  slug: string;
  venueName: string;
  blocks: BlockConfig[];
  initial: SeatChoice;
}

export default function OpeningFinder({ slug, venueName, blocks, initial }: Props) {
  const id = useId();
  const router = useRouter();
  const [leaving, startLeaving] = useTransition();
  const { block, row, seat, ...choice } = useSeatChoice(blocks, initial);
  const page = `/venue/${slug}`;

  return (
    <form
      className={styles.finder}
      aria-label={`${venueName}: koltuk seç`}
      // The venue page is large: fetch it when someone starts choosing.
      onPointerEnter={() => router.prefetch(page)}
      onFocus={() => router.prefetch(page)}
      onSubmit={(e) => {
        e.preventDefault();
        startLeaving(() => router.push(`${page}?seat=${block.id}:${row}:${seat}`));
      }}
    >
      <div className={styles.field}>
        <label htmlFor={`${id}-block`}>Blok</label>
        <select id={`${id}-block`} data-long={block.label.length > 2} value={block.id} onChange={(e) => choice.setBlockId(e.target.value)}>
          {choice.blocks.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>
        <Chevron />
      </div>
      <div className={styles.field}>
        <label htmlFor={`${id}-row`}>Sıra</label>
        <select id={`${id}-row`} value={row} onChange={(e) => choice.setRow(Number(e.target.value))}>
          {choice.rows.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <Chevron />
      </div>
      <div className={styles.field}>
        <label htmlFor={`${id}-seat`}>Koltuk</label>
        <select id={`${id}-seat`} value={seat} onChange={(e) => choice.setSeat(Number(e.target.value))}>
          {choice.seatNumbers.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <Chevron />
      </div>
      <button type="submit" className={styles.sit} aria-disabled={leaving}>
        {leaving ? "Açılıyor…" : "Koltuğa otur"}
      </button>
    </form>
  );
}

function Chevron() {
  return (
    <svg className={styles.chevron} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M4.5 7.5 10 13l5.5-5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
    </svg>
  );
}
