// Simple meshes of a seated person for everyone who is not close to the
// viewer, all built from the shared body model (engine/people/body.ts) at
// average build and with the hands in the lap.
//
// - mid: smooth surfaces (field.ts) with a cut hairline. Also stands in for
//   the detailed people (parts.ts) until those are built.
// - far: the plain solids, coarsely.
// - low / nearLow: for weak devices, no heavier than a few boxes / solids.
// Geometry is cached: it never depends on the venue.

import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type BodyPart, bodyPrimitives, HAIR, HEAD_CENTER, plainShape, type Primitive } from "@/engine/people/body";
import { crowdPalette } from "@/theme";
import { blend, boundsOf, ellipsoid, type Field, meshField, noise3, primitiveField } from "./field";

export type Detail = "mid" | "nearLow" | "far" | "low";
/** Drawn separately because each has its own color or movement; "skin" = neck and hands, "head" = hair and headwear. */
export type PersonPart = "clothes" | "trousers" | "skin" | "face" | "head";

/** Grid cell per part, m, for the smooth surfaces. */
const CELLS: Partial<Record<Detail, Record<PersonPart, number>>> = {
  mid: { clothes: 0.05, trousers: 0.075, skin: 0.03, face: 0.024, head: 0.024 },
};
/** Tessellation of the plain solids: capsule cap and radial segments, sphere width and height segments. */
const SEGMENTS = {
  nearLow: { cap: 1, radial: 6, sw: 8, sh: 5 },
  far: { cap: 1, radial: 5, sw: 6, sh: 4 },
  low: { cap: 1, radial: 4, sw: 4, sh: 3 },
};

const [, HY] = HEAD_CENTER;
const cache = new Map<string, THREE.BufferGeometry | null>();

/** Geometry of one part in the person's local frame; shared, do not dispose. */
export function personPart(part: PersonPart, hairStyle: number, detail: Detail): THREE.BufferGeometry | null {
  const key = `${part}-${part === "head" ? hairStyle : 0}-${detail}`;
  if (!cache.has(key)) cache.set(key, build(part, hairStyle, detail));
  return cache.get(key)!;
}

/** Whole body in one geometry (positions and normals), e.g. for the outline. */
export function personGeometry(hairStyle: number): THREE.BufferGeometry {
  const parts = (["clothes", "trousers", "skin", "face", "head"] as PersonPart[]).map((p) => personPart(p, hairStyle, "mid"));
  const plain = parts.map((g) => {
    const c = g!.clone();
    c.deleteAttribute("color");
    return c;
  });
  const merged = mergeGeometries(plain)!;
  plain.forEach((g) => g.dispose());
  return merged;
}

function build(part: PersonPart, style: number, detail: Detail): THREE.BufferGeometry | null {
  const all = bodyPrimitives(plainShape(style)).filter((p) => (part === "face" ? p.group === "head" : part !== "skin" || p.group !== "head"));
  const names: BodyPart[] = part === "head" ? ["hair", "cover"] : part === "face" ? ["skin"] : [part];
  const geos: THREE.BufferGeometry[] = [];
  for (const name of names) {
    const prims = all.filter((p) => p.part === name);
    if (prims.length === 0) continue;
    const cell = CELLS[detail]?.[part];
    const g = cell ? smooth(name, prims, style, cell) : solids(prims, detail as keyof typeof SEGMENTS);
    if (!g) continue;
    // Hair under a cap keeps a dark hair color; the instance color belongs to the cap.
    const under = style === HAIR.cap && name === "hair";
    const c = new THREE.Color(under ? crowdPalette.underCap : "#ffffff");
    const n = g.getAttribute("position").count;
    g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
    geos.push(g);
  }
  if (geos.length === 0) return null;
  const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos)!;
  if (geos.length > 1) geos.forEach((g) => g.dispose());
  merged.computeBoundingSphere();
  return merged;
}

/** Smooth surface of one body part with its details. */
function smooth(part: BodyPart, prims: Primitive[], style: number, cell: number): THREE.BufferGeometry {
  const base = blend(prims.map(primitiveField), part === "hair" || part === "cover" ? 0.022 : part === "skin" ? 0.016 : 0.045);
  let f: Field = base;
  if (part === "hair") {
    f = hairField(base, style);
  } else if (part === "cover") {
    f = style === HAIR.scarf ? scarfField(base) : capField(base);
  }
  const m = meshField(f, boundsOf(prims, cell * 2 + 0.012), cell);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(m.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(m.normal, 3));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  return g;
}

/** Hair: strands and an uneven outline, cut open at the face and the ears, ragged at the neck. */
function hairField(base: Field, style: number): Field {
  const face = ellipsoid(0, HY - 0.036, 0.092, 0.079, 0.088, 0.078);
  const ears = [-1, 1].map((s) => ellipsoid(s * 0.094, HY - 0.022, 0.004, 0.03, 0.034, 0.026));
  const long = style === HAIR.long;
  const covers = long || style === HAIR.bob || style === HAIR.curly;
  const loose = style === HAIR.short ? 1 : long ? 1.15 : 0.45;
  return (x, y, z) => {
    let d = base(x, y, z);
    // Strands: noise stretched along the fall of the hair; locks: larger waves.
    const fall = y * (long ? 9 : 22);
    d += noise3(x * 58, fall, z * 58) * 0.0026 * loose;
    if (style === HAIR.buzz || style === HAIR.bald) {
      d = Math.max(d, -(face(x, y, z) + noise3(x * 90, y * 90, z * 90) * 0.002), HY - 0.085 - y);
      // Balding: hair only around the back and the sides, bare skin above.
      return style === HAIR.bald ? Math.max(d, y - (HY + 0.03 + noise3(x * 60, 2, z * 60) * 0.006)) : d;
    }
    const jag = noise3(x * 85, y * 30, z * 85) * 0.006;
    d = Math.max(d, -(face(x, y, z) + jag));
    if (!covers) {
      for (const e of ears) d = Math.max(d, -(e(x, y, z) + jag * 0.5));
      // Neckline: ends unevenly on the neck. The ponytail (behind) hangs free.
      if (z > -0.1) d = Math.max(d, HY - 0.092 + jag * 1.6 - y);
    } else if (long) {
      const tips = noise3(x * 45, 3, z * 45) * 0.022;
      d = Math.max(d, HEAD_CENTER[1] - 0.185 + tips - y);
    }
    return d;
  };
}

/** Headscarf: open at the face. */
function scarfField(base: Field): Field {
  const face = ellipsoid(0, HY - 0.03, 0.1, 0.066, 0.088, 0.075);
  return (x, y, z) => {
    const d = base(x, y, z);
    return Math.max(d, -face(x, y, z));
  };
}

/** Cap: the crown ends in a level edge above the ears, the visor stays. */
function capField(base: Field): Field {
  return (x, y, z) => Math.max(base(x, y, z), z < 0.09 ? HY + 0.012 + z * 0.12 - y : -1);
}

/** The plain solids of the model, merged and smooth shaded. */
function solids(prims: Primitive[], detail: keyof typeof SEGMENTS): THREE.BufferGeometry | null {
  // Weak devices, far: one solid per part and no legs (the rows hide them). Far: those marked for it.
  if (detail === "low" && prims[0].part === "trousers") return null;
  const used = detail === "nearLow" ? prims.filter((p) => p.r > 0.03) : detail === "far" ? prims.filter((p) => p.far) : prims.filter((p) => p.far).slice(0, 1);
  if (used.length === 0) return null;
  const geos = used.map((p) => {
    const g = solid(p, detail);
    g.deleteAttribute("uv");
    const m = mergeVertices(g, 1e-5); // shared vertices → smooth normals
    g.dispose();
    m.computeVertexNormals();
    return m;
  });
  const merged = mergeGeometries(geos)!;
  geos.forEach((g) => g.dispose());
  return merged;
}

function solid(p: Primitive, detail: keyof typeof SEGMENTS): THREE.BufferGeometry {
  const seg = SEGMENTS[detail];
  const s = p.scale ?? [1, 1, 1];
  let g: THREE.BufferGeometry;
  if (p.kind === "sphere") {
    g = detail === "low" ? new THREE.OctahedronGeometry(p.r) : new THREE.SphereGeometry(p.r, seg.sw, seg.sh);
    g.translate(p.c[0] / s[0], p.c[1] / s[1], p.c[2] / s[2]);
  } else {
    // The ray test divides by the scale, so build the capsule in scaled space and scale it back.
    const a = new THREE.Vector3(p.a[0] / s[0], p.a[1] / s[1], p.a[2] / s[2]);
    const b = new THREE.Vector3(p.b[0] / s[0], p.b[1] / s[1], p.b[2] / s[2]);
    const axis = b.clone().sub(a);
    // Low: a four-sided prism with the capsule's radius and full length (end caps included).
    g =
      detail === "low"
        ? new THREE.CylinderGeometry(p.r, p.r, axis.length() + 2 * p.r, 4, 1)
        : new THREE.CapsuleGeometry(p.r, axis.length(), seg.cap, seg.radial);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  }
  g.scale(s[0], s[1], s[2]);
  return g;
}
