// One venue in the list of the homepage. All of it comes from the venue JSON
// and the engine (home/venues.ts).

import Image from "next/image";
import { IMAGE_SIZE } from "@/imageSizes";
import styles from "./VenueEntry.module.css";
import VenueLink from "./VenueLink";
import type { VenueSummary } from "./venues";

/** Seat counts in Turkish style: 4.393 */
const count = new Intl.NumberFormat("tr-TR");

export default function VenueEntry({ venue: v }: { venue: VenueSummary }) {
  const { opened, address, transit } = v.about ?? {};
  const map = v.mapUrl && (
    <a href={v.mapUrl} target="_blank" rel="noopener noreferrer" className={styles.map}>
      <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <path d="M10 18s6-5.7 6-10.200A6 6 0 0 0 4 7.800C4 12.3 10 18 10 18z" />
        <circle cx="10" cy="7.8" r="2.1" />
      </svg>
      Haritada gör
      <span className="sr-only">: {v.name} (yeni sekmede açılır)</span>
    </a>
  );

  return (
    <li className={styles.venue}>
      {v.image && (
        <Image src={v.image} alt={`${v.name}, gündüz yukarıdan. 3B model.`} {...IMAGE_SIZE.landscape} sizes="(min-width: 1000px) 60vw, 100vw" className={styles.image} />
      )}
      <div className={styles.text}>
        <h3 className={styles.name}>{v.name}</h3>
        <p>
          {v.city}, {v.typeLabel}. Modelde {v.blockCount} blok ve {count.format(v.seatCount)} koltuk var. En yakın koltuk sahneye {Math.round(v.nearest)} metre, en uzak koltuk{" "}
          {Math.round(v.farthest)} metre.
        </p>
        {(opened || address || transit) && (
          <dl className={styles.facts}>
            {opened && (
              <div>
                <dt>Açılış</dt>
                <dd>{opened.value}</dd>
              </div>
            )}
            {address && (
              <div>
                <dt>Adres</dt>
                <dd>
                  {address.value}
                  {map}
                </dd>
              </div>
            )}
            {transit && (
              <div>
                <dt>Ulaşım</dt>
                <dd>{transit.value}</dd>
              </div>
            )}
          </dl>
        )}
        {/* Without an address the map link still has a place. */}
        {!address && map}
        <VenueLink href={`/venue/${v.slug}`} className={styles.enter}>
          Mekâna gir
          <span className="sr-only">: {v.name}</span>
        </VenueLink>
      </div>
    </li>
  );
}
