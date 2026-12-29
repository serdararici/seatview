// The hint shown once, on the first visit ("Koltuğuna tıkla ya da bir blok seç.").
// Storage access is guarded like the motion setting (motionSetting.ts).

import type { KeyValueStore } from "./motionSetting";

export const HINT_KEY = "seatview.hintSeen";
export const HINT_TEXT = "Koltuğuna tıkla ya da bir blok seç.";
/** How long the hint stays, in ms (the first tap ends it earlier). */
export const HINT_MS = 4000;

/**
 * Whether to show the hint now; remembers that it was shown. Without storage
 * (private modes) it returns true: one short, click-through line does no harm.
 */
export function takeFirstHint(store: KeyValueStore | null): boolean {
  try {
    if (store?.getItem(HINT_KEY)) return false;
    store?.setItem(HINT_KEY, "1");
  } catch {
    // Storage blocked: show it.
  }
  return true;
}
