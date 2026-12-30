// The detailed parts that are ready, and the queue of those still to be built.
// Everything is built once per visit; nothing is downloaded.

import * as THREE from "three";
import { buildPart, type PartData } from "./parts";

const ready = new Map<string, THREE.BufferGeometry>();
const waiting = new Map<string, { promise: Promise<void>; done: () => void }>();
/** Names to build: those of the current seat first, then those built ahead. */
const urgent: string[] = [];
const ahead: string[] = [];

const WORKERS = 3;
let pool: { worker: Worker; busy: string | null }[] | null = null;
let fallback = false;

function toGeometry(p: PartData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(p.attributes)) g.setAttribute(name, new THREE.BufferAttribute(a.array, a.size, a.normalized));
  g.setIndex(new THREE.BufferAttribute(p.index, 1));
  // Computed here once; the batches ask for both.
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function finish(name: string, part: PartData) {
  ready.set(name, toGeometry(part));
  waiting.get(name)?.done();
  waiting.delete(name);
}

function start() {
  if (pool || fallback) return;
  try {
    pool = Array.from({ length: Math.max(1, Math.min(WORKERS, (navigator.hardwareConcurrency ?? 2) - 1)) }, () => {
      const slot = { worker: new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }), busy: null as string | null };
      slot.worker.onmessage = ({ data }: MessageEvent<{ name: string; part: PartData }>) => {
        slot.busy = null;
        finish(data.name, data.part);
        pump();
      };
      // No worker (blocked, old browser): build on the page, one part per pause.
      slot.worker.onerror = () => {
        if (fallback) return;
        fallback = true;
        for (const s of pool ?? []) {
          if (s.busy) urgent.unshift(s.busy);
          s.worker.terminate();
        }
        pool = null;
        pump();
      };
      return slot;
    });
  } catch {
    fallback = true;
  }
}

function next(): string | undefined {
  for (const list of [urgent, ahead])
    while (list.length > 0) {
      const n = list.shift()!;
      if (!ready.has(n) && !pool?.some((s) => s.busy === n)) return n;
    }
  return undefined;
}

let ticking = false;
function pump() {
  start();
  if (pool) {
    for (const slot of pool) {
      if (slot.busy) continue;
      const n = next();
      if (!n) return;
      slot.busy = n;
      slot.worker.postMessage(n);
    }
    return;
  }
  if (ticking) return;
  ticking = true;
  const step = () => {
    const n = next();
    if (!n) {
      ticking = false;
      return;
    }
    finish(n, buildPart(n));
    setTimeout(step, 16);
  };
  setTimeout(step, 16);
}

/** Resolves when all named parts are ready; `now` puts them before the ones built ahead. */
export function prepareParts(names: Iterable<string>, now: boolean): Promise<void> {
  const jobs: Promise<void>[] = [];
  for (const n of new Set(names)) {
    if (ready.has(n)) continue;
    let w = waiting.get(n);
    if (!w) {
      let done = () => {};
      const promise = new Promise<void>((r) => (done = r));
      waiting.set(n, (w = { promise, done }));
      if (!now) ahead.push(n);
    }
    if (now) urgent.push(n);
    jobs.push(w.promise);
  }
  pump();
  return Promise.all(jobs).then(() => {});
}

/** A prepared part (shared, do not dispose). */
export function partGeometry(name: string): THREE.BufferGeometry {
  return ready.get(name)!;
}
