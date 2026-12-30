// Single source of truth for colors, fonts and spacing (see CLAUDE.md).
//
// Direction, taken from the venue itself: limestone-white seating steps, the
// deep green of the pines around the stage, the pale green of the stage roof,
// and the red paint of the row numbers on the aisle blocks — the only accent.
// The painted numerals (stencil face) are the signature element.
//
// 3D code reads the hex values directly; CSS reads them as custom properties
// produced by `cssVariables()` (applied on <html> in the root layout).
//
// Contrast (WCAG 2.x): ink on limestone 15:1, muted on limestone 6.0:1,
// red ink on limestone 5.2:1, white on red ink 5.7:1, limestone on pine 15:1.
// `paint` (#E0342B) is 4.1:1 on limestone: only for large numerals (≥ 24 px)
// and decoration, never for body text.

export const colors = {
  // --- UI ---
  limestone: "#F4F5F1", // page background, panels over the 3D scene
  stone: "#E6EAE3", // secondary surfaces, hover
  line: "#C6CFC5", // borders and dividers (not for text)
  ink: "#10231C", // deep pine green: text, primary dark surfaces
  night: "#060D0B", // shade over evening pictures, behind light text
  pine: "#1B3A2E", // lighter pine for dark panels and pressed states
  muted: "#4F6158", // secondary text (6.0:1 on limestone)
  roof: "#A9C7A4", // pale roof green: support color, never for text on limestone
  paint: "#E0342B", // painted row-number red: large numerals only
  redInk: "#C42B23", // red for small text and the main button (5.2:1)
  onRed: "#FFFFFF",
  onInk: "#F4F5F1",

  // --- Scene: built venue ---
  ground: "#27302a", // park ground around the venue (fallback)
  terrace: "#b9ae9a", // stone seating steps
  stairs: "#d6ccb8", // aisle stairs: a lighter stone so aisles read from afar
  walkway: "#a59a86", // walkway between the tiers
  wall: "#8c8271", // low wall in front of the upper tier
  apron: "#9a948a", // flat concrete in front of the first row
  pit: "#3a3631", // orchestra pit floor and walls
  booth: "#cfc9be", // technical booth (light rendered walls and roof)
  boothOpening: "#15191d", // dark front opening of the booth
  boothDesk: "#3b3f44", // desks inside the booth
  stage: "#2b2826", // black-painted stage floor
  stageWood: "#4a4038", // stage floor where the wood texture is loaded (it darkens the color)
  seatHover: "#9cc4ff", // light blue: reads as "this one" on the blue shells
  seatSelected: "#E0342B", // = paint: the chosen seat wears the row-number red
  contactShadow: "#0b0a09", // soft shadow under each seat
  hedge: "#2f4a2a", // clipped hedge along the walkway
  endBlock: "#e4ddd0", // painted stone blocks at the aisle ends
  rowNumber: "#b3261e", // painted row numbers on the end blocks
  seatNumber: "#eef1f2", // painted seat numbers on the seat backs
  column: "#141414", // black round roof columns and truss
  backWall: "#c4bdb0", // grey-beige stone at the back of the stage
  colonnade: "#ddd5c6", // light stone colonnade behind the last row
  pavingJoint: "#3d3a35", // joints between paving slabs (drawn semi-transparent)
  performer: "#3a3a40", // stand-in figures on stage (clothes)
  performerHead: "#b08a6e", // stand-in figures (skin)
  performerHair: "#241a14", // stand-in figures (hair)
} as const;

export const fonts = {
  // Loaded with next/font in app/layout.tsx, exposed as CSS variables. All
  // three include the latin-ext subset (ç ğ ı İ ö ş ü).
  /** Headings: tall condensed grotesk. */
  display: "var(--font-big-shoulders), 'Arial Narrow', sans-serif",
  /** Signature numerals (row, seat, steps): stencil cut, like the painted numbers ("4" and "L" repaired). */
  numeral: "var(--font-seatview-numerals), var(--font-big-shoulders-stencil), var(--font-big-shoulders), sans-serif",
  /** Body and controls. */
  body: "var(--font-instrument-sans), system-ui, sans-serif",
} as const;

/** Spacing scale in px (4 px grid). */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 56,
  huge: 96,
} as const;

/** Page frame of the homepage: side margin, widest text column and the room between sections. */
export const page = {
  "--page-side": "clamp(16px, 4vw, 64px)",
  "--page-width": "none",
  "--space-section": "clamp(72px, 11vw, 160px)",
} as const;

/** Corner radii: small for controls, none for large surfaces (cut stone). */
export const radius = {
  sm: 4,
  md: 8,
} as const;

/** Minimum touch target size in px (WCAG / platform guidance). */
export const touchTarget = 44;

/**
 * Audience looks (3D only). Sizes must match PALETTE_SIZES in
 * engine/audience.ts: 10 clothes, 5 hair, 4 skin colors.
 */
export const crowdPalette = {
  // Natural evening clothes and hair (no saturated toy colors).
  clothes: ["#262d3b", "#3d2626", "#a8a49b", "#2c352c", "#17181a", "#54473a", "#434c5a", "#4f3a40", "#7d7463", "#33323b"],
  hair: ["#16110d", "#2b1d14", "#4a3222", "#6e5136", "#8f8a84"],
  skin: ["#f0c9a8", "#d9a77f", "#b07c56", "#7d5238"],
  trousers: ["#181c25", "#211f1e", "#2b3340", "#3b3630"],
  scarves: ["#8d857a", "#2f3d5a", "#9a6f68", "#c2b8a6", "#2a2b2e", "#66745f", "#6d2f38", "#7f93a3", "#a88a5a"],
  caps: ["#33363c", "#33415a", "#5b2f2f", "#77705f"],
  underCap: "#4a3a2e", // hair seen below a cap
  /** Shirts of the stand-in performers on stage. */
  performerShirts: ["#8b857a", "#5f2626", "#2c405c", "#3a3a3e", "#5c4c38"],
} as const;

/**
 * Scene palettes for the two light modes. 3D code only: these are not exposed
 * as CSS variables. Hex strings, linear intensities are plain numbers.
 */
export const scenePalettes = {
  evening: {
    skyTop: "#050914",
    skyHorizon: "#1d2b52",
    horizonGlow: "#43355c", // last light and city glow near the horizon
    fog: "#121a33",
    hemiSky: "#8396d4",
    hemiGround: "#3b342c",
    hemiIntensity: 0.78,
    moon: "#b4c3ff", // cool key light from behind the audience (keeps seat color readable)
    moonIntensity: 0.5,
    grass: "#1f2a1c",
    paving: "#6d665c",
    road: "#2c2c2e",
    tree: "#6d8a52",
    treeWarm: "#96935a", // lighter, yellower crowns mixed in
    treeTrunk: "#3a2e22",
    facade: "#2a2e38",
    window: "#ffcf8a", // warm lit windows
    windowLitShare: 0.22,
    lamp: "#ffc27a",
    stageLights: ["#ff3fb4", "#3f7bff", "#ffb347", "#9d4dff"],
    stageWhite: "#fff0dc", // the stage light on the audience is mostly this, tinted by the show colors
    stageGlow: 7, // strength of the stage light on the audience
    crowd: 0.72, // share of the other light that reaches the people
    lampWash: "#d99a55", // lamp light on the back wall of the colonnade
    phone: "#b9d3ff", // lit phone screens
    environment: 0.5, // strength of the reflections
    screen: 1.25, // emissive strength of the LED screens
    exposure: 1.2, // lifts the dark seats without washing out the night
  },
  day: {
    skyTop: "#3f7fd6",
    skyHorizon: "#bcd6ef",
    horizonGlow: "#f3efe2",
    fog: "#c6d8ea",
    hemiSky: "#cfe3ff",
    hemiGround: "#6b6152",
    hemiIntensity: 0.6,
    sun: "#fff4e0",
    sunIntensity: 2.6,
    grass: "#4f7a3a",
    paving: "#bdb4a5",
    road: "#5d5c5a",
    tree: "#4f7a36",
    treeWarm: "#8b9a4a",
    treeTrunk: "#5a4632",
    facade: "#c9c4ba",
    window: "#3c4a5c",
    windowLitShare: 0,
    lamp: "#fff1d6",
    stageLights: ["#ffffff"],
    stageWhite: "#ffffff",
    stageGlow: 0,
    crowd: 1,
    lampWash: "#000000",
    phone: "#000000",
    environment: 0.45,
    screen: 0.7,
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
  Object.assign(vars, page);
  vars["--touch-target"] = `${touchTarget}px`;
  return vars;
}

function kebab(s: string): string {
  return s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}
