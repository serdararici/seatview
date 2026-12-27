"use client";

// Distant city blocks as one instanced mesh of boxes. Windows are drawn in the
// shader from the world position (a grid of floors and bays on every wall), so
// no textures are needed and window size stays the same on every building. In
// the evening a share of the windows is lit; by day they are dark glass.

import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { cityBuildings } from "@/engine/layout/scenery";
import type { VenueConfig } from "@/engine/types";
import { type LightMode, scenePalettes } from "@/theme";

interface Props {
  venue: VenueConfig;
  mode: LightMode;
  /** Share of the buildings to draw, 0..1. */
  share: number;
}

export default function City({ venue, mode, share }: Props) {
  const all = useMemo(() => cityBuildings(venue), [venue]);
  const buildings = useMemo(() => {
    const step = Math.max(1, Math.round(1 / Math.max(0.05, share)));
    return all.filter((_, i) => i % step === 0);
  }, [all, share]);
  const palette = scenePalettes[mode];
  const facade = palette.facade;

  const { mesh, uniforms } = useMemo(() => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    const uniforms = {
      uWindow: { value: new THREE.Color() },
      // x = share of lit windows (evening), y = dark glass strength (day).
      uWindowMix: { value: new THREE.Vector2() },
    };
    const material = new THREE.MeshStandardMaterial({ roughness: 0.9 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vCityPos;\nvarying vec3 vCityNormal;")
        .replace(
          "#include <worldpos_vertex>",
          `#include <worldpos_vertex>
          vec4 cityWorld = vec4(transformed, 1.0);
          mat3 cityRot = mat3(modelMatrix);
          #ifdef USE_INSTANCING
            cityWorld = instanceMatrix * cityWorld;
            cityRot = cityRot * mat3(instanceMatrix);
          #endif
          vCityPos = (modelMatrix * cityWorld).xyz;
          vCityNormal = normalize(cityRot * objectNormal);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          varying vec3 vCityPos;
          varying vec3 vCityNormal;
          uniform vec3 uWindow;
          uniform vec2 uWindowMix;
          float cityHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          {
            // Bays 3.2 m wide and floors 3.4 m high on vertical walls only.
            float wall = step(0.5, 1.0 - abs(vCityNormal.y));
            vec2 along = normalize(vec2(-vCityNormal.z, vCityNormal.x) + 1e-5);
            vec2 cell = vec2(dot(vCityPos.xz, along) / 3.2, vCityPos.y / 3.4);
            vec2 f = fract(cell);
            float pane = step(0.22, f.x) * step(f.x, 0.78) * step(0.28, f.y) * step(f.y, 0.78);
            float isWindow = pane * wall * step(3.0, vCityPos.y);
            float lit = step(1.0 - uWindowMix.x, cityHash(floor(cell) + floor(vCityPos.xz / 40.0)));
            diffuseColor.rgb = mix(diffuseColor.rgb, uWindow, isWindow * uWindowMix.y);
            totalEmissiveRadiance += uWindow * isWindow * lit * 0.9;
          }`,
        );
    };
    const mesh = new THREE.InstancedMesh(geo, material, buildings.length);
    // Transforms and facade colors are written once here (a fresh mesh per
    // building list and light mode; a few hundred boxes are cheap to rebuild).
    const o = new THREE.Object3D();
    const base = new THREE.Color(facade);
    const c = new THREE.Color();
    buildings.forEach((b, i) => {
      o.position.set(b.x, b.y - 1, b.z); // sink 1 m so uneven ground never shows a gap
      o.rotation.set(0, b.rotation, 0);
      o.scale.set(b.size2, b.size + 1, b.size2 * (0.7 + 0.6 * b.tint));
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i, c.copy(base).multiplyScalar(0.8 + 0.4 * b.tint));
    });
    mesh.computeBoundingSphere();
    return { mesh, uniforms };
  }, [buildings, facade]);

  useLayoutEffect(() => {
    uniforms.uWindow.value.set(palette.window);
    uniforms.uWindowMix.value.set(palette.windowLitShare, mode === "day" ? 0.85 : 0);
  }, [uniforms, palette, mode]);

  useLayoutEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    },
    [mesh],
  );

  return <primitive object={mesh} />;
}
