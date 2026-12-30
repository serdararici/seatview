// Where the words "TREN YÖNÜ" stand next to the cars on the ticket screen.
// Own drawing; decorative, the label of the button says the same.

import type { DrawingSide } from "@/engine/trains/types";
import styles from "./Questions.module.css";

const CAR = 21;
const LABEL = 84;

export default function DirectionDrawing({ side, cars }: { side: DrawingSide; cars: number }) {
  const width = cars * CAR + LABEL;
  const left = side === "left";
  const start = left ? LABEL : 0;
  const text = left ? 0 : cars * CAR + 8;
  return (
    <svg viewBox={`0 0 ${width} 34`} className={styles.direction} style={{ maxWidth: `${width * 1.35}px` }} aria-hidden="true" focusable="false">
      {Array.from({ length: cars }, (_, i) => (
        <rect key={i} x={start + i * CAR + 1} y="7" width={CAR - 3} height="20" className={styles.miniCar} />
      ))}
      <text x={text} y="14" className={styles.miniLabel}>
        TREN YÖNÜ
      </text>
      <path d={left ? `M${text + 70} 25H${text + 2}m6-5-6 5 6 5` : `M${text} 25h68m-6-5 6 5-6 5`} className={styles.miniArrow} />
    </svg>
  );
}
