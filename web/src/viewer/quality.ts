// Render quality tiers. The tier is guessed from the device at start and
// lowered automatically if the frame rate stays low (see SeatScene). It can be
// forced with ?quality=low|medium|high (for testing).

export type Quality = "low" | "medium" | "high";

export interface QualitySettings {
  /** Device pixel ratio range for the canvas. */
  dpr: [number, number];
  /** Shadow map size of the sun (0 = no shadows). */
  shadowMap: number;
  /** Bloom and post-processing. */
  postprocessing: boolean;
  /** Real surface textures (about 1.6 MB), worn seats with painted numbers. */
  textures: boolean;
  /** Reflections from the surroundings. */
  environment: boolean;
  /** Ambient occlusion: soft darkening in corners and between people. */
  occlusion: boolean;
  /** Leaf cards per tree crown. */
  leafCards: number;
  /** Radius around the seat with the smooth, coarser people, in meters (0 = none). */
  midRadius: number;
  /** Share of trees and city blocks drawn. */
  treeShare: number;
  cityShare: number;
  /** Arc segments of the seat backs. */
  seatDetail: number;
  /** Additive light beams from the stage lights. */
  beams: boolean;
  /** Trees cast sun shadows. */
  treeShadows: boolean;
}

export const QUALITY: Record<Quality, QualitySettings> = {
  low: { dpr: [1, 1], shadowMap: 0, postprocessing: false, textures: false, environment: false, occlusion: false, leafCards: 22, midRadius: 0, treeShare: 0.4, cityShare: 0.5, seatDetail: 4, beams: false, treeShadows: false },
  medium: { dpr: [1, 1.5], shadowMap: 1024, postprocessing: true, textures: true, environment: true, occlusion: false, leafCards: 60, midRadius: 5, treeShare: 0.7, cityShare: 0.8, seatDetail: 6, beams: true, treeShadows: false },
  high: { dpr: [1, 2], shadowMap: 2048, postprocessing: true, textures: true, environment: true, occlusion: true, leafCards: 120, midRadius: 7, treeShare: 1, cityShare: 1, seatDetail: 8, beams: true, treeShadows: true },
};

const ORDER: Quality[] = ["low", "medium", "high"];

export function lowerQuality(q: Quality): Quality {
  return ORDER[Math.max(0, ORDER.indexOf(q) - 1)];
}

/** Pixel ratios the high tier tries before it gives up a tier: only the buffers change, nothing is rebuilt. */
const RATIO_STEPS = [1.5, 1];

/** The next lower pixel ratio, or null when there is none left (then the tier goes down). */
export function lowerRatio(q: Quality, current: number): number | null {
  if (q !== "high") return null;
  return RATIO_STEPS.find((r) => r < current) ?? null;
}

/** Forced tier from the URL, if any. */
export function qualityFromUrl(): Quality | null {
  if (typeof window === "undefined") return null;
  const q = new URLSearchParams(window.location.search).get("quality");
  return q === "low" || q === "medium" || q === "high" ? q : null;
}

/**
 * Initial guess from the device: software renderers and small-memory devices
 * get "low", phones and few-core machines "medium", the rest "high".
 */
export function detectQuality(gl: WebGLRenderingContext | WebGL2RenderingContext): Quality {
  const forced = qualityFromUrl();
  if (forced) return forced;
  let renderer = "";
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  if (ext) renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)).toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render/.test(renderer)) return "low";
  const nav = navigator as Navigator & { deviceMemory?: number };
  const memory = nav.deviceMemory ?? 8;
  const cores = nav.hardwareConcurrency ?? 8;
  const mobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  if (memory <= 2) return "low";
  if (mobile) return memory <= 4 ? "low" : "medium";
  if (cores <= 4 || memory <= 4) return "medium";
  return "high";
}
