// The trains in the list of the homepage, next to the venues. Numbers and
// picture come from the train JSON.

import Link from "next/link";
import { loadTrain } from "@/engine/trains/loadTrain";
import TrainPicture from "@/trains/TrainPicture";
import styles from "./VenueEntry.module.css";

export const TRAIN_PAGE = "/tren/yht";

const count = new Intl.NumberFormat("tr-TR");

export default function TrainEntry() {
  const trains = ["yht-6", "yht-8"].map(loadTrain);
  const seats = trains.map((t) => count.format(t.cars.reduce((n, c) => n + c.seats.length, 0)));
  return (
    <li className={styles.venue}>
      <TrainPicture car={trains[1].cars[4]} chosen="13a" from={7.6} className={styles.image} label="8 vagonlu YHT’nin 5. vagonundan bir bölüm, yukarıdan çizim. 13a koltuğu seçili." />
      <div className={styles.text}>
        <h3 className={styles.name}>YHT</h3>
        <p>
          Yüksek hızlı tren. {trains[0].cars.length} vagonlu trende {seats[0]}, {trains[1].cars.length} vagonlu trende {seats[1]} koltuk var. Koltuğun düz mü ters mi gittiğini, masada olup olmadığını ve
          bilinen camları vagon planında gör.
        </p>
        <Link href={TRAIN_PAGE} className={styles.enter}>
          Koltuğuna bak
          <span className="sr-only">: YHT</span>
        </Link>
      </div>
    </li>
  );
}
