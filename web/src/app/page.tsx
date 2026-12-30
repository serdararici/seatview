import Image from "next/image";
import Link from "next/link";
import Opening from "@/home/Opening";
import ThreeSeats from "@/home/ThreeSeats";
import VenueLink from "@/home/VenueLink";
import { comparison, FEATURED, venueSummaries } from "@/home/venues";
import { IMAGE_SIZE } from "@/imageSizes";
import { loadVenue } from "@/engine/loadVenue";
import styles from "./page.module.css";

/** Seat counts in Turkish style: 4.393 */
const count = new Intl.NumberFormat("tr-TR");

export default function Home() {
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
          <ul>
            {venueSummaries().map((v) => (
              <li key={v.slug} className={styles.venue}>
                {v.image && <Image src={v.image} alt={`${v.name}, gündüz yukarıdan. 3B model.`} {...IMAGE_SIZE.landscape} sizes="(min-width: 1000px) 60vw, 100vw" className={styles.venueImage} />}
                <div className={styles.venueText}>
                  <h3 className={styles.venueName}>{v.name}</h3>
                  <p>
                    {v.city}, {v.typeLabel}. Modelde {v.blockCount} blok ve {count.format(v.seatCount)} koltuk var. En yakın koltuk sahneye {Math.round(v.nearest)} metre, en uzak koltuk{" "}
                    {Math.round(v.farthest)} metre.
                  </p>
                  <VenueLink href={`/venue/${v.slug}`} className={styles.venueLink}>
                    Mekâna gir
                    <span className="sr-only">: {v.name}</span>
                  </VenueLink>
                </div>
              </li>
            ))}
          </ul>
          <p className={styles.next}>Sırada konser salonu, sinema, tren ve otobüs var.</p>
        </section>

        <p className={styles.honest}>Görüntüler gerçek fotoğraf değil, 3B modelden çıkar; mekân ölçüleri de yerinde ölçülmedi, tahmindir.</p>
      </main>

      <footer className={styles.footer}>
        <p className={styles.footerMark}>seatview</p>
        <p>Bilet satışı yapılmaz.</p>
      </footer>
    </>
  );
}
