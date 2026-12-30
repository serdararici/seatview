import Link from "next/link";
import Opening from "@/home/Opening";
import Footer from "@/home/Footer";
import ThreeSeats from "@/home/ThreeSeats";
import TrainEntry from "@/home/TrainEntry";
import { UPCOMING } from "@/home/upcoming";
import UpcomingDrawing from "@/home/UpcomingDrawing";
import VenueEntry from "@/home/VenueEntry";
import { comparison, FEATURED, venueSummaries } from "@/home/venues";
import { loadVenue } from "@/engine/loadVenue";
import styles from "./page.module.css";

export default function Home() {
  const venues = venueSummaries();
  const featured = loadVenue(FEATURED);
  const { plan, seats } = comparison(featured);

  return (
    <>
      <a href="#icerik" className={styles.skip}>
        İçeriğe geç
      </a>
      <header className={styles.header}>
        <Link href="/" className={styles.wordmark} aria-label="seatview ana sayfa">
          seatview
        </Link>
        <nav aria-label="Sayfa içi">
          <a href="#mekanlar">Mekânlar</a>
        </nav>
      </header>

      <main id="icerik">
        <Opening venue={featured} />

        <section className={styles.seats} aria-labelledby="seats-title">
          <ThreeSeats slug={FEATURED} plan={plan} seats={seats}>
            <h2 id="seats-title" className={styles.title}>
              Aynı konser, üç koltuk
            </h2>
            <p>Üç görüntü de konserin aynı anından. Değişen yalnızca oturduğun yer.</p>
          </ThreeSeats>
        </section>

        <section id="mekanlar" className={styles.venues} aria-labelledby="venues-title">
          <h2 id="venues-title" className={styles.title}>
            Mekânlar
          </h2>
          <ul className={styles.list} data-many={venues.length + 1 > 2}>
            {venues.map((v) => (
              <VenueEntry key={v.slug} venue={v} />
            ))}
            <TrainEntry />
          </ul>

          <div className={styles.upcoming}>
            <h3>Yakında</h3>
            <ul>
              {UPCOMING.map((u) => (
                <li key={u.kind}>
                  <UpcomingDrawing kind={u.kind} />
                  {u.label}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <Footer venues={venues} />
    </>
  );
}
