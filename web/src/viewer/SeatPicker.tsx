"use client";

// Pointer → seat: casts a ray from the camera through the pointer and asks the
// engine (engine/pick.ts) which seat or seated person it reaches first, with
// roof, columns, walls, booth and screens in the way. Runs on the canvas
// element itself, so overlay buttons (block letters, bar, card) keep their
// own clicks. Renders nothing.
//
// - Hover (mouse only): reported when the seat under the pointer changes,
//   at most once per frame.
// - Click / tap: a press that moved less than the tolerance (8 px mouse,
//   12 px touch or pen) counts as a click; more is a drag (orbit, look around).

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { type PickScene, pickSeat } from "@/engine/pick";

/** Pointer travel (px) up to which a press still counts as a click. */
export const CLICK_TOLERANCE = { mouse: 8, touch: 12 } as const;

/** Seat index at a screen position (CSS px), or null. */
type PickAt = (clientX: number, clientY: number) => number | null;

declare global {
  interface Window {
    __seatviewPickAt?: PickAt;
  }
}

interface Props {
  scene: PickScene;
  /** Seat to ignore (the viewer's own seat in the seat view). */
  ignore: number | null;
  onHover: (index: number | null, x: number, y: number) => void;
  onPick: (index: number) => void;
}

export default function SeatPicker({ scene, ignore, onHover, onPick }: Props) {
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);
  const latest = useRef({ scene, ignore, onHover, onPick, camera });
  useEffect(() => {
    latest.current = { scene, ignore, onHover, onPick, camera };
  });
  // Last mouse position waiting for a hover test (tested in the next frame).
  const pendingHover = useRef<{ x: number; y: number } | null>(null);
  const pickAtRef = useRef<PickAt | null>(null);
  const lastHover = useRef<number | null>(null);

  useEffect(() => {
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let press: { x: number; y: number; id: number; type: string } | null = null;

    const pickAt: PickAt = (clientX, clientY) => {
      const { scene: sc, ignore: ig, camera: cam } = latest.current;
      const r = dom.getBoundingClientRect();
      ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
      // Uses the camera's projection, view offset (bottom sheet shift) included.
      ray.setFromCamera(ndc, cam);
      const o = ray.ray.origin;
      const d = ray.ray.direction;
      return pickSeat(sc, [o.x, o.y, o.z], [d.x, d.y, d.z], ig)?.seatIndex ?? null;
    };
    pickAtRef.current = pickAt;
    // Exposed for the browser checks (PickProbe), same path as a real click.
    window.__seatviewPickAt = pickAt;

    const down = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      press = { x: e.clientX, y: e.clientY, id: e.pointerId, type: e.pointerType };
    };
    const up = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.id) return;
      const tol = press.type === "mouse" ? CLICK_TOLERANCE.mouse : CLICK_TOLERANCE.touch;
      const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y);
      press = null;
      if (moved > tol || (e.pointerType === "mouse" && e.button !== 0)) return;
      const i = pickAt(e.clientX, e.clientY);
      if (i !== null) latest.current.onPick(i);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      pendingHover.current = { x: e.clientX, y: e.clientY };
    };
    const leave = () => {
      pendingHover.current = null;
      if (lastHover.current !== null) {
        lastHover.current = null;
        latest.current.onHover(null, 0, 0);
      }
    };
    const cancel = () => {
      press = null;
    };
    dom.addEventListener("pointerdown", down);
    dom.addEventListener("pointerup", up);
    dom.addEventListener("pointercancel", cancel);
    dom.addEventListener("pointermove", move);
    dom.addEventListener("pointerleave", leave);
    return () => {
      dom.removeEventListener("pointerdown", down);
      dom.removeEventListener("pointerup", up);
      dom.removeEventListener("pointercancel", cancel);
      dom.removeEventListener("pointermove", move);
      dom.removeEventListener("pointerleave", leave);
      document.body.style.cursor = "";
      delete window.__seatviewPickAt;
    };
  }, [dom]);

  // Hover: one ray per frame at most, only when the mouse moved.
  useFrame(() => {
    const h = pendingHover.current;
    if (!h) return;
    pendingHover.current = null;
    const i = pickAtRef.current?.(h.x, h.y) ?? null;
    document.body.style.cursor = i === null ? "" : "pointer";
    lastHover.current = i;
    latest.current.onHover(i, h.x, h.y);
  });

  return null;
}
