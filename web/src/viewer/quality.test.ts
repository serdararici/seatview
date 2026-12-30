import { describe, expect, it } from "vitest";
import { lowerQuality, lowerRatio } from "./quality";

describe("steps down when the frame rate stays low", () => {
  it("draws fewer pixels on the high tier before it gives up the tier", () => {
    expect(lowerRatio("high", 2)).toBe(1.5);
    expect(lowerRatio("high", 1.5)).toBe(1);
    expect(lowerRatio("high", 1.25)).toBe(1);
    expect(lowerRatio("high", 1)).toBeNull();
    expect(lowerQuality("high")).toBe("medium");
  });

  it("goes straight to the next tier from medium", () => {
    expect(lowerRatio("medium", 1.5)).toBeNull();
    expect(lowerQuality("medium")).toBe("low");
  });
});
