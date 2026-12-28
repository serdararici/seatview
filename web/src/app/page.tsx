import Image from "next/image";
import Link from "next/link";
import Drawing from "@/home/Drawing";
import { UPCOMING, VENUE_TYPE_LABEL, venueSummaries } from "@/home/venues";
import styles from "./page.module.css";

/** Seat counts in Turkish style: 4.393 */
const count = new Intl.NumberFormat("tr-TR");

/** More real venues than this turn the venue list into a horizontal carousel. */
const CAROUSEL_FROM = 4;

const STEPS = [
  { title: "Mekânı aç", text: "Harbiye Açıkhava'yı aç; bütün tribünü yukarıdan gör." },
  { title: "Bloğu ve koltuğu seç", text: "Bir bloğa dokun, yaklaş ve bilet planındaki koltuğunu seç." },
  { title: "Sahneyi o koltuktan gör", text: "Kamera koltuğa oturur. Etrafına bak, akşam ve gündüz ışığını karşılaştır." },
];

export default function Home() {
  const venues = venueSummaries();
  const first = venues[0];
  const carousel = venues.length >= CAROUSEL_FROM;

  return (
    <>
      <header className={styles.header}>
        <Link href="/" className={styles.wordmark} aria-label="seatview ana sayfa">
          seatview
        </Link>
        <nav aria-label="Sayfa içi">
          <ul className={styles.nav}>
            <li>
              <a href="#mekanlar">Mekânlar</a>
            </li>
            <li>
              <a href="#nasil-calisir">Nasıl çalışır</a>
            </li>
          </ul>
        </nav>
      </header>

      <main>
        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={styles.heroText}>
            <h1 id="hero-title" className={styles.heroTitle}>
              Bileti almadan önce, seçtiğin koltuktan sahneyi gör.
            </h1>
            <p className={styles.heroLead}>
              Koltuğunu seç, sahnenin oradan yaklaşık nasıl göründüğünü 3B modelde gör.
            </p>
            {first && (
              <Link href={`/venue/${first.slug}`} className={styles.primary}>
                Koltuğunu seç
              </Link>
            )}
          </div>

          <figure className={styles.heroFigure}>
            <Image
              src="/images/hero-harbiye.webp"
              alt="Harbiye Açıkhava Tiyatrosu, L blok 17. sıradan akşam gösterisi sırasında sahneye bakış (tahmini 3B görüntü)."
              width={1600}
              height={1000}
              priority
              sizes="(max-width: 900px) 100vw, 60vw"
              className={styles.heroImage}
            />
            {/* Signature: the row number as it is painted on the aisle block. */}
            <figcaption className={styles.heroCaption}>
              <span className={styles.paintedBlock} aria-hidden="true">
                17
              </span>
              <span>
                L blok, 17. sıra. Akşam gösterisi, <em>tahmini görünüm</em>.
              </span>
            </figcaption>
          </figure>
        </section>

        <section id="mekanlar" className={styles.section} aria-labelledby="venues-title">
          <h2 id="venues-title" className={styles.sectionTitle}>
            Mekânlar
          </h2>

          <div className={styles.venues}>
            <ul className={carousel ? styles.carousel : styles.featureList} aria-label="Hazır mekânlar">
              {venues.map((v) => (
                <li key={v.slug} className={styles.feature}>
                  {v.image && (
                    <Image src={v.image} alt="" width={1200} height={750} sizes="(max-width: 900px) 100vw, 55vw" className={styles.featureImage} />
                  )}
                  <div className={styles.featureBody}>
                    <h3 className={styles.featureName}>{v.name}</h3>
                    <dl className={styles.facts}>
                      <div>
                        <dt>Şehir</dt>
                        <dd>{v.city}</dd>
                      </div>
                      <div>
                        <dt>Tür</dt>
                        <dd>{VENUE_TYPE_LABEL[v.type]}</dd>
                      </div>
                      <div>
                        <dt>Modeldeki koltuk</dt>
                        <dd>{count.format(v.seatCount)}</dd>
                      </div>
                    </dl>
                    {v.dataStatus === "sample" && (
                      <p className={styles.sample}>Örnek veri: ölçüler planlardan ve fotoğraflardan, yerinde doğrulanmadı.</p>
                    )}
                    <Link href={`/venue/${v.slug}`} className={styles.primary}>
                      Koltuğunu seç
                      <span className="sr-only">: {v.name}</span>
                    </Link>
                  </div>
                </li>
              ))}
            </ul>

            <div className={styles.upcoming}>
              <h3 className={styles.upcomingTitle} id="upcoming-title">
                Yakında
              </h3>
              <ul className={styles.upcomingList} aria-labelledby="upcoming-title">
                {UPCOMING.map((u) => (
                  <li key={u.kind} className={styles.upcomingItem}>
                    <Drawing kind={u.kind} className={styles.drawing} />
                    <div>
                      <p className={styles.upcomingLabel}>{u.label}</p>
                      <p className={styles.upcomingNote}>{u.note}</p>
                    </div>
                    <span className={styles.soon}>Yakında</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="nasil-calisir" className={styles.section} aria-labelledby="how-title">
          <h2 id="how-title" className={styles.sectionTitle}>
            Nasıl çalışır
          </h2>
          <ol className={styles.steps}>
            {STEPS.map((s, i) => (
              <li key={s.title} className={styles.step}>
                <span className={styles.stepNumber} aria-hidden="true">
                  {i + 1}
                </span>
                <h3 className={styles.stepTitle}>{s.title}</h3>
                <p className={styles.stepText}>{s.text}</p>
              </li>
            ))}
          </ol>

          <aside className={styles.note} aria-labelledby="note-title">
            <h3 id="note-title" className={styles.noteTitle}>
              Görüntüler tahmindir
            </h3>
            <p>
              Ölçüler oturma planlarından ve fotoğraflardan çıkarıldı; yerinde ölçülmedi. Sahne düzeni ve koltuk yerleri
              etkinliğe göre değişebilir. Bilet almadan önce fikir edinmek için kullan.
            </p>
          </aside>
        </section>
      </main>

      <footer className={styles.footer}>
        <p className={styles.footerMark}>seatview</p>
        <p>Koltuktan görünüm tahminleri. Bilet satışı yapılmaz.</p>
        <p>Harbiye verileri örnek veridir ve yerinde doğrulanmamıştır.</p>
      </footer>
    </>
  );
}
