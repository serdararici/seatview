"use client";

// Block letters over the stands in every view from above (overview, block
// view, top view): real buttons (keyboard and screen reader friendly) laid
// over the canvas. A tracker inside the Canvas projects each block's anchor to
// the screen every frame and places the buttons greedily, main blocks first; a
// label that would overlap one already placed, or that is off screen or behind
// the camera, is hidden. DOM writes only happen when a value changes, so there
// are no React re-renders per frame.
//
// Anchors: the middle of the block from far away; in the block view the front
// edge of the block (toward the stage), so the letters never sit on the seats
// the user wants to click. A main letter without room at its anchor moves away
// from the bowl (outward on screen, away from the arc center; in the block
// view toward the stage, away from the seats) and keeps a leader line to its
// block, so it never lands on a neighbouring block. Inward (toward the stage,
// the open pit and walkway) is tried at each distance too, and a place whose
// leader line would cross another letter is skipped.

import { useFrame } from "@react-three/fiber";
import { type RefObject, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { blockSeatCount, rowFloorHeight, rowRadius } from "@/engine/generators/amphitheater";
import type { BlockConfig, VenueConfig } from "@/engine/types";
import styles from "./SeatScene.module.css";

/** Free space kept between two visible label badges, in px. */
const LABEL_GAP = 4;
/**
 * Places a main label may move to when its own spot is taken, in label steps
 * [along the outward direction, sideways] (first free wins; negative = inward).
 * Mostly straight out or in, nearest first, so a moved label stays in line
 * with its own block.
 */
const CANDIDATES: [number, number][] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [2, 0],
  [-2, 0],
  [1.2, 0.8],
  [1.2, -0.8],
  [3, 0],
  [2.2, 1],
  [2.2, -1],
];

type Rect = { x0: number; y0: number; x1: number; y1: number };

/** Whether the segment (ax, ay)–(bx, by) passes through the rectangle (Liang–Barsky clipping). */
function segmentHitsRect(ax: number, ay: number, bx: number, by: number, r: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const edges: [number, number][] = [
    [-dx, ax - r.x0],
    [dx, r.x1 - ax],
    [-dy, ay - r.y0],
    [dy, r.y1 - ay],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

/** Main lettered blocks (A–H, K–P) as opposed to the small named ones. */
function isMain(b: BlockConfig): boolean {
  return b.label.length === 1;
}

/** Height of the label anchor above the block's middle row floor, in meters. */
const ANCHOR_UP = 1;
/** Edge anchor (block view): distance in front of the first row and height above its floor, in meters. */
const EDGE_IN_FRONT = 0.9;
const EDGE_UP = 0.4;

/** Shared between the DOM labels and the in-Canvas tracker. */
export interface LabelStore {
  els: (HTMLButtonElement | null)[];
  /** Thin leader lines from a moved label back to its block. */
  lines: (HTMLDivElement | null)[];
  /** Last written state per label, to skip unchanged DOM writes. */
  last: { x: number; y: number; shown: boolean; line: string }[];
  /** Cached sizes in px (measured once): button (touch area) and visible badge. */
  sizes: { w: number; h: number; bw: number; bh: number }[];
  /** Overlays that labels must not hide under: the top bar and the small corner button (phones). */
  top: HTMLElement | null;
  corner: HTMLElement | null;
}

export function createLabelStore(): LabelStore {
  return { els: [], lines: [], last: [], sizes: [], top: null, corner: null };
}

/** Anchor point of a block: middle row, center angle, a little above the floor. */
function anchorOf(b: BlockConfig): THREE.Vector3 {
  const mid = Math.floor(b.rows / 2);
  const r = rowRadius(b, mid);
  return new THREE.Vector3(r * Math.sin(b.centerAngle), rowFloorHeight(b, mid) + ANCHOR_UP, r * Math.cos(b.centerAngle));
}

/** Front edge of a block (toward the stage) at its center angle, a little above the floor. */
function edgeAnchorOf(b: BlockConfig): THREE.Vector3 {
  const r = rowRadius(b, 0) - EDGE_IN_FRONT;
  return new THREE.Vector3(r * Math.sin(b.centerAngle), rowFloorHeight(b, 0) + EDGE_UP, r * Math.cos(b.centerAngle));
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
  /** Block in focus (block view): its letter is marked as current. */
  activeId: string | null;
  name: (b: BlockConfig) => string;
  onPick: (blockId: string) => void;
}

/** The buttons themselves (outside the Canvas). Positions are set by LabelTracker. */
export function BlockLabelButtons({ blocks, store, visible, activeId, name, onPick }: DomProps) {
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
          className={b.id === activeId ? `${styles.label} ${styles.labelActive}` : styles.label}
          aria-label={b.id === activeId ? `${name(b)}, şu an bu blok` : `${name(b)}, yaklaş`}
          aria-current={b.id === activeId ? "true" : undefined}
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
export function LabelTracker({
  blocks,
  store: storeRef,
  enabled,
  edge,
}: {
  blocks: BlockConfig[];
  store: RefObject<LabelStore>;
  enabled: boolean;
  /** Block view: anchor at the block's front edge and move labels toward the stage. */
  edge: boolean;
}) {
  const centers = useMemo(() => blocks.map(anchorOf), [blocks]);
  const edges = useMemo(() => blocks.map(edgeAnchorOf), [blocks]);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const pivot = useMemo(() => new THREE.Vector3(), []);

  useLayoutEffect(() => {
    storeRef.current.last = blocks.map(() => ({ x: NaN, y: NaN, shown: false, line: "" }));
  }, [blocks, storeRef]);

  useFrame(({ camera, size }) => {
    if (!enabled) return;
    const store = storeRef.current;
    // Usable area: below the top bar, clear of the corner button.
    const minY = store.top ? store.top.offsetHeight : 0;
    const maxY = size.height;
    const placed: Rect[] = [];
    const c = store.corner;
    // offsetWidth is 0 while the button is not displayed (wide screens).
    if (c && c.offsetWidth > 0) placed.push({ x0: c.offsetLeft, y0: c.offsetTop, x1: c.offsetLeft + c.offsetWidth, y1: c.offsetTop + c.offsetHeight });
    const anchors = edge ? edges : centers;
    anchors.forEach((a, i) => {
      const el = store.els[i];
      const last = store.last[i];
      if (!el || !last) return;
      // Arc center at the anchor's height, on screen: "outward" points away from it.
      pivot.set(0, a.y, 0).project(camera);
      const px = ((pivot.x + 1) / 2) * size.width;
      const py = ((1 - pivot.y) / 2) * size.height;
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
      const fits = (r: Rect) =>
        r.x0 >= 0 && r.y0 >= minY && r.x1 <= size.width && r.y1 <= maxY && !placed.some((p) => r.x0 < p.x1 && r.x1 > p.x0 && r.y0 < p.y1 && r.y1 > p.y0);
      // A moved label's leader line must not run through another letter.
      // (A letter covering the anchor itself, which is why this one moves, cannot be avoided and is ignored.)
      const covers = (p: Rect) => ax > p.x0 && ax < p.x1 && ay > p.y0 && ay < p.y1;
      const lineFree = (x: number, y: number) => (x === ax && y === ay) || !placed.some((p) => !covers(p) && segmentHitsRect(ax, ay, x, y, p));
      // Main blocks may move a little (with a leader line) to find room; the
      // small named blocks only show at their own spot.
      const step = bh + 2 * LABEL_GAP + 2;
      // Unit vector away from the arc center (toward it in the block view, i.e. toward the stage).
      let ox = ax - px;
      let oy = ay - py;
      const len = Math.hypot(ox, oy);
      if (len < 1 || pivot.z > 1) {
        ox = 0;
        oy = -1;
      } else {
        const sign = edge ? -1 : 1;
        ox = (sign * ox) / len;
        oy = (sign * oy) / len;
      }
      const offsets = isMain(blocks[i])
        ? CANDIDATES.map(([out, side]) => [Math.round((out * ox - side * oy) * step), Math.round((out * oy + side * ox) * step)])
        : [[0, 0]];
      let x = ax;
      let y = ay;
      let free = false;
      if (tmp.z < 1) {
        for (const [dx, dy] of offsets) {
          const r = rectAt(ax + dx, ay + dy);
          if (fits(r) && lineFree(ax + dx, ay + dy)) {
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
