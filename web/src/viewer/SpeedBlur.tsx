"use client";

// Speed blur for camera flights: a radial (zoom) blur around the picture's
// center whose strength follows the camera speed while a move runs, so the
// fast middle of a dive is soft and the picture is sharp again on arrival.
// Off when no move runs (dragging the view never blurs). Used only with
// post-processing (not on the low quality tier).

import { useFrame } from "@react-three/fiber";
import { wrapEffect } from "@react-three/postprocessing";
import { Effect, EffectAttribute } from "postprocessing";
import { useRef } from "react";
import * as THREE from "three";

const fragmentShader = /* glsl */ `
  uniform float strength;
  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    if (strength < 0.0005) {
      outputColor = inputColor;
      return;
    }
    // Samples toward the center: the edges smear most, the middle stays readable.
    vec2 toCenter = (vec2(0.5) - uv) * strength;
    vec4 sum = inputColor;
    for (int i = 1; i < 10; i++) {
      sum += texture2D(inputBuffer, uv + toCenter * (float(i) / 9.0));
    }
    outputColor = sum / 10.0;
  }
`;

export class SpeedBlurEffect extends Effect {
  constructor() {
    // CONVOLUTION: reads neighbouring pixels, so it needs a pass of its own.
    super("SpeedBlurEffect", fragmentShader, { attributes: EffectAttribute.CONVOLUTION, uniforms: new Map([["strength", new THREE.Uniform(0)]]) });
  }
}

const SpeedBlurPass = wrapEffect(SpeedBlurEffect);

/** Camera speed (m/s) where the blur starts, and where it reaches full strength. */
const SPEED_START = 6;
const SPEED_FULL = 45;
/** Strongest blur: share of the distance to the center that is smeared. */
const MAX_STRENGTH = 0.05;

export default function SpeedBlur({ moving }: { moving: boolean }) {
  const effect = useRef<SpeedBlurEffect>(null);
  const last = useRef(new THREE.Vector3());
  const value = useRef(0);

  useFrame(({ camera }, dt) => {
    const e = effect.current;
    if (!e) return;
    const step = Math.min(Math.max(dt, 1e-3), 0.1);
    const speed = camera.position.distanceTo(last.current) / step;
    last.current.copy(camera.position);
    const k = THREE.MathUtils.clamp((speed - SPEED_START) / (SPEED_FULL - SPEED_START), 0, 1);
    const want = moving ? k * k * MAX_STRENGTH : 0;
    // Smooth a little so single uneven frames do not flicker.
    value.current += (want - value.current) * Math.min(1, step * 12);
    if (!moving && value.current < 0.001) value.current = 0;
    (e.uniforms.get("strength") as THREE.Uniform<number>).value = value.current;
  });

  return <SpeedBlurPass ref={effect} />;
}
