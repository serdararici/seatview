"use client";

// The logic of the seat finder, shared by the venue page (SeatFinder) and the
// homepage (home/OpeningFinder): only seats that exist can be chosen. The row
// list follows the block, the seat list follows the row.

import { useMemo, useState } from "react";
import { rowNumber, seatsInRow } from "@/engine/generators/amphitheater";
import type { BlockConfig } from "@/engine/types";

export interface SeatChoice {
  blockId: string;
  row: number;
  seat: number;
}

export function useSeatChoice(all: BlockConfig[], initial: Partial<SeatChoice>) {
  // Reading order for the list: A, B, C, C Sağ, … (Turkish collation).
  const blocks = useMemo(() => [...all].sort((a, b) => a.label.localeCompare(b.label, "tr")), [all]);
  const [blockId, setBlockId] = useState(initial.blockId ?? blocks[0].id);
  const block = blocks.find((b) => b.id === blockId)!;
  const rows = useMemo(() => Array.from({ length: block.rows }, (_, i) => rowNumber(block, i)), [block]);
  const [wantedRow, setRow] = useState(initial.row ?? rows[0]);
  // Keep row and seat valid when the block changes (rows differ per block).
  const row = rows.includes(wantedRow) ? wantedRow : rows[0];
  const seatCount = seatsInRow(block, row - block.firstRowNumber);
  const [wantedSeat, setSeat] = useState(initial.seat ?? 1);
  const seat = Math.min(wantedSeat, seatCount);
  const seatNumbers = Array.from({ length: seatCount }, (_, i) => i + 1);
  return { blocks, block, rows, row, seat, seatNumbers, setBlockId, setRow, setSeat };
}
