// The picture of the trains on the homepage: a part of a real car plan, drawn
// from the train JSON. One seat is chosen, as on the train page.

import { seatName } from "@/engine/trains/seats";
import type { TrainCar } from "@/engine/trains/types";
import styles from "./TrainPicture.module.css";

/** One column or seat, in units of the picture (16:9 like the venue pictures). */
const CELL = 128;
const WIDTH = 1600;
const HEIGHT = 900;
/** Middle of each lane, from the middle of the corridor. */
const LANE = { aisle: 112, window: 240 };
const WALL = 336;

export default function TrainPicture({ car, chosen, from, className, label }: { car: TrainCar; chosen: string; from: number; className?: string; label: string }) {
  const x = (column: number) => (column - from + 0.5) * CELL;
  const y = (side: "top" | "bottom", off: number) => HEIGHT / 2 + (side === "top" ? -off : off);
  const visible = (column: number) => x(column) > -CELL && x(column) < WIDTH + CELL;

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className={`${styles.picture} ${className ?? ""}`} role="img" aria-label={label}>
      <rect width={WIDTH} height={HEIGHT} className={styles.ground} />
      <rect y={HEIGHT / 2 - WALL - 24} width={WIDTH} height={2 * WALL + 48} className={styles.body} />
      {car.features
        .filter((f) => f.type === "table" && visible(f.from))
        .flatMap((f) => (["top", "bottom"] as const).map((side) => <rect key={side} x={x(f.from) - 34} y={y(side, 176) - 118} width="68" height="236" rx="8" className={styles.table} />))}
      {car.seats
        .filter((s) => visible(s.column))
        .map((s) => {
          const [cx, cy] = [x(s.column), y(s.side, LANE[s.position])];
          const name = seatName(s);
          return (
            <g key={name} className={name === chosen ? styles.chosen : styles.seat}>
              <rect x={cx - 54} y={cy - 54} width="108" height="108" rx="10" />
              {/* Back of the seat. */}
              <rect x={s.facing === "right" ? cx - 54 : cx + 38} y={cy - 54} width="16" height="108" rx="6" className={styles.back} />
              <text x={cx + (s.facing === "right" ? 8 : -8)} y={cy + 15}>
                {name}
              </text>
              {s.position === "window" &&
                (s.window === "clear" ? (
                  <rect x={cx - 54} y={y(s.side, WALL) - 15} width="108" height="30" className={styles.pane} />
                ) : (
                  <path d={`M${cx - 54} ${y(s.side, WALL)}h108`} className={styles.unknown} />
                ))}
            </g>
          );
        })}
    </svg>
  );
}
