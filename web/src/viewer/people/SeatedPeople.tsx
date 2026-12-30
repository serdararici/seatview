"use client";

// Seated people anywhere: rows of a theater, a cinema, a train car. Knows
// nothing about the place; the caller says who sits where (Placement of
// engine/people/body.ts) and which points the viewer looks from.
//
// Levels of detail by distance to those points (`focus`):
// - detailed (`radius.near`): real hair, garments, faces and postures, with a
//   very small idle movement. Built in a worker after `detailed` is set; until
//   a person is ready the mid model stands in.
// - mid (`radius.mid`), far: simple instanced models (plain.ts).
// Weak devices ("low") only get the simple models.

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { HAIR, HAIR_STYLES, NECK, type PersonLook, phoneOf, type Placement } from "@/engine/people/body";
import type { Vec3 } from "@/engine/types";
import { crowdPalette, type LightMode, scenePalettes } from "@/theme";
import { compileQuietly } from "../compile";
import type { Quality } from "../quality";
import { withStageGlow } from "../stageGlow";
import { HAIR_VARIANTS } from "./hair";
import { partGeometry, prepareParts } from "./library";
import { peopleMaterials } from "./materials";
import { partName } from "./parts";
import { type Detail, personPart } from "./plain";
import type { Lod } from "./shapes";

export interface SeatedPerson {
  /** Id of the caller, e.g. the seat index. */
  id: number;
  look: PersonLook;
  place: Placement;
  /** Which version of the hair, 0..HAIR_VERSIONS-1; neighbors should differ (engine/people/variety.ts). */
  version: number;
}

export const HAIR_VERSIONS = HAIR_VARIANTS;

/** People this close to the viewer get the finest meshes, m. */
const FINE_RADIUS = 1.75;

const NECK_BACK = new THREE.Matrix4().makeTranslation(-NECK[0], -NECK[1], -NECK[2]);
const euler = new THREE.Euler();
const turn = new THREE.Matrix4();
const color = new THREE.Color();

/** World matrices of the three body groups (same order of turns as engine/people/body.ts). */
function groupMatrices(pl: Placement, out: { legs: THREE.Matrix4; body: THREE.Matrix4; head: THREE.Matrix4 }, lean = 0, yaw = 0, nod = 0) {
  out.legs.makeRotationY(pl.yaw).scale(scaleOf(pl.scale)).setPosition(...pl.origin);
  out.body.makeRotationFromEuler(euler.set(pl.lean + lean, pl.yaw, 0, "YXZ")).scale(scaleOf(pl.scale)).setPosition(...pl.origin);
  turn.makeRotationFromEuler(euler.set(pl.head[1] + nod, pl.head[0] + yaw, pl.head[2], "YXZ")).setPosition(...NECK);
  out.head.copy(out.body).multiply(turn).multiply(NECK_BACK);
}
const scaleVector = new THREE.Vector3();
const scaleOf = (s: number) => scaleVector.setScalar(s);
const newMatrices = () => ({ legs: new THREE.Matrix4(), body: new THREE.Matrix4(), head: new THREE.Matrix4() });

const fract = (x: number) => x - Math.floor(x);
/** A steady random number per person, 0..1. */
const chance = (id: number, k: number) => fract(Math.sin(id * 7.13 + k * 3.7) * 4371.3);

/** Color of what a person wears on the head. */
function headColor({ look: p, version }: SeatedPerson): THREE.Color {
  if (p.hairStyle === HAIR.scarf) return color.set(crowdPalette.scarves[(p.clothes + version) % crowdPalette.scarves.length]);
  if (p.hairStyle === HAIR.cap) return color.set(crowdPalette.caps[(p.clothes + version) % crowdPalette.caps.length]);
  return hairColor(p.hair, version);
}
/** Neighbors with the same hair color still differ a little in shade. */
function hairColor(hair: number, version: number): THREE.Color {
  return color.set(crowdPalette.hair[hair]).multiplyScalar([1, 0.78, 1.3, 0.9, 1.14][version % 5]);
}
const topColor = (p: SeatedPerson) => color.set(crowdPalette.clothes[p.look.clothes]).multiplyScalar(0.75 + 0.5 * chance(p.id, 0));
const trouserColor = (p: SeatedPerson) => color.set(crowdPalette.trousers[p.look.clothes % crowdPalette.trousers.length]);
const skinColor = (p: SeatedPerson) => color.set(crowdPalette.skin[p.look.skin]);
/** Width of the simple models for slim, average and broad people. */
const BUILD_WIDTH = [0.92, 1, 1.07];

/** Builds and fills the instanced meshes of one simple level. */
function buildSimple(people: SeatedPerson[], detail: Detail): THREE.InstancedMesh[] {
  if (people.length === 0) return [];
  const matrices = people.map((p) => {
    const m = newMatrices();
    groupMatrices(p.place, m);
    return m;
  });
  const wide = matrices.map((m, i) => m.body.clone().scale(new THREE.Vector3(BUILD_WIDTH[people[i].look.build], 1, 1)));
  const out: THREE.InstancedMesh[] = [];
  const add = (geometry: THREE.BufferGeometry | null, material: THREE.MeshStandardMaterial, who: number[], at: (i: number) => THREE.Matrix4, tint: (p: SeatedPerson) => THREE.Color) => {
    if (!geometry || who.length === 0) {
      material.dispose();
      return;
    }
    const m = new THREE.InstancedMesh(geometry, material, who.length);
    who.forEach((i, k) => {
      m.setMatrixAt(k, at(i));
      m.setColorAt(k, tint(people[i]));
    });
    // Seat of each instance: lets the pick check (viewer/PickProbe) tell which seat a pixel belongs to.
    m.userData.seatOf = who.map((i) => people[i].id);
    m.computeBoundingSphere();
    // The mask check (sight-line validation) renders people on layer 2 only.
    m.layers.enable(2);
    out.push(m);
  };
  const mat = (kind: "cloth" | "skin" | "hair", roughness: number) => withStageGlow(new THREE.MeshStandardMaterial({ roughness, metalness: 0, vertexColors: true }), kind, detail === "mid");
  const everyone = people.map((_, i) => i);
  add(personPart("clothes", 0, detail), mat("cloth", 0.92), everyone, (i) => wide[i], topColor);
  add(personPart("trousers", 0, detail), mat("cloth", 0.92), everyone, (i) => matrices[i].legs, trouserColor);
  add(personPart("skin", 0, detail), mat("skin", 0.75), everyone, (i) => matrices[i].body, skinColor);
  add(personPart("face", 0, detail), mat("skin", 0.75), everyone, (i) => matrices[i].head, skinColor);
  // Weak devices: fewer head shapes, so no more draw calls than needed.
  const shapeOf = ({ look: { hairStyle: s } }: SeatedPerson) => {
    const falls = s === HAIR.long || s === HAIR.bob;
    if (detail === "low") return falls ? HAIR.long : HAIR.short;
    if (detail === "nearLow") return falls ? HAIR.long : s === HAIR.scarf || s === HAIR.cap ? s : HAIR.short;
    return s === HAIR.bald ? HAIR.buzz : s;
  };
  for (const style of HAIR_STYLES) {
    const who = everyone.filter((i) => shapeOf(people[i]) === style);
    add(personPart("head", style, detail), style === HAIR.scarf || style === HAIR.cap ? mat("cloth", 0.95) : mat("hair", 0.74), who, (i) => matrices[i].head, headColor);
  }
  return out;
}

/** Phones in the hands, one small quad each; the screens are lit in the evening. */
function buildPhones(people: SeatedPerson[], mode: LightMode): THREE.InstancedMesh | null {
  const who = people.filter((p) => phoneOf(p.look.pose));
  if (who.length === 0) return null;
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateY(Math.PI); // the screen looks back at the person
  const m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: mode === "evening" ? scenePalettes.evening.phone : "#1a1d22", side: THREE.DoubleSide }), who.length);
  const at = newMatrices();
  const local = new THREE.Matrix4();
  who.forEach((p, k) => {
    const phone = phoneOf(p.look.pose)!;
    groupMatrices(p.place, at);
    local.makeRotationX(-phone.tilt).scale(new THREE.Vector3(phone.w, phone.h, 1)).setPosition(...phone.c);
    m.setMatrixAt(k, at.body.clone().multiply(local));
    m.setColorAt(k, color.setScalar(0.4 + 0.5 * chance(p.id, 9)));
  });
  m.computeBoundingSphere();
  m.userData.noProbe = true; // not part of the pickable body
  return m;
}

// --- Detailed people ---------------------------------------------------------

type Layer = "cloth" | "skin" | "hair";
type Group = "legs" | "body" | "head";

/** Everything a person is made of up close: part, material, group and color. */
function piecesOf(p: SeatedPerson, lod: Lod): { name: string; layer: Layer; group: Group; tint: THREE.Color; seed: number }[] {
  const { look } = p;
  const seed = chance(p.id, 4);
  const piece = (name: string, layer: Layer, group: Group, tint: THREE.Color, s = seed) => ({ name, layer, group, tint: tint.clone(), seed: s });
  const out = [
    piece(partName.garment(look.top, look.build, look.pose, lod), "cloth", "body", topColor(p)),
    piece(partName.legs(look.build, lod), "cloth", "legs", trouserColor(p)),
    piece(partName.limbs(look.top, look.pose, lod), "skin", "body", skinColor(p)),
    piece(partName.face(look.male && look.hairStyle !== HAIR.scarf, p.version, look.hairStyle !== HAIR.scarf, lod), "skin", "head", skinColor(p)),
  ];
  const covered = look.hairStyle === HAIR.scarf || look.hairStyle === HAIR.cap;
  if (covered) out.push(piece(partName.cover(look.hairStyle, p.version, lod), "cloth", "head", headColor(p)));
  if (look.hairStyle !== HAIR.scarf) out.push(piece(partName.hair(look.hairStyle, p.version, lod), "hair", "head", hairColor(look.hair, p.version)));
  if (look.wrap) out.push(piece(partName.wrap(lod), "cloth", "body", color.set(crowdPalette.scarves[(look.clothes + 3) % crowdPalette.scarves.length])));
  return out;
}

/** The parts still missing for some people, by name. */
function partNames(people: { person: SeatedPerson; lod: Lod }[]): string[] {
  return people.flatMap(({ person, lod }) => piecesOf(person, lod).map((x) => x.name));
}

/** Detailed people as three batches (cloth, skin, hair): one draw call each, people out of sight are skipped. */
class Crowd {
  readonly group = new THREE.Group();
  readonly members: Map<number, SeatedPerson>;
  private readonly batches: THREE.BatchedMesh[] = [];
  private readonly slots: { person: SeatedPerson; parts: { batch: THREE.BatchedMesh; at: number; group: Group }[] }[] = [];
  private readonly m = newMatrices();

  constructor(people: { person: SeatedPerson; lod: Lod }[]) {
    this.members = new Map(people.map(({ person }) => [person.id, person]));
    const pieces = people.map(({ person, lod }) => ({ person, list: piecesOf(person, lod) }));
    const materials = peopleMaterials();
    const make = (layer: Layer) => {
      const own = pieces.flatMap((p) => p.list).filter((x) => x.layer === layer);
      if (own.length === 0) return null;
      const names = [...new Set(own.map((x) => x.name))];
      let vertices = 0;
      let indexes = 0;
      for (const n of names) {
        const g = partGeometry(n);
        vertices += g.getAttribute("position").count;
        indexes += g.index!.count;
      }
      const batch = new THREE.BatchedMesh(own.length, vertices, indexes, materials[layer]);
      const ids = new Map(names.map((n) => [n, batch.addGeometry(partGeometry(n))]));
      batch.userData.seatOf = [];
      batch.layers.enable(2);
      batch.frustumCulled = false; // each person is tested instead
      this.batches.push(batch);
      this.group.add(batch);
      return { batch, ids };
    };
    const layers = { cloth: make("cloth"), skin: make("skin"), hair: make("hair") };
    const rgba = new THREE.Vector4();
    for (const { person, list } of pieces) {
      this.slots.push({
        person,
        parts: list.map((x) => {
          const { batch, ids } = layers[x.layer]!;
          const at = batch.addInstance(ids.get(x.name)!);
          batch.setColorAt(at, rgba.set(x.tint.r, x.tint.g, x.tint.b, x.layer === "cloth" ? x.seed : 1));
          batch.userData.seatOf[at] = person.id;
          return { batch, at, group: x.group };
        }),
      });
    }
    this.move(null);
  }

  /** Shows only the people for whom `keep` is true. */
  show(keep: (id: number) => boolean) {
    for (const { person, parts } of this.slots) for (const { batch, at } of parts) batch.setVisibleAt(at, keep(person.id));
  }

  /** Breathing and small turns of the head at time `t` (seconds); null = at rest. A few millimeters. */
  move(t: number | null) {
    for (const { person, parts } of this.slots) {
      let lean = 0;
      let yaw = 0;
      let nod = 0;
      if (t !== null && !person.look.wrap) {
        const a = chance(person.id, 1) * 6.28;
        const pace = 0.8 + 0.5 * chance(person.id, 2);
        lean = Math.sin(t * 1.5 * pace + a) * 0.0028;
        yaw = (Math.sin(t * 0.37 * pace + a * 3) + Math.sin(t * 0.61 * pace + a)) * 0.014;
        // Some follow the beat.
        nod = Math.sin(t * 0.5 * pace + a * 2) * 0.008 + (chance(person.id, 3) < 0.35 ? Math.sin(t * 5.6 + a * 0.15) * 0.008 : 0);
      }
      groupMatrices(person.place, this.m, lean, yaw, nod);
      for (const { batch, at, group } of parts) batch.setMatrixAt(at, this.m[group]);
    }
  }

  dispose() {
    for (const b of this.batches) b.dispose();
  }
}

declare global {
  interface Window {
    /** The detailed people around the current seat are on screen (for scripts). */
    __seatviewPeople?: boolean;
  }
}

interface Props {
  people: SeatedPerson[];
  /** World points the viewer looks from (or is moving to). */
  focus: Vec3[];
  radius: { near: number; mid: number };
  quality: Quality;
  mode: LightMode;
  /** Build the detailed people now (the scene is running). */
  detailed: boolean;
  /** Post-processing is on (for compiling shaders ahead). */
  buffered: boolean;
  /** Idle movement; also off when the system asks for reduced motion. */
  animate: boolean;
}

export default function SeatedPeople({ people, focus, radius, quality, mode, detailed, buffered, animate }: Props) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const low = quality === "low";
  const focusKey = focus.map((f) => f.join(",")).join(";");

  // Horizontal distance to the nearest viewpoint.
  const distance = useMemo(() => {
    const points = focusKey ? focusKey.split(";").map((k) => k.split(",").map(Number)) : [];
    return new Map(people.map((p) => [p.id, points.reduce((d, [x, , z]) => Math.min(d, Math.hypot(p.place.origin[0] - x, p.place.origin[2] - z)), Infinity)]));
  }, [people, focusKey]);

  const close = useMemo(
    () => (low ? [] : people.filter((p) => distance.get(p.id)! <= radius.near).map((person) => ({ person, lod: (distance.get(person.id)! <= FINE_RADIUS && quality === "high" ? "fine" : "plain") as Lod }))),
    [people, distance, radius.near, low, quality],
  );

  // The detailed crowd on screen: the last one that was ready.
  const [crowd, setCrowd] = useState<Crowd | null>(null);
  const started = useRef(false);
  useEffect(() => {
    window.__seatviewPeople = false;
    if (!detailed) return;
    if (close.length === 0) {
      window.__seatviewPeople = true;
      return;
    }
    let live = true;
    (async () => {
      // At the start the heads right in front come first: they fill the picture.
      const first = started.current ? [] : close.filter((c) => c.lod === "fine");
      for (const group of first.length > 0 && first.length < close.length ? [first, close] : [close]) {
        await prepareParts(partNames(group), true);
        if (!live) return;
        const next = new Crowd(group);
        await compileQuietly(gl, next.group, camera, scene, buffered);
        if (!live) return next.dispose();
        started.current = true;
        setCrowd(next);
      }
      window.__seatviewPeople = true;
    })();
    return () => {
      live = false;
    };
  }, [close, detailed, buffered, gl, scene, camera]);
  useEffect(() => () => crowd?.dispose(), [crowd]);

  // Heads of hair are the slowest to build: prepare them while nothing else is asked for.
  useEffect(() => {
    if (!detailed || low) return;
    const lods: Lod[] = quality === "high" ? ["fine", "plain"] : ["plain"];
    prepareParts(
      lods.flatMap((lod) => HAIR_STYLES.filter((s) => s !== HAIR.scarf).flatMap((s) => Array.from({ length: HAIR_VERSIONS }, (_, v) => partName.hair(s, v, lod)))),
      false,
    );
  }, [detailed, low, quality]);

  // Who the detailed crowd shows: only people who are still there and look the same.
  const shown = useMemo(() => {
    const ids = new Set<number>();
    if (!crowd || low) return ids;
    for (const p of people) {
      const m = crowd.members.get(p.id);
      if (m && m.version === p.version && sameLook(m.look, p.look)) ids.add(p.id);
    }
    return ids;
  }, [crowd, people, low]);
  useLayoutEffect(() => crowd?.show((id) => shown.has(id)), [crowd, shown]);

  const simple = useMemo(() => {
    const near: SeatedPerson[] = [];
    const mid: SeatedPerson[] = [];
    const far: SeatedPerson[] = [];
    for (const p of people) {
      if (shown.has(p.id)) continue;
      const d = distance.get(p.id)!;
      if (d <= radius.near) near.push(p);
      else if (d <= radius.mid) mid.push(p);
      else far.push(p);
    }
    return low ? [...buildSimple(near, "nearLow"), ...buildSimple([...mid, ...far], "low")] : [...buildSimple([...near, ...mid], "mid"), ...buildSimple(far, "far")];
  }, [people, shown, distance, radius.near, radius.mid, low]);
  const phones = useMemo(() => (low ? null : buildPhones(people, mode)), [people, mode, low]);

  // Geometry of the simple bodies is shared and cached (plain.ts); only materials and buffers are ours.
  useLayoutEffect(
    () => () => {
      for (const m of simple) {
        (m.material as THREE.Material).dispose();
        m.dispose();
      }
    },
    [simple],
  );
  useLayoutEffect(
    () => () => {
      phones?.geometry.dispose();
      (phones?.material as THREE.Material | undefined)?.dispose();
      phones?.dispose();
    },
    [phones],
  );

  const still = useRef(false);
  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      still.current = q.matches || !animate;
      if (still.current) crowd?.move(null);
    };
    update();
    q.addEventListener("change", update);
    return () => q.removeEventListener("change", update);
  }, [animate, crowd]);
  useFrame(({ clock }) => {
    if (!still.current) crowd?.move(clock.elapsedTime);
  });

  if (people.length === 0) return null;
  return (
    <group>
      {simple.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
      {crowd && shown.size > 0 && <primitive object={crowd.group} />}
      {phones && <primitive object={phones} />}
    </group>
  );
}

function sameLook(a: PersonLook, b: PersonLook): boolean {
  return a === b || (Object.keys(a) as (keyof PersonLook)[]).every((k) => a[k] === b[k]);
}
