"use client";

// One car from above, as on the ticket screen. Everything lies on one grid:
// 7 lanes across the car (window strip, two seats, corridor, two seats, window
// strip) and one track per column. Wide screens draw it lying like the ticket
// screen; narrower ones turn it a quarter clockwise, so left becomes top and
// the top side becomes the right side. That is a rotation, never a mirror
// image (see CarPlan.module.css).

import { type CSSProperties, type KeyboardEvent, useState } from "react";
import { seatName } from "@/engine/trains/seats";
import type { DrawingSide, FeatureType, LongSide, TrainCar, TrainFeature, TrainSeat } from "@/engine/trains/types";
import styles from "./CarPlan.module.css";
import { seatLabel } from "./text";

/** Same query as in the CSS: the plan lies from here on. */
const LYING = "(min-width: 1360px)";

const FEATURE_LABEL: Partial<Record<FeatureType, string>> = { wc: "WC", "accessible-wc": "Engelli WC", luggage: "Bagaj", cafe: "Kafeterya", door: "Kapı" };

/** Lane of a seat, 1..7 from the top of the drawing. */
function lane(s: Pick<TrainSeat, "side" | "position">): number {
  if (s.side === "top") return s.position === "window" ? 2 : 3;
  return s.position === "window" ? 6 : 5;
}

/** Place on the grid: column, columns covered, lane, lanes covered. */
function place(column: number, columns: number, laneStart: number, lanes: number): CSSProperties {
  return { "--c": column + 1, "--n": columns, "--l": laneStart, "--h": lanes } as CSSProperties;
}

function featurePlace(f: TrainFeature, side: LongSide, car: TrainCar): CSSProperties {
  const n = f.to - f.from + 1;
  if (f.type === "cafe" && f.side === "both") return place(f.from, n, 2, 5);
  // Doors reach into the wall.
  if (f.type === "door") return place(f.from, n, side === "top" ? 1 : 5, 3);
  if (f.type === "table") {
    // Next to single seats the table is only one seat wide.
    const wide = car.seats.some((s) => s.side === side && s.position === "aisle" && (s.column === f.from - 1 || s.column === f.to + 1));
    if (!wide) return place(f.from, n, side === "top" ? 2 : 6, 1);
  }
  return place(f.from, n, side === "top" ? 2 : 5, 2);
}

interface Props {
  car: TrainCar;
  trainSide: DrawingSide | null;
  selected: string | null;
  /** Seats that pass the filters; null when no filter is on. */
  matching: ReadonlySet<string> | null;
  onSelect: (name: string) => void;
}

export default function CarPlan({ car, trainSide, selected, matching, onSelect }: Props) {
  // One Tab stop for the whole car; arrow keys walk from seat to seat.
  const [focused, setFocused] = useState<string | null>(null);
  const names = car.seats.map(seatName);
  const stop = [focused, selected, names[0]].find((n) => n != null && names.includes(n));

  const onKeyDown = (e: KeyboardEvent, from: TrainSeat) => {
    const lying = window.matchMedia(LYING).matches;
    // [columns, lanes] on the drawing as it is on this screen.
    const steps: Record<string, [number, number]> = lying
      ? { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }
      : { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowLeft: [0, 1], ArrowRight: [0, -1] };
    const step = steps[e.key];
    if (!step) return;
    e.preventDefault();
    const [dc, dl] = step;
    // Nearest seat that way; sideways steps count more than the way itself.
    const next = car.seats
      .map((s) => ({ s, c: s.column - from.column, l: lane(s) - lane(from) }))
      .filter(({ c, l }) => (dc ? c * dc > 0 && l === 0 : l * dl > 0 && Math.abs(c) <= 2))
      .sort((a, b) => (dc ? Math.abs(a.c) - Math.abs(b.c) : Math.abs(a.c) * 10 + Math.abs(a.l) - Math.abs(b.c) * 10 - Math.abs(b.l)))[0];
    if (next) document.getElementById(seatId(next.s))?.focus();
  };

  return (
    <div role="group" aria-label={`${car.number}. vagonun koltukları`} className={styles.car} style={{ "--columns": car.columns } as CSSProperties}>
      {car.features.flatMap((f) =>
        (f.side === "both" ? (f.type === "cafe" ? (["top"] as const) : (["top", "bottom"] as const)) : [f.side]).map((side) => (
          <div key={`${f.type}-${side}-${f.from}`} className={styles.feature} data-type={f.type} data-side={side} style={featurePlace(f, side, car)}>
            {f.type === "wheelchair" ? (
              <>
                <b>{f.label}</b> Tekerlekli sandalye
              </>
            ) : f.type === "compartment" ? (
              `Loca ${f.label}`
            ) : f.type === "table" ? (
              <span className="sr-only">Masa</span>
            ) : (
              FEATURE_LABEL[f.type]
            )}
          </div>
        )),
      )}
      {car.seats.map((s) => {
        const name = seatName(s);
        return (
          <button
            key={name}
            id={seatId(s)}
            type="button"
            className={styles.seat}
            style={place(s.column, 1, lane(s), 1)}
            data-facing={s.facing}
            data-match={matching ? matching.has(name) : undefined}
            aria-pressed={selected === name}
            aria-label={seatLabel(car, s, trainSide) + (matching?.has(name) ? ", filtreye uyuyor" : "")}
            tabIndex={name === stop ? 0 : -1}
            onFocus={() => setFocused(name)}
            onKeyDown={(e) => onKeyDown(e, s)}
            onClick={() => onSelect(name)}
          >
            <span>{name}</span>
          </button>
        );
      })}
      {car.seats
        .filter((s) => s.position === "window" && s.window !== "drawn")
        .map((s) => (
          <WindowMark key={seatName(s)} state={s.window} style={place(s.column, 1, s.side === "top" ? 1 : 7, 1)} />
        ))}
      {/* The ticket screen draws one window per compartment, between its seats: one mark along the outer wall. */}
      {car.features
        .filter((f) => f.type === "compartment" && car.seats.some((s) => s.window === "drawn" && s.side === f.side && s.column >= f.from && s.column <= f.to))
        .map((f) => (
          <WindowMark key={`loca-${f.label}`} state="drawn" style={place(f.from, f.to - f.from + 1, f.side === "top" ? 1 : 7, 1)} />
        ))}
    </div>
  );
}

/** DOM id of a seat button. */
export function seatId(s: Pick<TrainSeat, "car" | "row" | "letter">): string {
  return `koltuk-${s.car}-${seatName(s)}`;
}

/** The wall next to a seat: pane, half pane, solid wall, an empty frame when only the ticket screen shows it, or dashes when nobody knows. */
export function WindowMark({ state, style }: { state: TrainSeat["window"]; style?: CSSProperties }) {
  return <span className={styles.window} data-state={state} style={style} aria-hidden="true" />;
}
