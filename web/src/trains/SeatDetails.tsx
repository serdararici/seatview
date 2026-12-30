"use client";

// What is known about the chosen seat. On phones a slim strip at the bottom
// (car and seat, window, direction) that opens to all facts on tap or swipe
// up, like the seat card of a venue; next to or under the plan on wider screens.

import { useEffect, useRef, useState } from "react";
import { atTable, isSingle, ride, seatName } from "@/engine/trains/seats";
import type { DrawingSide, TrainCar, TrainSeat } from "@/engine/trains/types";
import { Chevron, useSheet, useSheetSwipe } from "@/ui/sheet";
import { seatId } from "./CarPlan";
import styles from "./SeatDetails.module.css";
import { CLASS_LABEL, nearbyText, positionText, RIDE_LABEL, windowShort, windowText } from "./text";

interface Props {
  car: TrainCar;
  seat: TrainSeat;
  trainSide: DrawingSide | null;
  verified: boolean;
  onClose: () => void;
}

export default function SeatDetails({ car, seat, trainSide, verified, onClose }: Props) {
  const [shared, setShared] = useState<"idle" | "copied" | "failed">("idle");
  const ref = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const sheet = useSheet();
  const [open, setOpen] = useState(false);
  const swipe = useSheetSwipe(body, sheet, open, setOpen);
  const direction = ride(seat, trainSide);
  const name = seatName(seat);

  // The open sheet must not cover the seat it talks about.
  useEffect(() => {
    if (!sheet || !open || !ref.current) return;
    const row = document.getElementById(seatId(seat))?.getBoundingClientRect();
    const hidden = row ? row.bottom + 8 - ref.current.getBoundingClientRect().top : 0;
    if (hidden > 0) window.scrollBy({ top: hidden });
  }, [sheet, open, seat]);

  // Esc closes the open sheet first; the next one closes the seat (TrainView).
  useEffect(() => {
    if (!sheet || !open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [sheet, open]);

  const share = async () => {
    try {
      // The address bar always holds the full state of the plan.
      await navigator.clipboard.writeText(window.location.href);
      setShared("copied");
    } catch {
      setShared("failed");
    }
  };

  const details = (
    <>
      <dl className={styles.facts}>
        <div>
          <dt>{seat.position === "window" ? "Cam" : "Sıranın camı"}</dt>
          <dd>{windowText(seat)}</dd>
        </div>
        {direction && (
          <div>
            <dt>Yön</dt>
            <dd>{RIDE_LABEL[direction]}</dd>
          </div>
        )}
        <div>
          <dt>Yeri</dt>
          <dd>
            {positionText(seat)}
            {isSingle(car, seat) && ", tekli koltuk"}
          </dd>
        </div>
        <div>
          <dt>Masa</dt>
          <dd>{atTable(car, seat) ? "Var, karşılıklı oturulur" : seat.class === "loca" ? "Planda gösterilmiyor" : "Yok"}</dd>
        </div>
        <div>
          <dt>Yakınında</dt>
          <dd>{nearbyText(car, seat)}</dd>
        </div>
        <div>
          <dt>Sınıf</dt>
          <dd>{CLASS_LABEL[seat.class]}</dd>
        </div>
      </dl>
      <div className={styles.foot}>
        {!verified && <p className={styles.note}>Plan bilet ekranına bakılarak çizildi, trende kontrol edilmedi.</p>}
        <div className={styles.actions}>
          <button type="button" className={styles.share} onClick={share}>
            Paylaş
          </button>
          <button type="button" className={styles.close} onClick={onClose}>
            Kapat
          </button>
        </div>
        <p role="status" className={styles.status}>
          {shared === "copied" && "Bağlantı kopyalandı."}
          {shared === "failed" && "Kopyalanamadı. Adres çubuğundaki bağlantıyı kullanabilirsin."}
        </p>
      </div>
    </>
  );

  if (sheet) {
    return (
      <section ref={ref} className={styles.card} aria-labelledby="koltuk-baslik" {...swipe}>
        <h2 className={styles.stripHead}>
          <button type="button" className={styles.strip} aria-expanded={open} aria-controls="koltuk-bilgileri" onClick={() => setOpen(!open)}>
            <span id="koltuk-baslik" className={styles.stripSeat}>
              {car.number}. vagon, {name}
            </span>
            <span className={styles.stripFacts}>
              <span>{windowShort(seat)}</span>
              {direction && <span>{RIDE_LABEL[direction]}</span>}
            </span>
            <Chevron up={!open} className={styles.chevron} />
          </button>
        </h2>
        <div id="koltuk-bilgileri" ref={body} className={styles.body} hidden={!open}>
          {details}
        </div>
      </section>
    );
  }

  return (
    <section ref={ref} className={styles.card} aria-labelledby="koltuk-baslik">
      <h2 id="koltuk-baslik" className={styles.title}>
        <span className="sr-only">
          {car.number}. vagon, {name}
        </span>
        <span aria-hidden="true">
          <span className={styles.num}>{car.number}</span> vagon
        </span>
        <span aria-hidden="true">
          <span className={styles.num}>{name}</span> koltuk
        </span>
      </h2>
      {details}
    </section>
  );
}
