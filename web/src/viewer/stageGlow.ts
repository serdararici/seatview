// The light of the stage on the audience, as a small addition to the standard
// material: soft light on everything that faces the stage, and a thin rim on
// the outline of people and seats seen against it. Falls off with distance,
// so the front rows catch most of it. Shared uniforms, updated by StageSet.

import * as THREE from "three";

export const stageGlow = {
  /** World position the light seems to come from. */
  uStagePos: { value: new THREE.Vector3(0, 5, 4) },
  /** Color times strength; black switches the effect off (day). */
  uStageColor: { value: new THREE.Color(0, 0, 0) },
  /** How much of the other light reaches people: they sit in the dark while the steps around them are lit. */
  uCrowd: { value: 1 },
};

/** What else the material needs on top of the glow. */
export type SurfaceKind = "cloth" | "skin" | "hair" | "seat";

const DETAIL: Record<SurfaceKind, string> = {
  // Weave and a slightly uneven dye.
  cloth: /* glsl */ `
    float weave = sNoise(vLocal * 210.0) * 0.5 + sNoise(vLocal * 34.0) * 0.5;
    diffuseColor.rgb *= 0.84 + 0.32 * weave;`,
  skin: "",
  // Strands: fine streaks along the fall of the hair, lighter and darker.
  hair: /* glsl */ `
    float strand = sNoise(vec3(vLocal.x * 420.0, vLocal.y * 16.0, vLocal.z * 420.0));
    float lock = sNoise(vec3(vLocal.x * 110.0, vLocal.y * 9.0, vLocal.z * 110.0));
    diffuseColor.rgb *= 0.45 + 0.75 * strand + 0.45 * lock;`,
  // Plastic: sun-bleached patches, dust on the pan and fine scratches.
  seat: /* glsl */ `
    float patch1 = sNoise(vLocal * 9.0 + vSeed * 61.0);
    float dust = sNoise(vLocal * 55.0 + vSeed * 17.0);
    float worn = smoothstep(0.55, 0.95, patch1);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.72 + vec3(0.05, 0.055, 0.06), worn * 0.55);
    diffuseColor.rgb *= 0.9 + 0.16 * dust;`,
};

const ROUGHNESS: Partial<Record<SurfaceKind, string>> = {
  seat: "roughnessFactor = clamp(roughnessFactor + worn * 0.3 + (dust - 0.5) * 0.16, 0.12, 1.0);",
  hair: "roughnessFactor = clamp(roughnessFactor + (strand - 0.5) * 0.3, 0.2, 1.0);",
};

/** Extra shader code of a material that brings its own surface (viewer/people/materials.ts). */
export interface SurfaceCode {
  /** Name for the program cache. */
  name: string;
  uniforms?: Record<string, THREE.IUniform>;
  vertexHead: string;
  vertexMain: string;
  head: string;
  color: string;
  roughness?: string;
  normal?: string;
  /** Expression 0..1: how much of the stage light reaches this point; default 1. */
  reached?: string;
  /** Runs before the stage light is added; may change outgoingLight. */
  light?: string;
}

/** Adds the stage light (and the surface detail, when `detailed`) to a standard material. */
export function withStageGlow<T extends THREE.MeshStandardMaterial>(material: T, kind: SurfaceKind, detailed: boolean, own?: SurfaceCode): T {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, stageGlow, own?.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uStagePos;\nvarying vec3 vStageDir;\nvarying vec3 vLocal;\nvarying float vSeed;\n" + (own?.vertexHead ?? ""))
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vStageDir = (viewMatrix * vec4(uStagePos, 1.0)).xyz - mvPosition.xyz;
        vLocal = position;
        #ifdef USE_INSTANCING
          vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 437.58);
        #else
          vSeed = 0.0;
        #endif
        ${own?.vertexMain ?? ""}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uStageColor;
        uniform float uCrowd;
        varying vec3 vStageDir;
        varying vec3 vLocal;
        varying float vSeed;
        float sHash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        float sNoise(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(sHash(i), sHash(i + vec3(1, 0, 0)), f.x), mix(sHash(i + vec3(0, 1, 0)), sHash(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(sHash(i + vec3(0, 0, 1)), sHash(i + vec3(1, 0, 1)), f.x), mix(sHash(i + vec3(0, 1, 1)), sHash(i + vec3(1, 1, 1)), f.x), f.y),
            f.z);
        }
        ${own?.head ?? ""}`,
      )
      .replace("#include <color_fragment>", `#include <color_fragment>\n${own ? own.color : detailed ? DETAIL[kind] : ""}`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${own ? (own.roughness ?? "") : detailed ? (ROUGHNESS[kind] ?? "") : ""}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${own?.normal ?? ""}`)
      .replace(
        "#include <opaque_fragment>",
        `{
          ${own?.light ?? ""}
          ${kind === "seat" ? "" : "outgoingLight *= uCrowd;"}
          float sd = length(vStageDir);
          vec3 sl = vStageDir / max(sd, 1e-3);
          vec3 sv = normalize(vViewPosition);
          // Falls off with distance; capped, so the first rows are lit but not washed out.
          float reach = min(0.32, 1.0 / (1.0 + sd * sd / 260.0));
          float facing = dot(normal, sl);
          float edge = 1.0 - clamp(abs(dot(normal, sv)), 0.0, 1.0);
          // Rim: only at the outline, only on the side of the stage, only when looking toward it.
          float rim = edge * edge * edge * smoothstep(-0.35, 0.55, facing) * smoothstep(-0.25, 0.8, dot(-sv, sl));
          outgoingLight += uStageColor * reach * (${own?.reached ?? "1.0"}) * (diffuseColor.rgb * max(facing, 0.0) * 0.9 + rim * (${kind === "skin" ? "0.06 + 1.0" : "0.3 + 1.2"} * diffuseColor.rgb));
        }
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `stage-${kind}-${detailed}-${own?.name ?? ""}`;
  return material;
}
