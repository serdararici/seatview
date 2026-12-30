import Link from "next/link";
import styles from "./Footer.module.css";
import { TRAIN_PAGE } from "./TrainEntry";
import VenueLink from "./VenueLink";
import type { VenueSummary } from "./venues";

export default function Footer({ venues }: { venues: VenueSummary[] }) {
  return (
    <footer className={styles.footer}>
      <div className={styles.about}>
        <Link href="/" className={styles.wordmark} aria-label="seatview ana sayfa">
          seatview
        </Link>
        <p>Bilet almadan önce koltuğundan ne göreceğini gösterir.</p>
      </div>
      <nav aria-label="Alt bilgi">
        <ul>
          <li>
            <Link href="/#mekanlar">Mekânlar</Link>
          </li>
          {venues.map((v) => (
            <li key={v.slug}>
              <VenueLink href={`/venue/${v.slug}`}>{v.shortName}</VenueLink>
            </li>
          ))}
          <li>
            <Link href={TRAIN_PAGE}>YHT</Link>
          </li>
        </ul>
      </nav>
      <div className={styles.notes}>
        <p>Görünümler 3B modelle hazırlanan tahminlerdir, gerçeğinden farklı olabilir.</p>
        <p>Bağımsız bir projedir. Mekânlarla ve bilet satıcılarıyla bağlantısı yoktur, bilet satmaz.</p>
      </div>
      <p className={styles.rights}>© {process.env.BUILD_YEAR} seatview. Tüm hakları saklıdır.</p>
    </footer>
  );
}
