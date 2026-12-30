// Downloads the CC0 surface textures from Poly Haven and compresses them into
// public/textures/ (WebP). Run it only to change a texture; the results are
// kept in the repo. Sources and license: public/textures/SOURCES.md.
//
//   node scripts/build-textures.mjs
//
// The color maps are turned into near-white multipliers (less saturated, a
// fixed mean brightness), so the material colors from the theme keep control.

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "textures");
mkdirSync(out, { recursive: true });

// name in the app → Poly Haven asset, saturation kept, mean brightness (0-255), sizes in px.
const sets = {
  steps: { asset: "concrete_floor_02", use: "stone steps, stairs, low walls, paving, ground", saturation: 0.35, mean: 196, color: 1024, detail: 1024 },
  concrete: { asset: "concrete_wall_006", use: "walkway, apron, booth, colonnade", saturation: 0.25, mean: 208, color: 1024, detail: 1024 },
  wall: { asset: "rustic_stone_wall_02", use: "stage back wall", saturation: 0.5, mean: 176, color: 1024, detail: 1024 },
  roof: { asset: "box_profile_metal_sheet", use: "stage roof", saturation: 0, mean: 214, color: 512, detail: 512 },
  wood: { asset: "dark_wooden_planks", use: "stage floor", saturation: 0.6, mean: 170, color: 1024, detail: 512 },
};

const get = async (asset, map) => {
  const url = `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${asset}/${asset}_${map}_1k.jpg`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
};

/**
 * Evens out the large light and dark areas of a tileable texture (divides by
 * its own wrapped blur), so the repeat does not show as stripes from far away.
 */
async function flatten(buf) {
  const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  let blur = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0; i < w * h; i++) sum += blur[i] = (data[i * 3] + data[i * 3 + 1] + data[i * 3 + 2]) / 3;
  const mean = sum / (w * h);
  const R = 90; // px, two box passes per axis
  const pass = (src, n, stride, lines, lineStride) => {
    const out = new Float32Array(src.length);
    for (let l = 0; l < lines; l++) {
      const at = (i) => src[l * lineStride + ((i + n) % n) * stride];
      let s = 0;
      for (let i = -R; i <= R; i++) s += at(i);
      for (let i = 0; i < n; i++) {
        out[l * lineStride + i * stride] = s / (2 * R + 1);
        s += at(i + R + 1) - at(i - R);
      }
    }
    return out;
  };
  for (let k = 0; k < 2; k++) blur = pass(pass(blur, w, 1, h, w), h, w, w, 1);
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) data[i * 3 + c] = Math.min(255, (data[i * 3 + c] * mean) / blur[i]);
  return sharp(data, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

let total = 0;
const lines = [];
await Promise.all(
  Object.entries(sets).map(async ([name, s]) => {
    const [diff, nor, rough] = await Promise.all(["diff", "nor_gl", "rough"].map((m) => get(s.asset, m)));
    const muted = await flatten(await sharp(diff).modulate({ saturation: s.saturation || 0.001 }).toBuffer());
    const { channels } = await sharp(muted).stats();
    const mean = (channels[0].mean + channels[1].mean + channels[2].mean) / 3;
    const files = [
      [`${name}-color.webp`, await sharp(muted).linear(s.mean / mean, 0).resize(s.color).webp({ quality: 72 }).toBuffer()],
      [`${name}-normal.webp`, await sharp(nor).resize(s.detail).webp({ quality: 80 }).toBuffer()],
      [`${name}-rough.webp`, await sharp(rough).resize(512).webp({ quality: 65 }).toBuffer()],
    ];
    for (const [f, buf] of files) {
      writeFileSync(path.join(out, f), buf);
      total += buf.length;
      console.log(f.padEnd(24), `${(buf.length / 1024).toFixed(0)} KB`);
    }
    lines.push(`| ${name}-*.webp | ${s.asset} | https://polyhaven.com/a/${s.asset} | ${s.use} |`);
  }),
);
lines.sort();
writeFileSync(
  path.join(out, "SOURCES.md"),
  `# Texture sources

All textures are from Poly Haven (https://polyhaven.com), license CC0 1.0 (public
domain, https://polyhaven.com/license). Resized, desaturated, brightness-adjusted
and compressed to WebP by \`scripts/build-textures.mjs\`.

| Files | Asset | Source | Used for |
|---|---|---|---|
${lines.join("\n")}

Everything else (leaves, hair strands, LED visuals, seat and row numbers) is
drawn by code at runtime.
`,
);
console.log(`total ${(total / 1024 / 1024).toFixed(2)} MB`);
