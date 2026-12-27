// Procedural textures drawn on a canvas at runtime. No image files, no
// downloaded assets: every pattern here is generated from code.

import * as THREE from "three";
import { rng } from "@/engine/layout/scenery";

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function toTexture(c: HTMLCanvasElement, repeat = true, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Rough rubble stone (for the stage back wall), as a grey multiplier: the
 * material color tints it. One tile ≈ 4 m.
 */
export function roughStoneTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 512);
  const r = rng(5);
  // Mortar, then irregular rubble stones of varying size and grey-beige tone.
  g.fillStyle = "#a8a39a";
  g.fillRect(0, 0, 512, 512);
  // Many small stones with low contrast: reads as rubble stone from a distance.
  for (let i = 0; i < 900; i++) {
    const w = 14 + r() * 34;
    const h = 10 + r() * 22;
    const x = r() * 512;
    const y = r() * 512;
    const shade = 200 + r() * 34;
    g.fillStyle = `rgb(${shade},${shade - 4},${shade - 12})`;
    g.beginPath();
    // A rough polygon instead of a rectangle: no brick look.
    const n = 6;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const px = x + Math.cos(a) * (w / 2) * (0.75 + r() * 0.3);
      const py = y + Math.sin(a) * (h / 2) * (0.75 + r() * 0.3);
      if (k === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.fill();
  }
  speckle(g, 512, 512, r, 12000, 0.12);
  return toTexture(c);
}

/** Fine stone grain for terraces and paving (a near-white multiplier). One tile ≈ 2 m. */
export function stoneGrainTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  const r = rng(9);
  g.fillStyle = "#f2f2f2";
  g.fillRect(0, 0, 256, 256);
  speckle(g, 256, 256, r, 5000, 0.12);
  return toTexture(c);
}

/**
 * Paving joints: a thin dark line along two edges of a transparent tile, used
 * as an alpha map so a tiled surface reads as slabs. One tile = one slab.
 */
export function pavingJointsTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  g.clearRect(0, 0, 128, 128);
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, 128, 3);
  g.fillRect(0, 0, 3, 128);
  return toTexture(c, true, false);
}

/** Pale ribbed metal sheet for the stage roof: vertical ribs, near-white multiplier. */
export function roofRibTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 16);
  for (let x = 0; x < 128; x++) {
    // One rib every 16 px: a bright crest and a dark valley.
    const phase = (x % 16) / 16;
    const v = 215 + 40 * Math.cos(phase * Math.PI * 2);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(x, 0, 1, 16);
  }
  return toTexture(c);
}

/**
 * Abstract LED screen content: soft colored light blobs and scan lines. No
 * logos, text or people — just stage-show color.
 */
export function screenTexture(seed: number): THREE.CanvasTexture {
  const [c, g] = canvas(256, 150);
  const r = rng(seed);
  g.fillStyle = "#0a0716";
  g.fillRect(0, 0, 256, 150);
  const hues = [320, 220, 280, 30];
  for (let i = 0; i < 6; i++) {
    const x = r() * 256;
    const y = r() * 150;
    const rad = 40 + r() * 70;
    const grad = g.createRadialGradient(x, y, 0, x, y, rad);
    const hue = hues[i % hues.length];
    grad.addColorStop(0, `hsla(${hue}, 90%, 62%, 0.9)`);
    grad.addColorStop(1, `hsla(${hue}, 90%, 40%, 0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 150);
  }
  g.fillStyle = "rgba(0,0,0,0.18)";
  for (let y = 0; y < 150; y += 3) g.fillRect(0, y, 256, 1);
  return toTexture(c, false);
}

/** Columns and rows of the row-number atlas. */
export const NUMBER_ATLAS_GRID: [number, number] = [8, 4];

/**
 * Painted row numbers 1..32 in an 8 × 4 atlas (tile index = number − 1), red
 * paint on transparent stone, used as a decal on top of the aisle end blocks.
 */
export function rowNumberAtlas(paint: string): THREE.CanvasTexture {
  const [cols, rows] = NUMBER_ATLAS_GRID;
  const tile = 64;
  const [c, g] = canvas(cols * tile, rows * tile);
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = paint;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "bold 40px system-ui, sans-serif";
  for (let n = 1; n <= cols * rows; n++) {
    const i = n - 1;
    const x = (i % cols) * tile + tile / 2;
    const y = Math.floor(i / cols) * tile + tile / 2;
    g.fillText(String(n), x, y + 2);
  }
  const t = toTexture(c, false);
  t.flipY = false;
  return t;
}

/** Sprinkles small light/dark dots to break up flat colors. */
function speckle(g: CanvasRenderingContext2D, w: number, h: number, r: () => number, n: number, alpha: number) {
  for (let i = 0; i < n; i++) {
    const v = r() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${alpha * r()})`;
    g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
}
