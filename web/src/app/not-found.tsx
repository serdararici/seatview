import Link from "next/link";
import styles from "./not-found.module.css";

export default function NotFound() {
  return (
    <main className={styles.main}>
      <p className={styles.code} aria-hidden="true">
        404
      </p>
      <h1 className={styles.title}>Bu sayfa yok</h1>
      <p className={styles.text}>Adres yanlış yazılmış ya da mekân henüz eklenmemiş olabilir.</p>
      <Link className={styles.link} href="/">
        Ana sayfaya dön
      </Link>
    </main>
  );
}
