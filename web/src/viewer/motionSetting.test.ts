import { describe, expect, it } from "vitest";
import { type KeyValueStore, MOTION_KEY, motionEnabled, readMotionChoice, showMotionNotice, writeMotionChoice } from "./motionSetting";

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}
const broken: KeyValueStore = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
};

describe("camera motion setting", () => {
  it("follows the system without a saved choice", () => {
    expect(motionEnabled(null, false)).toBe(true);
    expect(motionEnabled(null, true)).toBe(false);
  });

  it("a saved choice always wins over the system", () => {
    expect(motionEnabled(true, true)).toBe(true);
    expect(motionEnabled(false, false)).toBe(false);
  });

  it("saves and reads the choice", () => {
    const s = memoryStore();
    expect(readMotionChoice(s)).toBeNull();
    expect(writeMotionChoice(s, true)).toBe(true);
    expect(s.data.get(MOTION_KEY)).toBe("on");
    expect(readMotionChoice(s)).toBe(true);
    writeMotionChoice(s, false);
    expect(readMotionChoice(s)).toBe(false);
  });

  it("survives blocked or missing storage", () => {
    expect(readMotionChoice(broken)).toBeNull();
    expect(writeMotionChoice(broken, true)).toBe(false);
    expect(readMotionChoice(null)).toBeNull();
    expect(writeMotionChoice(null, true)).toBe(false);
  });

  it("offers the notice only after a jump the system caused, until dismissed", () => {
    expect(showMotionNotice(null, true, true, false)).toBe(true);
    expect(showMotionNotice(null, true, false, false)).toBe(false); // no jump yet
    expect(showMotionNotice(null, true, true, true)).toBe(false); // dismissed
    expect(showMotionNotice(false, true, true, false)).toBe(false); // the user chose "off"
    expect(showMotionNotice(null, false, true, false)).toBe(false); // system allows motion
  });
});
