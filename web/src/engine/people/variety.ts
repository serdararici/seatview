// Gives people who sit close together different versions of the same look, so
// nobody sees two identical heads next to each other. Pure math.

/** Distance within which two people must not look the same, m. */
export const NEIGHBOR_RADIUS = 1.15;

/**
 * A version 0..count-1 for every person. People of the same `style` within
 * NEIGHBOR_RADIUS get different ones as long as there are enough versions;
 * otherwise the one whose nearest twin is farthest away.
 */
export function assignVersions(points: readonly (readonly [number, number])[], styles: readonly number[], count: number): Uint8Array {
  const out = new Uint8Array(points.length);
  const cell = (v: number) => Math.floor(v / NEIGHBOR_RADIUS);
  const grid = new Map<string, number[]>();
  points.forEach(([x, z], i) => {
    const cx = cell(x);
    const cz = cell(z);
    // Distance to the nearest neighbor of the same style per version.
    const nearest = new Array<number>(count).fill(Infinity);
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++)
        for (const j of grid.get(`${cx + dx},${cz + dz}`) ?? []) {
          if (styles[j] !== styles[i]) continue;
          const d = Math.hypot(points[j][0] - x, points[j][1] - z);
          if (d < NEIGHBOR_RADIUS) nearest[out[j]] = Math.min(nearest[out[j]], d);
        }
    // Start at a different version for each person, so all of them are used.
    const start = Math.abs(Math.round(x * 7.3 + z * 13.7)) % count;
    let best = start;
    for (let k = 0; k < count; k++) {
      const v = (start + k) % count;
      if (nearest[v] > nearest[best]) best = v;
    }
    out[i] = best;
    const key = `${cx},${cz}`;
    const list = grid.get(key);
    if (list) list.push(i);
    else grid.set(key, [i]);
  });
  return out;
}
