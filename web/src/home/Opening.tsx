// The opening of the homepage: the evening scene over the whole screen, one
// headline and the seat finder. The picture is the first frame of the video
// (OpeningVideo) and part of the first HTML.

import { getImageProps } from "next/image";
import type { VenueConfig } from "@/engine/types";
import OpeningFinder from "./OpeningFinder";
import styles from "./Opening.module.css";
import OpeningVideo from "./OpeningVideo";
import VenueLink from "./VenueLink";
import { OPENING_SEAT } from "./venues";

export default function Opening({ venue }: { venue: VenueConfig }) {
  const common = { alt: "", sizes: "100vw" };
  const wide = getImageProps({ ...common, src: "/video/opening-wide.webp", width: 1600, height: 900 }).props;
  const tall = getImageProps({ ...common, src: "/video/opening-tall.webp", width: 720, height: 1480 }).props;

  return (
    <section className={styles.opening} aria-labelledby="opening-title">
      <picture>
        <source media="(max-aspect-ratio: 4/5)" srcSet={tall.srcSet} sizes="100vw" />
        {/* eslint-disable-next-line jsx-a11y/alt-text -- decorative, alt="" comes with the props */}
        <img {...wide} loading="eager" fetchPriority="high" className={styles.media} />
      </picture>
      <OpeningVideo />

      <div className={styles.content}>
        <h1 id="opening-title" className={styles.title}>
          Bileti almadan koltuğuna otur.
        </h1>
        <p className={styles.lead}>{venue.name}: koltuğunu seç, sahnenin oradan tahmini görünümünü aç.</p>
        <OpeningFinder slug={venue.id} venueName={venue.name} blocks={venue.blocks} initial={OPENING_SEAT} />
        <VenueLink href={`/venue/${venue.id}`} className={styles.look}>
          Önce mekâna bak
        </VenueLink>
      </div>
    </section>
  );
}
