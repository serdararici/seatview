"use client";

// The moving part of the opening, laid over its own first frame. Loads after
// the page itself, never with reduced motion or data saving, rests while out
// of view, and can be stopped (it moves for more than five seconds).

import { useEffect, useRef, useState } from "react";
import styles from "./Opening.module.css";

const REDUCED = "(prefers-reduced-motion: reduce)";
/** Same rule as the <source> of the still picture (Opening.tsx). */
const TALL = "(max-aspect-ratio: 4/5)";

export default function OpeningVideo() {
  const video = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [stopped, setStopped] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia(REDUCED);
    const saving = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    const start = () => {
      if (!reduced.matches && !saving) setSrc(window.matchMedia(TALL).matches ? "/video/opening-tall.mp4" : "/video/opening-wide.mp4");
    };
    const onReduced = () => (reduced.matches ? setSrc(null) : start());
    reduced.addEventListener("change", onReduced);
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      reduced.removeEventListener("change", onReduced);
      window.removeEventListener("load", start);
    };
  }, []);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (stopped) {
      v.pause();
      return;
    }
    const seen = new IntersectionObserver(([e]) => {
      // play() may be refused (battery saving): the still picture stays.
      if (e.isIntersecting) v.play().catch(() => {});
      else v.pause();
    });
    seen.observe(v);
    return () => seen.disconnect();
  }, [src, stopped]);

  if (!src) return null;
  return (
    <>
      <video
        ref={video}
        className={styles.media}
        data-shown={playing}
        src={src}
        muted
        loop
        playsInline
        preload="auto"
        disablePictureInPicture
        aria-hidden="true"
        tabIndex={-1}
        onPlaying={() => setPlaying(true)}
      />
      {playing && (
        <button type="button" className={styles.stop} onClick={() => setStopped(!stopped)}>
          <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <path d={stopped ? "M6 4v12l10-6z" : "M5 4h3.5v12H5zM11.5 4H15v12h-3.5z"} fill="currentColor" />
          </svg>
          {stopped ? "Videoyu oynat" : "Videoyu durdur"}
        </button>
      )}
    </>
  );
}
