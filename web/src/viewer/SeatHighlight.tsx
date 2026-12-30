"use client";

// Outline around one seat and the person sitting in it: the hovered seat, or
// the seat just chosen (it glows for a moment before the camera dives in).
// A painted seat alone would hide under the person, so the outline follows
// both silhouettes: an inverted hull (back faces) pushed out along the
// normals in screen space, a constant number of pixels wide at any distance.

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HAIR_STYLES, type Person, placementOf } from "@/engine/audience";
import type { Seat } from "@/engine/types";
import { colors } from "@/theme";
import { personGeometry } from "./people/plain";
import { compileQuietly } from "./compile";
import { shellSeatGeometry } from "./seatGeometry";

/** Outline width in CSS px: hover, and the pulse of a chosen seat (from → to). */
const HOVER_WIDTH = 4.5;
const CHOSEN_WIDTH: [number, number] = [3, 7];

const vertexShader = /* glsl */ `
  uniform float uWidth;
  uniform vec2 uResolution;
  void main() {
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * normal);
    vec2 dir = (projectionMatrix * vec4(n, 0.0)).xy;
    float l = length(dir);
    // Push the vertex outward on screen by uWidth pixels (clip.w undoes the perspective divide).
    if (l > 1e-6) clip.xy += dir / l * uWidth * 2.0 / uResolution * clip.w;
    gl_Position = clip;
  }
`;
const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  void main() {
    gl_FragColor = vec4(uColor, uOpacity);
  }
`;

/** Outline look for this frame; k is the progress (0..1) of a chosen seat's swell. */
function setOutline(material: THREE.ShaderMaterial, tone: "hover" | "chosen", k: number, width: number, height: number) {
  const u = material.uniforms;
  u.uResolution.value.set(width, height);
  if (tone === "chosen") {
    // Quick swell over 0.3 s: the seat lights up before the camera moves.
    u.uWidth.value = CHOSEN_WIDTH[0] + (CHOSEN_WIDTH[1] - CHOSEN_WIDTH[0]) * Math.sin(Math.min(1, k) * Math.PI * 0.5);
    u.uColor.value.set(colors.seatSelected);
  } else {
    u.uWidth.value = HOVER_WIDTH;
    u.uColor.value.set(colors.seatHover);
  }
}

interface Props {
  seats: Seat[];
  people: Person[];
  /** Seat to outline, or null. */
  index: number | null;
  tone: "hover" | "chosen";
  /** The scene has all its parts: compile the shader now, not at the first hover. */
  complete: boolean;
  /** Post-processing is on (for compiling). */
  buffered: boolean;
}

export default function SeatHighlight({ seats, people, index, tone, complete, buffered }: Props) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const group = useRef<THREE.Group>(null);
  const started = useRef(0);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
          uWidth: { value: HOVER_WIDTH },
          uResolution: { value: new THREE.Vector2(1, 1) },
          uColor: { value: new THREE.Color(colors.seatHover) },
          uOpacity: { value: 1 },
        },
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );
  // Seat shell with smooth normals (shared vertices), so the pushed hull has no gaps.
  const seatGeo = useMemo(() => {
    const g = shellSeatGeometry(8);
    g.deleteAttribute("normal");
    g.deleteAttribute("uv");
    const m = mergeVertices(g, 1e-4);
    g.dispose();
    m.computeVertexNormals();
    return m;
  }, []);
  const bodyGeos = useMemo(() => HAIR_STYLES.map((h) => personGeometry(h)), []);
  useEffect(
    () => () => {
      material.dispose();
      seatGeo.dispose();
      bodyGeos.forEach((g) => g.dispose());
    },
    [material, seatGeo, bodyGeos],
  );

  useEffect(() => {
    if (complete && group.current) compileQuietly(gl, group.current, camera, scene, buffered);
  }, [complete, buffered, gl, camera, scene]);

  const person = index === null ? undefined : people.find((p) => p.seatIndex === index);

  // Place the seat and body meshes (same transforms as SeatInstances and Audience).
  useLayoutEffect(() => {
    const g = group.current;
    if (!g || index === null) return;
    const s = seats[index];
    const [seatMesh, bodyMesh] = g.children as THREE.Mesh[];
    seatMesh.position.set(...s.position);
    seatMesh.rotation.set(0, s.facing, 0);
    if (person) {
      const pl = placementOf(s, person);
      bodyMesh.geometry = bodyGeos[person.hairStyle] ?? bodyGeos[0];
      bodyMesh.position.set(...pl.origin);
      bodyMesh.rotation.set(pl.lean, pl.yaw, 0, "YXZ");
      bodyMesh.scale.setScalar(pl.scale);
      bodyMesh.visible = true;
    } else {
      bodyMesh.visible = false;
    }
    started.current = performance.now();
  }, [index, tone, person, seats, bodyGeos]);

  useFrame(() => {
    const mesh = group.current?.children[0] as THREE.Mesh | undefined;
    if (!mesh || index === null) return;
    setOutline(mesh.material as THREE.ShaderMaterial, tone, (performance.now() - started.current) / 300, size.width, size.height);
  });

  return (
    <group ref={group} visible={index !== null} userData={{ noProbe: true }}>
      <mesh geometry={seatGeo} material={material} renderOrder={2} />
      <mesh geometry={bodyGeos[0]} material={material} renderOrder={2} />
    </group>
  );
}
