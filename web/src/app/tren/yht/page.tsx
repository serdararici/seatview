import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listTrainIds, loadTrain } from "@/engine/trains/loadTrain";
import Footer from "@/home/Footer";
import { venueSummaries } from "@/home/venues";
import { TICKET_SITE } from "@/trains/text";
import TrainView from "@/trains/TrainView";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "YHT koltukları: cam, yön, masa – seatview",
  description: "6 ve 8 vagonlu YHT trenlerinin vagon planı: koltuğun camı var mı, düz mü ters mi gidiyor, masada mı?",
};

export default function YhtPage() {
  const trains = listTrainIds()
    .filter((id) => id.startsWith("yht-"))
    .map(loadTrain);
  return (
    <>
      <a href="#icerik" className={styles.skip}>
        İçeriğe geç
      </a>
      <header className={styles.header}>
        <Link href="/" className={styles.wordmark} aria-label="seatview ana sayfa">
          seatview
        </Link>
      </header>
      <main id="icerik" className={styles.main}>
        <div className={styles.intro}>
          <h1>YHT’de hangi koltuk?</h1>
          <p>
            Bağımsız bir sitedir, TCDD Taşımacılık ile bağlantısı yoktur ve bilet satmaz. Bilet için:{" "}
            <a href={TICKET_SITE.href} rel="noopener noreferrer">
              {TICKET_SITE.label}
            </a>
          </p>
        </div>
        {/* The page is prerendered; what the address asks for is known in the browser only. */}
        <Suspense fallback={<p className={styles.wait}>Plan açılıyor…</p>}>
          <TrainView trains={trains} />
        </Suspense>
      </main>
      <Footer venues={venueSummaries()} />
    </>
  );
}
