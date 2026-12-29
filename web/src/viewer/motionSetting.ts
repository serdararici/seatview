// "Kamera geçişi" (camera motion) setting, as plain functions.
// - On by default for everyone (the owner's decision: the camera flight is how
//   the user keeps their bearings), also when the system asks for reduced motion.
// - A choice the user saved in the settings menu always wins.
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

/** Whether camera moves are animated: the saved choice, else on. */
export function motionEnabled(saved: boolean | null): boolean {
  return saved ?? true;
}

/** The browser's localStorage, or null where it is blocked. */
export function browserStore(): KeyValueStore | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
