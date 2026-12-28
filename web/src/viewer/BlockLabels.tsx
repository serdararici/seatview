"use client";

// Block letters over the stands in the overview and top view: real buttons
// (keyboard and screen reader friendly) laid over the canvas. A tracker inside
// the Canvas projects each block's anchor to the screen every frame and places
// the buttons greedily, biggest blocks first; a label that would overlap one
// already placed, or that is off screen or behind the camera, is hidden. DOM
// writes only happen when a value changes, so there are no React re-renders
// per frame.

import { useFrame } from "@react-three/fiber";
import { type RefObject, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { blockSeatCount, rowFloorHeight, rowRadius } from "@/engine/generators/amphitheater";
import type { BlockConfig, VenueConfig } from "@/engine/types";
import styles from "./SeatScene.module.css";

/** Free space kept between two visible label badges, in px. */
const LABEL_GAP = 4;
/** Places a main label may move to when its own spot is taken, in label steps (first free wins). */
const CANDIDATES: [number, number][] = [
  [0, 0],
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
  [0, -2],
  [0, 2],
];

/** Main lettered blocks (A–H, K–P) as opposed to the small named ones. */
function isMain(b: BlockConfig): boolean {
  return b.label.length === 1;
}

/** Height of the label anchor above the block's middle row floor, in meters. */
const ANCHOR_UP = 1;

/** Shared between the DOM labels and the in-Canvas tracker. */
export interface LabelStore {
  els: (HTMLButtonElement | null)[];
  /** Thin leader lines from a moved label back to its block. */
  lines: (HTMLDivElement | null)[];
  /** Last written state per label, to skip unchanged DOM writes. */
  last: { x: number; y: number; shown: boolean; line: string }[];
  /** Cached sizes in px (measured once): button (touch area) and visible badge. */
  sizes: { w: number; h: number; bw: number; bh: number }[];
  /** Overlay bars that labels must not hide under (top bar, bottom hint). */
  top: HTMLElement | null;
  bottom: HTMLElement | null;
}

export function createLabelStore(): LabelStore {
  return { els: [], lines: [], last: [], sizes: [], top: null, bottom: null };
}

/** Anchor point of a block: middle row, center angle, a little above the floor. */
function anchorOf(b: BlockConfig): THREE.Vector3 {
  const mid = Math.floor(b.rows / 2);
  const r = rowRadius(b, mid);
  return new THREE.Vector3(r * Math.sin(b.centerAngle), rowFloorHeight(b, mid) + ANCHOR_UP, r * Math.cos(b.centerAngle));
}

/**
 * Blocks sorted for placement: the main lettered blocks (A–H, K–P) first,
 * then the small named ones (C Sağ, C Sol, Loca Önü, Protokol), each group by
 * seat count. Later labels only appear where there is room, so the small
 * ones show once the camera is close enough.
 */
export function labelOrder(venue: VenueConfig): BlockConfig[] {
  const main = (b: BlockConfig) => (isMain(b) ? 0 : 1);
  return [...venue.blocks].sort((a, b) => main(a) - main(b) || blockSeatCount(b) - blockSeatCount(a));
}

interface DomProps {
  blocks: BlockConfig[];
  store: RefObject<LabelStore>;
  visible: boolean;
  name: (b: BlockConfig) => string;
  onPick: (blockId: string) => void;
}

/** The buttons themselves (outside the Canvas). Positions are set by LabelTracker. */
export function BlockLabelButtons({ blocks, store, visible, name, onPick }: DomProps) {
  return (
    <div className={styles.labels} hidden={!visible} aria-label="Bloklar" role="group">
      {blocks.map((_, i) => (
        <div
          key={`line-${i}`}
          aria-hidden="true"
          className={styles.leader}
          ref={(el) => {
            store.current.lines[i] = el;
          }}
          style={{ visibility: "hidden" }}
        />
      ))}
      {blocks.map((b, i) => (
        <button
          key={b.id}
          ref={(el) => {
            store.current.els[i] = el;
          }}
          type="button"
          className={styles.label}
          aria-label={`${name(b)}, yaklaş`}
          onClick={() => onPick(b.id)}
          // Hidden until the tracker has placed it (avoids a flash at 0,0).
          style={{ visibility: "hidden" }}
        >
          {/* The badge is small; the button around it keeps a 44 px touch area. */}
          <span className={styles.labelBadge}>{b.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Projects the anchors and places the buttons; renders nothing in the scene. */
export function LabelTracker({ blocks, store: storeRef, enabled }: { blocks: BlockConfig[]; store: RefObject<LabelStore>; enabled: boolean }) {
  const anchors = useMemo(() => blocks.map(anchorOf), [blocks]);
  const tmp = useMemo(() => new THREE.Vector3(), []);

  useLayoutEffect(() => {
    storeRef.current.last = blocks.map(() => ({ x: NaN, y: NaN, shown: false, line: "" }));
  }, [blocks, storeRef]);

  useFrame(({ camera, size }) => {
    if (!enabled) return;
    const store = storeRef.current;
    // Usable band between the top bar and the bottom hint.
    const minY = store.top ? store.top.offsetHeight : 0;
    const maxY = store.bottom ? store.bottom.offsetTop : size.height;
    const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
    anchors.forEach((a, i) => {
      const el = store.els[i];
      const last = store.last[i];
      if (!el || !last) return;
      tmp.copy(a).project(camera);
      const ax = Math.round(((tmp.x + 1) / 2) * size.width);
      const ay = Math.round(((1 - tmp.y) / 2) * size.height);
      // Overlap is tested on the visible badge; the button (touch area) may be larger.
      let sz = store.sizes[i];
      if (!sz || sz.w === 0) {
        const badge = el.firstElementChild as HTMLElement | null;
        sz = store.sizes[i] = { w: el.offsetWidth, h: el.offsetHeight, bw: badge?.offsetWidth ?? el.offsetWidth, bh: badge?.offsetHeight ?? el.offsetHeight };
      }
      const { w, h, bw, bh } = sz;
      const rectAt = (x: number, y: number) => ({
        x0: x - bw / 2 - LABEL_GAP,
        y0: y - bh / 2 - LABEL_GAP,
        x1: x + bw / 2 + LABEL_GAP,
        y1: y + bh / 2 + LABEL_GAP,
      });
      const fits = (r: ReturnType<typeof rectAt>) =>
        r.x0 >= 0 && r.y0 >= minY && r.x1 <= size.width && r.y1 <= maxY && !placed.some((p) => r.x0 < p.x1 && r.x1 > p.x0 && r.y0 < p.y1 && r.y1 > p.y0);
      // Main blocks may move a little (with a leader line) to find room; the
      // small named blocks only show at their own spot.
      const step = bh + 2 * LABEL_GAP + 2;
      const offsets = isMain(blocks[i]) ? CANDIDATES.map(([dx, dy]) => [dx * step, dy * step]) : [[0, 0]];
      let x = ax;
      let y = ay;
      let free = false;
      if (tmp.z < 1) {
        for (const [dx, dy] of offsets) {
          const r = rectAt(ax + dx, ay + dy);
          if (fits(r)) {
            x = ax + dx;
            y = ay + dy;
            placed.push(r);
            free = true;
            break;
          }
        }
      }
      if (free !== last.shown) {
        el.style.visibility = free ? "visible" : "hidden";
        last.shown = free;
      }
      if (free && (x !== last.x || y !== last.y)) {
        el.style.transform = `translate(${x - w / 2}px, ${y - h / 2}px)`;
        last.x = x;
        last.y = y;
      }
      // Leader line from the anchor to the label edge when the label moved.
      const line = store.lines[i];
      const moved = free && (x !== ax || y !== ay);
      const key = moved ? `${ax},${ay},${x},${y}` : "";
      if (line && key !== last.line) {
        if (moved) {
          const len = Math.hypot(x - ax, y - ay);
          line.style.width = `${Math.max(0, len - bh / 2)}px`;
          line.style.transform = `translate(${ax}px, ${ay}px) rotate(${Math.atan2(y - ay, x - ax)}rad)`;
          line.style.visibility = "visible";
        } else {
          line.style.visibility = "hidden";
        }
        last.line = key;
      }
    });
  });

  return null;
}
