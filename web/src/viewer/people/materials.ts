// Materials of the detailed people: cloth (weave, seams, stripes and checks,
// fine creases), skin and hair (strands with a shine along them). One of each
// for all people, so switching seats never compiles a shader again.

import * as THREE from "three";
import { crowdPalette } from "@/theme";
import { type SurfaceCode, withStageGlow } from "../stageGlow";

/** Vertex shades are stored as 0..1 for 0..COLOR_RANGE (see parts.ts). */
const COLOR_RANGE = "1.25";

/** Bends the normal by a height in meters (bump mapping without a texture). */
const BUMP = /* glsl */ `
  vec3 bumped(vec3 n, vec3 pos, float h) {
    vec3 dx = dFdx(pos);
    vec3 dy = dFdy(pos);
    vec3 r1 = cross(dy, n);
    vec3 r2 = cross(n, dx);
    float det = dot(dx, r1);
    vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    vec3 b = abs(det) * n - g;
    float l = length(b);
    return l > 1e-12 ? b / l : n;
  }`;

const SHADE_VERTEX = {
  vertexHead: "attribute vec4 shade;\nvarying vec4 vShade;",
  vertexMain: "vShade = shade;",
};

const cloth: SurfaceCode = {
  name: "people-cloth",
  ...SHADE_VERTEX,
  head: /* glsl */ `
    varying vec4 vShade;
    ${BUMP}
    float clothHeight;
    float hem;
    float bandAt(float x, float a, float b) { float s = fwidth(x) + 1e-5; return smoothstep(a - s, a + s, x) * (1.0 - smoothstep(b - s, b + s, x)); }
    // 1 on a line of half width w around x = 0, softened to the pixel size.
    float seamLine(float x, float w) { float s = fwidth(x) + 1e-5; return 1.0 - smoothstep(w, w + s, abs(x)); }
    // A repeating band pattern that turns into its mean where it gets smaller than a pixel.
    float bands(float x, float duty) { float s = fwidth(x) + 1e-5; float f = abs(fract(x) - 0.5) * 2.0; return mix(smoothstep(1.0 - duty - s, 1.0 - duty + s, f), duty, clamp(s * 1.5, 0.0, 1.0)); }`,
  color: /* glsl */ `
    float kind = floor(vShade.a * 255.0 / 16.0 + 0.01);
    float seed = vColor.a;
    // The cloth laid flat: around the sides and over the shoulders. Counted from the
    // back (z = -0.1), so the bulge of the shoulder blades does not bend the pattern.
    float depth = max(vLocal.z + 0.1, 0.0);
    vec2 on = vec2(vLocal.x + sign(vLocal.x) * depth * smoothstep(0.1, 0.2, abs(vLocal.x)), vLocal.y + depth * 0.85 * smoothstep(0.4, 0.5, vLocal.y));
    vec3 q = vLocal + seed * 3.7;
    float mottle = sNoise(q * vec3(36.0, 30.0, 36.0));
    float grain = sNoise(q * 330.0);
    float upper = step(kind, 4.5);
    vec3 tint = diffuseColor.rgb;
    clothHeight = (mottle - 0.5) * 0.0016 + (grain - 0.5) * 0.00008;
    if (kind < 0.5 || (kind > 1.5 && kind < 2.5)) {
      // Striped T-shirts and sweaters.
      if (seed < 0.17) tint = mix(tint, tint * 0.25 + 0.33 * step(dot(tint, vec3(0.33)), 0.12), bands(on.y / 0.034, 0.36));
    }
    if (kind > 0.5 && kind < 1.5 && seed < 0.34) {
      // Checked shirts: two crossing bands and a thin light line.
      float u = bands(on.x / 0.052, 0.42);
      float v = bands(on.y / 0.052, 0.42);
      tint = mix(tint, tint * vec3(0.32, 0.28, 0.34), (u + v) * 0.5);
      tint += 0.09 * (bands(on.x / 0.052 + 0.5, 0.07) + bands(on.y / 0.052 + 0.5, 0.07));
    }
    if (kind > 1.5 && kind < 2.5) {
      // Knitted: rows of slanted stitches.
      vec2 st = on / vec2(0.0085, 0.0072);
      float leg = abs(fract(st.x) - 0.5) * 2.0;
      float soft = clamp(1.3 - fwidth(st.y) * 1.8, 0.0, 1.0);
      float stitch = (0.5 + 0.5 * sin((st.y + leg * 0.9) * 6.2832)) * (0.45 + 0.55 * sin(leg * 3.1416));
      tint *= mix(1.0, 0.72 + 0.52 * stitch, soft);
      clothHeight += stitch * 0.0007 * soft;
    }
    if (kind > 2.5 && kind < 3.5) tint = mix(tint, tint * 1.35 + 0.02, smoothstep(0.55, 0.85, grain) * 0.4);
    if (kind > 3.5 && kind < 4.5 && seed < 0.3) tint = mix(vec3(0.055, 0.095, 0.17), vec3(0.16, 0.23, 0.33), mottle * 0.6 + grain * 0.4); // denim
    if (kind > 7.5) {
      // Headscarf (8 on the head, 9 on the shoulders): plain or a simple print, and a stitched edge.
      hem = vShade.b * ${COLOR_RANGE} * 0.03;
      vec3 dir = normalize(vLocal - vec3(0.0, 0.76, 0.0));
      vec2 flat2 = kind < 8.5 ? dir.xy * sqrt(2.0 / (1.15 - dir.z)) * 0.105 : vec2(vLocal.x, vLocal.y + depth * 0.85 * smoothstep(0.42, 0.55, vLocal.y));
      float dark = step(dot(tint, vec3(0.33)), 0.12);
      vec3 ink = mix(tint * 0.45, tint * 1.5 + 0.12, dark);
      if (seed < 0.2) {
        // Small dots, every other row shifted.
        vec2 g = flat2 / 0.019;
        g.x += 0.5 * mod(floor(g.y), 2.0);
        float px = fwidth(g.y) + 1e-4;
        tint = mix(tint, ink, mix(1.0 - smoothstep(0.16 - px, 0.16 + px, length(fract(g) - 0.5)), 0.09, clamp(px * 2.0 - 0.4, 0.0, 1.0)));
      } else if (seed < 0.36) {
        // Loose little leaves.
        vec2 g = flat2 / 0.03;
        vec2 c = floor(g);
        float turn = sHash(vec3(c, 3.0)) * 6.28;
        vec2 f = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * (fract(g) - 0.5);
        float px = fwidth(g.y) + 1e-4;
        float leaf = abs(f.y) - 0.1 * (1.0 - f.x * f.x * 14.0);
        tint = mix(tint, ink, (1.0 - smoothstep(-px, px, leaf)) * step(abs(f.x), 0.27) * 0.75);
      } else if (seed < 0.48 && kind > 8.5) {
        // A border along the edge.
        tint = mix(tint, ink, bandAt(hem, 0.012, 0.018) + 0.7 * bandAt(hem, 0.021, 0.0225));
      }
      tint *= 1.0 - 0.3 * bandAt(hem, 0.0045, 0.0058) - 0.18 * (1.0 - smoothstep(0.0, 0.002, hem));
      // Thin cloth: soft shallow creases instead of the mottled bulges.
      clothHeight = (sNoise(vec3(q.x * 26.0 + q.y * 14.0, q.y * 9.0, q.z * 20.0)) - 0.5) * 0.0011 + (grain - 0.5) * 0.00004;
    }
    if (upper > 0.5) {
      // Seams: where the sleeves are set in, the yoke of a shirt, the middle of a jacket's back.
      float set = abs(vLocal.x) - (0.158 + (0.52 - vLocal.y) * 0.05);
      float line = seamLine(set, 0.0011) * step(0.36, vLocal.y);
      if (kind > 0.5 && kind < 1.5) line = max(line, seamLine(on.y - 0.468 - abs(vLocal.x) * 0.05, 0.001) * step(vLocal.z, -0.03));
      if (kind > 3.5) line = max(line, seamLine(vLocal.x, 0.0011) * step(vLocal.z, -0.05) * step(vLocal.y, 0.575));
      tint *= 1.0 - 0.35 * line;
    }
    vec3 fall = kind > 7.5 ? vShade.rrr : vShade.rgb;
    diffuseColor.rgb = tint * fall * ${COLOR_RANGE} * (0.86 + 0.2 * mottle + 0.12 * grain);
    diffuseColor.a = 1.0;`,
  // Edges of hoods and scarves in the middle of the back lie in the shadow of the body.
  reached: "smoothstep(-0.16, -0.105, vLocal.z)",
  normal: "normal = bumped(normal, -vViewPosition, clothHeight);",
};

const skin: SurfaceCode = {
  name: "people-skin",
  ...SHADE_VERTEX,
  uniforms: { uHair: { value: crowdPalette.hair.map((c) => new THREE.Color(c)) } },
  head: `varying vec4 vShade;\nuniform vec3 uHair[${crowdPalette.hair.length}];\nfloat stubble;`,
  color: /* glsl */ `
    float tone = sNoise(vLocal * 70.0);
    diffuseColor.rgb *= vShade.rgb * ${COLOR_RANGE} * mix(vec3(0.97, 0.93, 0.92), vec3(1.03, 1.02, 1.01), tone);
    // Shaved and thinning hair, painted: fine short streaks where the pixels are small enough for them.
    float cover = vShade.a;
    stubble = 0.0;
    if (cover > 0.004) {
      float near = smoothstep(0.0011, 0.0003, length(fwidth(vLocal)));
      float streak = mix(0.5, sNoise(vec3(vLocal.x * 1100.0, vLocal.y * 420.0, vLocal.z * 1100.0)), near);
      stubble = clamp(cover + (streak - 0.5) * 2.2 * cover * (1.0 - cover), 0.0, 1.0);
      vec3 hairTone = uHair[int(vColor.a * ${crowdPalette.hair.length}.0)];
      diffuseColor.rgb = mix(diffuseColor.rgb, hairTone * (0.42 + 0.62 * streak), stubble * 0.94);
    }
    diffuseColor.a = 1.0;`,
  roughness: "roughnessFactor = mix(roughnessFactor, 0.92, stubble);",
  // Light that enters the skin comes out redder at the edge of the shadow.
  light: /* glsl */ `{
      #if NUM_DIR_LIGHTS > 0
        float wrapped = dot(normal, directionalLights[0].direction);
        float soft = smoothstep(-0.45, 0.1, wrapped) * (1.0 - smoothstep(0.0, 0.5, wrapped));
        outgoingLight += diffuseColor.rgb * directionalLights[0].color * vec3(0.03, 0.011, 0.007) * soft * (1.0 - stubble);
      #endif
    }`,
};

const strands = { value: null as THREE.Texture | null };

const hair: SurfaceCode = {
  name: "people-hair",
  uniforms: { uStrands: strands },
  vertexHead: "attribute vec3 flow;\nattribute vec2 tone;\nvarying vec3 vFlow;\nvarying vec2 vTone;\nvarying vec2 vStrand;",
  vertexMain: /* glsl */ `
    vTone = tone;
    vStrand = uv;
    vec3 along = flow;
    #ifdef USE_BATCHING
      along = mat3(batchingMatrix) * along;
    #endif
    vFlow = (viewMatrix * vec4(mat3(modelMatrix) * along, 0.0)).xyz;`,
  head: "uniform sampler2D uStrands;\nvarying vec3 vFlow;\nvarying vec2 vTone;\nvarying vec2 vStrand;\nfloat strandLight;",
  color: /* glsl */ `
    if (vStrand.x >= 0.0) {
      vec4 s = texture2D(uStrands, vStrand);
      strandLight = s.r;
      diffuseColor.a = s.a;
    } else {
      strandLight = sNoise(vec3(vLocal.x * 300.0, vLocal.y * 40.0, vLocal.z * 300.0));
      // Short stubble at the hairline.
      // The parting: a thin line where the skin shows.
      if (abs(vStrand.y) < 0.012 * (-1.0 - vStrand.x)) discard;
      diffuseColor.a = vTone.y >= 0.99 ? 1.0 : clamp(vTone.y * 1.9 - 0.9 * sNoise(vLocal * 900.0) + 0.05, 0.0, 1.0);
    }
    diffuseColor.rgb *= vTone.x * (0.5 + 0.95 * strandLight);`,
  // Ribbons are lit like the round head they lie on, from both sides.
  normal: "normal = normalize(vNormal);",
  // Shine of fibers (after Kajiya and Kay): two bands across the strands, one tinted by the hair.
  light: /* glsl */ `{
      vec3 t = normalize(vFlow + normal * (strandLight - 0.5) * 0.35);
      vec3 v = normalize(vViewPosition);
      #if NUM_DIR_LIGHTS > 0
        vec3 hl = normalize(directionalLights[0].direction + v);
        float th = dot(t, hl);
        float s1 = pow(max(1.0 - th * th, 0.0), 70.0);
        float th2 = dot(normalize(t + normal * 0.14), hl);
        float s2 = pow(max(1.0 - th2 * th2, 0.0), 18.0);
        float open = smoothstep(-0.15, 0.5, dot(normal, directionalLights[0].direction)) * vTone.x * (vStrand.x < 0.0 ? 0.3 : 1.0);
        outgoingLight += directionalLights[0].color * open * (s1 * 0.028 + s2 * 0.11 * diffuseColor.rgb) * (0.35 + strandLight);
      #endif
    }`,
};

/**
 * Picture of strands for the hair ribbons: four columns, each with a different
 * bundle; r = brightness of the strand, a = cover, thinning out toward the tip.
 */
function strandTexture(): THREE.DataTexture {
  const w = 256;
  const h = 256;
  const data = new Uint8Array(w * h * 4);
  let seed = 7;
  const r = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return ((seed >>> 8) & 0xffff) / 0xffff;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[(y * w + x) * 4] = 110;
  const column = w / 4;
  for (let c = 0; c < 4; c++) {
    const n = 8;
    for (let i = 0; i < n; i++) {
      const x0 = 5 + ((i + 0.2 + r() * 0.6) / n) * (column - 10);
      const reach = 0.55 + 0.45 * r();
      const bend = (r() - 0.5) * 9;
      const wave = r() * 6.28;
      const thick = 2 + r() * 2.2;
      const light = 45 + 210 * r();
      for (let y = 0; y < h; y++) {
        const t = y / (h - 1);
        if (t > reach) break;
        const half = thick * (1 - (t / reach) ** 3 * 0.8);
        // Strands gather a little toward the tip.
        const x = c * column + (x0 + bend * t * t + Math.sin(wave + t * 5) * 1.4) * (1 - t * 0.16) + column * 0.08 * t;
        for (let px = Math.floor(x - half - 1); px <= x + half + 1; px++) {
          if (px < c * column + 1 || px >= (c + 1) * column - 1) continue;
          const cover = Math.max(0, Math.min(1, half + 0.5 - Math.abs(px - x)));
          const k = (y * w + px) * 4;
          if (cover * 255 > data[k + 3]) data[k + 3] = cover * 255;
          if (cover > 0.4) data[k] = light * (1 - (0.3 * Math.abs(px - x)) / half);
        }
      }
    }
  }
  const t = new THREE.DataTexture(data, w, h);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

type Materials = Record<"cloth" | "skin" | "hair", THREE.MeshStandardMaterial>;
let audience: Materials | null = null;
let onStage: Materials | null = null;

/** Performers stand in the stage lights themselves: no glow from the stage, no dimmed surroundings. */
const LIT = { uStageColor: { value: new THREE.Color(0, 0, 0) }, uCrowd: { value: 1 } };

function make(extra: Record<string, THREE.IUniform>): Materials {
  strands.value ??= strandTexture();
  const own = (c: SurfaceCode): SurfaceCode => ({ ...c, uniforms: { ...c.uniforms, ...extra } });
  const hairMaterial = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.3, envMapIntensity: 0.5 });
  // Soft strand edges on the multisampled buffer.
  hairMaterial.alphaToCoverage = true;
  return {
    cloth: withStageGlow(new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0 }), "cloth", true, own(cloth)),
    skin: withStageGlow(new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, envMapIntensity: 0.45 }), "skin", true, own(skin)),
    hair: withStageGlow(hairMaterial, "hair", true, own(hair)),
  };
}

/** Materials of people in the audience (or any seated people). */
export const peopleMaterials = () => (audience ??= make({}));
/** The same for people on a stage. */
export const performerMaterials = () => (onStage ??= make(LIT));
