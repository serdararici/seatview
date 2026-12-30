"use client";

// Compiles all shader programs of the first picture at once, in the
// background, before the first frame is drawn.

import { useThree } from "@react-three/fiber";
import type { EffectComposer } from "postprocessing";
import { type RefObject, useEffect, useRef } from "react";
import { compilePasses, compileQuietly } from "./compile";

interface Props {
  /** Post-processing is on: the scene is drawn into a buffer. */
  buffered: boolean;
  composer: RefObject<EffectComposer | null>;
  /** The scene is built, compiling starts. */
  onStart: () => void;
  onReady: () => void;
}

/** Must be the last child of the scene, so that everything else is mounted when its effect runs. */
export default function Precompile({ buffered, composer, onStart, onReady }: Props) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const args = useRef({ buffered, onStart, onReady });

  // Once, for the first picture; later changes compile as they come (see Later).
  useEffect(() => {
    let live = true;
    args.current.onStart();
    const jobs = [compileQuietly(gl, scene, camera, scene, args.current.buffered)];
    if (args.current.buffered) jobs.push(passesOf(composer).then((c) => (c ? compilePasses(gl, c) : undefined)));
    Promise.all(jobs).then(() => {
      if (live) args.current.onReady();
    });
    return () => {
      live = false;
    };
  }, [gl, scene, camera, composer]);

  return null;
}

/** The composer fills in its passes a few renders after it is mounted; null if that takes too long. */
async function passesOf(composer: RefObject<EffectComposer | null>): Promise<EffectComposer | null> {
  for (let i = 0; i < 40; i++) {
    // The first pass draws the scene itself; the effects follow.
    if ((composer.current?.passes.length ?? 0) > 1) return composer.current;
    await new Promise((r) => setTimeout(r, 25));
  }
  return null;
}
