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

/** Free space kept between two labels, in px. */
const LABEL_GAP = 6;
/** Height of the label anchor above the block's middle row floor, in meters. */
const ANCHOR_UP = 1;

/** Shared between the DOM labels and the in-Canvas tracker. */
export interface LabelStore {
  els: (HTMLButtonElement | null)[];
  /** Last written state per label, to skip unchanged DOM writes. */
  last: { x: number; y: number; shown: boolean }[];
  /** Cached label sizes in px (measured once). */
  sizes: { w: number; h: number }[];
  /** Overlay bars that labels must not hide under (top bar, bottom hint). */
  top: HTMLElement | null;
  bottom: HTMLElement | null;
}

export function createLabelStore(): LabelStore {
  return { els: [], last: [], sizes: [], top: null, bottom: null };
}

/** Anchor point of a block: middle row, center angle, a little above the floor. */
function anchorOf(b: BlockConfig): THREE.Vector3 {
  const mid = Math.floor(b.rows / 2);
  const r = rowRadius(b, mid);
  return new THREE.Vector3(r * Math.sin(b.centerAngle), rowFloorHeight(b, mid) + ANCHOR_UP, r * Math.cos(b.centerAngle));
}

/** Blocks sorted for placement: more seats first (they win overlaps). */
export function labelOrder(venue: VenueConfig): BlockConfig[] {
  return [...venue.blocks].sort((a, b) => blockSeatCount(b) - blockSeatCount(a));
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
          {b.label}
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
    storeRef.current.last = blocks.map(() => ({ x: NaN, y: NaN, shown: false }));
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
      const x = Math.round(((tmp.x + 1) / 2) * size.width);
      const y = Math.round(((1 - tmp.y) / 2) * size.height);
      let sz = store.sizes[i];
      if (!sz || sz.w === 0) sz = store.sizes[i] = { w: el.offsetWidth, h: el.offsetHeight };
      const { w, h } = sz;
      const rect = { x0: x - w / 2 - LABEL_GAP, y0: y - h / 2 - LABEL_GAP, x1: x + w / 2 + LABEL_GAP, y1: y + h / 2 + LABEL_GAP };
      const onScreen = tmp.z < 1 && rect.x0 >= 0 && rect.y0 >= minY && rect.x1 <= size.width && rect.y1 <= maxY;
      const free = onScreen && !placed.some((p) => rect.x0 < p.x1 && rect.x1 > p.x0 && rect.y0 < p.y1 && rect.y1 > p.y0);
      if (free) placed.push(rect);
      if (free !== last.shown) {
        el.style.visibility = free ? "visible" : "hidden";
        last.shown = free;
      }
      if (free && (x !== last.x || y !== last.y)) {
        el.style.transform = `translate(${x - w / 2}px, ${y - h / 2}px)`;
        last.x = x;
        last.y = y;
      }
    });
  });

  return null;
}
