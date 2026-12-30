"use client";

// What the venue page shows while the 3D scene is prepared: a picture of the
// same view and a thin progress line. Both are in the first HTML. The picture
// lets every click through, so the scene can be used as soon as it is live. If
// it shows the very same view it stays until trees, band and textures are in
// (they would vanish and come back otherwise), or until the visitor does
// something. Then it fades and is removed.
// A seat link shows that seat's own picture if there is one, otherwise the
// overview (never the view from another seat).

import { getImageProps } from "next/image";
import { useEffect, useLayoutEffect, useState } from "react";
import { IMAGE_SIZE } from "@/imageSizes";
import type { VenueImages } from "@/venueImages";
import styles from "./Poster.module.css";

/** Keep in step with the transition in Poster.module.css (ms). */
const FADE_MS = 600;
/** Longest wait for the extras after the scene is live (ms). */
const HOLD_MS = 3000;

/** How far the scene is: share of the progress line for each step that is done. */
export const PROGRESS = { page: 0.08, device: 0.3, built: 0.6, compiled: 0.85, live: 0.94 } as const;
export type LoadStep = keyof typeof PROGRESS;

interface Props {
  images: VenueImages;
  step: LoadStep;
  /** Trees, band and textures are in as well. */
  complete: boolean;
}

export default function Poster({ images, step, complete }: Props) {
  const live = step === "live";
  const [gone, setGone] = useState(false);
  const [seat, setSeat] = useState<string | null>(null);
  /** The picture is of another view than the scene (a seat without its own picture). */
  const [other, setOther] = useState(false);
  const [released, setReleased] = useState(false);
  const fading = live && (complete || other || released);

  // Before the first paint in the browser: the server does not know the query.
  useLayoutEffect(() => {
    const link = new URLSearchParams(window.location.search).get("seat");
    if (!link) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (images.seats[link]) setSeat(images.seats[link]);
    else setOther(true);
  }, [images]);

  useEffect(() => {
    if (!live || fading) return;
    const release = () => setReleased(true);
    const t = setTimeout(release, HOLD_MS);
    const events = ["pointerdown", "wheel", "keydown"] as const;
    for (const e of events) window.addEventListener(e, release, { capture: true, passive: true });
    return () => {
      clearTimeout(t);
      for (const e of events) window.removeEventListener(e, release, { capture: true });
    };
  }, [live, fading]);

  useEffect(() => {
    if (!fading) return;
    const t = setTimeout(() => setGone(true), FADE_MS);
    return () => clearTimeout(t);
  }, [fading]);

  if (gone) return null;
  const wide = seat ?? images.overview;
  const tall = seat ? null : images.overviewPortrait;
  const common = { alt: "", sizes: "100vw" };
  const img = wide ? getImageProps({ ...common, ...IMAGE_SIZE.landscape, src: wide }).props : null;
  const tallSet = tall ? getImageProps({ ...common, ...IMAGE_SIZE.portrait, src: tall }).props.srcSet : undefined;

  return (
    <div className={`${styles.poster} ${fading ? styles.fading : ""}`}>
      {img && (
        <picture key={wide}>
          {tallSet && <source media="(max-aspect-ratio: 1/1)" srcSet={tallSet} sizes="100vw" />}
          {/* eslint-disable-next-line jsx-a11y/alt-text -- props come from next/image (alt is empty: the scene itself is labelled) */}
          <img {...img} loading="eager" fetchPriority="high" className={styles.picture} />
        </picture>
      )}
      <div className={styles.line} style={{ transform: `scaleX(${fading ? 1 : PROGRESS[step]})` }} />
      <p className="sr-only" role="status">
        {live ? "3B görünüm hazır." : "3B görünüm hazırlanıyor."}
      </p>
    </div>
  );
}
