// Turns simple solids (the capsules and ellipsoids of engine/people/body.ts) into
// one smooth, organic surface: the solids are blended as a signed distance
// field and meshed with "surface nets". The result stays within a few
// millimeters of the plain solids, so the ray tests in the engine (picking,
// sight lines) keep matching what is drawn. No Three.js here: this also runs in
// a worker (see worker.ts). Units: meters.

import type { Primitive } from "@/engine/people/body";

/** Length of a vector; many times faster than Math.hypot, which matters for millions of samples. */
export const len = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);

/** Signed distance: negative inside. */
export type Field = (x: number, y: number, z: number) => number;

/** Distance to one primitive (close to exact near its surface). */
export function primitiveField(p: Primitive): Field {
  const [sx, sy, sz] = p.scale ?? [1, 1, 1];
  if (p.kind === "sphere") {
    const [cx, cy, cz] = p.c;
    const rx = p.r * sx;
    const ry = p.r * sy;
    const rz = p.r * sz;
    return ellipsoid(cx, cy, cz, rx, ry, rz);
  }
  const ax = p.a[0] / sx;
  const ay = p.a[1] / sy;
  const az = p.a[2] / sz;
  const bx = p.b[0] / sx - ax;
  const by = p.b[1] / sy - ay;
  const bz = p.b[2] / sz - az;
  const bb = bx * bx + by * by + bz * bz;
  const least = Math.min(sx, sy, sz);
  return (x, y, z) => {
    const px = x / sx - ax;
    const py = y / sy - ay;
    const pz = z / sz - az;
    const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / bb));
    return (len(px - bx * t, py - by * t, pz - bz * t) - p.r) * least;
  };
}

/** Distance to an ellipsoid (first-order approximation). */
export function ellipsoid(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): Field {
  return (x, y, z) => {
    const px = x - cx;
    const py = y - cy;
    const pz = z - cz;
    const k0 = len(px / rx, py / ry, pz / rz);
    const k1 = len(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
    return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
  };
}

/** Union with rounded joints of about `k` meters. */
export function blend(fields: Field[], k: number): Field {
  return (x, y, z) => {
    let d = Infinity;
    for (const f of fields) {
      const e = f(x, y, z);
      const h = Math.max(0, k - Math.abs(d - e)) / k;
      d = Math.min(d, e) - (Number.isFinite(d) ? h * h * k * 0.25 : 0);
    }
    return d;
  };
}

/** Smooth value noise in [-1, 1] (deterministic). */
export function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fy = y - yi;
  const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const w = fz * fz * (3 - 2 * fz);
  const at = (i: number, j: number, k: number) => {
    let h = Math.imul(xi + i, 374761393) ^ Math.imul(yi + j, 668265263) ^ Math.imul(zi + k, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return (((h ^ (h >>> 16)) >>> 0) / 4294967295) * 2 - 1;
  };
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  return lerp(
    lerp(lerp(at(0, 0, 0), at(1, 0, 0), u), lerp(at(0, 1, 0), at(1, 1, 0), u), v),
    lerp(lerp(at(0, 0, 1), at(1, 0, 1), u), lerp(at(0, 1, 1), at(1, 1, 1), u), v),
    w,
  );
}

export interface Box {
  min: [number, number, number];
  max: [number, number, number];
}

/** Box around primitives, grown by `pad`. */
export function boundsOf(prims: Primitive[], pad: number): Box {
  const box: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const p of prims) {
    const s = p.scale ?? [1, 1, 1];
    for (const c of p.kind === "sphere" ? [p.c] : [p.a, p.b]) {
      for (let i = 0; i < 3; i++) {
        box.min[i] = Math.min(box.min[i], c[i] - p.r * s[i] - pad);
        box.max[i] = Math.max(box.max[i], c[i] + p.r * s[i] + pad);
      }
    }
  }
  return box;
}

/** A plain triangle mesh. */
export interface Surface {
  position: Float32Array;
  normal: Float32Array;
  index: Uint32Array;
}

/** Meshes the zero surface of a field on a grid with the given cell size, with smooth normals. */
export function meshField(f: Field, { min, max }: Box, cell: number): Surface {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1;
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1;
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const val = new Float32Array(nx * ny * nz);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  // Blocks of 4³ grid points far from the surface get one value for all: most of the box is empty or
  // solid. The margin is generous because blended and scaled fields are only roughly distances.
  const B = 4;
  const far = 1.8 * (B / 2) * cell * Math.sqrt(3) + 0.012;
  for (let k0 = 0; k0 < nz; k0 += B)
    for (let j0 = 0; j0 < ny; j0 += B)
      for (let i0 = 0; i0 < nx; i0 += B) {
        const mid = (B - 1) / 2;
        const d = f(min[0] + (i0 + mid) * cell, min[1] + (j0 + mid) * cell, min[2] + (k0 + mid) * cell);
        const skip = Math.abs(d) > far;
        for (let k = k0; k < Math.min(nz, k0 + B); k++)
          for (let j = j0; j < Math.min(ny, j0 + B); j++)
            for (let i = i0; i < Math.min(nx, i0 + B); i++) val[at(i, j, k)] = skip ? d : f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
      }

  // One vertex per cell that the surface crosses: the mean of its edge crossings.
  const vertexOf = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const corners = Array.from({ length: 8 }, (_, c) => [c & 1, (c >> 1) & 1, (c >> 2) & 1]);
  const edges: [number, number][] = [];
  for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) edges.push([a, a | bit]);
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let inside = 0;
        for (let c = 0; c < 8; c++) {
          v[c] = val[at(i + corners[c][0], j + corners[c][1], k + corners[c][2])];
          if (v[c] < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        let x = 0;
        let y = 0;
        let z = 0;
        let n = 0;
        for (const [a, b] of edges) {
          if (v[a] < 0 === v[b] < 0) continue;
          const t = v[a] / (v[a] - v[b]);
          x += corners[a][0] + (corners[b][0] - corners[a][0]) * t;
          y += corners[a][1] + (corners[b][1] - corners[a][1]) * t;
          z += corners[a][2] + (corners[b][2] - corners[a][2]) * t;
          n++;
        }
        vertexOf[at(i, j, k)] = pos.length / 3;
        pos.push(min[0] + (i + x / n) * cell, min[1] + (j + y / n) * cell, min[2] + (k + z / n) * cell);
      }

  // One quad per grid edge that the surface crosses, joining the four cells around it.
  const index: number[] = [];
  const step = [1, nx, nx * ny];
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const o = at(i, j, k);
        for (let axis = 0; axis < 3; axis++) {
          const inA = val[o] < 0;
          if (inA === val[o + step[axis]] < 0) continue;
          const su = step[(axis + 1) % 3];
          const sv = step[(axis + 2) % 3];
          const q = [vertexOf[o - su - sv], vertexOf[o - sv], vertexOf[o], vertexOf[o - su]];
          if (q.some((x) => x < 0)) continue;
          if (inA) index.push(q[0], q[1], q[2], q[0], q[2], q[3]);
          else index.push(q[0], q[2], q[1], q[0], q[3], q[2]);
        }
      }

  // Normals from the field itself: smoother than averaging the small triangles.
  const nor = new Float32Array(pos.length);
  const e = cell * 0.5;
  for (let i = 0; i < pos.length; i += 3) {
    const [x, y, z] = [pos[i], pos[i + 1], pos[i + 2]];
    // Four samples at the corners of a tetrahedron give the gradient.
    const a = f(x + e, y - e, z - e);
    const b = f(x - e, y - e, z + e);
    const c = f(x - e, y + e, z - e);
    const d = f(x + e, y + e, z + e);
    const gx = a - b - c + d;
    const gy = -a - b + c + d;
    const gz = -a + b - c + d;
    const l = len(gx, gy, gz) || 1;
    nor[i] = gx / l;
    nor[i + 1] = gy / l;
    nor[i + 2] = gz / l;
  }
  return { position: new Float32Array(pos), normal: nor, index: new Uint32Array(index) };
}
