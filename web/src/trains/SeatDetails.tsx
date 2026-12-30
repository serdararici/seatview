"use client";

// What is known about the chosen seat. A sheet at the bottom on phones, next
// to or under the plan on wider screens.

import { useState } from "react";
import { atTable, isSingle, ride, seatName } from "@/engine/trains/seats";
import type { DrawingSide, TrainCar, TrainSeat } from "@/engine/trains/types";
import styles from "./SeatDetails.module.css";
import { CLASS_LABEL, nearbyText, positionText, RIDE_LABEL, windowText } from "./text";

interface Props {
  car: TrainCar;
  seat: TrainSeat;
  trainSide: DrawingSide | null;
  verified: boolean;
  onClose: () => void;
}

export default function SeatDetails({ car, seat, trainSide, verified, onClose }: Props) {
  const [shared, setShared] = useState<"idle" | "copied" | "failed">("idle");
  const direction = ride(seat, trainSide);
  const name = seatName(seat);

  const share = async () => {
    try {
      // The address bar always holds the full state of the plan.
      await navigator.clipboard.writeText(window.location.href);
      setShared("copied");
    } catch {
      setShared("failed");
    }
  };

  return (
    <section className={styles.card} aria-labelledby="koltuk-baslik">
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
    </section>
  );
}
