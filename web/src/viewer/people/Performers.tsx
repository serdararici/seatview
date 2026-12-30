"use client";

// People who play: standing or on a drum stool, with their instrument in the
// hands and a calm playing movement. Knows nothing about the venue: positions
// and roles come in, the floor is y = 0 of the parent. Made of jointed parts
// (figure.ts); the arms reach for the instrument (two-bone reach), so hands
// stay on strings, keys and sticks while the body moves. No real artists.

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HAIR, HEAD_UP, NECK, SHOULDER } from "@/engine/people/body";
import type { PerformerConfig } from "@/engine/types";
import { colors, crowdPalette } from "@/theme";
import { compileQuietly } from "../compile";
import { guitarPieces } from "../scenery/stageGear";
import { FIGURE, type FigurePart } from "./figure";
import { partGeometry, prepareParts } from "./library";
import { performerMaterials } from "./materials";
import { partName } from "./parts";

/** Looks by place in the band; generic on purpose. */
const LOOKS = [
  { male: false, hair: HAIR.long, version: 0, tone: 1, skin: 1, coat: false, bare: true, shirt: 0, stance: "step", height: 0.98 },
  { male: true, hair: HAIR.short, version: 2, tone: 0, skin: 1, coat: false, bare: true, shirt: 1, stance: "stand", height: 1.05 },
  { male: true, hair: HAIR.curly, version: 1, tone: 1, skin: 2, coat: true, bare: false, shirt: 2, stance: "step", height: 1.03 },
  { male: false, hair: HAIR.bun, version: 3, tone: 2, skin: 0, coat: false, bare: false, shirt: 4, stance: "stand", height: 0.97 },
  { male: true, hair: HAIR.buzz, version: 0, tone: 0, skin: 1, coat: false, bare: true, shirt: 3, stance: "stand", height: 1.02 },
] as const;

type V = THREE.Vector3;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Where the guitar hangs on the trunk: strings to the front, neck up to the player's left. */
const GUITAR = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.08, -0.16, 0.36)).setPosition(-0.05, 0.075, 0.175);

interface Player {
  config: PerformerConfig;
  look: (typeof LOOKS)[number];
  instrument: THREE.Group | null;
  bass: boolean;
  parts: { batch: THREE.BatchedMesh; at: number; joint: Joint }[];
}
type Joint = "legs" | "feet" | "trunk" | "neck" | "head" | "upperL" | "upperR" | "foreL" | "foreR";
type Pose = Record<Joint, THREE.Matrix4>;

const newPose = (): Pose => ({
  legs: new THREE.Matrix4(),
  feet: new THREE.Matrix4(),
  trunk: new THREE.Matrix4(),
  neck: new THREE.Matrix4(),
  head: new THREE.Matrix4(),
  upperL: new THREE.Matrix4(),
  upperR: new THREE.Matrix4(),
  foreL: new THREE.Matrix4(),
  foreR: new THREE.Matrix4(),
});

/** Frame of a limb: origin at `from`, −y toward `to`, its front (+z) as close to `front` as possible. */
function limb(out: THREE.Matrix4, from: V, to: V, front: V) {
  const y = from.clone().sub(to).normalize();
  const x = y.clone().cross(front).normalize();
  if (x.lengthSq() < 0.5) x.set(1, 0, 0);
  const z = x.clone().cross(y);
  out.makeBasis(x, y, z).setPosition(from);
}

/** Elbow of an arm from shoulder `s` to wrist `h`, bent toward `pole`; pulls the wrist in when it is out of reach. */
function reach(s: V, h: V, pole: V): { elbow: V; wrist: V } {
  const d = h.clone().sub(s);
  const max = (FIGURE.upper + FIGURE.fore) * 0.995;
  const l = Math.min(max, Math.max(0.12, d.length()));
  d.normalize();
  const a = (FIGURE.upper ** 2 - FIGURE.fore ** 2 + l * l) / (2 * l);
  const up = Math.sqrt(Math.max(0, FIGURE.upper ** 2 - a * a));
  const side = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return { elbow: s.clone().addScaledVector(d, a).addScaledVector(side, up), wrist: s.clone().addScaledVector(d, l) };
}

const euler = new THREE.Euler();
const local = new THREE.Matrix4();

/** Joints of a player at time `t`, in the frame of the figure (feet at the origin, facing +z). */
function play(p: Player, t: number, out: Pose) {
  const { role } = p.config;
  const seated = role === "drums";
  const hip = seated ? FIGURE.stool : FIGURE.hip;
  const off = p.config.position[0] * 1.7; // nobody moves in step
  const beat = t * Math.PI * 2 * 0.82; // about 98 beats a minute, one sway per two beats
  const sway = Math.sin(beat / 2 + off) * (seated ? 0.012 : 0.028);
  const lean = { singer: 0.05, guitar: 0.05, keys: 0.17, drums: 0.12 }[role] + Math.sin(beat + off) * 0.012;
  out.legs.makeRotationFromEuler(euler.set(0, 0, sway * 0.35)).setPosition(sway * 0.35, hip, 0);
  out.feet.identity();
  out.trunk.makeRotationFromEuler(euler.set(lean, Math.sin(beat / 4 + off) * 0.07, -sway, "YXZ")).setPosition(sway * 0.35, hip, 0);
  out.neck.copy(out.trunk).multiply(local.makeTranslation(0, FIGURE.neck, 0));
  // Looks at the hands from time to time, else at the audience.
  const down = { singer: -0.06, guitar: 0.12 + 0.16 * Math.max(0, Math.sin(t * 0.43 + off)), keys: 0.24, drums: 0.05 }[role];
  const nod = Math.sin(beat + off + 0.4) * (role === "singer" ? 0.025 : 0.05);
  local.makeRotationFromEuler(euler.set(down + nod - lean * 0.5, Math.sin(t * 0.31 + off) * 0.22, Math.sin(t * 0.27 + off) * 0.05, "YXZ"));
  // The head is modeled in the frame of the seated body: its neck point comes here.
  out.head
    .copy(out.trunk)
    .multiply(new THREE.Matrix4().makeTranslation(0, FIGURE.neck + HEAD_UP - 0.09 - SHOULDER - 0.012, 0.012))
    .multiply(local)
    .multiply(new THREE.Matrix4().makeTranslation(-NECK[0], -NECK[1], -NECK[2]));

  const [sx, sy, sz] = FIGURE.shoulder;
  const shoulderL = v(sx, sy, sz).applyMatrix4(out.trunk); // the player's left is +x
  const shoulderR = v(-sx, sy, sz).applyMatrix4(out.trunk);
  let left: V;
  let right: V;
  let poleL = v(0.5, -0.8, -0.35);
  let poleR = v(-0.5, -0.8, -0.35);
  let front = v(0, 0, 1);
  if (role === "guitar") {
    // Left hand on the neck, changing position every few beats; right hand strums across the strings.
    const step = Math.floor((t * 0.82 + off) / 2);
    const glide = Math.min(1, (((t * 0.82 + off) / 2) % 1) * 5);
    const fret = (n: number) => 0.33 + 0.2 * Math.abs(Math.sin(n * 2.4 + off));
    const along = fret(step - 1) + (fret(step) - fret(step - 1)) * glide;
    const at = (x: number, y: number, z: number) => v(x, y, z).applyMatrix4(GUITAR).applyMatrix4(out.trunk);
    left = at(along, -0.055, -0.045);
    right = at(-0.075, 0.125 + Math.sin(beat * 2) * 0.03 * (p.bass ? 0.3 : 1), 0.05);
    poleL = v(0.35, -1, 0.05);
    poleR = v(-0.9, -0.2, -0.6);
    front = v(0, 0.6, -0.5);
  } else if (role === "keys") {
    const run = (k: number) => Math.sin(t * 0.7 + k) * 0.09 + Math.sin(t * 0.37 + k * 2) * 0.05;
    const press = (k: number) => Math.max(0, Math.sin(beat * 2 + k)) * 0.018;
    left = v(0.2 + run(1), 1.065 + press(0), 0.35);
    right = v(-0.2 + run(4), 1.065 + press(2), 0.35);
    front = v(0, 1, 0);
  } else if (role === "drums") {
    // Hi-hat in eighths with one hand, snare on every second beat with the other.
    const hit = (x: number) => Math.pow(0.5 + 0.5 * Math.cos(x), 2);
    right = v(-0.4, 0.83 + 0.07 * (1 - hit(beat * 2)), 0.3);
    left = v(0.16 - 0.24 * hit(beat + 0.4) * 0.4, 0.74 + 0.15 * (1 - hit(beat)), 0.36);
    poleL = v(0.9, -0.5, -0.4);
    poleR = v(-0.9, -0.5, -0.4);
    front = v(0, 1, 0.2);
  } else {
    // One hand on the microphone stand, the other moves with the song.
    right = v(-0.035, 1.24, 0.42);
    const open = 0.5 + 0.5 * Math.sin(t * 0.55);
    left = v(0.3 + 0.12 * open, 1.0 + 0.27 * open + Math.sin(beat) * 0.012, 0.16 + 0.2 * open);
    poleL = v(0.6, -0.9, -0.3);
  }
  for (const [s, h, pole, upper, fore] of [
    [shoulderL, left, poleL, out.upperL, out.foreL],
    [shoulderR, right, poleR, out.upperR, out.foreR],
  ] as const) {
    const a = reach(s, h, pole);
    limb(upper, s, a.elbow, front);
    limb(fore, a.elbow, a.wrist, front);
  }
}

/** Guitar with its strap, or a pair of drum sticks (one mesh per material). */
function instrumentOf(role: PerformerConfig["role"], bass: boolean): { layer: "body" | "metal"; g: THREE.BufferGeometry }[] {
  const pieces: { g: THREE.BufferGeometry; color: string; layer: "body" | "metal" }[] = [];
  if (role === "guitar") {
    pieces.push(...guitarPieces(bass ? "#243447" : "#8a3b1c", bass));
    for (const p of pieces) p.g.applyMatrix4(GUITAR);
    // Strap: from the end of the body around the back and over the left shoulder to the neck.
    const path = new THREE.CatmullRomCurve3([v(-0.24, 0.0, 0.15), v(-0.19, 0.08, 0.02), v(-0.1, 0.24, -0.118), v(0.03, 0.42, -0.125), v(0.095, 0.535, -0.03), v(0.1, 0.47, 0.085), v(0.1, 0.3, 0.14), v(0.13, 0.2, 0.16)]);
    const strap = new THREE.TubeGeometry(path, 28, 0.02, 4);
    pieces.push({ g: strap, color: "#15130f", layer: "body" });
  }
  if (role === "drums") pieces.push({ g: new THREE.CylinderGeometry(0.0065, 0.009, 0.4, 6).translate(0, -FIGURE.fore - 0.2, 0.03).applyMatrix4(new THREE.Matrix4().makeRotationX(-0.12)), color: "#c9a878", layer: "body" });
  return (["body", "metal"] as const).flatMap((layer) => {
    const own = pieces.filter((p) => p.layer === layer).map(({ g, color }) => tinted(g, color));
    if (own.length === 0) return [];
    const g = mergeGeometries(own)!;
    own.forEach((o) => o.dispose());
    return [{ layer, g }];
  });
}

function tinted(source: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source;
  if (g !== source) source.dispose();
  g.deleteAttribute("uv");
  const c = new THREE.Color(hex);
  const n = g.getAttribute("position").count;
  g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
  return g;
}

/** What a player is made of: part, material, joint, color. */
function piecesOf(p: PerformerConfig, look: Player["look"]) {
  const seated = p.role === "drums";
  const shirt = crowdPalette.performerShirts[look.shirt];
  const skin = crowdPalette.skin[look.skin];
  const hair = crowdPalette.hair[look.tone];
  const legs: FigurePart = seated ? "sit" : look.stance;
  const shoes: FigurePart = seated ? "shoes3" : look.stance === "step" ? "shoes2" : "shoes";
  const f = partName.figure;
  const out: { name: string; layer: "cloth" | "skin" | "hair"; joint: Joint; color: string }[] = [
    { name: f(legs), layer: "cloth", joint: "legs", color: colors.performer },
    { name: f(shoes), layer: "cloth", joint: "feet", color: "#1a1817" },
    { name: f(look.coat ? "coat" : "trunk"), layer: "cloth", joint: "trunk", color: shirt },
    { name: f("neck"), layer: "skin", joint: "neck", color: skin },
    { name: partName.face(look.male, look.version, look.hair, "plain"), layer: "skin", joint: "head", color: skin },
    { name: partName.hair(look.hair, look.version, "plain"), layer: "hair", joint: "head", color: hair },
  ];
  for (const s of ["L", "R"] as const) {
    out.push({ name: f("sleeve"), layer: "cloth", joint: `upper${s}`, color: shirt });
    out.push({ name: f(look.bare ? "bare" : "hand"), layer: "skin", joint: `fore${s}`, color: skin });
    if (!look.bare) out.push({ name: f("cuff"), layer: "cloth", joint: `fore${s}`, color: shirt });
  }
  return out;
}

const newWork = () => ({ pose: newPose(), root: new THREE.Matrix4(), m: new THREE.Matrix4() });

/** Moves everyone to where they are at time `t`. */
function place(players: Player[], t: number, lift: Props["lift"], work: ReturnType<typeof newWork>) {
  for (const p of players) {
    play(p, t, work.pose);
    const { position, yaw, role } = p.config;
    const h = p.look.height;
    work.root.makeRotationY(yaw).scale(new THREE.Vector3(h, h, h)).setPosition(position[0], lift?.[role] ?? 0, position[1]);
    for (const { batch, at, joint } of p.parts) batch.setMatrixAt(at, work.m.multiplyMatrices(work.root, work.pose[joint]));
    for (const m of p.instrument?.children ?? []) {
      m.matrix.multiplyMatrices(work.root, work.pose[m.userData.joint as Joint]);
      m.matrixWorldNeedsUpdate = true;
    }
  }
}

interface Props {
  performers: PerformerConfig[];
  /** Height of a platform under each role above the floor, m. */
  lift?: Partial<Record<PerformerConfig["role"], number>>;
  /** Post-processing is on (for compiling shaders ahead). */
  buffered: boolean;
  animate: boolean;
}

declare global {
  interface Window {
    /** The performers are on stage (for scripts). */
    __seatviewBand?: boolean;
  }
}

export default function Performers({ performers, lift, buffered, animate }: Props) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const [band, setBand] = useState<{ group: THREE.Group; players: Player[]; dispose: () => void } | null>(null);

  useEffect(() => {
    let live = true;
    const cast = performers.map((config, i) => ({ config, look: LOOKS[i % LOOKS.length], bass: config.role === "guitar" && i % 2 === 0 }));
    const lists = cast.map((c) => piecesOf(c.config, c.look));
    prepareParts(lists.flat().map((x) => x.name), true).then(() => {
      if (!live) return;
      const group = new THREE.Group();
      const materials = performerMaterials();
      const instrument = {
        body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 }),
        metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.9 }),
      };
      const owned: { dispose: () => void }[] = [instrument.body, instrument.metal];
      const layers = Object.fromEntries(
        (["cloth", "skin", "hair"] as const).map((layer) => {
          const own = lists.flat().filter((x) => x.layer === layer);
          const names = [...new Set(own.map((x) => x.name))];
          const total = names.reduce((n, name) => [n[0] + partGeometry(name).getAttribute("position").count, n[1] + partGeometry(name).index!.count], [0, 0]);
          const batch = new THREE.BatchedMesh(own.length, total[0], total[1], materials[layer]);
          const ids = new Map(names.map((n) => [n, batch.addGeometry(partGeometry(n))]));
          batch.frustumCulled = false;
          batch.castShadow = layer !== "hair";
          group.add(batch);
          owned.push(batch);
          return [layer, { batch, ids }];
        }),
      );
      const rgba = new THREE.Vector4();
      const c = new THREE.Color();
      const players = cast.map(({ config, look, bass }, i): Player => {
        const parts = lists[i].map((x) => {
          const { batch, ids } = layers[x.layer];
          const at = batch.addInstance(ids.get(x.name)!);
          c.set(x.color);
          // The last value picks the pattern of the cloth: plain.
          batch.setColorAt(at, rgba.set(c.r, c.g, c.b, 1));
          return { batch, at, joint: x.joint };
        });
        const made = instrumentOf(config.role, bass);
        let held: THREE.Group | null = null;
        if (made.length > 0) {
          held = new THREE.Group();
          for (const hand of config.role === "drums" ? ["foreL", "foreR"] : ["trunk"])
            for (const { layer, g } of made) {
              const m = new THREE.Mesh(g, instrument[layer]);
              m.matrixAutoUpdate = false;
              m.userData.joint = hand;
              m.castShadow = true;
              held.add(m);
            }
          made.forEach(({ g }) => owned.push(g));
          group.add(held);
        }
        return { config, look, instrument: held, bass, parts };
      });
      compileQuietly(gl, group, camera, scene, buffered).then(() => {
        const dispose = () => owned.forEach((o) => o.dispose());
        if (!live) return dispose();
        setBand({ group, players, dispose });
        window.__seatviewBand = true;
      });
    });
    return () => {
      live = false;
    };
  }, [performers, buffered, gl, scene, camera]);
  useEffect(() => () => band?.dispose(), [band]);

  const still = useRef(false);
  const drawn = useRef(false);
  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => (still.current = q.matches || !animate);
    update();
    drawn.current = false;
    q.addEventListener("change", update);
    return () => q.removeEventListener("change", update);
  }, [animate, band]);

  const work = useMemo(() => newWork(), []);
  const stage = useRef<typeof band>(null);
  useEffect(() => {
    stage.current = band;
  }, [band]);
  useFrame(({ clock }) => {
    if (!stage.current || (still.current && drawn.current)) return;
    drawn.current = true;
    const t = still.current ? 3.1 : clock.elapsedTime;
    place(stage.current.players, t, lift, work);
  });

  return band ? <primitive object={band.group} /> : null;
}
