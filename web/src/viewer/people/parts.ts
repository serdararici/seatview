// The detailed parts by name, as plain arrays that a worker can hand over.
// A name is "<part>:<numbers>:<lod>", e.g. "hair:1:3:0:fine". Pure math.

import { HAIR } from "@/engine/people/body";
import { figureMesh, type FigurePart } from "./figure";
import { hairMesh } from "./hair";
import { coverMesh, drapeMesh, faceMesh, garmentMesh, KIND, legsMesh, limbsMesh, type Lod, type Mesh, wrapMesh } from "./shapes";

export interface PartData {
  attributes: Record<string, { array: Float32Array | Int8Array | Uint8Array; size: number; normalized: boolean }>;
  index: Uint32Array;
}

export const partName = {
  garment: (top: number, build: number, pose: number, lod: Lod) => `garment:${top}:${build}:${pose}:${lod}`,
  legs: (build: number, lod: Lod) => `legs:${build}:${lod}`,
  /** Only short sleeves change the bare skin. */
  limbs: (top: number, pose: number, lod: Lod) => `limbs:${top === 0 ? 0 : 1}:${pose}:${lod}`,
  /** Ears are left out under a headscarf; bald and shaved heads bring their own scalp. */
  face: (male: boolean, version: number, hairStyle: number, lod: Lod) => {
    const scalp = hairStyle === HAIR.bald || hairStyle === HAIR.shaved;
    return `face:${male ? 1 : 0}:${scalp ? version : version % 3}:${scalp || hairStyle === HAIR.scarf ? hairStyle : HAIR.short}:${lod}`;
  },
  /** `hood`: long hair that lies on a hood. */
  hair: (style: number, version: number, lod: Lod, hood = false) => `hair:${style}:${version}:${hood && style === HAIR.long ? 1 : 0}:${lod}`,
  cover: (style: number, version: number, lod: Lod) => `cover:${style}:${style === HAIR.scarf ? version % 3 : 0}:${lod}`,
  /** The part of a headscarf that lies on the shoulders, over the clothes. */
  drape: (top: number, build: number, version: number, lod: Lod) => `drape:${top}:${build}:${version % 3}:${lod}`,
  wrap: (lod: Lod) => `wrap:${lod}`,
  /** Part of a performer (figure.ts). */
  figure: (part: FigurePart) => `figure:${part}`,
};

export function buildPart(name: string): PartData {
  const bits = name.split(":");
  const lod = bits.at(-1) as Lod;
  const [a, b, c] = bits.slice(1, -1).map(Number);
  switch (bits[0]) {
    case "figure": {
      const part = bits[1] as FigurePart;
      const m = figureMesh(part);
      return part === "bare" || part === "hand" || part === "neck" ? skin(m) : cloth(m, KIND.plain);
    }
    case "garment":
      return cloth(garmentMesh(a, b, c, lod), a);
    case "legs":
      return cloth(legsMesh(a, lod), KIND.trousers);
    case "cover":
      return cloth(coverMesh(a, b, lod), a === HAIR.scarf ? KIND.veil : KIND.plain);
    case "drape":
      return cloth(drapeMesh(a, b, c, lod), KIND.drape);
    case "wrap":
      return cloth(wrapMesh(lod), KIND.scarf);
    case "limbs":
      return skin(limbsMesh(a, b, lod));
    case "face":
      return skin(faceMesh(a === 1, b, c, lod));
    default: {
      const h = hairMesh(a, b, lod, c === 1);
      return {
        attributes: {
          position: { array: h.position, size: 3, normalized: false },
          normal: small(h.normal),
          flow: small(h.flow),
          uv: { array: h.uv, size: 2, normalized: false },
          tone: { array: h.tone, size: 2, normalized: false },
        },
        index: h.index,
      };
    }
  }
}

function skin(m: Mesh): PartData {
  // Color in 8 bits; 1.25 is the brightest value (see COLOR_RANGE in materials.ts).
  const color = new Uint8Array((m.color.length / 3) * 4);
  for (let i = 0; i < m.color.length / 3; i++) for (let k = 0; k < 3; k++) color[i * 4 + k] = Math.round(Math.min(1, Math.max(0, m.color[i * 3 + k] / 1.25)) * 255);
  // The fourth value: how much hair covers the skin (heads), or the kind of cloth.
  m.hair?.forEach((v, i) => (color[i * 4 + 3] = Math.round(v * 255)));
  return {
    attributes: { position: { array: m.position, size: 3, normalized: false }, normal: small(m.normal), shade: { array: color, size: 4, normalized: true } },
    index: m.index,
  };
}

function cloth(m: Mesh, kind: number): PartData {
  const p = skin(m);
  const shade = p.attributes.shade.array as Uint8Array;
  // The fourth value carries the kind of cloth.
  for (let i = 3; i < shade.length; i += 4) shade[i] = kind * 16 + 8;
  return p;
}

/** Directions in 8 bits (four values, so vertices stay aligned). */
function small(v: Float32Array) {
  const array = new Int8Array((v.length / 3) * 4);
  for (let i = 0; i < v.length / 3; i++) for (let k = 0; k < 3; k++) array[i * 4 + k] = Math.round(v[i * 3 + k] * 127);
  return { array, size: 4, normalized: true };
}
