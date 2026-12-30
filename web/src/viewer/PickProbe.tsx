"use client";

// Development check, active only with ?debug=1: compares the seat the picker
// returns (engine/pick.ts via SeatPicker) with the seat actually visible at a
// pixel. It renders the real scene once into an ID image: every seat shell and
// every seated person in a color that encodes their seat (instances carry
// `userData.seatOf`, seat index per instance), everything else black (it still hides what is behind
// it), see-through effects left out. Then, for random pixels, it reads the ID
// and asks the picker at the same pixel.
//
//   window.__seatviewPickCheck(points, seed) → { points, hits, match, near, examples }
// "hits" counts points where the image or the picker shows a seat; "match"
// those where both agree; "near" those where the picked seat is within one
// pixel of the point in the ID image (edge pixels). Pixels of the user's own
// seat (`ignore`, which the picker looks through) are skipped.

import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import * as THREE from "three";

interface CheckResult {
  points: number;
  hits: number;
  match: number;
  near: number;
  examples: { x: number; y: number; truth: number | null; pick: number | null }[];
}

declare global {
  interface Window {
    /** Seat index drawn at each canvas point (CSS px), or null. */
    __seatviewVisible?: (points: [number, number][]) => (number | null)[];
    __seatviewPickCheck?: (points: number, seed: number) => CheckResult;
  }
}

/** ID of the user's own seat in the image. */
const OWN = 0xffffff;

export default function PickProbe({ ignore }: { ignore: number | null }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("debug") !== "1") return;

    /** Renders the ID image of the current view: seat index (or null) per pixel. */
    const renderIds = () => {
      const size = gl.getSize(new THREE.Vector2());
      const w = Math.round(size.x);
      const h = Math.round(size.y);
      const target = new THREE.WebGLRenderTarget(w, h);
      const idMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false, side: THREE.DoubleSide });
      const black = new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false, fog: false, side: THREE.DoubleSide });

      // Swap materials (and instance colors) for the ID render; remember everything to restore.
      const undo: (() => void)[] = [];
      const hiddenBy = (o: THREE.Object3D) => {
        for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.userData.noProbe) return true;
        return false;
      };
      scene.traverse((o) => {
        const anyO = o as THREE.Mesh & THREE.InstancedMesh;
        if ((o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite) {
          const v = o.visible;
          o.visible = false;
          undo.push(() => (o.visible = v));
          return;
        }
        if (!anyO.isMesh) return;
        const mat = anyO.material as THREE.Material;
        const v = o.visible;
        if (hiddenBy(o) || (mat && mat.transparent && !mat.depthWrite)) {
          o.visible = false;
          undo.push(() => (o.visible = v));
          return;
        }
        const seatOf = o.userData.seatOf as number[] | undefined;
        if (anyO.isInstancedMesh && seatOf) {
          const prevColor = anyO.instanceColor;
          const ids = new Float32Array(anyO.count * 3);
          for (let i = 0; i < anyO.count; i++) {
            const id = seatOf[i] === ignore ? OWN : seatOf[i] + 1;
            ids[i * 3] = (id & 255) / 255;
            ids[i * 3 + 1] = ((id >> 8) & 255) / 255;
            ids[i * 3 + 2] = ((id >> 16) & 255) / 255;
          }
          anyO.instanceColor = new THREE.InstancedBufferAttribute(ids, 3);
          anyO.material = idMat;
          undo.push(() => {
            anyO.instanceColor = prevColor;
            anyO.material = mat;
          });
        } else if ((o as THREE.BatchedMesh).isBatchedMesh && seatOf) {
          // Detailed people: the colors live in a texture, one per part of a person.
          const batch = o as THREE.BatchedMesh;
          const prev = seatOf.map((_, i) => batch.getColorAt(i, new THREE.Vector4()) as THREE.Vector4);
          seatOf.forEach((seat, i) => {
            const id = seat === ignore ? OWN : seat + 1;
            batch.setColorAt(i, new THREE.Vector4((id & 255) / 255, ((id >> 8) & 255) / 255, ((id >> 16) & 255) / 255, 1));
          });
          batch.material = idMat;
          undo.push(() => {
            prev.forEach((c, i) => batch.setColorAt(i, c));
            batch.material = mat;
          });
        } else {
          anyO.material = black;
          undo.push(() => (anyO.material = mat));
        }
      });
      const prevBg = scene.background;
      const prevFog = scene.fog;
      scene.background = null;
      scene.fog = null;
      const prevRatio = gl.getPixelRatio();
      gl.setRenderTarget(target);
      gl.setClearColor(0x000000, 1);
      gl.clear();
      gl.render(scene, camera);
      const pixels = new Uint8Array(w * h * 4);
      gl.readRenderTargetPixels(target, 0, 0, w, h, pixels);
      gl.setRenderTarget(null);
      gl.setPixelRatio(prevRatio);
      scene.background = prevBg;
      scene.fog = prevFog;
      undo.reverse().forEach((f) => f());
      target.dispose();
      idMat.dispose();
      black.dispose();

      const idAt = (x: number, y: number): number | null => {
        const k = ((h - 1 - y) * w + x) * 4;
        const id = pixels[k] | (pixels[k + 1] << 8) | (pixels[k + 2] << 16);
        return id === 0 ? null : id - 1;
      };
      return { w, h, idAt };
    };

    window.__seatviewVisible = (points) => {
      const { w, h, idAt } = renderIds();
      return points.map(([x, y]) => (x >= 0 && y >= 0 && x < w && y < h ? idAt(Math.floor(x), Math.floor(y)) : null));
    };

    window.__seatviewPickCheck = (n, seed) => {
      const { w, h, idAt } = renderIds();
      const canvas = gl.domElement;
      const rect = canvas.getBoundingClientRect();
      // Small deterministic random generator (mulberry32).
      let a = seed >>> 0;
      const rand = () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const out: CheckResult = { points: 0, hits: 0, match: 0, near: 0, examples: [] };
      // Draw points until n of them show a seat in the image or in the picker.
      for (let tries = 0; out.hits < n && tries < n * 40; tries++) {
        const x = Math.floor(rand() * w);
        const y = Math.floor(rand() * h);
        const truth = idAt(x, y);
        if (truth === OWN - 1) continue;
        const pick = window.__seatviewPickAt?.(rect.left + x + 0.5, rect.top + y + 0.5) ?? null;
        out.points++;
        if (truth === null && pick === null) continue;
        out.hits++;
        if (truth === pick) {
          out.match++;
          out.near++;
          continue;
        }
        let close = false;
        for (let dy = -1; dy <= 1 && !close; dy++)
          for (let dx = -1; dx <= 1 && !close; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < w && yy < h && idAt(xx, yy) === pick) close = true;
          }
        if (close) out.near++;
        else if (out.examples.length < 12) out.examples.push({ x, y, truth, pick });
      }
      return out;
    };
    return () => {
      delete window.__seatviewPickCheck;
      delete window.__seatviewVisible;
    };
  }, [gl, scene, camera, ignore]);

  return null;
}
