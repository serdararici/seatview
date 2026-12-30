"use client";

// Parts of the scene that the first picture can do without. They are built
// after it is on screen, compiled in the background while still hidden, and
// then shown, so the running view does not stop for them.

import { useThree } from "@react-three/fiber";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type * as THREE from "three";
import { compileQuietly } from "./compile";

interface Props {
  /** The first picture is on screen: build the children now. */
  when: boolean;
  /** Post-processing is on (see compileQuietly). */
  buffered: boolean;
  /** Called when the children are shown. */
  onShown?: () => void;
  children: ReactNode;
}

export default function Later({ when, buffered, onShown, children }: Props) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const group = useRef<THREE.Group>(null);
  const [shown, setShown] = useState(false);
  const args = useRef({ buffered, onShown });

  useEffect(() => {
    if (!when || !group.current) return;
    let live = true;
    compileQuietly(gl, group.current, camera, scene, args.current.buffered).then(() => {
      if (!live) return;
      setShown(true);
      args.current.onShown?.();
    });
    return () => {
      live = false;
    };
  }, [when, gl, scene, camera]);

  if (!when) return null;
  return (
    <group ref={group} visible={shown}>
      {children}
    </group>
  );
}
