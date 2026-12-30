// What one person near the viewer is made of: the names of the parts
// (parts.ts), the material each one gets and its color.

import * as THREE from "three";
import { HAIR, type PersonLook, type Placement, TOP } from "@/engine/people/body";
import { crowdPalette } from "@/theme";
import { partName } from "./parts";
import type { Lod } from "./shapes";

const color = new THREE.Color();

export interface SeatedPerson {
  /** Id of the caller, e.g. the seat index. */
  id: number;
  look: PersonLook;
  place: Placement;
  /** Which version of the hair, 0..HAIR_VERSIONS-1; neighbors should differ (engine/people/variety.ts). */
  version: number;
}

const fract = (x: number) => x - Math.floor(x);
/** A steady random number per person, 0..1. */
export const chance = (id: number, k: number) => fract(Math.sin(id * 7.13 + k * 3.7) * 4371.3);

/** Color of what a person wears on the head. */
export function headColor({ look: p, version }: SeatedPerson): THREE.Color {
  if (p.hairStyle === HAIR.scarf) return color.set(crowdPalette.scarves[(p.clothes + version) % crowdPalette.scarves.length]);
  if (p.hairStyle === HAIR.cap) return color.set(crowdPalette.caps[(p.clothes + version) % crowdPalette.caps.length]);
  return hairColor(p.hair, version);
}
/** Neighbors with the same hair color still differ a little in shade. */
function hairColor(hair: number, version: number): THREE.Color {
  return color.set(crowdPalette.hair[hair]).multiplyScalar([1, 0.78, 1.3, 0.9, 1.14][version % 5]);
}
export const topColor = (p: SeatedPerson) => color.set(crowdPalette.clothes[p.look.clothes]).multiplyScalar(0.75 + 0.5 * chance(p.id, 0));
export const trouserColor = (p: SeatedPerson) => color.set(crowdPalette.trousers[p.look.clothes % crowdPalette.trousers.length]);
export const skinColor = (p: SeatedPerson) => color.set(crowdPalette.skin[p.look.skin]);
export type Layer = "cloth" | "skin" | "hair";
export type Group = "legs" | "body" | "head";

/** Skin carries the shade of the hair (0..1) as its `seed`, cloth a random number. */
const HAIR_SHADES = crowdPalette.hair.length;

/** Everything a person is made of up close: part, material, group and color. */
export function piecesOf(p: SeatedPerson, lod: Lod): { name: string; layer: Layer; group: Group; tint: THREE.Color; seed: number }[] {
  const { look } = p;
  const seed = chance(p.id, 4);
  const piece = (name: string, layer: Layer, group: Group, tint: THREE.Color, s = seed) => ({ name, layer, group, tint: tint.clone(), seed: s });
  const scarf = look.hairStyle === HAIR.scarf;
  // Under a headscarf a hood would only be a lump, so a plain sweater is drawn.
  const top = scarf && look.top === TOP.hoodie ? TOP.knit : look.top;
  // Shaved and thinning hair is painted on the scalp in the color of the hair (shaved: always a dark shadow).
  const scalp = ((look.hairStyle === HAIR.shaved ? 1 : look.hair) + 0.5) / HAIR_SHADES;
  const out = [
    piece(partName.garment(top, look.build, look.pose, lod), "cloth", "body", topColor(p)),
    piece(partName.legs(look.build, lod), "cloth", "legs", trouserColor(p)),
    piece(partName.limbs(look.top, look.pose, lod), "skin", "body", skinColor(p), scalp),
    piece(partName.face(look.male && !scarf, p.version, look.hairStyle, lod), "skin", "head", skinColor(p), scalp),
  ];
  if (scarf || look.hairStyle === HAIR.cap) out.push(piece(partName.cover(look.hairStyle, p.version, lod), "cloth", "head", headColor(p)));
  if (scarf) out.push(piece(partName.drape(top, look.build, p.version, lod), "cloth", "body", headColor(p)));
  if (!scarf && look.hairStyle !== HAIR.shaved) out.push(piece(partName.hair(look.hairStyle, p.version, lod, top === TOP.hoodie), "hair", "head", hairColor(look.hair, p.version), 1));
  if (look.wrap) out.push(piece(partName.wrap(lod), "cloth", "body", color.set(crowdPalette.scarves[(look.clothes + 3) % crowdPalette.scarves.length])));
  return out;
}
