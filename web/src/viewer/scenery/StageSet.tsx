"use client";

// Stage set from the venue's scenery data (all positions are estimates kept
// in the JSON): pale green hipped metal roof, black round columns, a black
// truss with stage lights (soft colored beams in the evening), a grey-beige
// stone back wall, an LED screen on each side and simple stand-in figures for
// scale. No logos, artists or brands.

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ROOF_FASCIA as FASCIA } from "@/engine/layout/scenery";
import type { StageRoofConfig, VenueConfig } from "@/engine/types";
import { colors, crowdPalette, type LightMode, scenePalettes } from "@/theme";
import { roofRibTexture, roughStoneTexture, screenTexture } from "./textures";

/** Visible on the default layer and on the sight-line mask layer (2). */
const OCCLUDER_MASK = (1 << 0) | (1 << 2);


interface Props {
  venue: VenueConfig;
  mode: LightMode;
  /** Draw the additive light beams (off on weak devices). */
  beams: boolean;
}

export default function StageSet({ venue, mode, beams }: Props) {
  const s = venue.scenery;
  const palette = scenePalettes[mode];
  const stage = venue.stage;
  const stageTop = stage.height;

  const res = useMemo(() => {
    if (!s) return null;
    const ribs = roofRibTexture();
    const stone = roughStoneTexture();
    stone.repeat.set(s.backWall.width / 3, s.backWall.height / 3); // one tile per 3 m
    const screens = s.screens.map((_, i) => screenTexture(31 + i));
    // One figure per performer, each with its own shirt color.
    const figures = s.performers.map((_, i) => figureGeometry(crowdPalette.performerShirts[i % crowdPalette.performerShirts.length]));
    return { roof: hippedRoof(s.stageRoof), ribs, stone, screens, figures };
  }, [s]);

  useEffect(
    () => () => {
      if (!res) return;
      res.roof.top.dispose();
      res.roof.under.dispose();
      res.ribs.dispose();
      res.stone.dispose();
      res.screens.forEach((t) => t.dispose());
      res.figures.forEach((g) => g.dispose());
    },
    [res],
  );

  if (!s || !res) return null;
  const roof = s.stageRoof;
  const truss = s.truss;
  const evening = mode === "evening";
  const lightColors = palette.stageLights;

  // Stage lights evenly spread along the truss.
  const lights = Array.from({ length: truss.lights }, (_, i) => {
    const x = -truss.width / 2 + 0.8 + ((truss.width - 1.6) * i) / Math.max(1, truss.lights - 1);
    return { x, color: lightColors[i % lightColors.length] };
  });
  const hangY = truss.height - truss.size / 2 - 0.35;
  // Light sources sit below the fixtures, never inside geometry: a light a few
  // centimeters from a surface makes HDR values overflow (Inf → NaN in bloom).
  const sourceY = hangY - 0.8;
  const frontZ = stage.position[2];

  return (
    <group>
      {/* Roof: ribbed slopes on top, dark underside. */}
      <mesh geometry={res.roof.top} castShadow receiveShadow layers-mask={OCCLUDER_MASK}>
        <meshStandardMaterial color={roof.color} map={res.ribs} roughness={0.45} metalness={0.35} />
      </mesh>
      <mesh geometry={res.roof.under} layers-mask={OCCLUDER_MASK}>
        <meshStandardMaterial color="#8a8e91" roughness={0.9} side={THREE.DoubleSide} />
      </mesh>

      {/* Black round columns from the ground to the underside of the roof. */}
      {s.columns.positions.map(([x, z], i) => (
        <mesh key={i} position={[x, (roof.eaveHeight - FASCIA) / 2, z]} castShadow layers-mask={OCCLUDER_MASK}>
          <cylinderGeometry args={[s.columns.radius, s.columns.radius, roof.eaveHeight - FASCIA, 14]} />
          <meshStandardMaterial color={colors.column} roughness={0.5} metalness={0.4} />
        </mesh>
      ))}

      {/* Truss: two chords and hangers up to the roof. */}
      {[-1, 1].map((k) => (
        <mesh key={k} position={[0, truss.height + (k * truss.size) / 2, truss.z]}>
          <boxGeometry args={[truss.width, truss.size * 0.22, truss.size]} />
          <meshStandardMaterial color={colors.column} roughness={0.6} metalness={0.5} />
        </mesh>
      ))}
      {[-0.35, 0.35].map((k) => (
        <mesh key={k} position={[k * truss.width, (truss.height + roof.eaveHeight - FASCIA) / 2, truss.z]}>
          <boxGeometry args={[0.12, roof.eaveHeight - FASCIA - truss.height, 0.12]} />
          <meshStandardMaterial color={colors.column} />
        </mesh>
      ))}
      {lights.map((l, i) => (
        <group key={i} position={[l.x, hangY, truss.z]}>
          <mesh>
            <cylinderGeometry args={[0.17, 0.24, 0.45, 10]} />
            <meshStandardMaterial color="#111111" roughness={0.5} metalness={0.5} />
          </mesh>
          {/* Lens: glows in the evening (bright enough to bloom). */}
          <mesh position={[0, -0.24, 0]} rotation-x={Math.PI / 2}>
            <circleGeometry args={[0.2, 12]} />
            <meshBasicMaterial color={evening ? l.color : "#3a3a3a"} toneMapped={!evening} side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
      {evening &&
        beams &&
        lights
          .filter((_, i) => i % 2 === 0)
          .map((l, i) => (
            <Beam
              key={i}
              from={[l.x, hangY - 0.3, truss.z]}
              to={[l.x * 0.55, stageTop, frontZ - 3 - (i % 3) * 2]}
              color={l.color}
            />
          ))}

      {/* Stage lighting (evening): colored washes on the stage and a warm spill onto the front rows. */}
      {evening && (
        <>
          {[-7, 0, 7].map((x, i) => (
            <SpotFrom
              key={x}
              position={[x, sourceY, truss.z]}
              target={[x * 0.5, stageTop, frontZ - 4]}
              color={lightColors[i % lightColors.length]}
              intensity={2600}
              angle={0.55}
            />
          ))}
          {/* White key light on the performers (downstage center). */}
          <SpotFrom position={[0, sourceY, truss.z]} target={[0, stageTop + 1, frontZ - 3]} color="#fff6ea" intensity={3200} angle={0.42} />
          {/* Soft warm-white light under the roof: back wall, wings, underside. */}
          {[-8, 8].map((x) => (
            <pointLight key={x} position={[x, roof.eaveHeight - FASCIA - 3.5, frontZ - 6]} color="#ffe9d0" intensity={150} distance={30} decay={2} />
          ))}
          {/* Spill onto the front rows (C row 1 is about 16 m from the arc center). */}
          <SpotFrom position={[0, sourceY, truss.z]} target={[0, 0.5, 17]} color="#ffd9a8" intensity={520} angle={0.8} />
        </>
      )}

      {/* Rough stone back wall. */}
      <mesh position={[0, s.backWall.height / 2, s.backWall.z]} receiveShadow castShadow>
        <boxGeometry args={[s.backWall.width, s.backWall.height, s.backWall.thickness]} />
        <meshStandardMaterial color={colors.backWall} map={res.stone} roughness={0.95} />
      </mesh>

      {/* LED screens on poles beside the stage. */}
      {s.screens.map((sc, i) => (
        <group key={i} position={sc.center} rotation-y={sc.yaw}>
          <mesh position={[0, 0, -0.18]} layers-mask={OCCLUDER_MASK}>
            <boxGeometry args={[sc.width + 0.4, sc.height + 0.4, 0.3]} />
            <meshStandardMaterial color="#0c0c0c" roughness={0.6} />
          </mesh>
          <mesh position={[0, 0, 0]}>
            <planeGeometry args={[sc.width, sc.height]} />
            <meshStandardMaterial
              color="#000000"
              emissive="#ffffff"
              emissiveMap={res.screens[i]}
              emissiveIntensity={palette.screen}
              roughness={0.3}
            />
          </mesh>
          {/* Pole from the ground (local y = -center.y) up to the screen's bottom edge. */}
          <mesh position={[0, -sc.center[1] / 2 - sc.height / 4, -0.2]}>
            <boxGeometry args={[0.35, sc.center[1] - sc.height / 2, 0.35]} />
            <meshStandardMaterial color={colors.column} />
          </mesh>
        </group>
      ))}

      {/* Stand-in performers for scale (about 1.75 m tall). */}
      {s.performers.map(([x, z], i) => (
        <mesh key={i} geometry={res.figures[i]} position={[x, stageTop, z]} rotation-y={(i - 2) * 0.25} castShadow>
          <meshStandardMaterial vertexColors roughness={0.8} />
        </mesh>
      ))}
    </group>
  );
}

/** A spot light aimed at a fixed point (the target object is added to the scene with it). */
function SpotFrom({
  position,
  target,
  color,
  intensity,
  angle,
}: {
  position: [number, number, number];
  target: [number, number, number];
  color: string;
  intensity: number;
  angle: number;
}) {
  const t = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.set(...target);
    return o;
  }, [target]);
  return (
    <>
      <primitive object={t} />
      <spotLight position={position} target={t} color={color} intensity={intensity} angle={angle} penumbra={0.85} distance={60} decay={2} />
    </>
  );
}

const beamVertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const beamFragment = /* glsl */ `
uniform vec3 uColor;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
// NaN-safe: normalize() and pow() of zero are undefined on some GPUs (e.g.
// ANGLE/D3D11), and one NaN pixel turns the whole bloom pass black.
vec3 safeNormalize(vec3 v, vec3 fallback) {
  float l = length(v);
  return l > 1e-5 ? v / l : fallback;
}
void main() {
  float y = clamp(vUv.y, 0.0, 1.0);
  // Brighter near the lamp (uv.y = 1 at the cone tip): roughly y^2.5.
  float along = y * y * sqrt(y);
  float facing = abs(dot(safeNormalize(vNormal, vec3(0.0, 0.0, 1.0)), safeNormalize(vView, vec3(0.0, 0.0, 1.0))));
  float a = clamp(along * facing * facing * 0.32, 0.0, 1.0);
  gl_FragColor = vec4(max(uColor, vec3(0.0)) * a, a);
}`;

/** Soft additive light cone from a lamp to a point on the stage. */
function Beam({ from, to, color }: { from: [number, number, number]; to: [number, number, number]; color: string }) {
  const { geometry, matrix } = useMemo(() => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const len = a.distanceTo(b);
    const geo = new THREE.ConeGeometry(len * 0.16, len, 20, 1, true);
    // Cone tip (+y) at the lamp, base at the target.
    geo.translate(0, -len / 2, 0);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), b.clone().sub(a).normalize());
    m.compose(a, q, new THREE.Vector3(1, 1, 1));
    return { geometry: geo, matrix: m };
  }, [from, to]);
  const uniforms = useMemo(() => ({ uColor: { value: new THREE.Color(color) } }), [color]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} matrix={matrix} matrixAutoUpdate={false} renderOrder={5}>
      <shaderMaterial
        vertexShader={beamVertex}
        fragmentShader={beamFragment}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

/**
 * Hipped roof over a trapezoid: four slopes meeting at a ridge along x, plus
 * a fascia band and the flat underside. Slope UVs make the ribs run downhill.
 */
function hippedRoof(r: StageRoofConfig) {
  const e = r.eaveHeight;
  const fl = new THREE.Vector3(-r.frontWidth / 2, e, r.frontZ);
  const fr = new THREE.Vector3(r.frontWidth / 2, e, r.frontZ);
  const br = new THREE.Vector3(r.backWidth / 2, e, r.backZ);
  const bl = new THREE.Vector3(-r.backWidth / 2, e, r.backZ);
  const zc = (r.frontZ + r.backZ) / 2;
  const rh = Math.max(0.5, Math.min(r.frontWidth, r.backWidth) / 2 - r.ridgeInset);
  const r1 = new THREE.Vector3(-rh, r.ridgeHeight, zc);
  const r2 = new THREE.Vector3(rh, r.ridgeHeight, zc);

  const pos: number[] = [];
  const uv: number[] = [];
  // Ribs every 0.4 m: 8 ribs per texture repeat → u = coordinate / 3.2.
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, axis: "x" | "z") => {
    for (const p of [a, b, c]) {
      pos.push(p.x, p.y, p.z);
      uv.push(axis === "x" ? p.x / 3.2 : p.z / 3.2, 0);
    }
  };
  tri(fl, fr, r2, "x");
  tri(fl, r2, r1, "x");
  tri(br, bl, r1, "x");
  tri(br, r1, r2, "x");
  tri(bl, fl, r1, "z");
  tri(fr, br, r2, "z");
  // Fascia: vertical band below each eave edge, facing out.
  const down = new THREE.Vector3(0, -FASCIA, 0);
  const band = (a: THREE.Vector3, b: THREE.Vector3) => {
    const a2 = a.clone().add(down);
    const b2 = b.clone().add(down);
    tri(a2, b2, b, "x");
    tri(a2, b, a, "x");
  };
  band(fl, fr);
  band(fr, br);
  band(br, bl);
  band(bl, fl);
  const top = new THREE.BufferGeometry();
  top.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  top.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  top.computeVertexNormals();

  const y = e - FASCIA;
  const under = new THREE.BufferGeometry();
  under.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([fl.x, y, fl.z, bl.x, y, bl.z, br.x, y, br.z, fl.x, y, fl.z, br.x, y, br.z, fr.x, y, fr.z], 3),
  );
  under.computeVertexNormals();
  return { top, under };
}

/**
 * Simple standing performer, feet at y = 0, about 1.75 m tall: two legs, a
 * torso a little wider at the shoulders, arms slightly away from the body, a
 * neck, a head and hair. Vertex colors: trousers, shirt (varies), skin, hair.
 */
function figureGeometry(shirt: string): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, string][] = [];
  const add = (g: THREE.BufferGeometry, color: string) => parts.push([g.toNonIndexed(), color]);
  for (const x of [-0.1, 0.1]) {
    const leg = new THREE.CapsuleGeometry(0.075, 0.72, 3, 8);
    leg.translate(x, 0.45, 0);
    add(leg, colors.performer);
  }
  const torso = new THREE.CylinderGeometry(0.19, 0.15, 0.58, 10);
  torso.scale(1, 1, 0.62);
  torso.translate(0, 1.14, 0);
  add(torso, shirt);
  for (const side of [-1, 1]) {
    const arm = new THREE.CapsuleGeometry(0.05, 0.5, 3, 6);
    arm.translate(0, -0.3, 0);
    arm.rotateZ(side * 0.18);
    arm.translate(side * 0.23, 1.4, 0);
    add(arm, shirt);
  }
  const neck = new THREE.CylinderGeometry(0.05, 0.05, 0.1, 8);
  neck.translate(0, 1.47, 0);
  add(neck, colors.performerHead);
  const head = new THREE.SphereGeometry(0.11, 12, 10);
  head.scale(0.9, 1.08, 1);
  head.translate(0, 1.6, 0);
  add(head, colors.performerHead);
  const hair = new THREE.SphereGeometry(0.118, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
  hair.translate(0, 1.615, -0.01);
  add(hair, colors.performerHair);
  for (const [g, hex] of parts) {
    const c = new THREE.Color(hex);
    const n = g.getAttribute("position").count;
    g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
  }
  const merged = mergeGeometries(parts.map(([g]) => g))!;
  parts.forEach(([g]) => g.dispose());
  return merged;
}
