"use client";

// Moves the camera between poses along a planned path (see cameraPath.ts).
// - "orbit" mode: after the move, OrbitControls takes over (overview / top view).
// - "seat" mode: the camera stays at the seat's eye point; dragging (or the
//   arrow keys) turns the head within a limited range.
// A new pose during a move redirects it from where the camera is, keeping its
// speed. When `animate` is off (the "Kamera geçişi" setting, which follows
// prefers-reduced-motion unless the user chose) the camera jumps and the
// parent is told (onCut) so it can cover the jump with a short fade. Bumping
// `replay` plays the last jump once as a move (after motion is turned on).

import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { type ComponentRef, useEffect, useLayoutEffect, useRef } from "react";
import * as THREE from "three";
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
  /** Kind of move to the new pose (shape and duration, see cameraPath.ts). */
  kind: MoveKind;
  mode: RigMode;
  /** Glide between poses (true) or jump (false). */
  animate: boolean;
  /** Increment to replay the last jump as a move. */
  replay: number;
  /** Highest solid surface at (x, z), for keeping moves clear of geometry. */
  heightAt: (x: number, z: number) => number;
  /** Lowest overhead surface at (x, z), e.g. the stage roof underside (Infinity if none). */
  ceilingAt: (x: number, z: number) => number;
  /** Called when the camera jumps without motion (reduced motion). */
  onCut?: () => void;
  /** Called when a move starts (not for jumps). */
  onDepart?: () => void;
  /** Called when the camera has arrived at the pose (after a move or a jump). */
  onArrive?: () => void;
}

/** One finished move, for scripts (window.__seatviewMoves with ?debug=1). */
interface MoveRecord {
  kind: MoveKind | "jump";
  planned: number;
  /** Wall-clock duration in seconds. */
  seconds: number;
  frames: number;
  /** Frames in which the camera position changed. */
  movingFrames: number;
}

declare global {
  interface Window {
    __seatviewMoves?: MoveRecord[];
  }
}

function logMove(r: MoveRecord) {
  if (typeof window !== "undefined" && window.__seatviewMoves) window.__seatviewMoves.push(r);
}

interface Move {
  path: CameraPath;
  kind: MoveKind;
  t: number; // seconds since the start
  target: THREE.Vector3;
  started: number; // performance.now() at the start
  frames: number;
  movingFrames: number;
}

/** Where a jump started, so it can be replayed as a move. */
interface Jump {
  position: THREE.Vector3;
  look: THREE.Vector3;
  kind: MoveKind;
}

export default function CameraRig({ pose, kind, mode, animate, replay, heightAt, ceilingAt, onCut, onDepart, onArrive }: Props) {
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);
  const controls = useRef<OrbitControlsImpl>(null);
  const move = useRef<Move | null>(null);
  const first = useRef(true);
  // Point the camera currently looks at (follows moves and orbit changes).
  const lookAt = useRef(new THREE.Vector3(...pose.target));
  // Camera speed in m/s over the last frame, for smooth redirects.
  const speed = useRef(0);
  const lastPos = useRef(new THREE.Vector3());
  // Head-turn offsets relative to "looking straight at the target" (seat mode).
  const look = useRef({ yaw: 0, pitch: 0 });
  // Latest props for use inside effects and frame callbacks without re-running them.
  const latest = useRef({ mode, kind, animate, heightAt, ceilingAt, onCut, onDepart, onArrive });
  // Layout effects (here and below) run before the next frame: a frame between
  // the render and a passive effect would otherwise apply the new pose with the
  // old mode (e.g. snap the camera to the block pose while still "seated").
  useLayoutEffect(() => {
    latest.current = { mode, kind, animate, heightAt, ceilingAt, onCut, onDepart, onArrive };
  });
  // The pose the frame loop works with; changes only together with a move or jump.
  const active = useRef(pose);
  const lastJump = useRef<Jump | null>(null);

  // Start a move whenever the pose changes.
  useLayoutEffect(() => {
    active.current = pose;
    const toPos = new THREE.Vector3(...pose.position);
    const target = new THREE.Vector3(...pose.target);
    const k = latest.current.kind;

    // OrbitControls would fight the animation, so pause it until the move ends.
    if (controls.current) controls.current.enabled = false;

    if (first.current || !latest.current.animate) {
      // First render, or motion off: jump straight to the pose.
      if (!first.current) {
        lastJump.current = { position: camera.position.clone(), look: currentLookPoint(), kind: k };
        logMove({ kind: "jump", planned: 0, seconds: 0, frames: 0, movingFrames: 0 });
        latest.current.onCut?.();
      }
      first.current = false;
      camera.position.copy(toPos);
      camera.lookAt(target);
      lookAt.current.copy(target);
      look.current = { yaw: 0, pitch: 0 };
      move.current = null;
      finishMove(target);
      return;
    }
    startMove(camera.position.clone(), currentLookPoint(), k, target, redirectSpeed(k));
    // startMove, finishMove and the helpers only read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pose, camera]);

  // Replay the last jump once as a move (motion was just turned on).
  useEffect(() => {
    const j = lastJump.current;
    if (replay === 0 || !j || move.current) return;
    lastJump.current = null;
    camera.position.copy(j.position);
    camera.lookAt(j.look);
    lookAt.current.copy(j.look);
    if (controls.current) controls.current.enabled = false;
    startMove(j.position, j.look, j.kind, new THREE.Vector3(...pose.target), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay]);

  /** Plans and starts a move from the given camera position and look point to the current pose. */
  function startMove(fromPos: THREE.Vector3, from: THREE.Vector3, k: MoveKind, target: THREE.Vector3, startSpeed: number) {
    const path = planCameraPath(
      { position: [fromPos.x, fromPos.y, fromPos.z], target: [from.x, from.y, from.z] },
      { position: pose.position, target: pose.target },
      { kind: k, heightAt: latest.current.heightAt, ceilingAt: latest.current.ceilingAt, startSpeed },
    );
    look.current = { yaw: 0, pitch: 0 };
    const prev = move.current;
    // A redirected move is logged as part of the new one (same wall-clock start).
    move.current = { path, kind: k, t: 0, target, started: prev?.started ?? performance.now(), frames: prev?.frames ?? 0, movingFrames: prev?.movingFrames ?? 0 };
    latest.current.onDepart?.();
  }

  /** Start speed of a redirected move, relative to its own average speed. */
  function redirectSpeed(k: MoveKind): number {
    if (!move.current) return 0;
    const dist = Math.max(1, camera.position.distanceTo(new THREE.Vector3(...pose.position)));
    return (speed.current * moveDuration(k)) / dist;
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
      const before = camera.position.clone();
      camera.position.set(...p.position);
      lookAt.current.set(...p.target);
      camera.lookAt(lookAt.current);
      m.frames++;
      if (before.distanceToSquared(camera.position) > 1e-8) m.movingFrames++;
      if (u >= 1) {
        move.current = null;
        logMove({ kind: m.kind, planned: m.path.duration, seconds: (performance.now() - m.started) / 1000, frames: m.frames, movingFrames: m.movingFrames });
        finishMove(m.target);
      }
    } else if (latest.current.mode === "seat") {
      // Base direction: from the eye straight to the target (performer height on stage).
      const eye = new THREE.Vector3(...active.current.position);
      const toTarget = new THREE.Vector3(...active.current.target).sub(eye);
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

