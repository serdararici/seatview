// "Kamera geçişi" (camera motion) setting, as plain functions.
// - A choice the user saved always wins over the system setting.
// - Without a saved choice the camera follows the system: it glides unless
//   the device asks for reduced motion (prefers-reduced-motion), then it jumps.
// - In that case a small notice offers to turn the motion on, after the first jump.
// Storage access is guarded: private modes and blocked storage throw.

export const MOTION_KEY = "seatview.cameraMotion";

/** Minimal storage interface (window.localStorage in the app, a stub in tests). */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Saved choice: true (on), false (off) or null (none saved / storage unavailable). */
export function readMotionChoice(store: KeyValueStore | null): boolean | null {
  try {
    const v = store?.getItem(MOTION_KEY);
    return v === "on" ? true : v === "off" ? false : null;
  } catch {
    return null;
  }
}

/** Saves the choice; returns false when the storage refused it (the choice then lasts for this page only). */
export function writeMotionChoice(store: KeyValueStore | null, on: boolean): boolean {
  try {
    if (!store) return false;
    store.setItem(MOTION_KEY, on ? "on" : "off");
    return true;
  } catch {
    return false;
  }
}

/** Whether camera moves are animated. */
export function motionEnabled(saved: boolean | null, systemReduced: boolean): boolean {
  return saved ?? !systemReduced;
}

/** Whether to show "Cihazında animasyonlar kapalı." (only when the system decided, after a jump, until dismissed). */
export function showMotionNotice(saved: boolean | null, systemReduced: boolean, jumped: boolean, dismissed: boolean): boolean {
  return saved === null && systemReduced && jumped && !dismissed;
}
