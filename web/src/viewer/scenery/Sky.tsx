"use client";

// Sky dome with a vertical gradient and a glow along the horizon, plus stars
// in the evening. The dome is drawn behind everything and ignores fog; the
// fog color matches the horizon so the far ground fades into the sky and no
// ground edge is ever visible.

import { Stars } from "@react-three/drei";
import { useMemo } from "react";
import * as THREE from "three";
import { type LightMode, scenePalettes } from "@/theme";

const vertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // at the far plane: never hides anything
}`;

const fragment = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uGlow;
varying vec3 vDir;
void main() {
  float h = vDir.y;
  // Gradient from the horizon up to the zenith; below the horizon stays horizon-colored.
  vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.55));
  // Horizon glow: strongest right at the horizon, fading within ~10 degrees.
  col += uGlow * exp(-abs(h) * 14.0) * 0.55;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export default function Sky({ mode }: { mode: LightMode }) {
  const p = scenePalettes[mode];
  const uniforms = useMemo(
    () => ({ uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() } }),
    [],
  );
  uniforms.uTop.value.set(p.skyTop);
  uniforms.uHorizon.value.set(p.skyHorizon);
  uniforms.uGlow.value.set(p.horizonGlow);

  return (
    <group>
      <mesh renderOrder={-10} frustumCulled={false}>
        <sphereGeometry args={[3000, 32, 16]} />
        <shaderMaterial
          vertexShader={vertex}
          fragmentShader={fragment}
          uniforms={uniforms}
          side={THREE.BackSide}
          depthWrite={false}
          fog={false}
        />
      </mesh>
      {mode === "evening" && <Stars radius={1200} depth={400} count={2500} factor={18} saturation={0} fade speed={0} />}
    </group>
  );
}
