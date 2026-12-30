"use client";

// The two questions before the plan. Both answers can be read off the ticket
// screen; nobody has to know which train it is.

import type { DirectionChoice } from "@/engine/trains/link";
import DirectionDrawing from "./DirectionDrawing";
import styles from "./Questions.module.css";

interface Props {
  counts: number[];
  count: number | null;
  direction: DirectionChoice | null;
  onCount: (n: number) => void;
  onDirection: (d: DirectionChoice) => void;
}

export default function Questions({ counts, count, direction, onCount, onDirection }: Props) {
  return (
    <div className={styles.questions}>
      <p className={styles.lead}>Cam var mı, düz mü gidiyorsun, masa var mı? Bilet ekranına bakıp iki soruyu cevapla, vagon planını aç.</p>

      <section aria-labelledby="q-count">
        <h2 id="q-count">Bilet ekranında kaç vagon görünüyor?</h2>
        <div className={styles.counts}>
          {counts.map((n) => (
            <button key={n} type="button" className={styles.option} aria-pressed={count === n} onClick={() => onCount(n)}>
              <span className={styles.number}>{n}</span>
              <span className={styles.word}>vagon</span>
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="q-direction">
        <h2 id="q-direction">TREN YÖNÜ yazısı vagonların hangi tarafında?</h2>
        <div className={styles.sides}>
          {(["left", "right"] as const).map((side) => (
            <button key={side} type="button" className={styles.option} aria-pressed={direction === side} onClick={() => onDirection(side)}>
              <span className={styles.word}>{side === "left" ? "Solda" : "Sağda"}</span>
              <DirectionDrawing side={side} cars={count ?? counts[0]} />
            </button>
          ))}
          <button type="button" className={styles.option} aria-pressed={direction === "unknown"} onClick={() => onDirection("unknown")}>
            <span className={styles.word}>Bilmiyorum</span>
          </button>
        </div>
      </section>
      <p role="status" className={styles.next}>
        {count === null && direction !== null && "Vagon sayısını da seç, plan açılsın."}
        {count !== null && direction === null && "Yazının tarafını da seç, plan açılsın."}
      </p>
    </div>
  );
}
