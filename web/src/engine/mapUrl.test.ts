import { expect, it } from "vitest";
import { loadVenue } from "./loadVenue";
import { mapUrl } from "./mapUrl";

it("encodes the map query of a venue", () => {
  const url = mapUrl(loadVenue("harbiye-acikhava").mapQuery!);
  expect(url).toBe("https://www.google.com/maps/search/?api=1&query=Harbiye+Cemil+Topuzlu+A%C3%A7%C4%B1khava+Tiyatrosu");
  expect(new URL(url).searchParams.get("query")).toBe("Harbiye Cemil Topuzlu Açıkhava Tiyatrosu");
});

it("keeps special characters inside the query", () => {
  expect(new URL(mapUrl("A&B #1")).searchParams.get("query")).toBe("A&B #1");
});
