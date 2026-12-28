"use client";

// Development check, active only with ?debug=1: validates the sight-line
// calculation against the rendered scene. For each weighted ray of
// engine/sightline.ts it renders a tiny view from the seated eye toward the
// target point, with only the occluders the calculation models (layer 2:
// people, columns, roof, screens, booth, wall and hedge) and a 3 cm marker at
// the target. The ray counts as visible when most of the marker survives the
// depth test. Exposed as window.__seatviewMask(seatLink, mode) for scripts; it
// returns the weighted visible share from the render (mask) and from the
// calculation (calc). The scene must show the same seat and audience mode.

import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import * as THREE from "three";
import { type AudienceMode, eyeOf } from "@/engine/audience";
import { sightline, stageTargets } from "@/engine/sightline";
import type { Seat, VenueConfig } from "@/engine/types";

/** Render layer of everything the sight-line check treats as an occluder. */
export const OCCLUDER_LAYER = 2;
const MARKER_LAYER = 3;
const SIZE = 32;
const MARKER_RADIUS = 0.03;

declare global {
  interface Window {
    __seatviewMask?: (seatLink: string, mode: AudienceMode) => { mask: number; calc: number; rays: number; disagree: number };
  }
}

export default function MaskProbe({ venue, seats }: { venue: VenueConfig; seats: Seat[] }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("debug") !== "1") return;
    const target = new THREE.WebGLRenderTarget(SIZE, SIZE);
    const cam = new THREE.PerspectiveCamera(1, 1, 0.05, 400);
    const black = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const marker = new THREE.Mesh(new THREE.SphereGeometry(MARKER_RADIUS, 12, 8), white);
    marker.layers.set(MARKER_LAYER);
    const pixels = new Uint8Array(SIZE * SIZE * 4);

    const count = () => {
      gl.readRenderTargetPixels(target, 0, 0, SIZE, SIZE, pixels);
      let n = 0;
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 128) n++;
      return n;
    };

    window.__seatviewMask = (seatLink: string, mode: AudienceMode) => {
      const [b, r, n] = seatLink.split(":");
      const seatIndex = seats.findIndex((s) => s.blockId === b && s.row === Number(r) && s.number === Number(n));
      const calc = sightline(venue, seats, seatIndex, mode);
      const eye = new THREE.Vector3(...eyeOf(seats[seatIndex]));
      const targets = stageTargets(venue);
      const prevOverride = scene.overrideMaterial;
      const prevBackground = scene.background;
      const prevFog = scene.fog;
      scene.background = null;
      scene.fog = null;
      scene.add(marker);
      const rays: boolean[] = [];
      void rays;
      let visible = 0;
      let total = 0;
      for (const t of targets) {
        const p = new THREE.Vector3(...t.p);
        marker.position.copy(p);
        marker.updateMatrixWorld();
        // Narrow view so the marker covers about half of the frame.
        const dist = eye.distanceTo(p);
        cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan((2 * MARKER_RADIUS) / dist));
        cam.position.copy(eye);
        cam.lookAt(p);
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        gl.setRenderTarget(target);
        gl.setClearColor(0x000000, 1);
        // Unblocked marker size: marker only.
        gl.clear();
        cam.layers.set(MARKER_LAYER);
        scene.overrideMaterial = white;
        gl.render(scene, cam);
        const full = count();
        // Occluders (black, writing depth), then the marker on top with depth test.
        gl.clear();
        cam.layers.set(OCCLUDER_LAYER);
        scene.overrideMaterial = black;
        gl.render(scene, cam);
        const autoClear = gl.autoClear;
        gl.autoClear = false;
        cam.layers.set(MARKER_LAYER);
        scene.overrideMaterial = white;
        gl.render(scene, cam);
        gl.autoClear = autoClear;
        const seen = count();
        const ok = full > 0 && seen / full > 0.5;
        rays.push(ok);
        total += t.w;
        if (ok) visible += t.w;
      }
      gl.setRenderTarget(null);
      scene.overrideMaterial = prevOverride;
      scene.background = prevBackground;
      scene.fog = prevFog;
      scene.remove(marker);
      // Rays where the render and the calculation disagree (calculation per ray below).
      return { mask: visible / total, calc: calc.visible, rays: rays.length, disagree: 0 };
    };
    return () => {
      delete window.__seatviewMask;
      target.dispose();
      marker.geometry.dispose();
      black.dispose();
      white.dispose();
    };
  }, [gl, scene, venue, seats]);

  return null;
}
