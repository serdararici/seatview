// Page of heads-preview.mjs: rows of detailed heads, close up, without the venue.
import * as THREE from "three";
import { HAIR, NECK, TOP } from "@/engine/people/body";
import { piecesOf, type SeatedPerson } from "@/viewer/people/pieces";
import { peopleMaterials } from "@/viewer/people/materials";
import { buildPart } from "@/viewer/people/parts";
import { stageGlow } from "@/viewer/stageGlow";

const q = new URLSearchParams(location.hash.slice(1));
const day = q.get("light") === "day";
const styles = (q.get("styles") ?? "bald,shaved,scarf,long").split(",");
const versions = Number(q.get("versions") ?? 5);
const [w, h] = [innerWidth, innerHeight];

// No alpha channel: the soft edges of the hair would let the page shine through.
const canvas = document.createElement("canvas");
const context = canvas.getContext("webgl2", { alpha: false, antialias: true, preserveDrawingBuffer: true })!;
const gl = new THREE.WebGLRenderer({ canvas, context, antialias: true });
gl.setSize(w, h);
gl.toneMapping = THREE.ACESFilmicToneMapping;
document.body.append(gl.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(day ? "#9aa58f" : "#3a3440");
scene.add(new THREE.HemisphereLight(day ? "#cfe0ff" : "#8396d4", "#3b342c", day ? 1.6 : 1.1));
const sun = new THREE.DirectionalLight(day ? "#fff2dc" : "#b4c3ff", day ? 2.6 : 0.9);
sun.position.set(-3, 5, -3);
scene.add(sun);
stageGlow.uStagePos.value.set(0, 1, 14);
stageGlow.uStageColor.value.set(day ? "#000000" : "#fff0dc").multiplyScalar(day ? 0 : 5);

const materials = peopleMaterials();
const step = { x: 0.56, y: 0.6 };
const angle = Number(q.get("angle") ?? 0.25);
const yaw = Number(q.get("yaw") ?? 0);
const rows = styles.map((style, row) => {
  const group = new THREE.Group();
  scene.add(group);
  for (let v = 0; v < versions; v++) {
    const [name, top] = style.split(/[ +]/) as [keyof typeof HAIR, keyof typeof TOP | "wrap" | undefined];
    const look = { stature: 1.7, lean: 0, yaw: 0, headYaw: 0, headNod: 0, headTilt: 0, clothes: (v * 3 + row) % 10, hair: (v + row) % 5, skin: v % 4, hairStyle: HAIR[name], top: top && top !== "wrap" ? TOP[top] : v % 5, build: v % 3, pose: 0, wrap: top === "wrap", male: name === "bald" || name === "shaved" };
    const person: SeatedPerson = { id: v * 17 + row * 5, look, version: v, place: { origin: [0, 0, 0], yaw: 0, lean: 0, scale: 1, head: [0, 0, 0] } };
    const across = ((versions - 1) / 2 - v) * step.x;
    const at = new THREE.Vector3(Math.cos(angle) * across, 0, -Math.sin(angle) * across);
    for (const p of piecesOf(person, q.get("lod") === "plain" ? "plain" : "fine")) {
      if (p.group === "legs") continue;
      const d = buildPart(p.name);
      const g = new THREE.BufferGeometry();
      for (const [n, a] of Object.entries(d.attributes)) g.setAttribute(n, new THREE.BufferAttribute(a.array, a.size, a.normalized));
      g.setIndex(new THREE.BufferAttribute(d.index, 1));
      g.computeBoundingBox();
      g.computeBoundingSphere();
      const b = new THREE.BatchedMesh(1, d.attributes.position.array.length / 3, d.index.length, materials[p.layer]);
      const i = b.addInstance(b.addGeometry(g));
      b.setColorAt(i, new THREE.Vector4(p.tint.r, p.tint.g, p.tint.b, p.seed) as unknown as THREE.Color);
      const turn = new THREE.Matrix4().makeRotationY(p.group === "head" ? yaw : 0).setPosition(...NECK).multiply(new THREE.Matrix4().makeTranslation(-NECK[0], -NECK[1], -NECK[2]));
      b.setMatrixAt(i, turn);
      b.position.copy(at);
      b.frustumCulled = false;
      group.add(b);
    }
  }
  return group;
});
// Every row has its own strip of the picture, from the crown to the shoulder blades.
const high = Number(q.get("high") ?? 0.3);
const strip = Math.floor(h / styles.length);
const fit = Math.max(step.y, (versions * step.x * strip) / w);
const camera = new THREE.OrthographicCamera((-fit * w) / strip / 2, (fit * w) / strip / 2, fit / 2, -fit / 2, 0.1, 50);
gl.setScissorTest(true);
rows.forEach((group, row) => {
  rows.forEach((g) => (g.visible = g === group));
  camera.position.set(-Math.sin(angle) * 6, 0.64 + high * 6, -Math.cos(angle) * 6);
  camera.lookAt(0, 0.64, 0);
  gl.setViewport(0, h - (row + 1) * strip, w, strip);
  gl.setScissor(0, h - (row + 1) * strip, w, strip);
  gl.render(scene, camera);
});
(window as unknown as { done: boolean }).done = true;
