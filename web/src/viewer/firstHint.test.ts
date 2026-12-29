import { describe, expect, it } from "vitest";
import { takeFirstHint } from "./firstHint";

describe("first-visit hint", () => {
  it("shows once per browser", () => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(takeFirstHint(store)).toBe(true);
    expect(takeFirstHint(store)).toBe(false);
  });

  it("still shows when storage is blocked or missing", () => {
    const fail = () => {
      throw new Error("SecurityError");
    };
    expect(takeFirstHint({ getItem: fail, setItem: fail })).toBe(true);
    expect(takeFirstHint(null)).toBe(true);
  });
});
