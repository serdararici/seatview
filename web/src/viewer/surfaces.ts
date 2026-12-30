"use client";

// Real surface textures (CC0, see public/textures/SOURCES.md): color, normal
// and roughness maps, loaded once and shared. Weak devices do not load them.

import { useEffect, useState } from "react";
import * as THREE from "three";

export type SurfaceName = "steps" | "concrete" | "wall" | "roof" | "wood";

export interface SurfaceMaps {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

/** The images wait for the first picture of the scene (plain stand-ins until then). */
let openGate = () => {};
const gate = new Promise<void>((open) => (openGate = open));

/** Starts loading the images (for the rest of the visit); resolves when those asked for so far are here or have failed. */
export async function releaseSurfaces(): Promise<void> {
  openGate();
  await Promise.allSettled(loaded.values());
}

const loaded = new Map<SurfaceName, Promise<SurfaceMaps>>();

function load(name: SurfaceName): Promise<SurfaceMaps> {
  let p = loaded.get(name);
  if (!p) {
    const loader = new THREE.TextureLoader();
    p = gate.then(() => Promise.all(["color", "normal", "rough"].map((m) => loader.loadAsync(`/textures/${name}-${m}.webp`)))).then(([map, normalMap, roughnessMap]) => {
      map.colorSpace = THREE.SRGBColorSpace;
      for (const t of [map, normalMap, roughnessMap]) {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = 8;
      }
      return { map, normalMap, roughnessMap };
    });
    // A failed download leaves the plain colors in place and may be tried again later.
    p.catch(() => loaded.delete(name));
    loaded.set(name, p);
  }
  return p;
}

/**
 * One-pixel stand-ins until the images arrive. With them a material has all
 * its maps from the start, so it does not need a second shader later.
 */
let standIns: SurfaceMaps | null = null;
function placeholder(): SurfaceMaps {
  if (!standIns) {
    const pixel = (r: number, g: number, b: number) => {
      const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
      t.needsUpdate = true;
      return t;
    };
    standIns = { map: pixel(190, 190, 190), normalMap: pixel(128, 128, 255), roughnessMap: pixel(230, 230, 230) };
    standIns.map.colorSpace = THREE.SRGBColorSpace;
  }
  return standIns;
}

/**
 * Maps of a surface for geometry whose UVs are in meters, one tile per
 * `meters`; plain stand-ins while loading or if that failed, null when
 * `enabled` is off.
 */
export function useSurface(name: SurfaceName, meters: number, enabled: boolean): SurfaceMaps | null {
  const [maps, setMaps] = useState<SurfaceMaps | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let mine: SurfaceMaps | null = null;
    load(name)
      .then((base) => {
        if (!live) return;
        // Clones share the image (one GPU upload) but have their own scale.
        const scaled = (t: THREE.Texture) => {
          const c = t.clone();
          c.repeat.set(1 / meters, 1 / meters);
          return c;
        };
        mine = { map: scaled(base.map), normalMap: scaled(base.normalMap), roughnessMap: scaled(base.roughnessMap) };
        setMaps(mine);
      })
      .catch(() => {});
    return () => {
      live = false;
      setMaps(null);
      if (mine) Object.values(mine).forEach((t: THREE.Texture) => t.dispose());
    };
  }, [name, meters, enabled]);
  return enabled ? (maps ?? placeholder()) : null;
}

/** Puts loaded maps on (or takes them off) a material that was built by hand. */
export function applySurface(m: THREE.MeshStandardMaterial, maps: SurfaceMaps | null) {
  m.map = maps?.map ?? null;
  m.normalMap = maps?.normalMap ?? null;
  m.roughnessMap = maps?.roughnessMap ?? null;
  m.needsUpdate = true;
}

/** Turns the 0..1 UVs of a box geometry into meters on every face. */
export function boxUvMeters(g: THREE.BoxGeometry): THREE.BoxGeometry {
  const { width, height, depth } = g.parameters;
  const uv = g.getAttribute("uv");
  // Face order of BoxGeometry: ±x, ±y, ±z, four vertices each.
  const size = [
    [depth, height],
    [width, depth],
    [width, height],
  ];
  for (let i = 0; i < uv.count; i++) {
    const [u, v] = size[Math.floor(i / 8)];
    uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  }
  return g;
}
