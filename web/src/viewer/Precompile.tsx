"use client";

// Compiles all shader programs of the scene at once, in the background, before
// the first frame is drawn. Without this every program is compiled on first
// use, one after the other, and the page freezes for seconds.

import { useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";

interface Props {
  /** Post-processing is on: the scene is drawn into a buffer, which needs other programs than the screen. */
  buffered: boolean;
  onReady: () => void;
}

/** Must be the last child of the scene, so that everything else is mounted when its effect runs. */
export default function Precompile({ buffered, onReady }: Props) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const args = useRef({ buffered, onReady });

  // Once, for the first picture; later changes compile as they come.
  useEffect(() => {
    let live = true;
    const target = args.current.buffered ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }) : null;
    const before = gl.getRenderTarget();
    gl.setRenderTarget(target);
    const compiled = gl.compileAsync(scene, camera);
    gl.setRenderTarget(before);
    // If this fails, the programs are simply compiled on first use.
    compiled
      .catch(() => {})
      .finally(() => {
        target?.dispose();
        if (live) args.current.onReady();
      });
    return () => {
      live = false;
    };
  }, [gl, scene, camera]);

  return null;
}
