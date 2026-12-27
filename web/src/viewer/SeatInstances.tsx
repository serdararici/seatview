"use client";

// All seats as instanced meshes: plastic shell seats (one draw call), a soft
// contact shadow under each (one draw call), and an invisible box per seat
// used only for clicking (cheap raycasts). Clicking reports the seat index.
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
}

export default function SeatInstances({ seats, seatColor, selected, onSelect, detail }: Props) {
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
    return seats.map((_, i) => {
      const jitter = 0.93 + 0.1 * fract(Math.sin(i * 12.9898) * 43758.5453);
      return base.clone().multiplyScalar(jitter);
    });
  }, [seats, seatColor]);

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
      o.position.y = s.position[1] + SEAT_HIT_SIZE[1] / 2;
      o.updateMatrix();
      hits.current?.setMatrixAt(i, o.matrix);
      // Shadow: a flat square just above the tread (polygonOffset avoids z-fighting).
      o.position.y = s.position[1] + 0.004;
      o.rotation.set(-Math.PI / 2, 0, s.facing);
      o.updateMatrix();
      shadows.current?.setMatrixAt(i, o.matrix);
    });
    for (const m of [shells.current, shadows.current, hits.current]) {
      if (!m) continue;
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere(); // needed for correct raycasting/culling of instances
    }
  }, [seats]);

  // Full repaint only when the seat list or base color changes.
  useLayoutEffect(() => {
    const m = shells.current;
    if (!m) return;
    baseColors.forEach((c, i) => m.setColorAt(i, c));
    painted.current = { hovered: null, selected: null };
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    repaint();
    // repaint reads refs only.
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
          setHovered(e.instanceId ?? null);
        }}
        onPointerOut={() => setHovered(null)}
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
