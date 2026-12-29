"use client";

// Small settings menu in the top bar: the camera motion switch and, on narrow
// screens, what the slim bar has no room for (light, link to the venue list).
// Closes on Esc, on a press outside and when focus leaves it.

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { LightMode } from "@/theme";
import styles from "./SeatScene.module.css";

interface Props {
  motion: boolean;
  onMotion: (on: boolean) => void;
  light: LightMode;
  onLight: (m: LightMode) => void;
}

export default function SettingsMenu({ motion, onMotion, light, onLight }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    // On window in the capture phase: runs before the card's and the scene's
    // own Esc handlers, which skip a handled (defaultPrevented) event.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown, true);
    };
  }, [open]);

  return (
    <div
      ref={root}
      className={styles.settings}
      onBlur={(e) => {
        if (e.relatedTarget && !root.current?.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button ref={button} type="button" className={styles.settingsOpen} aria-label="Ayarlar" aria-expanded={open} aria-controls="scene-settings" onClick={() => setOpen(!open)}>
        <GearIcon />
      </button>
      {open && (
        <div id="scene-settings" className={styles.settingsPanel} role="group" aria-label="Ayarlar">
          <button type="button" role="switch" aria-checked={motion} className={styles.motion} onClick={() => onMotion(!motion)}>
            Kamera geçişi
            <span className={styles.motionTrack} aria-hidden="true" />
          </button>
          <div className={styles.settingsNarrow}>
            <LightToggle light={light} onLight={onLight} />
            <Link href="/#mekanlar" className={styles.settingsLink}>
              Tüm mekânlar
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

export function LightToggle({ light, onLight }: { light: LightMode; onLight: (m: LightMode) => void }) {
  return (
    <div className={styles.light} role="group" aria-label="Işık">
      <button type="button" aria-pressed={light === "evening"} onClick={() => onLight("evening")}>
        Akşam
      </button>
      <button type="button" aria-pressed={light === "day"} onClick={() => onLight("day")}>
        Gündüz
      </button>
    </div>
  );
}

/** Two sliders: reads as "settings" at small sizes, in the same square line style as the arrows. */
function GearIcon() {
  return (
    <svg className={styles.icon} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M2 6.5h8M15 6.5h3M2 13.5h3M10 13.5h8" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="12.5" cy="6.5" r="2.2" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="7.5" cy="13.5" r="2.2" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
