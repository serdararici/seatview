"use client";

// Development aid, active only with `?debug=1` in the URL: exposes the camera
// and renderer stats on `window.__seatview` so scripts (web/scripts/) can
// measure camera moves, draw calls and triangles, and `window.__seatviewPoint`
// to find a seat or a seated person's head on screen (for real clicks in
// browser tests). Renders nothing.

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { type Person, seatedTop } from "@/engine/audience";
import type { Seat } from "@/engine/types";
import { parseSeatLink } from "./navigation";

interface DebugFrame {
  t: number;
  dt: number;
  pos: [number, number, number];
}

declare global {
  interface Window {
    __seatview?: {
      frames: DebugFrame[];
      calls: number;
      triangles: number;
      geometries: number;
      textures: number;
      quality: string;
    };
    /** Index of a seat link in the seat list (-1 if unknown). */
    __seatviewIndex?: (link: string) => number;
    /** Screen position (CSS px) of a seat's pan or of the head of the person in it ("<block>:<row>:<number>"), or null. */
    __seatviewPoint?: (link: string, part: "seat" | "head") => [number, number] | null;
  }
}

export default function DebugProbe({ quality, seats, people }: { quality: string; seats: Seat[]; people: Person[] }) {
  const enabled = useRef(false);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const latest = useRef({ camera, size, seats, people });
  useEffect(() => {
    latest.current = { camera, size, seats, people };
  });

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("debug") !== "1") return;
    const indexOf = (link: string) => parseSeatLink(link, latest.current.seats) ?? -1;
    window.__seatviewIndex = indexOf;
    window.__seatviewPoint = (link, part) => {
      const { camera: cam, size: sz, seats: all, people: ps } = latest.current;
      const i = indexOf(link);
      if (i === -1) return null;
      const s = all[i];
      const p = ps.find((x) => x.seatIndex === i);
      if (part === "head" && !p) return null;
      // Seat pan at 0.45 m; head: 8 cm below the top of the head.
      const up = part === "head" && p ? seatedTop(p) - 0.08 : 0.45;
      const v = new THREE.Vector3(s.position[0], s.position[1] + up, s.position[2]).project(cam);
      if (v.z > 1) return null;
      return [((v.x + 1) / 2) * sz.width, ((1 - v.y) / 2) * sz.height];
    };
  }, []);

  useEffect(() => {
    enabled.current = new URLSearchParams(window.location.search).get("debug") === "1";
    if (enabled.current) {
      window.__seatview = { frames: [], calls: 0, triangles: 0, geometries: 0, textures: 0, quality };
      // Finished camera moves (CameraRig appends: kind, duration, frames with movement).
      window.__seatviewMoves ??= [];
    }
  }, [quality]);

  useFrame((state, dt) => {
    const d = window.__seatview;
    if (!enabled.current || !d) return;
    const gl = state.gl;
    // Count every render pass of a frame (post-processing renders several
    // times per frame); the counters are reset once per frame below.
    gl.info.autoReset = false;
    const p = state.camera.position;
    d.frames.push({ t: performance.now(), dt, pos: [p.x, p.y, p.z] });
    if (d.frames.length > 2000) d.frames.shift();
    // Totals of the previous frame (all passes), then start counting this one.
    d.calls = gl.info.render.calls;
    d.triangles = gl.info.render.triangles;
    d.geometries = gl.info.memory.geometries;
    d.textures = gl.info.memory.textures;
    gl.info.reset();
  });

  return null;
}
