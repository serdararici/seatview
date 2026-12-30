"use client";

// All seats as instanced meshes: plastic shell seats (one draw call) and a
// soft contact shadow under each (one draw call). Picking (which seat is under
// the pointer) is done by SeatPicker with the engine's ray test, not here.
//
// Colors: hover and selection repaint only the seats that changed (two or
// three instances), never the whole buffer of 4,000+ seats.

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Seat } from "@/engine/types";
import { colors } from "@/theme";
import { BACK_LEAN, backPoint } from "@/engine/seatShell";
import { atlasTiles, numberAtlas } from "./scenery/textures";
import { contactShadowTexture, shellSeatGeometry } from "./seatGeometry";
import { withStageGlow } from "./stageGlow";

/** Side of the square contact shadow under a seat, in meters. */
const SHADOW_SIZE = 0.62;

const HOVER_COLOR = new THREE.Color(colors.seatHover);
const SELECTED_COLOR = new THREE.Color(colors.seatSelected);

interface Props {
  seats: Seat[];
  /** Seat shell color from the venue data. */
  seatColor: string;
  selected: number | null;
  /** Seat under the mouse (from SeatPicker), or null. */
  hovered: number | null;
  /** Wear on the plastic and painted seat numbers (off on weak devices). */
  worn: boolean;
  /** Arc segments of the seat back (lower on weak devices). */
  detail: number;
  /** When set, seats of other blocks are dimmed so this block stands out. */
  focusBlock: string | null;
}

/** Painted number on the rear of the seat back: quad size (m) and height on the back (0..1). */
const NUMBER_SIZE = 0.15;
const NUMBER_UP = 0.66;

/** Brightness of seats outside the focused block. */
const DIMMED = 0.45;

export default function SeatInstances({ seats, seatColor, selected, hovered: hoveredProp, worn, detail, focusBlock }: Props) {
  const shells = useRef<THREE.InstancedMesh>(null);
  const shadows = useRef<THREE.InstancedMesh>(null);
  const hovered = useRef<number | null>(null);
  const painted = useRef<{ hovered: number | null; selected: number | null }>({ hovered: null, selected: null });

  const geometry = useMemo(() => shellSeatGeometry(detail), [detail]);
  const shadowTex = useMemo(() => contactShadowTexture(), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => shadowTex.dispose(), [shadowTex]);

  // Base color per seat: the venue color with a slight random brightness
  // variation, so a block does not look like one flat sheet of plastic.
  const baseColors = useMemo(() => {
    const base = new THREE.Color(seatColor);
    return seats.map((s, i) => {
      // Most seats differ a little; about one in twelve is a newer or a more faded one.
      const h = fract(Math.sin(i * 12.9898) * 43758.5453);
      const odd = fract(Math.sin(i * 4.317) * 9631.7);
      const jitter = (0.84 + 0.24 * h) * (odd < 0.05 ? 1.22 : odd < 0.085 ? 0.72 : 1);
      const dim = focusBlock !== null && s.blockId !== focusBlock ? DIMMED : 1;
      return base.clone().multiplyScalar(jitter * dim);
    });
  }, [seats, seatColor, focusBlock]);

  const material = useMemo(
    // Glossy plastic: smooth but not mirror-like. Both sides: the back is a thin shell.
    () => {
      const base = { roughness: 0.34, metalness: 0, side: THREE.DoubleSide } as const;
      if (!worn) return new THREE.MeshStandardMaterial(base);
      return withStageGlow(new THREE.MeshPhysicalMaterial({ ...base, clearcoat: 0.35, clearcoatRoughness: 0.3 }), "seat", true);
    },
    [worn],
  );
  useEffect(() => () => material.dispose(), [material]);

  // Painted seat numbers, readable for the people in the row behind.
  const numbers = useMemo(() => {
    if (!worn) return null;
    const atlas = numberAtlas(colors.seatNumber);
    const g = new THREE.PlaneGeometry(NUMBER_SIZE, NUMBER_SIZE);
    g.rotateY(Math.PI); // faces the row behind (−z)
    g.rotateX(BACK_LEAN);
    g.translate(...backPoint(Math.PI, NUMBER_UP, 0.007));
    g.setAttribute("aTile", new THREE.InstancedBufferAttribute(new Float32Array(seats.map((s) => s.number - 1)), 1));
    const mat = new THREE.MeshStandardMaterial({ map: atlas, transparent: true, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    atlasTiles(mat);
    const mesh = new THREE.InstancedMesh(g, mat, seats.length);
    const o = new THREE.Object3D();
    seats.forEach((s, i) => {
      o.position.set(...s.position);
      o.rotation.set(0, s.facing, 0);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.computeBoundingSphere();
    return { mesh, atlas };
  }, [seats, worn]);
  useEffect(
    () => () => {
      if (!numbers) return;
      numbers.mesh.geometry.dispose();
      (numbers.mesh.material as THREE.Material).dispose();
      numbers.mesh.dispose();
      numbers.atlas.dispose();
    },
    [numbers],
  );

  // Transforms: written once per seat list.
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    seats.forEach((s, i) => {
      // Three.js rotation.y turns +z toward +x, the same convention as Seat.facing.
      o.rotation.set(0, s.facing, 0);
      o.scale.set(1, 1, 1);
      o.position.set(s.position[0], s.position[1], s.position[2]);
      o.updateMatrix();
      shells.current?.setMatrixAt(i, o.matrix);
      // Shadow: a flat square just above the tread (polygonOffset avoids z-fighting).
      o.position.y = s.position[1] + 0.004;
      o.rotation.set(-Math.PI / 2, 0, s.facing);
      o.updateMatrix();
      shadows.current?.setMatrixAt(i, o.matrix);
    });
    // Instance i is seat i (for the pick check, viewer/PickProbe).
    if (shells.current) shells.current.userData.seatOf = seats.map((_, i) => i);
    for (const m of [shells.current, shadows.current]) {
      if (!m) continue;
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere(); // needed for correct raycasting/culling of instances
    }
  }, [seats]);

  // Full repaint when the seat list, base color or focused block changes. The
  // whole buffer must be uploaded: pending single-seat update ranges would
  // otherwise limit the upload to those few seats, so they are cleared.
  useLayoutEffect(() => {
    const m = shells.current;
    if (!m) return;
    const want = { hovered: hovered.current, selected };
    baseColors.forEach((c, i) => {
      m.setColorAt(i, i === want.selected ? SELECTED_COLOR : i === want.hovered ? HOVER_COLOR : c);
    });
    if (m.instanceColor) {
      m.instanceColor.clearUpdateRanges();
      m.instanceColor.needsUpdate = true;
    }
    painted.current = want;
    // selected is applied here too; its own effect handles later changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseColors]);

  // Selection changes: repaint just the old and the new seat.
  useLayoutEffect(() => {
    repaint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  /** Brings the painted hover/selection state in line with the wanted one. */
  function repaint() {
    const m = shells.current;
    if (!m || !m.instanceColor) return;
    const want = { hovered: hovered.current, selected };
    const touched = new Set<number>();
    for (const i of [painted.current.hovered, painted.current.selected, want.hovered, want.selected]) {
      if (i !== null && i < seats.length) touched.add(i);
    }
    for (const i of touched) {
      const c = i === want.selected ? SELECTED_COLOR : i === want.hovered ? HOVER_COLOR : baseColors[i];
      m.setColorAt(i, c);
      // Upload only this instance's 3 floats instead of the whole buffer.
      m.instanceColor.addUpdateRange(i * 3, 3);
    }
    if (touched.size) m.instanceColor.needsUpdate = true;
    painted.current = want;
  }

  // Hover changes (from SeatPicker): repaint the old and the new seat.
  useLayoutEffect(() => {
    hovered.current = hoveredProp;
    repaint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoveredProp]);

  return (
    <group>
      <instancedMesh ref={shells} args={[geometry, undefined, seats.length]} material={material} frustumCulled={false} />
      {numbers && <primitive object={numbers.mesh} />}

      <instancedMesh ref={shadows} args={[undefined, undefined, seats.length]} frustumCulled={false} renderOrder={1}>
        <planeGeometry args={[SHADOW_SIZE, SHADOW_SIZE]} />
        <meshBasicMaterial
          color={colors.contactShadow}
          alphaMap={shadowTex}
          transparent
          opacity={0.55}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </instancedMesh>

    </group>
  );
}

function fract(x: number): number {
  return x - Math.floor(x);
}
