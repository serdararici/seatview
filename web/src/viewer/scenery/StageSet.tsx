"use client";

// Stage set from the venue's scenery data (all positions are estimates kept
// in the JSON): pale green hipped metal roof, black round columns, a lattice
// truss with stage lights (beams through drifting haze in the evening), a
// grey-beige stone back wall, an LED screen on each side with a moving abstract
// picture, a generic band set-up and stand-in performers for scale. No logos,
// artists or brands. Also drives the stage light on the audience (stageGlow).

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { ROOF_FASCIA as FASCIA } from "@/engine/layout/scenery";
import type { StageRoofConfig, VenueConfig } from "@/engine/types";
import { colors, type LightMode, scenePalettes } from "@/theme";
import Performers from "../people/Performers";
import { stageGlow } from "../stageGlow";
import { boxUvMeters, useSurface } from "../surfaces";
import { RISER, stageGearGeometry, trussGeometry } from "./stageGear";
import { glowTexture, roofRibTexture, roughStoneTexture } from "./textures";

/** Visible on the default layer and on the sight-line mask layer (2). */
const OCCLUDER_MASK = (1 << 0) | (1 << 2);


interface Props {
  venue: VenueConfig;
  mode: LightMode;
  /** Draw the additive light beams (off on weak devices). */
  beams: boolean;
  /** Load the real surface textures. */
  textures: boolean;
}

export default function StageSet({ venue, mode, beams, textures }: Props) {
  const s = venue.scenery;
  const palette = scenePalettes[mode];
  const stage = venue.stage;
  const stageTop = stage.height;

  const res = useMemo(() => {
    if (!s) return null;
    const ribs = roofRibTexture();
    ribs.repeat.set(1 / 3.2, 1); // ribs every 0.4 m
    const stone = roughStoneTexture();
    stone.repeat.set(1 / 3, 1 / 3); // one tile per 3 m
    return {
      roof: hippedRoof(s.stageRoof),
      ribs,
      stone,
      wall: boxUvMeters(new THREE.BoxGeometry(s.backWall.width, s.backWall.height, s.backWall.thickness)),
      truss: trussGeometry(s.truss),
      glow: glowTexture(),
    };
  }, [s]);

  useEffect(
    () => () => {
      if (!res) return;
      const { roof, ...rest } = res;
      for (const x of [...Object.values(rest), roof.top, roof.under]) x?.dispose();
    },
    [res],
  );

  const roofMaps = useSurface("roof", 2.6, textures);
  const wallMaps = useSurface("wall", 3.2, textures);

  // The light the stage throws on the audience: slowly changes color with the show.
  const glowColors = useMemo(() => palette.stageLights.map((c) => new THREE.Color(c).lerp(new THREE.Color(palette.stageWhite), 0.62)), [palette]);
  useFrame(({ clock }) => {
    if (mode !== "evening") {
      stageGlow.uStageColor.value.setRGB(0, 0, 0);
      stageGlow.uCrowd.value = 1;
      return;
    }
    stageGlow.uCrowd.value = palette.crowd;
    const t = clock.elapsedTime / 7;
    const i = Math.floor(t) % glowColors.length;
    const k = THREE.MathUtils.smoothstep(t % 1, 0.3, 1);
    stageGlow.uStageColor.value.copy(glowColors[i]).lerp(glowColors[(i + 1) % glowColors.length], k).multiplyScalar(palette.stageGlow);
    stageGlow.uStagePos.value.set(stage.position[0], stage.height + 4.5, stage.position[2] - 2);
  });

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
        <meshStandardMaterial key={roofMaps ? "maps" : "plain"} color={roof.color} map={res.ribs} roughness={roofMaps ? 1 : 0.5} metalness={0.12} envMapIntensity={0.5} normalScale={ROOF_NORMAL} {...roofMaps} />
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

      {/* Truss with hangers up to the roof. */}
      <mesh geometry={res.truss}>
        <meshStandardMaterial vertexColors roughness={0.45} metalness={0.7} />
      </mesh>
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
      {evening && beams && (
        <>
          {lights
            .filter((_, i) => i % 2 === 0)
            .map((l, i) => (
              <Beam key={i} from={[l.x, hangY - 0.3, truss.z]} to={[l.x * 0.55, stageTop, frontZ - 3 - (i % 3) * 2]} color={l.color} spread={0.1} strength={1.5} sway={i} />
            ))}
          {/* Shafts over the heads of the audience, fanning out, faint. */}
          {[-1, -0.6, -0.25, 0.25, 0.6, 1].map((k, i) => (
            <Beam
              key={`out-${k}`}
              from={[k * truss.width * 0.44, hangY + 0.2, truss.z + 0.3]}
              to={[k * 40, 17 + (i % 2) * 7, truss.z + 34 - Math.abs(k) * 12]}
              color={lightColors[(i + 1) % lightColors.length]}
              spread={0.045}
              strength={0.75}
              sway={i + 20}
            />
          ))}
          {/* Haze hanging in the light under the roof. */}
          {[-7, 0.5, 7.5].map((x, i) => (
            <sprite key={x} position={[x, stageTop + 4.4, frontZ - 5]} scale={[17, 10, 1]} renderOrder={4}>
              <spriteMaterial map={res.glow} color={lightColors[(i + 1) % lightColors.length]} opacity={0.13} transparent depthWrite={false} blending={THREE.AdditiveBlending} fog={false} />
            </sprite>
          ))}
        </>
      )}

      {/* Stage lighting (evening): colored washes on the stage and a warm spill onto the front rows. */}
      {evening && (
        <>
          {[-7, 0, 7].map((x, i) => (
            <SpotFrom
              key={x}
              position={[x, sourceY, truss.z]}
              target={[x * 0.5, stageTop, frontZ - 4]}
              color={lightColors[i % lightColors.length]}
              intensity={i === 1 ? 650 : 1500} // the middle one shares its spot with the key light
              angle={0.55}
            />
          ))}
          {/* White key light on the performers (downstage center). */}
          <SpotFrom position={[0, sourceY, truss.z]} target={[0, stageTop + 1, frontZ - 3]} color="#ffeedd" intensity={430} angle={0.5} />
          {/* Soft warm-white light under the roof: back wall, wings, underside. */}
          {[-8, 8].map((x) => (
            <pointLight key={x} position={[x, roof.eaveHeight - FASCIA - 3.5, frontZ - 6]} color="#ffe9d0" intensity={150} distance={30} decay={2} />
          ))}
          {/* Spill onto the front rows (C row 1 is about 16 m from the arc center). */}
          <SpotFrom position={[0, sourceY, truss.z]} target={[0, 0.5, 17]} color="#ffd9a8" intensity={300} angle={0.8} />
        </>
      )}

      {/* Rough stone back wall. */}
      <mesh geometry={res.wall} position={[0, s.backWall.height / 2, s.backWall.z]} receiveShadow castShadow>
        <meshStandardMaterial key={wallMaps ? "maps" : "plain"} color={colors.backWall} map={res.stone} roughness={0.95} {...wallMaps} />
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
            <ScreenMaterial seed={i} strength={palette.screen} />
          </mesh>
          {/* Pole from the ground (local y = -center.y) up to the screen's bottom edge. */}
          <mesh position={[0, -sc.center[1] / 2 - sc.height / 4, -0.2]}>
            <boxGeometry args={[0.35, sc.center[1] - sc.height / 2, 0.35]} />
            <meshStandardMaterial color={colors.column} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Band set-up, cables and performers (built after the first picture, see Later). `fine`: full detail. */
export function StageGear({ venue, fine, buffered, animate }: { venue: VenueConfig; fine: boolean; buffered: boolean; animate: boolean }) {
  const s = venue.scenery;
  const stage = venue.stage;
  const gear = useMemo(() => (s ? stageGearGeometry(s.stageGear, s.performers, stage.height, stage.position[2] - stage.depth + 0.3, fine) : null), [s, stage, fine]);
  useEffect(
    () => () => {
      gear?.body?.dispose();
      gear?.metal?.dispose();
    },
    [gear],
  );
  const lift = useMemo(() => ({ drums: RISER, keys: s?.stageGear.find((g) => g.kind === "keys")?.up ?? 0 }), [s]);
  return (
    <>
      {fine && s && (
        <group position-y={stage.height}>
          <Performers performers={s.performers} lift={lift} buffered={buffered} animate={animate} />
        </group>
      )}
      {gear?.body && (
        <mesh geometry={gear.body} castShadow receiveShadow>
          <meshStandardMaterial vertexColors roughness={0.72} />
        </mesh>
      )}
      {gear?.metal && (
        <mesh geometry={gear.metal} castShadow>
          <meshStandardMaterial vertexColors roughness={0.28} metalness={0.9} side={THREE.DoubleSide} />
        </mesh>
      )}
    </>
  );
}

/** Ribs seen from far away: a strong normal map would only flicker. */
const ROOF_NORMAL = new THREE.Vector2(0.4, 0.4);

const screenVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** Moving abstract concert picture: a turning burst of light, drifting color and falling sparks, as LED dots. */
const screenFragment = /* glsl */ `
uniform float uTime;
uniform float uSeed;
uniform float uStrength;
varying vec2 vUv;
float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  // LED panel: one flat color per dot.
  vec2 dots = vec2(220.0, 130.0);
  vec2 cell = (floor(vUv * dots) + 0.5) / dots;
  vec2 p = (cell - 0.5) * vec2(1.7, 1.0);
  float t = uTime * 0.32 + uSeed * 3.7;
  vec2 c = vec2(0.28 * sin(t * 0.9), 0.1 * cos(t * 0.7));
  vec2 q = p - c;
  float r = length(q);
  float a = atan(q.y, q.x);
  float rays = pow(0.5 + 0.5 * sin(a * 9.0 + t * 2.0 + sin(r * 7.0 - t * 3.0)), 3.0);
  float rings = pow(0.5 + 0.5 * sin(r * 26.0 - t * 7.0), 6.0) * smoothstep(0.75, 0.1, r);
  float veil = 0.5 + 0.5 * sin(p.x * 4.0 + sin(p.y * 5.0 + t) * 1.4 + t);
  vec3 col = mix(vec3(0.02, 0.03, 0.12), mix(vec3(0.04, 0.10, 0.42), vec3(0.34, 0.05, 0.40), 0.5 + 0.5 * sin(t * 0.5 + r * 3.0)), veil * 0.85);
  col += mix(vec3(1.0, 0.28, 0.5), vec3(0.2, 0.55, 1.0), 0.5 + 0.5 * sin(t * 0.7 - r * 4.0)) * rays * smoothstep(0.95, 0.05, r) * 0.7;
  col += vec3(1.0, 0.86, 0.7) * (rings * 0.14 + 0.04 / (r + 0.06));
  // Sparks falling through the picture.
  vec2 g = vec2(cell.x * 110.0, cell.y * 65.0 + t * 9.0 + h1(vec2(floor(cell.x * 110.0), uSeed)) * 40.0);
  col += vec3(0.8, 0.9, 1.0) * 0.7 * step(0.985, h1(floor(g) + uSeed));
  // Gaps between the dots, only where they are large enough to see.
  vec2 f = abs(fract(vUv * dots) - 0.5);
  float px = max(fwidth(vUv.x * dots.x), fwidth(vUv.y * dots.y));
  col *= mix(1.0 - smoothstep(0.32, 0.5, max(f.x, f.y)) * 0.75, 0.8, clamp(px, 0.0, 1.0));
  gl_FragColor = vec4(max(col, vec3(0.0)) * uStrength, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function ScreenMaterial({ seed, strength }: { seed: number; strength: number }) {
  const ref = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uSeed: { value: seed }, uStrength: { value: 1 } }), [seed]);
  useFrame(({ clock }) => {
    const u = ref.current?.uniforms;
    if (!u) return;
    u.uTime.value = clock.elapsedTime;
    u.uStrength.value = strength;
  });
  return <shaderMaterial ref={ref} vertexShader={screenVertex} fragmentShader={screenFragment} uniforms={uniforms} />;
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
varying vec3 vWorld;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = -mv.xyz;
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * mv;
}`;

const beamFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
uniform float uTime;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vWorld;
// NaN-safe: normalize() and pow() of zero are undefined on some GPUs (e.g.
// ANGLE/D3D11), and one NaN pixel turns the whole bloom pass black.
vec3 safeNormalize(vec3 v, vec3 fallback) {
  float l = length(v);
  return l > 1e-5 ? v / l : fallback;
}
float h3(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
void main() {
  float y = clamp(vUv.y, 0.0, 1.0);
  // Brighter near the lamp (uv.y = 1 at the cone tip), gone at the far end.
  float along = y * y * (0.35 + 0.65 * y * y);
  float facing = abs(dot(safeNormalize(vNormal, vec3(0.0, 0.0, 1.0)), safeNormalize(vView, vec3(0.0, 0.0, 1.0))));
  // Haze: slow clouds drifting through the light.
  vec3 w = vWorld * 0.42 + vec3(uTime * 0.12, -uTime * 0.05, uTime * 0.04);
  float haze = 0.35 + 0.9 * n3(w) * n3(w * 2.3 + 4.0) * 2.0;
  float a = clamp(along * facing * facing * facing * uStrength * haze, 0.0, 1.0);
  gl_FragColor = vec4(max(uColor, vec3(0.0)) * a, a);
}`;

/** Soft additive light cone from a lamp to a point, swaying a little. */
function Beam({ from, to, color, spread, strength, sway }: { from: [number, number, number]; to: [number, number, number]; color: string; spread: number; strength: number; sway: number }) {
  const mesh = useRef<THREE.Mesh>(null);
  const [ax, ay, az] = from;
  const [bx, by, bz] = to;
  const { geometry, turn } = useMemo(() => {
    const d = new THREE.Vector3(bx - ax, by - ay, bz - az);
    const len = d.length();
    const geo = new THREE.ConeGeometry(len * spread, len, 24, 1, true);
    // Cone tip (+y) at the lamp, base at the target.
    geo.translate(0, -len / 2, 0);
    return { geometry: geo, turn: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), d.normalize()) };
  }, [ax, ay, az, bx, by, bz, spread]);
  const uniforms = useMemo(() => ({ uColor: { value: new THREE.Color(color) }, uStrength: { value: strength }, uTime: { value: 0 } }), [color, strength]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const tilt = useMemo(() => ({ q: new THREE.Quaternion(), e: new THREE.Euler() }), []);
  useFrame(({ clock }) => {
    const m = mesh.current;
    if (!m) return;
    const t = clock.elapsedTime;
    tilt.e.set(Math.sin(t * 0.23 + sway * 1.7) * 0.06, 0, Math.sin(t * 0.31 + sway) * 0.09);
    m.quaternion.copy(tilt.q.setFromEuler(tilt.e)).multiply(turn);
    (m.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
  });
  return (
    <mesh ref={mesh} geometry={geometry} position={from} quaternion={turn} renderOrder={5}>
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
 * a fascia band and the flat underside. UVs are meters, ribs run downhill.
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
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, axis: "x" | "z") => {
    for (const p of [a, b, c]) {
      pos.push(p.x, p.y, p.z);
      // u along the eave, v down the slope (close enough: the roof is shallow).
      uv.push(axis === "x" ? p.x : p.z, (axis === "x" ? p.z : p.x) + p.y);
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
