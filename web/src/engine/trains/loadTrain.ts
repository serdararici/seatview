// Loads and validates the train JSON files from the repo-level `trains/`
// folder. Server-side only (uses Node's fs).

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Train, TrainCar, TrainFeature, TrainSeat } from "./types";

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The Next.js app runs with cwd = web/. */
function trainsDir(): string {
  return path.resolve(process.cwd(), "..", "trains");
}

export function listTrainIds(): string[] {
  return readdirSync(trainsDir())
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length))
    .sort();
}

export function loadTrain(id: string): Train {
  if (!ID_PATTERN.test(id)) throw new Error(`Invalid train id "${id}".`);
  const train = parseTrain(JSON.parse(readFileSync(path.join(trainsDir(), `${id}.json`), "utf8")));
  if (train.id !== id) throw new Error(`train.id is "${train.id}" but the file is ${id}.json.`);
  return train;
}

type Raw = Record<string, unknown>;

function object(v: unknown, at: string): Raw {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error(`${at} must be an object.`);
  return v as Raw;
}

function array(v: unknown, at: string): unknown[] {
  if (!Array.isArray(v)) throw new Error(`${at} must be an array.`);
  return v;
}

function text(v: unknown, at: string): string {
  if (typeof v !== "string" || v === "") throw new Error(`${at} must be a non-empty string.`);
  return v;
}

function int(v: unknown, at: string, min: number, max: number): number {
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw new Error(`${at} must be a whole number from ${min} to ${max}.`);
  return v as number;
}

function oneOf<T extends string>(v: unknown, at: string, allowed: readonly T[]): T {
  if (!allowed.includes(v as T)) throw new Error(`${at} must be one of: ${allowed.join(", ")}.`);
  return v as T;
}

/** Validates raw JSON; errors name the offending field. */
export function parseTrain(raw: unknown): Train {
  const t = object(raw, "train");
  const cars = array(t.cars, "train.cars").map((c, i) => parseCar(c, `train.cars[${i}]`));
  if (cars.length === 0) throw new Error("train.cars must not be empty.");
  cars.forEach((c, i) => {
    if (c.number !== i + 1) throw new Error(`train.cars[${i}].number must be ${i + 1}: cars are listed in the order of the drawing.`);
  });
  const windowSource = t.windowSource === null ? null : text(t.windowSource, "train.windowSource");
  if (windowSource === null && cars.some((c) => c.seats.some((s) => s.windowStatus === "reported"))) {
    throw new Error("train.windowSource is missing, but some windows are reported.");
  }
  return {
    id: text(t.id, "train.id"),
    name: text(t.name, "train.name"),
    dataStatus: oneOf(t.dataStatus, "train.dataStatus", ["sample", "verified"]),
    windowSource,
    cars,
  };
}

function parseCar(raw: unknown, at: string): TrainCar {
  const c = object(raw, at);
  const number = int(c.number, `${at}.number`, 1, 99);
  const columns = int(c.columns, `${at}.columns`, 1, 60);
  const features = array(c.features, `${at}.features`).map((f, i) => parseFeature(f, `${at}.features[${i}]`, columns));
  const seats = array(c.seats, `${at}.seats`).map((s, i) => parseSeat(s, `${at}.seats[${i}]`, number, columns));

  const names = new Set<string>();
  const places = new Set<string>();
  seats.forEach((s, i) => {
    const name = `${s.row}${s.letter}`;
    const place = `${s.side}:${s.column}:${s.position}`;
    if (names.has(name)) throw new Error(`${at}.seats[${i}]: duplicate seat ${name}.`);
    if (places.has(place)) throw new Error(`${at}.seats[${i}]: seat ${name} lies on another seat.`);
    // Seats stand inside a compartment, but never on a table, a toilet or a rack.
    const blocker = features.find((f) => f.type !== "compartment" && (f.side === "both" || f.side === s.side) && s.column >= f.from && s.column <= f.to);
    if (blocker) throw new Error(`${at}.seats[${i}]: seat ${name} lies on a ${blocker.type}.`);
    names.add(name);
    places.add(place);
  });
  return { number, kind: oneOf(c.kind, `${at}.kind`, ["business", "mixed", "economy", "cafe"]), columns, features, seats };
}

function parseFeature(raw: unknown, at: string, columns: number): TrainFeature {
  const f = object(raw, at);
  const type = oneOf(f.type, `${at}.type`, ["table", "wc", "accessible-wc", "luggage", "door", "cafe", "wheelchair", "compartment"]);
  const from = int(f.from, `${at}.from`, 0, columns - 1);
  const feature: TrainFeature = { type, side: oneOf(f.side, `${at}.side`, ["top", "bottom", "both"]), from, to: int(f.to, `${at}.to`, from, columns - 1) };
  if (type === "wheelchair" || type === "compartment") feature.label = text(f.label, `${at}.label`);
  return feature;
}

function parseSeat(raw: unknown, at: string, car: number, columns: number): TrainSeat {
  const s = object(raw, at);
  const window = oneOf(s.window, `${at}.window`, ["clear", "partial", "wall", "drawn", "unknown"]);
  const windowStatus = oneOf(s.windowStatus, `${at}.windowStatus`, ["verified", "reported", "drawing", "unknown"]);
  // A state without a source would be a guess, and a drawing only shows that there is a window.
  if ((window === "unknown") !== (windowStatus === "unknown") || (window === "drawn") !== (windowStatus === "drawing")) throw new Error(`${at}: window "${window}" does not go with windowStatus "${windowStatus}".`);
  return {
    car,
    row: int(s.row, `${at}.row`, 1, 99),
    letter: oneOf(s.letter, `${at}.letter`, ["a", "b", "c", "d"]),
    class: oneOf(s.class, `${at}.class`, ["business", "loca", "economy"]),
    side: oneOf(s.side, `${at}.side`, ["top", "bottom"]),
    column: int(s.column, `${at}.column`, 0, columns - 1),
    position: oneOf(s.position, `${at}.position`, ["window", "aisle"]),
    facing: oneOf(s.facing, `${at}.facing`, ["left", "right"]),
    window,
    windowStatus,
  };
}
