"use client";

// A card that is a slim strip at the bottom of phones and opens to all facts
// on tap or swipe up (the seat cards of the venue page and of the train page).

import { type RefObject, type TouchEvent, useRef, useSyncExternalStore } from "react";

/** Phones: the card is a bottom sheet (same breakpoint as the CSS). */
const SHEET_QUERY = "(max-width: 719px)";
/** Vertical finger travel (px) that opens or closes the sheet. */
const SWIPE_MIN = 24;

export function useSheet(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const m = window.matchMedia(SHEET_QUERY);
      m.addEventListener("change", notify);
      return () => m.removeEventListener("change", notify);
    },
    () => window.matchMedia(SHEET_QUERY).matches,
    () => false,
  );
}

/**
 * Touch handlers of the sheet. A swipe down inside the body only closes it
 * from its scroll top (otherwise the finger is scrolling the text).
 */
export function useSheetSwipe(body: RefObject<HTMLElement | null>, sheet: boolean, open: boolean, setOpen: (open: boolean) => void) {
  const swipe = useRef<{ y: number; atTop: boolean } | null>(null);
  return {
    onTouchStart: (e: TouchEvent) => {
      const inBody = body.current?.contains(e.target as Node) ?? false;
      swipe.current = { y: e.touches[0].clientY, atTop: !inBody || (body.current?.scrollTop ?? 0) <= 0 };
    },
    onTouchEnd: (e: TouchEvent) => {
      const s = swipe.current;
      swipe.current = null;
      if (!s || !sheet) return;
      const dy = e.changedTouches[0].clientY - s.y;
      if (Math.abs(dy) < SWIPE_MIN) return;
      if (dy < 0 && !open) setOpen(true);
      else if (dy > 0 && open && s.atTop) setOpen(false);
    },
  };
}

/** Points to where the card will grow or shrink (decorative; aria-expanded carries the state). */
export function Chevron({ up, className }: { up: boolean; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d={up ? "M4.5 12.5 10 7l5.5 5.5" : "M4.5 7.5 10 13l5.5-5.5"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
    </svg>
  );
}
