import { expect, it } from "vitest";
import { listVenueSlugs, loadVenue } from "../engine/loadVenue";
import { listTrainIds } from "../engine/trains/loadTrain";
import { UPCOMING } from "./upcoming";

it("lists every kind once", () => {
  expect(new Set(UPCOMING.map((u) => u.kind)).size).toBe(UPCOMING.length);
});

it("does not announce a kind that already has a venue", () => {
  const live = new Set<string>(listVenueSlugs().map((slug) => loadVenue(slug).type));
  if (listTrainIds().length > 0) live.add("train");
  expect(UPCOMING.filter((u) => live.has(u.kind))).toEqual([]);
});
