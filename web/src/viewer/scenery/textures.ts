// Procedural textures drawn on a canvas at runtime (no image files). The real
// surface textures of stone, concrete, metal and wood are in ../surfaces.ts;
// the stone and rib patterns here stand in for them on weak devices.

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

/** A cluster of leaves on a transparent card (near-white greens: the tree color tints it). */
export function leafTexture(): THREE.DataTexture {
  const S = 256;
  const [, g] = canvas(S, S);
  const r = rng(77);
  g.clearRect(0, 0, S, S);
  for (let i = 0; i < 240; i++) {
    // Denser in the middle, loose at the edge.
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * S * 0.43;
    const len = 22 + r() * 17;
    const shade = 120 + (i / 240) * 90 + r() * 45; // later leaves lie on top and catch more light
    g.save();
    g.translate(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d);
    g.rotate(a + (r() - 0.5) * 2.4);
    g.fillStyle = `rgb(${shade * 0.94},${shade},${shade * 0.82})`;
    g.beginPath();
    g.moveTo(-len / 2, 0);
    g.quadraticCurveTo(0, -len * 0.36, len / 2, 0);
    g.quadraticCurveTo(0, len * 0.36, -len / 2, 0);
    g.fill();
    g.strokeStyle = `rgba(40,50,30,0.25)`;
    g.beginPath();
    g.moveTo(-len / 2, 0);
    g.lineTo(len / 2, 0);
    g.stroke();
    g.restore();
  }
  // Fill the transparent pixels with leaf color, so small mip levels do not get dark edges.
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3] < 8) {
      img.data[i] = 150;
      img.data[i + 1] = 165;
      img.data[i + 2] = 130;
    }
  }
  const t = new THREE.DataTexture(new Uint8Array(img.data.buffer), S, S);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Soft round glow (white, fading out) for lamp halos and haze. */
export function glowTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.18, "rgba(255,255,255,0.42)");
  grad.addColorStop(0.5, "rgba(255,255,255,0.1)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return toTexture(c, false);
}

/** Lamp light on a wall: a bright scallop under each lamp, darker between. One tile = one lamp. */
export function wallWashTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  g.fillStyle = "#2a2a2a";
  g.fillRect(0, 0, 128, 128);
  const grad = g.createRadialGradient(64, 6, 0, 64, 20, 100);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.45, "#9a9a9a");
  grad.addColorStop(1, "rgba(42,42,42,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return toTexture(c);
}

/** Columns and rows of the number atlas. */
export const NUMBER_ATLAS_GRID: [number, number] = [8, 8];

/**
 * Painted numbers 1..64 in an 8 × 8 atlas (tile index = number − 1) on
 * transparent ground: red row numbers on the aisle end blocks, white seat
 * numbers on the seat backs.
 */
export function numberAtlas(paint: string): THREE.CanvasTexture {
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
  // Paint worn off in small chips.
  const r = rng(3);
  g.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 5000; i++) g.fillRect(r() * c.width, r() * c.height, 1 + r() * 1.6, 1 + r() * 1.6);
  const t = toTexture(c, false);
  t.flipY = false;
  return t;
}

/** Lets each instance of a unit quad show its own atlas tile (instanced attribute `aTile`). */
export function atlasTiles(material: THREE.MeshStandardMaterial): void {
  const [cols, rows] = NUMBER_ATLAS_GRID;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float aTile;").replace(
      "#include <uv_vertex>",
      // Map the quad's 0..1 uv into the tile of this instance. The atlas is not
      // flipped (row 0 at the top), so v is mirrored.
      `#include <uv_vertex>
      vMapUv = (vec2(uv.x, 1.0 - uv.y) + vec2(mod(aTile, ${cols}.0), floor(aTile / ${cols}.0))) / vec2(${cols}.0, ${rows}.0);`,
    );
  };
}

/** Sprinkles small light/dark dots to break up flat colors. */
function speckle(g: CanvasRenderingContext2D, w: number, h: number, r: () => number, n: number, alpha: number) {
  for (let i = 0; i < n; i++) {
    const v = r() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${alpha * r()})`;
    g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
}
