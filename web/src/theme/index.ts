// Single source of truth for colors, fonts and spacing (see CLAUDE.md).
//
// Direction: an open-air amphitheater at dusk. Evening-sky indigo for the
// background and UI surfaces, warm limestone for the terraces, and one bold
// accent: stage-light amber, used only for the selected seat and focus/active
// states so it always means "this is you / this is active".
//
// 3D code reads the hex values directly; CSS reads them as custom properties
// produced by `cssVariables()` (applied on <html> in the root layout).

export const colors = {
  // Scene
  sky: "#1b2440", // canvas background / fog
  ground: "#27302a", // park ground around the venue
  terrace: "#b9ae9a", // stone seating steps
  stairs: "#d6ccb8", // aisle stairs: a lighter stone so aisles read from afar
  walkway: "#a59a86", // walkway between the tiers
  wall: "#8c8271", // low wall in front of the upper tier
  apron: "#9a948a", // flat concrete in front of the first row
  pit: "#3a3631", // orchestra pit floor and walls
  booth: "#bdb7ad", // technical booth (light rendered walls and roof)
  stage: "#2b2826", // black-painted stage floor
  stageEdge: "#4a3424",
  seatHover: "#9cc4ff", // light blue: reads as "this one" on the blue shells
  seatSelected: "#f2b544", // = accent
  contactShadow: "#0b0a09", // soft shadow under each seat
  hedge: "#2f4a2a", // clipped hedge along the walkway
  endBlock: "#e4ddd0", // painted stone blocks at the aisle ends
  rowNumber: "#b3261e", // painted row numbers on the end blocks
  column: "#141414", // black round roof columns and truss
  backWall: "#c4bdb0", // grey-beige stone at the back of the stage
  colonnade: "#ddd5c6", // light stone colonnade behind the last row
  performer: "#3a3a40", // stand-in figures on stage (clothes)
  performerHead: "#b08a6e", // stand-in figures (head)

  // UI
  surface: "rgba(20, 27, 48, 0.86)", // overlay panels over the 3D canvas
  surfaceSolid: "#141b30",
  border: "rgba(169, 177, 199, 0.28)",
  text: "#eef0f6", // ~15:1 on surfaceSolid
  textMuted: "#a9b1c7", // ~8:1 on surfaceSolid
  accent: "#f2b544", // stage-light amber
  onAccent: "#1b2440",
} as const;

export const fonts = {
  // Loaded with next/font in app/layout.tsx, exposed as CSS variables.
  body: "var(--font-geist-sans), system-ui, sans-serif",
  // Condensed face for the ticket-like seat label.
  ticket: "var(--font-barlow-condensed), var(--font-geist-sans), sans-serif",
} as const;

/** Spacing scale in px (4 px grid). */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  pill: 999,
} as const;

/** Minimum touch target size in px (WCAG / platform guidance). */
export const touchTarget = 44;

/**
 * Scene palettes for the two light modes. 3D code only: these are not exposed
 * as CSS variables. Hex strings, linear intensities are plain numbers.
 */
export const scenePalettes = {
  evening: {
    skyTop: "#050914",
    skyHorizon: "#1d2b52",
    horizonGlow: "#5a3d6b", // last light and city glow near the horizon
    fog: "#121a33",
    hemiSky: "#5d74b8",
    hemiGround: "#2a2520",
    hemiIntensity: 0.8,
    moon: "#9fb4ff",
    moonIntensity: 0.45,
    grass: "#1f2a1c",
    paving: "#6d665c",
    road: "#2c2c2e",
    tree: "#24361f",
    treeTrunk: "#2c2219",
    facade: "#2a2e38",
    window: "#ffcf8a", // warm lit windows
    windowLitShare: 0.22,
    lamp: "#ffc27a",
    stageLights: ["#ff3fb4", "#3f7bff", "#ffb347", "#9d4dff"],
    screen: 1.6, // emissive strength of the LED screens
    exposure: 1.2, // lifts the dark seats without washing out the night
  },
  day: {
    skyTop: "#3f7fd6",
    skyHorizon: "#bcd6ef",
    horizonGlow: "#f3efe2",
    fog: "#c6d8ea",
    hemiSky: "#cfe3ff",
    hemiGround: "#6b6152",
    hemiIntensity: 0.9,
    sun: "#fff4e0",
    sunIntensity: 2.6,
    grass: "#4f7a3a",
    paving: "#bdb4a5",
    road: "#5d5c5a",
    tree: "#3f6b2e",
    treeTrunk: "#5a4632",
    facade: "#c9c4ba",
    window: "#3c4a5c",
    windowLitShare: 0,
    lamp: "#fff1d6",
    stageLights: ["#ffffff"],
    screen: 0.9,
    exposure: 1.0,
  },
} as const;

export type LightMode = keyof typeof scenePalettes;

/** CSS custom properties for all tokens, e.g. { "--color-accent": "#f2b544" }. */
export function cssVariables(): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(colors)) vars[`--color-${kebab(k)}`] = v;
  for (const [k, v] of Object.entries(fonts)) vars[`--font-${kebab(k)}`] = v;
  for (const [k, v] of Object.entries(spacing)) vars[`--space-${k}`] = `${v}px`;
  for (const [k, v] of Object.entries(radius)) vars[`--radius-${k}`] = `${v}px`;
  vars["--touch-target"] = `${touchTarget}px`;
  return vars;
}

function kebab(s: string): string {
  return s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}
