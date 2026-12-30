"use client";

// Reflections: a small cube map rendered once from a few colored panels that
// stand for what really surrounds the seats (sky, bright stage, the row of
// warm colonnade lamps). Gives plastic, metal and polished stone something to
// reflect without downloading an HDR file.

import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import * as THREE from "three";
import { type LightMode, scenePalettes } from "@/theme";

export default function SceneEnvironment({ mode }: { mode: LightMode }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);

  useEffect(() => {
    const p = scenePalettes[mode];
    const env = new THREE.Scene();
    const add = (g: THREE.BufferGeometry, color: string, strength: number, place: (m: THREE.Mesh) => void, side: THREE.Side = THREE.DoubleSide) => {
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side }));
      place(m);
      env.add(m);
    };
    // Sky above, ground below.
    add(new THREE.SphereGeometry(50, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), p.skyTop, mode === "day" ? 1.1 : 2.2, () => {}, THREE.BackSide);
    add(new THREE.SphereGeometry(50, 24, 12, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.08), p.skyHorizon, mode === "day" ? 1.3 : 1.5, () => {}, THREE.BackSide);
    add(new THREE.SphereGeometry(50, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), p.hemiGround, 0.5, () => {}, THREE.BackSide);
    if (mode === "evening") {
      // The stage in front (−z): a wide warm-white panel with colored edges.
      add(new THREE.PlaneGeometry(26, 9), "#ffe2c4", 5, (m) => m.position.set(0, 6, -30));
      p.stageLights.forEach((c, i) => add(new THREE.PlaneGeometry(6, 8), c, 5, (m) => m.position.set(-24 + i * 16, 9, -29)));
      // Colonnade lamps behind the audience (+z).
      for (let i = -5; i <= 5; i++) {
        add(new THREE.SphereGeometry(0.9, 8, 6), p.lamp, 16, (m) => m.position.set(Math.sin(i * 0.24) * 38, 13, Math.cos(i * 0.24) * 38));
      }
    } else {
      const sun = 0.9;
      add(new THREE.SphereGeometry(3, 12, 8), scenePalettes.day.sun, 40, (m) => m.position.set(Math.sin(sun) * 30, 30, Math.cos(sun) * 30));
    }
    const pmrem = new THREE.PMREMGenerator(gl);
    const target = pmrem.fromScene(env, 0.03);
    // three.js scene properties, set outside of React's render on purpose.
    // eslint-disable-next-line react-hooks/immutability
    scene.environment = target.texture;
    scene.environmentIntensity = p.environment;
    env.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
    pmrem.dispose();
    return () => {
      scene.environment = null;
      target.dispose();
    };
  }, [gl, scene, mode]);

  return null;
}
