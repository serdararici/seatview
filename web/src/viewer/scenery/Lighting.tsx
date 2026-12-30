"use client";

// Global light for the two modes. Stage, colonnade and screen lights live with
// their objects (StageSet, Colonnade).
// - "evening": dark blue sky light from above, a weak moon, fog toward the
//   horizon color.
// - "day": sun from the venue's sun direction with soft shadows, bright sky light.

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import type { VenueConfig } from "@/engine/types";
import { type LightMode, scenePalettes } from "@/theme";

/** Distance of the sun/moon light from the venue center, in meters. */
const SUN_DISTANCE = 160;
/** Half size of the shadow camera: covers stage, both tiers and the colonnade. */
const SHADOW_HALF = 75;

interface Props {
  venue: VenueConfig;
  mode: LightMode;
  /** Shadow map size, 0 = no shadows. */
  shadowMap: number;
}

export default function Lighting({ venue, mode, shadowMap }: Props) {
  const p = scenePalettes[mode];
  const sunDir = useMemo(() => {
    const sun = venue.scenery?.sun ?? { azimuth: 0.9, elevation: 0.75 };
    // Day: from the venue's sun direction. Evening: a cool key light high
    // behind the audience, so seat backs, the stage front and its back wall
    // stay readable (as the stand and wall lights do in the night photos).
    const az = mode === "day" ? sun.azimuth : 0.35;
    const el = mode === "day" ? sun.elevation : 0.85;
    return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  }, [venue, mode]);
  const target = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.set(0, 0, 22); // middle of the seating
    return o;
  }, []);

  // Exposure of the renderer's tone mapping (used when post-processing is off).
  useFrame(({ gl }) => {
    gl.toneMappingExposure = p.exposure;
  });

  const shadows = mode === "day" && shadowMap > 0;
  useStillShadows(shadows);
  const pos = sunDir.clone().multiplyScalar(SUN_DISTANCE).add(target.position);

  return (
    <>
      {/* Evening fog starts closer so the distant city sinks into the night haze. */}
      <fog attach="fog" args={[p.fog, mode === "day" ? 450 : 180, mode === "day" ? 2400 : 1100]} />
      <hemisphereLight args={[p.hemiSky, p.hemiGround, p.hemiIntensity]} />
      <primitive object={target} />
      <directionalLight
        key={`${mode}-${shadowMap}`}
        position={pos.toArray()}
        target={target}
        color={mode === "day" ? scenePalettes.day.sun : scenePalettes.evening.moon}
        intensity={mode === "day" ? scenePalettes.day.sunIntensity : scenePalettes.evening.moonIntensity}
        castShadow={shadows}
        shadow-mapSize={[shadowMap || 512, shadowMap || 512]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-radius={4}
        shadow-camera-left={-SHADOW_HALF}
        shadow-camera-right={SHADOW_HALF}
        shadow-camera-top={SHADOW_HALF}
        shadow-camera-bottom={-SHADOW_HALF}
        shadow-camera-near={20}
        shadow-camera-far={SUN_DISTANCE * 2}
      />
    </>
  );
}

/** Frames between two looks at what casts shadows. */
const CASTER_CHECK = 10;

/**
 * The sun stands still, so its shadow map is only drawn again when something
 * that casts a shadow comes, goes or gets another shape (band, trees, a new
 * light), not in every frame and every extra pass of a frame. The players
 * sway by a few centimeters under the roof, out of the sun: that is left out.
 */
function useStillShadows(on: boolean) {
  const last = useRef("");
  const frame = useRef(0);
  useFrame(({ gl, scene }) => {
    gl.shadowMap.autoUpdate = !on;
    if (!on) {
      last.current = "";
      frame.current = 0;
      return;
    }
    if (frame.current++ % CASTER_CHECK !== 0) return;
    let now = "";
    scene.traverseVisible((o) => {
      if (!o.castShadow) return;
      const mesh = o as Partial<THREE.InstancedMesh>;
      now += `${o.id}:${mesh.geometry?.id ?? ""}:${mesh.instanceMatrix?.version ?? ""} `;
    });
    if (now === last.current) return;
    last.current = now;
    gl.shadowMap.needsUpdate = true;
  });
}
