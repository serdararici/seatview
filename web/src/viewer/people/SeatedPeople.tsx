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
import { type LightMode, scenePalettes } from "@/theme";
import { compileQuietly } from "../compile";
import type { Quality } from "../quality";
import { withStageGlow } from "../stageGlow";
import { HAIR_VARIANTS } from "./hair";
import { partGeometry, prepareParts } from "./library";
import { peopleMaterials } from "./materials";
import { partName } from "./parts";
import { chance, type Group, headColor, type Layer, piecesOf, type SeatedPerson, skinColor, topColor, trouserColor } from "./pieces";
import { type Detail, personPart } from "./plain";
import type { Lod } from "./shapes";

export type { SeatedPerson } from "./pieces";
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

/** Width of the simple models for slim, average and broad people. */
const BUILD_WIDTH = [0.92, 1, 1.07];

// Materials of the simple people, one of each for the whole visit: the meshes are
// rebuilt at every seat change, and disposing the last material of a kind makes
// Three.js delete its shader program and link it again, which blocks the page for
// about 60 ms per program.
type SimpleKind = "cloth" | "skin" | "hair";
const simpleMaterials = new Map<string, THREE.MeshStandardMaterial>();
function simpleMaterial(kind: SimpleKind, roughness: number, detail: Detail): THREE.MeshStandardMaterial {
  const fine = detail === "mid";
  const key = `${kind}-${roughness}-${fine}`;
  let m = simpleMaterials.get(key);
  if (!m) simpleMaterials.set(key, (m = withStageGlow(new THREE.MeshStandardMaterial({ roughness, metalness: 0, vertexColors: true }), kind, fine)));
  return m;
}
const phoneMaterials = new Map<LightMode, THREE.MeshBasicMaterial>();
function phoneMaterial(mode: LightMode): THREE.MeshBasicMaterial {
  let m = phoneMaterials.get(mode);
  if (!m) phoneMaterials.set(mode, (m = new THREE.MeshBasicMaterial({ color: mode === "evening" ? scenePalettes.evening.phone : "#1a1d22", side: THREE.DoubleSide })));
  return m;
}

/** What the simple people wear on the mid level: everything buildSimple asks for. */
const ROUGHNESS = { clothes: 0.92, skin: 0.75, headwear: 0.95, hair: 0.74 };
const MID_MATERIALS: [SimpleKind, number][] = [
  ["cloth", ROUGHNESS.clothes],
  ["skin", ROUGHNESS.skin],
  ["cloth", ROUGHNESS.headwear],
  ["hair", ROUGHNESS.hair],
];

/** Matrices and colors of a person in the simple models, ready to copy into the instances. */
interface SimplePose {
  /** Body matrix with the width of the build. */
  wide: Float32Array;
  legs: Float32Array;
  body: Float32Array;
  head: Float32Array;
  top: Float32Array;
  trousers: Float32Array;
  skin: Float32Array;
  hat: Float32Array;
}
const simplePoses = new WeakMap<SeatedPerson, SimplePose>();
const poseMatrices = newMatrices();
const widen = new THREE.Vector3();
function simplePose(p: SeatedPerson): SimplePose {
  let pose = simplePoses.get(p);
  if (pose) return pose;
  const m = poseMatrices;
  groupMatrices(p.place, m);
  const floats = (x: THREE.Matrix4 | THREE.Color) => new Float32Array(x.toArray());
  const body = floats(m.body);
  pose = {
    legs: floats(m.legs),
    head: floats(m.head),
    body,
    wide: floats(m.body.scale(widen.set(BUILD_WIDTH[p.look.build], 1, 1))),
    top: floats(topColor(p)),
    trousers: floats(trouserColor(p)),
    skin: floats(skinColor(p)),
    hat: floats(headColor(p)),
  };
  simplePoses.set(p, pose);
  return pose;
}
/** No part of a person is farther than this from the middle of the seat pan, m. */
const PERSON_REACH = 1.8;
const reachPoint = new THREE.Vector3();

/** Builds and fills the instanced meshes of one simple level. */
function buildSimple(people: SeatedPerson[], detail: Detail): THREE.InstancedMesh[] {
  if (people.length === 0) return [];
  const poses = people.map(simplePose);
  const reach = people.reduce((box, p) => box.expandByPoint(reachPoint.fromArray(p.place.origin)), new THREE.Box3()).getBoundingSphere(new THREE.Sphere());
  reach.radius += PERSON_REACH;
  const out: THREE.InstancedMesh[] = [];
  const add = (geometry: THREE.BufferGeometry | null, material: THREE.MeshStandardMaterial, who: number[], part: "wide" | "legs" | "body" | "head", tint: "top" | "trousers" | "skin" | "hat") => {
    if (!geometry || who.length === 0) return;
    // Made empty: the constructor would first fill thousands of matrices one by one.
    const m = new THREE.InstancedMesh(geometry, material, 0);
    m.count = who.length;
    const matrices = new Float32Array(who.length * 16);
    const tints = new Float32Array(who.length * 3);
    // Plain loops: `set` with a few numbers at a time is several times slower.
    for (let k = 0; k < who.length; k++) {
      const pose = poses[who[k]];
      const matrix = pose[part];
      const rgb = pose[tint];
      for (let j = 0; j < 16; j++) matrices[k * 16 + j] = matrix[j];
      for (let j = 0; j < 3; j++) tints[k * 3 + j] = rgb[j];
    }
    m.instanceMatrix = new THREE.InstancedBufferAttribute(matrices, 16);
    m.instanceColor = new THREE.InstancedBufferAttribute(tints, 3);
    // Seat of each instance: lets the pick check (viewer/PickProbe) tell which seat a pixel belongs to.
    m.userData.seatOf = who.map((i) => people[i].id);
    // Around the seats of everyone; exact spheres of thousands of instances take milliseconds.
    m.boundingSphere = reach.clone();
    // The mask check (sight-line validation) renders people on layer 2 only.
    m.layers.enable(2);
    out.push(m);
  };
  const mat = (kind: SimpleKind, roughness: number) => simpleMaterial(kind, roughness, detail);
  const everyone = people.map((_, i) => i);
  add(personPart("clothes", 0, detail), mat("cloth", ROUGHNESS.clothes), everyone, "wide", "top");
  add(personPart("trousers", 0, detail), mat("cloth", ROUGHNESS.clothes), everyone, "legs", "trousers");
  add(personPart("skin", 0, detail), mat("skin", ROUGHNESS.skin), everyone, "body", "skin");
  add(personPart("face", 0, detail), mat("skin", ROUGHNESS.skin), everyone, "head", "skin");
  // Weak devices: fewer head shapes, so no more draw calls than needed.
  const shapeOf = ({ look: { hairStyle: s } }: SeatedPerson) => {
    const falls = s === HAIR.long || s === HAIR.bob;
    if (detail === "low") return falls ? HAIR.long : HAIR.short;
    if (detail === "nearLow") return falls ? HAIR.long : s === HAIR.scarf || s === HAIR.cap ? s : HAIR.short;
    return s;
  };
  for (const style of HAIR_STYLES) {
    if (style === HAIR.shaved) continue; // nothing on the skin
    const who = everyone.filter((i) => shapeOf(people[i]) === style);
    add(personPart("head", style, detail), style === HAIR.scarf || style === HAIR.cap ? mat("cloth", ROUGHNESS.headwear) : mat("hair", ROUGHNESS.hair), who, "head", "hat");
  }
  return out;
}

/** Phones in the hands, one small quad each; the screens are lit in the evening. */
function buildPhones(people: SeatedPerson[], mode: LightMode): THREE.InstancedMesh | null {
  const who = people.filter((p) => phoneOf(p.look.pose));
  if (who.length === 0) return null;
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateY(Math.PI); // the screen looks back at the person
  const m = new THREE.InstancedMesh(g, phoneMaterial(mode), who.length);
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

/** The parts still missing for some people, by name. */
function partNames(people: { person: SeatedPerson; lod: Lod }[]): string[] {
  return people.flatMap(({ person, lod }) => piecesOf(person, lod).map((x) => x.name));
}

/**
 * Most triangle corners in one batch. Fine heads of hair have several hundred
 * thousand each; more in one buffer would take too long to copy and upload
 * within a frame.
 */
const BATCH_INDEXES = 600_000;
/** Work on a new crowd per frame before it waits for the next one, ms. */
const SLICE_MS = 4;

const nextFrame = () => new Promise<unknown>((r) => requestAnimationFrame(r));

/**
 * Detailed people in a few batches per material (cloth, skin, hair): one draw
 * call each, people out of sight are skipped. Built over several frames
 * (`build`), then uploaded one batch every other frame (`upload`), so the running view
 * does not stop for them.
 */
class Crowd {
  readonly group = new THREE.Group();
  readonly members: Map<number, SeatedPerson>;
  private readonly batches: THREE.BatchedMesh[] = [];
  private readonly slots: { person: SeatedPerson; parts: { batch: THREE.BatchedMesh; at: number; group: Group }[] }[] = [];
  private readonly m = newMatrices();

  private constructor(people: SeatedPerson[]) {
    this.members = new Map(people.map((person) => [person.id, person]));
  }

  /** The parts must be ready (prepareParts). Null when `wanted` turned false on the way. */
  static async build(people: { person: SeatedPerson; lod: Lod }[], wanted: () => boolean): Promise<Crowd | null> {
    const crowd = new Crowd(people.map((p) => p.person));
    const pieces = people.map(({ person, lod }) => ({ person, list: piecesOf(person, lod) }));
    /** Where each part is: its batch and its number in there. */
    const home = new Map<string, { batch: THREE.BatchedMesh; id: number }>();
    let since = performance.now();
    for (const layer of ["cloth", "skin", "hair"] as const) {
      const own = pieces.flatMap((p) => p.list).filter((x) => x.layer === layer);
      for (const names of batchesOf([...new Set(own.map((x) => x.name))])) {
        const batch = crowd.addBatch(layer, names, own.filter((x) => names.includes(x.name)).length);
        for (const n of names) {
          if (performance.now() - since > SLICE_MS) {
            await nextFrame();
            if (!wanted()) {
              crowd.dispose();
              return null;
            }
            since = performance.now();
          }
          home.set(n, { batch, id: batch.addGeometry(partGeometry(n)) });
        }
      }
    }
    crowd.seat(pieces, home);
    return crowd;
  }

  private addBatch(layer: Layer, names: string[], instances: number): THREE.BatchedMesh {
    let vertices = 0;
    let indexes = 0;
    for (const n of names) {
      const g = partGeometry(n);
      vertices += g.getAttribute("position").count;
      indexes += g.index!.count;
    }
    const batch = new THREE.BatchedMesh(instances, vertices, indexes, peopleMaterials()[layer]);
    batch.userData.seatOf = [];
    batch.layers.enable(2);
    batch.frustumCulled = false; // each person is tested instead
    // The people around the viewer hide much of the picture: drawn before everything
    // else, they save the graphics card the work on what is behind them.
    batch.renderOrder = layer === "hair" ? -2 : -3;
    this.batches.push(batch);
    this.group.add(batch);
    return batch;
  }

  private seat(pieces: { person: SeatedPerson; list: ReturnType<typeof piecesOf> }[], home: Map<string, { batch: THREE.BatchedMesh; id: number }>) {
    const rgba = new THREE.Vector4();
    for (const { person, list } of pieces) {
      this.slots.push({
        person,
        parts: list.map((x) => {
          const { batch, id } = home.get(x.name)!;
          const at = batch.addInstance(id);
          batch.setColorAt(at, rgba.set(x.tint.r, x.tint.g, x.tint.b, x.seed));
          batch.userData.seatOf[at] = person.id;
          return { batch, at, group: x.group };
        }),
      });
    }
    this.move(null);
  }

  /**
   * Hands the buffers to the graphics card, one batch every other frame: drawn once in
   * `scene`, shrunk to nothing. False when `wanted` turned false on the way.
   */
  async upload(scene: THREE.Scene, wanted: () => boolean): Promise<boolean> {
    for (const { parts } of this.slots) for (const { batch, at } of parts) batch.setMatrixAt(at, NOTHING);
    for (const b of this.batches) {
      b.visible = false;
      b.perObjectFrustumCulled = false; // else nothing would be drawn
    }
    scene.add(this.group);
    for (const b of this.batches) {
      b.visible = true;
      await nextFrame();
      b.visible = false;
      await nextFrame(); // a free frame, so the graphics card can catch up
      if (!wanted()) break;
    }
    for (const b of this.batches) {
      b.visible = true;
      b.perObjectFrustumCulled = true;
    }
    this.group.removeFromParent();
    this.move(null);
    return wanted();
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

const NOTHING = new THREE.Matrix4().makeScale(0, 0, 0);

/** Parts in groups of at most BATCH_INDEXES triangle corners (a larger part gets its own). */
function batchesOf(names: string[]): string[][] {
  const out: string[][] = [];
  let filled = Infinity;
  for (const n of names) {
    const count = partGeometry(n).index!.count;
    if (filled + count > BATCH_INDEXES) {
      out.push([]);
      filled = 0;
    }
    out.at(-1)!.push(n);
    filled += count;
  }
  return out;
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
    const wanted = () => live;
    (async () => {
      // At the start the heads right in front come first: they fill the picture.
      const first = started.current ? [] : close.filter((c) => c.lod === "fine");
      for (const group of first.length > 0 && first.length < close.length ? [first, close] : [close]) {
        await prepareParts(partNames(group), true);
        if (!live) return;
        const next = await Crowd.build(group, wanted);
        if (!next) return;
        await compileQuietly(gl, next.group, camera, scene, buffered);
        if (!live || !(await next.upload(scene, wanted))) return next.dispose();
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

  // A visit that starts in the overview has not drawn the mid level yet: compile it before the first seat.
  useEffect(() => {
    if (!detailed || low) return;
    const samples = new THREE.Group();
    for (const [kind, roughness] of MID_MATERIALS) {
      const m = new THREE.InstancedMesh(personPart("clothes", 0, "far")!, simpleMaterial(kind, roughness, "mid"), 1);
      m.setColorAt(0, color);
      samples.add(m);
    }
    compileQuietly(gl, samples, camera, scene, buffered).then(() => samples.children.forEach((m) => (m as THREE.InstancedMesh).dispose()));
  }, [detailed, low, buffered, gl, scene, camera]);

  // Heads of hair are the slowest to build: prepare them while nothing else is asked for.
  useEffect(() => {
    if (!detailed || low) return;
    const lods: Lod[] = quality === "high" ? ["fine", "plain"] : ["plain"];
    prepareParts(
      lods.flatMap((lod) => HAIR_STYLES.filter((s) => s !== HAIR.scarf && s !== HAIR.shaved).flatMap((s) => Array.from({ length: HAIR_VERSIONS }, (_, v) => partName.hair(s, v, lod)))),
      false,
    );
  }, [detailed, low, quality]);

  // Who the detailed crowd shows: only people who are still there and look the same.
  const shown = useMemo(() => {
    const ids = new Set<number>();
    // Nobody near any more (overview): the detailed people would only cost time from there.
    if (!crowd || low || close.length === 0) return ids;
    for (const p of people) {
      const m = crowd.members.get(p.id);
      if (m && m.version === p.version && sameLook(m.look, p.look)) ids.add(p.id);
    }
    return ids;
  }, [crowd, people, low, close]);
  const moving = useRef(false);
  useLayoutEffect(() => {
    moving.current = shown.size > 0;
    crowd?.show((id) => shown.has(id));
  }, [crowd, shown]);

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

  // Geometry of the simple bodies is shared and cached (plain.ts); so are the materials; only the buffers are ours.
  useLayoutEffect(
    () => () => {
      for (const m of simple) m.dispose();
    },
    [simple],
  );
  useLayoutEffect(
    () => () => {
      phones?.geometry.dispose();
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
    if (!still.current && moving.current) crowd?.move(clock.elapsedTime);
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
