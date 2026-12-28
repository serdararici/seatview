"use client";

// All seats as instanced meshes: plastic shell seats (one draw call), a soft
// contact shadow under each (one draw call), and an invisible box per seat
// used only for clicking (cheap raycasts). Clicking reports the seat index.
// People are not raycast themselves: an occupied seat's box grows to the
// height of the seated person (head included) and forward over the knees, so
// a click on someone's head picks that person's seat, not one in the next row.
//
// Colors: hover and selection repaint only the seats that changed (two or
// three instances), never the whole buffer of 4,000+ seats.

import type { ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Seat } from "@/engine/types";
import { colors } from "@/theme";
import { contactShadowTexture, SEAT_HIT_SIZE, shellSeatGeometry } from "./seatGeometry";

/** Pointer travel (px) above which a press counts as a drag, not a click. */
const CLICK_TOLERANCE_PX = 5;
/** Side of the square contact shadow under a seat, in meters. */
const SHADOW_SIZE = 0.62;

const HOVER_COLOR = new THREE.Color(colors.seatHover);
const SELECTED_COLOR = new THREE.Color(colors.seatSelected);

interface Props {
  seats: Seat[];
  /** Seat shell color from the venue data. */
  seatColor: string;
  selected: number | null;
  onSelect: (index: number) => void;
  /** Arc segments of the seat back (lower on weak devices). */
  detail: number;
  /** When set, seats of other blocks are dimmed so this block stands out. */
  focusBlock: string | null;
  /** Per seat: top of the seated person's head above the floor point (m), 0 when empty. */
  occupantTop: Float32Array;
  /** Mouse hover (not touch): the seat under the pointer and the pointer position, or null. */
  onHover?: (index: number | null, x: number, y: number) => void;
}

/** Click box of an occupied seat: depth (m) and forward shift of its center (knees reach forward). */
const OCCUPIED_HIT_DEPTH = 0.6;
const OCCUPIED_HIT_FORWARD = 0.1;

/** Brightness of seats outside the focused block. */
const DIMMED = 0.45;

export default function SeatInstances({ seats, seatColor, selected, onSelect, detail, focusBlock, occupantTop, onHover }: Props) {
  const shells = useRef<THREE.InstancedMesh>(null);
  const shadows = useRef<THREE.InstancedMesh>(null);
  const hits = useRef<THREE.InstancedMesh>(null);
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
      const jitter = 0.93 + 0.1 * fract(Math.sin(i * 12.9898) * 43758.5453);
      const dim = focusBlock !== null && s.blockId !== focusBlock ? DIMMED : 1;
      return base.clone().multiplyScalar(jitter * dim);
    });
  }, [seats, seatColor, focusBlock]);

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
    for (const m of [shells.current, shadows.current]) {
      if (!m) continue;
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere(); // needed for correct raycasting/culling of instances
    }
  }, [seats]);

  // Click boxes: the seat alone, or seat plus seated person (see the header).
  useLayoutEffect(() => {
    const m = hits.current;
    if (!m) return;
    const o = new THREE.Object3D();
    const [, h0, d0] = SEAT_HIT_SIZE;
    seats.forEach((s, i) => {
      const top = occupantTop[i] ?? 0;
      const height = Math.max(h0, top);
      const occupied = top > 0;
      const forward = occupied ? OCCUPIED_HIT_FORWARD : 0;
      o.rotation.set(0, s.facing, 0);
      o.scale.set(1, height / h0, occupied ? OCCUPIED_HIT_DEPTH / d0 : 1);
      // Local +z is the facing direction; facing is measured from +z toward +x.
      o.position.set(s.position[0] + forward * Math.sin(s.facing), s.position[1] + height / 2, s.position[2] + forward * Math.cos(s.facing));
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [seats, occupantTop]);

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

  // Pointer cursor follows the hover state; reset when unmounting.
  useEffect(
    () => () => {
      document.body.style.cursor = "";
    },
    [],
  );

  const setHovered = (i: number | null) => {
    if (hovered.current === i) return;
    hovered.current = i;
    document.body.style.cursor = i === null ? "" : "pointer";
    repaint();
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    // Ignore the click that ends a drag (orbiting / looking around).
    if (e.delta > CLICK_TOLERANCE_PX || e.instanceId === undefined) return;
    e.stopPropagation();
    onSelect(e.instanceId);
  };

  return (
    <group>
      <instancedMesh ref={shells} args={[geometry, undefined, seats.length]} frustumCulled={false}>
        {/* Glossy plastic: smooth but not mirror-like. Both sides: the back is a thin shell. */}
        <meshStandardMaterial color="#ffffff" roughness={0.32} metalness={0} side={THREE.DoubleSide} />
      </instancedMesh>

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

      <instancedMesh
        ref={hits}
        args={[undefined, undefined, seats.length]}
        onClick={handleClick}
        onPointerMove={(e) => {
          e.stopPropagation();
          const i = e.instanceId ?? null;
          setHovered(i);
          if (e.nativeEvent.pointerType === "mouse") onHover?.(i, e.nativeEvent.clientX, e.nativeEvent.clientY);
        }}
        onPointerOut={() => {
          setHovered(null);
          onHover?.(null, 0, 0);
        }}
      >
        <boxGeometry args={SEAT_HIT_SIZE} />
        {/* Never drawn; only raycast against. */}
        <meshBasicMaterial visible={false} />
      </instancedMesh>
    </group>
  );
}

function fract(x: number): number {
  return x - Math.floor(x);
}
