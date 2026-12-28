"use client";

// Moves the camera between poses along a planned path (see cameraPath.ts).
// - "orbit" mode: after the move, OrbitControls takes over (overview / top view).
// - "seat" mode: the camera stays at the seat's eye point; dragging (or the
//   arrow keys) turns the head within a limited range.
// A new pose during a move redirects it from where the camera is, keeping its
// speed. With prefers-reduced-motion the camera jumps and the parent is told
// (onCut) so it can cover the jump with a short fade instead of motion.

import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { type ComponentRef, useEffect, useRef } from "react";
import * as THREE from "three";
import type { Vec3 } from "@/engine/types";
import { type CameraPath, type MoveKind, moveDuration, planCameraPath } from "./cameraPath";
import type { CameraPose } from "./poses";

// Type of the controls instance behind drei's <OrbitControls> component.
type OrbitControlsImpl = ComponentRef<typeof OrbitControls>;

export type RigMode = "orbit" | "seat";

/** Look-around limits from a seat, in radians: ±70° sideways, ±30° up/down. */
const MAX_YAW = THREE.MathUtils.degToRad(70);
const MAX_PITCH = THREE.MathUtils.degToRad(30);
/** Head turn per dragged pixel, in radians. */
const DRAG_SENSITIVITY = 0.004;
/** Head turn per arrow-key press, in radians. */
const KEY_STEP = THREE.MathUtils.degToRad(5);
/**
 * Longest time step a single frame may advance a move, in seconds. A long
 * frame (e.g. right after a click, while React updates) would otherwise jump
 * the camera far along the path.
 */
const MAX_DT = 1 / 30;

interface Props {
  /** Where the camera should go. A new object starts a new move. */
  pose: CameraPose;
  mode: RigMode;
  /** Highest solid surface at (x, z), for keeping moves clear of geometry. */
  heightAt: (x: number, z: number) => number;
  /** Lowest overhead surface at (x, z), e.g. the stage roof underside (Infinity if none). */
  ceilingAt: (x: number, z: number) => number;
  /** Called when the camera jumps without motion (reduced motion). */
  onCut?: () => void;
  /** Called when the camera has arrived at the pose (after a move or a jump). */
  onArrive?: () => void;
}

interface Move {
  path: CameraPath;
  t: number; // seconds since the start
  target: THREE.Vector3;
}

export default function CameraRig({ pose, mode, heightAt, ceilingAt, onCut, onArrive }: Props) {
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);
  const controls = useRef<OrbitControlsImpl>(null);
  const move = useRef<Move | null>(null);
  const first = useRef(true);
  const lastMode = useRef<RigMode>(mode);
  // Point the camera currently looks at (follows moves and orbit changes).
  const lookAt = useRef(new THREE.Vector3(...pose.target));
  // Camera speed in m/s over the last frame, for smooth redirects.
  const speed = useRef(0);
  const lastPos = useRef(new THREE.Vector3());
  // Head-turn offsets relative to "looking straight at the target" (seat mode).
  const look = useRef({ yaw: 0, pitch: 0 });
  // Latest props for use inside effects and frame callbacks without re-running them.
  const latest = useRef({ mode, heightAt, ceilingAt, onCut, onArrive });
  useEffect(() => {
    latest.current = { mode, heightAt, ceilingAt, onCut, onArrive };
  });

  // Start a move whenever the pose changes.
  useEffect(() => {
    const toPos = new THREE.Vector3(...pose.position);
    const target = new THREE.Vector3(...pose.target);
    const fromMode = lastMode.current;
    lastMode.current = mode;

    // OrbitControls would fight the animation, so pause it until the move ends.
    if (controls.current) controls.current.enabled = false;

    if (first.current || prefersReducedMotion()) {
      // First render, or reduced motion: jump straight to the pose.
      if (!first.current) latest.current.onCut?.();
      first.current = false;
      camera.position.copy(toPos);
      camera.lookAt(target);
      lookAt.current.copy(target);
      look.current = { yaw: 0, pitch: 0 };
      move.current = null;
      finishMove(target);
      return;
    }

    // Start from what the camera shows right now: in orbit mode the orbit
    // pivot, in seat mode the point the turned head looks at.
    const from = currentLookPoint();
    const kind: MoveKind = mode === "orbit" ? "toOrbit" : fromMode === "seat" ? "seatToSeat" : "toSeat";
    const fromPos: Vec3 = [camera.position.x, camera.position.y, camera.position.z];
    const path = planCameraPath(
      { position: fromPos, target: [from.x, from.y, from.z] },
      { position: pose.position, target: pose.target },
      { kind, heightAt: latest.current.heightAt, ceilingAt: latest.current.ceilingAt, startSpeed: redirectSpeed(kind) },
    );
    look.current = { yaw: 0, pitch: 0 };
    move.current = { path, t: 0, target };
    // finishMove and the helpers only read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pose, camera]);

  /** Start speed of a redirected move, relative to its own average speed. */
  function redirectSpeed(kind: MoveKind): number {
    if (!move.current) return 0;
    const from: Vec3 = [camera.position.x, camera.position.y, camera.position.z];
    const dist = Math.max(1, camera.position.distanceTo(new THREE.Vector3(...pose.position)));
    return (speed.current * moveDuration(kind, from, pose.position)) / dist;
  }

  /** The point the camera is looking at now, at the distance of the current target. */
  function currentLookPoint(): THREE.Vector3 {
    const c = controls.current;
    if (!move.current && latest.current.mode === "orbit" && c) return c.target.clone();
    const dist = Math.max(1, camera.position.distanceTo(lookAt.current));
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    return camera.position.clone().addScaledVector(dir, dist);
  }

  /** Hands the camera to OrbitControls (orbit mode) once it has arrived. */
  function finishMove(target: THREE.Vector3) {
    latest.current.onArrive?.();
    const c = controls.current;
    if (!c) return;
    c.target.copy(target);
    if (latest.current.mode === "orbit") {
      c.enabled = true;
      c.update();
    }
  }

  // Seat mode: drag or arrow keys turn the head within the limits.
  useEffect(() => {
    if (mode !== "seat") return;
    let last: { x: number; y: number } | null = null;

    const turn = (dYaw: number, dPitch: number) => {
      const l = look.current;
      l.yaw = THREE.MathUtils.clamp(l.yaw + dYaw, -MAX_YAW, MAX_YAW);
      l.pitch = THREE.MathUtils.clamp(l.pitch + dPitch, -MAX_PITCH, MAX_PITCH);
    };
    const down = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
    };
    const moveHandler = (e: PointerEvent) => {
      if (!last || move.current) return;
      // Drag right = look left, like grabbing the scene ("drag the world").
      turn((e.clientX - last.x) * DRAG_SENSITIVITY, (e.clientY - last.y) * DRAG_SENSITIVITY);
      last = { x: e.clientX, y: e.clientY };
    };
    const up = () => {
      last = null;
    };
    const key = (e: KeyboardEvent) => {
      const steps: Record<string, [number, number]> = {
        ArrowLeft: [KEY_STEP, 0],
        ArrowRight: [-KEY_STEP, 0],
        ArrowUp: [0, KEY_STEP],
        ArrowDown: [0, -KEY_STEP],
      };
      const s = steps[e.key];
      if (!s || move.current) return;
      e.preventDefault();
      turn(s[0], s[1]);
    };

    dom.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", moveHandler);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key);
    return () => {
      dom.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", moveHandler);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key);
    };
  }, [mode, dom]);

  useFrame((_, rawDt) => {
    // Clamp the step: a long frame must not skip most of the move, and a
    // non-finite delta (e.g. a throttled background tab) must not reach the math.
    const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), MAX_DT) : 1 / 60;
    const m = move.current;
    if (m) {
      m.t += dt;
      const u = m.t / m.path.duration;
      const p = m.path.at(u);
      camera.position.set(...p.position);
      lookAt.current.set(...p.target);
      camera.lookAt(lookAt.current);
      if (u >= 1) {
        move.current = null;
        finishMove(m.target);
      }
    } else if (latest.current.mode === "seat") {
      // Base direction: from the eye straight to the target (performer height on stage).
      const eye = new THREE.Vector3(...pose.position);
      const toTarget = new THREE.Vector3(...pose.target).sub(eye);
      // Yaw measured from +z toward +x (as in types.ts); pitch up from horizontal.
      const baseYaw = Math.atan2(toTarget.x, toTarget.z);
      const basePitch = Math.atan2(toTarget.y, Math.hypot(toTarget.x, toTarget.z));
      const yaw = baseYaw + look.current.yaw;
      const pitch = basePitch + look.current.pitch;
      const dir = new THREE.Vector3(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw));
      camera.position.copy(eye);
      camera.lookAt(eye.add(dir));
    } else if (controls.current) {
      lookAt.current.copy(controls.current.target);
    }
    speed.current = dt > 0 ? camera.position.distanceTo(lastPos.current) / dt : 0;
    lastPos.current.copy(camera.position);
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      // Keep the camera above the ground and within a sensible range (meters).
      maxPolarAngle={Math.PI / 2 - 0.05}
      minDistance={3}
      maxDistance={400}
    />
  );
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
