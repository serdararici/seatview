"use client";

// The moving part of the opening, laid over its own first frame. It starts by
// itself after the page has loaded, unless the system asks for less motion or
// less data, or the browser refuses: then it waits for the button, and nothing
// is downloaded before that. What the visitor chooses is kept for next time.

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./Opening.module.css";

const REDUCED = "(prefers-reduced-motion: reduce)";
/** Same rule as the <source> of the still picture (Opening.tsx). */
const TALL = "(max-aspect-ratio: 4/5)";
const STORAGE_KEY = "seatview.openingVideo";

type Choice = "play" | "stop";

// Storage can be blocked (private windows, strict settings): then nothing is kept.
function readChoice(): Choice | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === "play" || v === "stop" ? v : null;
  } catch {
    return null;
  }
}

function keepChoice(choice: Choice) {
  try {
    localStorage.setItem(STORAGE_KEY, choice);
  } catch {}
}

export default function OpeningVideo() {
  const video = useRef<HTMLVideoElement>(null);
  /** Meant to run (also while it rests out of view); null until that is known. */
  const [on, setOn] = useState<boolean | null>(null);
  /** Has drawn a frame: covers the still picture from then on. */
  const [shown, setShown] = useState(false);

  const play = useCallback(() => {
    const v = video.current;
    if (!v) return;
    if (!v.src) v.src = window.matchMedia(TALL).matches ? "/video/opening-tall.mp4" : "/video/opening-wide.mp4";
    setOn(true);
    v.play().catch((e: DOMException) => {
      // Interrupted by our own pause(): fine. Otherwise refused or not loaded: offer the button.
      if (e.name !== "AbortError") setOn(false);
    });
  }, []);

  const stop = useCallback(() => {
    video.current?.pause();
    setOn(false);
  }, []);

  useEffect(() => {
    const reduced = window.matchMedia(REDUCED);
    const decide = () => {
      const saving = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
      const choice = readChoice() ?? (reduced.matches || saving ? "stop" : "play");
      if (choice === "play") play();
      else stop();
    };
    reduced.addEventListener("change", decide);
    if (document.readyState === "complete") decide();
    else window.addEventListener("load", decide, { once: true });
    return () => {
      reduced.removeEventListener("change", decide);
      window.removeEventListener("load", decide);
    };
  }, [play, stop]);

  // Rests while out of view.
  useEffect(() => {
    const v = video.current;
    if (!v || !on) return;
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) v.pause();
      else if (v.paused) play();
    });
    seen.observe(v);
    return () => seen.disconnect();
  }, [on, play]);

  return (
    <>
      <video
        ref={video}
        className={styles.media}
        data-shown={shown}
        muted
        loop
        playsInline
        preload="none"
        disablePictureInPicture
        aria-hidden="true"
        tabIndex={-1}
        onPlaying={() => setShown(true)}
      />
      {on !== null && (
        <button
          type="button"
          className={styles.stop}
          onClick={() => {
            keepChoice(on ? "stop" : "play");
            if (on) stop();
            else play();
          }}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <path d={on ? "M5 4h3.5v12H5zM11.5 4H15v12h-3.5z" : "M6 4v12l10-6z"} fill="currentColor" />
          </svg>
          {on ? "Videoyu durdur" : "Videoyu oynat"}
        </button>
      )}
    </>
  );
}
