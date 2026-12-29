import { describe, expect, it } from "vitest";
import { type KeyValueStore, MOTION_KEY, motionEnabled, readMotionChoice, writeMotionChoice } from "./motionSetting";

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
  it("is on by default, whatever the system asks", () => {
    expect(motionEnabled(null)).toBe(true);
  });

  it("a saved choice always wins", () => {
    expect(motionEnabled(true)).toBe(true);
    expect(motionEnabled(false)).toBe(false);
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
});
