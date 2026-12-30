"use client";

// Development aid, active only with `?capture=1`: hands the clock and the
// camera to a script (scripts/render-images.mjs), so pictures and videos are
// rendered frame by frame at exact times. Renders nothing.

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import type * as THREE from "three";
import type { Vec3 } from "@/engine/types";

export interface Shot {
  position: Vec3;
  target: Vec3;
  /** Vertical field of view in degrees. */
  fov: number;
  /** Moves the picture, as shares of its width and height (+x right, +y up). */
  shift: [number, number];
}

declare global {
  interface Window {
    /** Draws one frame at scene time `t` (seconds), from `shot` or the page's own camera; returns the camera position. */
    __seatviewCapture?: (t: number, shot?: Shot) => Vec3;
    /** Everything is on stage, trees and city included. */
    __seatviewComplete?: boolean;
  }
}

export function captureRequested(): boolean {
  return new URLSearchParams(window.location.search).get("capture") === "1";
}

/** Must come after the camera rig: its frame callback has the last word on the camera. */
export default function CaptureProbe() {
  const advance = useThree((s) => s.advance);
  const get = useThree((s) => s.get);
  const shot = useRef<Shot | null>(null);

  useEffect(() => {
    if (!captureRequested()) return;
    window.__seatviewCapture = (t, s) => {
      shot.current = s ?? null;
      advance(t);
      return get().camera.position.toArray();
    };
    return () => {
      delete window.__seatviewCapture;
    };
  }, [advance, get]);

  useFrame(({ camera, size }) => {
    const s = shot.current;
    if (!s) return;
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = s.fov;
    cam.position.set(...s.position);
    cam.lookAt(...s.target);
    cam.setViewOffset(size.width, size.height, -s.shift[0] * size.width, s.shift[1] * size.height, size.width, size.height);
  });

  return null;
}
